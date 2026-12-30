// Фоновый скрипт: принимает предметы со страницы, оценивает, отдаёт результат обратно.
import { GAMES } from './core/games.js';
import { DEFAULTS, loadSettings } from './core/settings.js';
import { TradeApi, TradeError } from './core/tradeApi.js';
import { Economy } from './core/economy.js';
import { Pricer } from './core/pricer.js';
import { latestRelease, cmpVersion, loadDir, dirPermission, isOwnFolder, installRelease } from './core/updater.js';

let settings = { ...DEFAULTS };
const settingsReady = loadSettings().then((s) => { settings = s; });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes.settings) settings = { ...DEFAULTS, ...(changes.settings.newValue || {}) };
});

const env = {
  fetch: (url, init) => fetch(url, init),
  storage: {
    get: async (k) => (await chrome.storage.local.get(k))[k],
    set: async (k, v) => chrome.storage.local.set({ [k]: v }),
    remove: async (k) => chrome.storage.local.remove(k),
  },
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

// Запросы к трейду уходят без заголовка Origin, как обычный переход по адресу:
// сайт отвечает на них так же, как на собственные.
async function installHeaderRules() {
  try {
    const rules = Object.values(GAMES).map((g, i) => ({
      id: 100 + i, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
      condition: { urlFilter: `|${g.trade.origin}${g.trade.apiPath}/`, initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
    }));
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: rules.map((r) => r.id), addRules: rules });
  } catch (e) { console.warn('[pnp] header rules', e); }
}
// Расширение стоит из папки. Если файлы на диске обновились (например, после git pull),
// версия в манифесте на диске разойдётся с загруженной, и расширение перезапустит само себя.
async function reloadIfUpdatedOnDisk() {
  try {
    const res = await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' });
    const disk = (await res.json()).version;
    if (disk && disk !== chrome.runtime.getManifest().version) chrome.runtime.reload();
  } catch { /* не вышло прочитать — работаем как есть */ }
}
reloadIfUpdatedOnDisk();
// проверяем диск и по таймеру, чтобы обновление подхватывалось без открытых страниц
chrome.alarms.create('pnp-disk-check', { periodInMinutes: 30 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'pnp-disk-check') reloadIfUpdatedOnDisk(); });
// ---- самообновление по выпускам на GitHub ----
// Расширение само проверяет выпуски и переписывает свои файлы в привязанной папке, затем перезапускается.
const UPD_NEEDS_USER = ['need-folder', 'need-permission', 'available'];
let upd = {}; let updating = null;
const updReady = chrome.storage.local.get('upd').then(async (r) => {
  upd = r.upd || {};
  const cur = chrome.runtime.getManifest().version;
  // после перезапуска на новой версии старые пометки "ждёт установки" уже неактуальны
  if (upd.latest && cmpVersion(upd.latest, cur) <= 0 && (upd.state !== 'uptodate' || upd.current !== cur)) await setUpd({ current: cur, state: 'uptodate', error: null, message: null });
  else updBadge();
});
function updBadge() {
  try {
    const need = UPD_NEEDS_USER.includes(upd.state);
    chrome.action.setBadgeText({ text: need ? '↑' : '' });
    if (need) chrome.action.setBadgeBackgroundColor({ color: '#c9a227' });
  } catch { /* значка нет */ }
}
async function setUpd(patch) {
  upd = { ...upd, ...patch };
  await chrome.storage.local.set({ upd });
  updBadge();
  broadcast(status());
  return upd;
}
function checkUpdate(force = false) {
  if (updating) return updating;
  updating = (async () => {
    await Promise.all([settingsReady, updReady, setupReady]);
    const cur = chrome.runtime.getManifest();
    // не чаще раза в час, если только сама версия не сменилась с прошлой проверки
    if (!force && upd.current === cur.version && upd.checkedAt && Date.now() - upd.checkedAt < 60 * 60 * 1000) return upd;
    try {
      const rel = await latestRelease();
      const base = { checkedAt: Date.now(), current: cur.version, latest: rel.version, error: null, message: null };
      if (cmpVersion(rel.version, cur.version) <= 0) return await setUpd({ ...base, state: 'uptodate' });
      if (!settings.autoUpdate && !force) return await setUpd({ ...base, state: 'available' });
      const dir = await loadDir();
      const loaded = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).text();
      if (!dir) return await setUpd({ ...base, state: 'need-folder' });
      if (await dirPermission(dir) !== 'granted') return await setUpd({ ...base, state: 'need-permission' });
      if (!(await isOwnFolder(dir, loaded))) return await setUpd({ ...base, state: 'need-folder', message: 'wrong-folder' });
      await setUpd({ ...base, state: 'installing' });
      await installRelease(rel, dir, cur);
      await setUpd({ ...base, state: 'installed', installedAt: Date.now() });
      // перезапуск закроет страницу настройки, если она открыта: после него покажем её снова, уже с итогом
      try { if ((await chrome.tabs.query({ url: SETUP_URL })).length) await chrome.storage.local.set({ updReopenSetup: true }); } catch { /* вкладок нет */ }
      chrome.runtime.reload();
      return upd;
    } catch (e) {
      return await setUpd({ checkedAt: Date.now(), current: cur.version, state: 'error', error: e?.kind || 'error', message: String(e?.message || e) });
    }
  })().finally(() => { updating = null; });
  return updating;
}
// Настройка самообновления: asked = пользователь дал постоянное разрешение на запись в папку.
let updSetup = {};
const SETUP_URL = chrome.runtime.getURL('src/ui/setup.html');
const setupReady = chrome.storage.local.get('updSetup').then(async (r) => {
  updSetup = r.updSetup || {};
  if (!updSetup.asked) return;
  // Постоянное разрешение видно и без открытых страниц расширения. Если его нет, значит в прошлый раз
  // было выбрано разовое: честно показываем, что настройка не доведена.
  const dir = await loadDir();
  if (!dir || await dirPermission(dir) !== 'granted') { updSetup = { ...updSetup, asked: false }; await chrome.storage.local.set({ updSetup }); }
}).catch(() => {});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.updSetup) { updSetup = c.updSetup.newValue || {}; broadcast(status()); } });
function openSetup() {
  chrome.tabs.query({ url: SETUP_URL }).then((tabs) => (tabs[0] ? chrome.tabs.update(tabs[0].id, { active: true }) : chrome.tabs.create({ url: SETUP_URL }))).catch(() => chrome.tabs.create({ url: SETUP_URL }));
}
// Постоянное разрешение браузер предлагает только для папки, которую расширение "отпустило":
// пока открыта хоть одна его вкладка, разовое разрешение считается действующим (переход на другую страницу
// в той же вкладке не помогает, проверено). Поэтому между двумя шагами настройки вкладки расширения
// закрываются, а страница настройки через полторы секунды открывается заново на том же месте.
async function setupBounce(tabId) {
  try {
    const own = (await chrome.tabs.query({})).filter((t) => (t.url || '').startsWith(chrome.runtime.getURL('')));
    const cur = own.find((t) => t.id === tabId) || own[0];
    // заглушка на месте вкладки настройки: окно не закроется, даже если вкладка в нём единственная
    const stub = await chrome.tabs.create({ url: 'about:blank', active: true, ...(cur ? { windowId: cur.windowId, index: cur.index } : {}) });
    if (own.length) await chrome.tabs.remove(own.map((t) => t.id));
    await new Promise((r) => setTimeout(r, 1500));
    await chrome.tabs.update(stub.id, { url: SETUP_URL, active: true });
  } catch { openSetup(); }
}
// после установки один раз сами открываем страницу настройки, чтобы её не пришлось искать
chrome.runtime.onInstalled.addListener(async () => {
  await setupReady;
  const { updSetupShown, updReopenSetup } = await chrome.storage.local.get(['updSetupShown', 'updReopenSetup']);
  if (updReopenSetup) { await chrome.storage.local.remove('updReopenSetup'); openSetup(); return; }
  if (updSetup.asked || updSetupShown) return;
  await chrome.storage.local.set({ updSetupShown: true });
  openSetup();
});

