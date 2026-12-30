// Точка входа пользовательского скрипта (Tampermonkey, Violentmonkey).
// Собирается в один файл командой: node tools/build-userscript.mjs
/* global GM_addStyle, GM_addElement, GM_registerMenuCommand, GM_openInTab */
import contentCss from '../content/content.css';
import bridgeSource from '../content/bridge.js?raw';
import bridgeMobalytics from '../content/bridge-mobalytics.js?raw';
import { GAMES } from '../core/games.js';
import { DEFAULTS, loadSettings } from '../core/settings.js';
import { PriceService } from '../core/service.js';
import { S, lang } from '../ui/strings.js';
import { chrome, platformFetch, dataStore, setMessageHandler, setPortHandler } from './platform.js';
import { openSettings } from './settingsUi.js';

// Запускаемся один раз. Во фреймы скрипт не попадает из-за @noframes в заголовке; сравнивать window.top с window
// здесь нельзя: менеджер скриптов подсовывает вместо window обёртку. Метку ставим на окно, а не в разметку:
// сайты на React сверяют разметку с серверной и на лишний атрибут ругаются.
const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
if (!pageWindow.__pnpUserscript) {
  pageWindow.__pnpUserscript = true;

  let settings = { ...DEFAULTS };
  const ready = loadSettings().then((s) => { settings = s; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) settings = { ...DEFAULTS, ...(changes.settings.newValue || {}) };
  });

  const env = {
    fetch: platformFetch,
    storage: dataStore,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    hidden: () => document.hidden,
  };
  const service = new PriceService({ env, getSettings: () => settings, ready });

  setPortHandler((port) => service.connect(port));
  setMessageHandler((msg) => {
    if (msg?.type === 'clearCache') return service.clearPriceCache().then((n) => ({ ok: true, removed: n }));
    if (msg?.type === 'clearAll') return service.clearAllData().then((n) => ({ ok: true, removed: n }));
    if (msg?.type === 'openOptions' || msg?.type === 'openSetup') { openSettings(); return { ok: true }; }
    if (msg?.type === 'openTrade') {
      const url = `${(GAMES[msg.game] || GAMES.poe2).trade.origin}/trade`;
      try { GM_openInTab(url, { active: true }); } catch { window.open(url, '_blank', 'noopener'); }
      return { ok: true };
    }
    if (msg?.type === 'getStatus') return { ...service.status(), ports: service.ports.size };
    return undefined;
  });

  try { GM_addStyle(contentCss); } catch { const st = document.createElement('style'); st.textContent = contentCss; document.head.appendChild(st); }

  // Предметы лежат в памяти самой страницы, поэтому читающая их часть обязана работать в её контексте.
  const bridge = /(^|\.)mobalytics\.gg$/.test(location.hostname) ? bridgeMobalytics : bridgeSource;
  try { GM_addElement('script', { textContent: bridge }); }
  catch { const sc = document.createElement('script'); sc.textContent = bridge; (document.head || document.documentElement).appendChild(sc); sc.remove(); }

  try { ready.then(() => GM_registerMenuCommand(S[lang(settings)].p_open, openSettings)); } catch { /* меню нет — настройки открываются из панели */ }
}
