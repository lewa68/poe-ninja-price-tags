// Фоновый скрипт: принимает предметы со страницы, оценивает, отдаёт результат обратно.
import { GAMES } from './core/games.js';
import { DEFAULTS, loadSettings } from './core/settings.js';
import { PriceService } from './core/service.js';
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
    keys: async () => Object.keys(await chrome.storage.local.get(null)),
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

const service = new PriceService({
  env, getSettings: () => settings, ready: settingsReady,
  extraStatus: () => ({ upd: { state: upd.state, latest: upd.latest, setup: !!updSetup.asked } }),
});
const status = () => service.status();
const broadcast = (msg) => service.broadcast(msg);

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'pnp') return;
  reloadIfUpdatedOnDisk();
  checkUpdate();
  service.connect(port);
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'clearCache') { service.clearPriceCache().then((n) => reply({ ok: true, removed: n })); return true; }
  if (msg?.type === 'clearAll') { service.clearAllData().then((n) => reply({ ok: true, removed: n })); return true; }
  if (msg?.type === 'openTrade') { const g = GAMES[msg.game] || GAMES.poe2; chrome.tabs.create({ url: `${g.trade.origin}/trade` }); reply({ ok: true }); return false; }
  if (msg?.type === 'updCheck') { checkUpdate(true).then((u) => reply({ ok: true, upd: u })); return true; }
  if (msg?.type === 'openSetup') { openSetup(); reply({ ok: true }); return false; }
  if (msg?.type === 'setupBounce') { setupBounce(sender?.tab?.id); reply({ ok: true }); return false; }
  if (msg?.type === 'updState') { updReady.then(() => reply({ ok: true, upd, version: chrome.runtime.getManifest().version })); return true; }
  if (msg?.type === 'openOptions') { chrome.runtime.openOptionsPage(); reply({ ok: true }); return false; }
  if (msg?.type === 'getStatus') { reply({ ...status(), ports: service.ports.size }); return false; }
  return false;
});