checkUpdate();
chrome.alarms.create('pnp-update-check', { periodInMinutes: 180 });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'pnp-update-check') checkUpdate(); });

// после обновления открытые вкладки poe.ninja остаются со старым скриптом: перезагружаем их
chrome.runtime.onInstalled.addListener(async (d) => {
  if (d.reason !== 'update') return;
  try { for (const t of await chrome.tabs.query({ url: 'https://poe.ninja/*' })) if (/\/(poe2|poe1)\/builds\//.test(t.url || '')) chrome.tabs.reload(t.id); } catch { /* вкладок нет */ }
});

chrome.runtime.onInstalled.addListener(installHeaderRules);
chrome.runtime.onStartup.addListener(installHeaderRules);

const engines = new Map();
function engine(gameId) {
  if (engines.has(gameId)) return engines.get(gameId);
  const game = GAMES[gameId];
  if (!game || !game.enabled) return null;
  const trade = new TradeApi(game, env, () => settings);
  const economy = new Economy(game, env);
  const pricer = new Pricer(game, env, trade, economy, () => settings);
  const e = { game, trade, economy, pricer };
  const onWait = (kind) => (ms, reason) => broadcast({ type: 'wait', kind, ms, reason });
  trade.limiters.search.onWait = onWait('search');
  trade.limiters.fetch.onWait = onWait('fetch');
  engines.set(gameId, e);
  return e;
}

// ---- очередь задач трейда ----
const ports = new Set();
const tasks = new Map(); // key -> { key, priority, run, subs: Map(port -> Set(uid)), seq }
let seq = 0; let running = null; let paused = false; let haltedUntil = 0; let haltReason = null;

function broadcast(msg) { for (const p of ports) { try { p.postMessage(msg); } catch { /* вкладка закрылась */ } } }
function send(port, msg) { try { port.postMessage(msg); } catch { /* вкладка закрылась */ } }
function tradeAuth() { const o = {}; for (const [id, e] of engines) o[id] = e.trade.tier() === 'auth' ? (e.trade.loggedIn === true ? 'yes' : 'unknown') : (settings.useSession ? 'no' : 'off'); return o; }
function status() { return { type: 'status', queued: tasks.size + (running ? 1 : 0), paused, haltedUntil, haltReason, tradeAuth: tradeAuth(), upd: { state: upd.state, latest: upd.latest, setup: !!updSetup.asked } }; }

function notify(task, patch) {
  for (const [port, uids] of task.subs) for (const uid of uids) send(port, { type: 'update', uid, result: { ...patch, uid } });
}

async function pump() {
  if (running || paused) return;
  if (haltedUntil > Date.now()) { setTimeout(pump, Math.min(haltedUntil - Date.now() + 50, 20000)); return; }
  let next = null;
  for (const t of tasks.values()) {
    if (!t.subs.size) continue;
    if (!next || t.priority < next.priority || (t.priority === next.priority && t.seq < next.seq)) next = t;
  }
  if (!next) { for (const [k, t] of tasks) if (!t.subs.size) tasks.delete(k); broadcast(status()); return; }
  tasks.delete(next.key);
  running = next;
  broadcast(status());
  try {
    const res = await next.run((pr) => notify(next, { status: 'pending', progress: pr, ...(next.preliminary || {}) }));
    notify(next, res);
    haltReason = null;
  } catch (e) {
    const kind = e instanceof TradeError ? e.kind : 'error';
    notify(next, { ...(next.preliminary || {}), status: next.preliminary?.value !== undefined ? 'done' : 'error', error: kind, message: String(e?.message || e) });
    if (kind === 'auth' || kind === 'network' || kind === 'ratelimit') {
      // дальше долбить бессмысленно: ждём и говорим, в чём дело
      haltedUntil = Date.now() + (kind === 'ratelimit' ? 120000 : 60000); haltReason = kind;
      next.attempts = (next.attempts || 0) + 1;
      if (next.attempts < 3) tasks.set(next.key, next); // вернём задачу в очередь, но не бесконечно
    } else { haltReason = null; }
  } finally {
    running = null;
    broadcast(status());
    pump();
  }
}

async function handlePrice(port, msg) {
  await settingsReady;
  if (!settings.enabled) { send(port, { type: 'update', uid: msg.uid, result: { uid: msg.uid, status: 'skip' } }); return; }
  const eng = engine(msg.game);
  if (!eng) { send(port, { type: 'update', uid: msg.uid, result: { uid: msg.uid, status: 'skip' } }); return; }
  try {
    const { result, task } = await eng.pricer.prepare(msg.item, msg.ctx);
    send(port, { type: 'update', uid: msg.uid, result: { ...result, uid: msg.uid } });
    if (!task) return;
    let t = tasks.get(task.key);
    if (running && running.key === task.key) t = running;
    if (!t) { t = { ...task, subs: new Map(), seq: seq++, preliminary: result.value !== undefined ? result : null }; tasks.set(task.key, t); }
    if (!t.subs.has(port)) t.subs.set(port, new Set());
    t.subs.get(port).add(msg.uid);
    broadcast(status());
    pump();
  } catch (e) {
    const kind = e instanceof TradeError ? e.kind : 'error';
    send(port, { type: 'update', uid: msg.uid, result: { uid: msg.uid, status: 'error', error: kind, message: String(e?.message || e) } });
  }
}

function dropPort(port) {
  ports.delete(port);
  for (const t of tasks.values()) t.subs.delete(port);
  if (running) running.subs.delete(port);
}

async function clearPriceCache() {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith('pc:'));
  if (keys.length) await chrome.storage.local.remove(keys);
  return keys.length;
}

async function clearAllData() {
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((k) => /^(pc:|td:|eco:)/.test(k));
  if (keys.length) await chrome.storage.local.remove(keys);
  engines.clear();
  return keys.length;
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'pnp') return;
  ports.add(port);
  reloadIfUpdatedOnDisk();
  checkUpdate();
  port.onDisconnect.addListener(() => dropPort(port));
  port.onMessage.addListener((msg) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'price') handlePrice(port, msg);
    else if (msg.type === 'ping') send(port, { type: 'pong' });
    else if (msg.type === 'pause') { paused = !!msg.value; broadcast(status()); if (!paused) pump(); }
    else if (msg.type === 'forget') { for (const t of tasks.values()) t.subs.get(port)?.delete(msg.uid); }
    else if (msg.type === 'reset') { for (const t of tasks.values()) t.subs.delete(port); haltedUntil = 0; haltReason = null; for (const e of engines.values()) e.trade.resetAuth(); clearPriceCache().then(() => send(port, { type: 'resetDone' })); }
    else if (msg.type === 'status') send(port, status());
  });
  settingsReady.then(() => send(port, { ...status(), type: 'hello', settings }));
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'clearCache') { clearPriceCache().then((n) => reply({ ok: true, removed: n })); return true; }
  if (msg?.type === 'clearAll') { clearAllData().then((n) => reply({ ok: true, removed: n })); return true; }
  if (msg?.type === 'openTrade') { const g = GAMES[msg.game] || GAMES.poe2; chrome.tabs.create({ url: `${g.trade.origin}/trade` }); reply({ ok: true }); return false; }
  if (msg?.type === 'updCheck') { checkUpdate(true).then((u) => reply({ ok: true, upd: u })); return true; }
  if (msg?.type === 'openSetup') { openSetup(); reply({ ok: true }); return false; }
  if (msg?.type === 'setupBounce') { setupBounce(sender?.tab?.id); reply({ ok: true }); return false; }
  if (msg?.type === 'updState') { updReady.then(() => reply({ ok: true, upd, version: chrome.runtime.getManifest().version })); return true; }
  if (msg?.type === 'openOptions') { chrome.runtime.openOptionsPage(); reply({ ok: true }); return false; }
  if (msg?.type === 'getStatus') { reply({ ...status(), ports: ports.size }); return false; }
  return false;
});
