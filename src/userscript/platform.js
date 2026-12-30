// Окружение пользовательского скрипта: сеть через менеджер скриптов, данные в IndexedDB страницы,
// настройки в хранилище менеджера. Снаружи выглядит как нужная расширению часть chrome.*,
// поэтому код страницы и ядро оценки работают без переделок.
/* global GM_xmlhttpRequest, GM_getValue, GM_setValue, GM_addValueChangeListener */

// ---- сеть ----
function parseHeaders(raw) {
  const map = new Map();
  for (const line of String(raw || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) map.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return map;
}

function gmFetch(url, init = {}) {
  return new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: init.method || 'GET', url, headers: init.headers || {}, data: init.body,
      anonymous: init.credentials === 'omit', responseType: 'text', timeout: 30000,
      onload: (r) => {
        const headers = parseHeaders(r.responseHeaders); const text = r.responseText ?? '';
        const res = {
          ok: r.status >= 200 && r.status < 300, status: r.status,
          headers: { get: (k) => headers.get(String(k).toLowerCase()) ?? null },
          json: async () => JSON.parse(text), text: async () => text, clone: () => res,
        };
        resolve(res);
      },
      onerror: (e) => reject(new Error(e?.error || 'network error')),
      ontimeout: () => reject(new Error('timeout')),
      onabort: () => reject(new Error('aborted')),
    });
  });
}

// Свой сайт (poe.ninja) спрашиваем обычным запросом страницы, чужие (трейд) через менеджер скриптов:
// только он умеет ходить на другой домен с твоим входом.
export function platformFetch(url, init = {}) {
  let same = false;
  try { same = new URL(url, location.href).origin === location.origin; } catch { /* относительный адрес */ }
  if (same) { const { credentials: _c, ...rest } = init; return fetch(url, rest); }
  return gmFetch(url, init);
}

// ---- данные: справочники трейда и кэш цен объёмные, им место в IndexedDB ----
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('pnp-userscript', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('kv', mode);
    const req = fn(t.objectStore('kv'));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
export const dataStore = {
  get: (k) => tx('readonly', (s) => s.get(k)),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)),
  remove: (k) => tx('readwrite', (s) => s.delete(k)),
  keys: () => tx('readonly', (s) => s.getAllKeys()),
};

// ---- подмена chrome.* ----
const changeListeners = new Set();
const fireChanged = (changes, area) => { for (const fn of changeListeners) { try { fn(changes, area); } catch (e) { console.error('[pnp]', e); } } };
let messageHandler = () => undefined;
let portHandler = () => {};
export const setMessageHandler = (fn) => { messageHandler = fn; };
export const setPortHandler = (fn) => { portHandler = fn; };

function emitter() { const fns = new Set(); return { addListener: (fn) => fns.add(fn), fire: (...a) => { for (const fn of fns) { try { fn(...a); } catch (e) { console.error('[pnp]', e); } } } }; }

// Пара связанных "портов": одна сторона у кода страницы, другая у сервиса оценки.
function portPair() {
  const a = { onMessage: emitter(), onDisconnect: emitter() };
  const b = { onMessage: emitter(), onDisconnect: emitter() };
  a.postMessage = (m) => { setTimeout(() => b.onMessage.fire(m), 0); };
  b.postMessage = (m) => { setTimeout(() => a.onMessage.fire(m), 0); };
  return [a, b];
}

export const chrome = {
  runtime: {
    id: 'pnp-userscript',
    connect() { const [page, svc] = portPair(); portHandler(svc); return page; },
    sendMessage: async (msg) => messageHandler(msg),
    getManifest: () => ({ name: 'poe.ninja Price Tags', version: typeof __PNP_VERSION__ === 'string' ? __PNP_VERSION__ : '0.0.0' }),
  },
  storage: {
    sync: {
      get: async (key) => ({ [key]: GM_getValue(key) }),
      set: async (obj) => {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) { changes[k] = { oldValue: GM_getValue(k), newValue: v }; GM_setValue(k, v); }
        fireChanged(changes, 'sync');
      },
    },
    onChanged: { addListener: (fn) => changeListeners.add(fn) },
  },
};

// настройки, изменённые в другой вкладке, подхватываются и здесь
try { GM_addValueChangeListener('settings', (_n, oldValue, newValue, remote) => { if (remote) fireChanged({ settings: { oldValue, newValue } }, 'sync'); }); } catch { /* менеджер без этой возможности */ }
