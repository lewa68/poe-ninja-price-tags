// Окно настроек прямо на странице poe.ninja. Разметка и стили те же, что у страницы настроек расширения.
import optionsHtml from '../ui/options.html';
import uiCss from '../ui/ui.css';
import { DEFAULTS, loadSettings, saveSettings } from '../core/settings.js';
import { S, lang } from '../ui/strings.js';
import { chrome } from './platform.js';

const FIELDS = ['enabled', 'uiLang', 'tradeLang', 'displayCurrency', 'showPanel', 'bgPresets', 'minRollPct', 'status', 'maxSteps', 'refineUniques', 'priceFlasks', 'priceGems', 'showAugments', 'leagueMode', 'leagueManual', 'limitUsage', 'useSession', 'cacheHours'];
const EXTRA = {
  ru: { close: 'Закрыть', lead: 'Ценники на предметах в билдах poe.ninja. Скрипт обновляется сам через менеджер скриптов.', ver: 'версия', enabled: 'Скрипт включён' },
  en: { close: 'Close', lead: 'Price tags on items in poe.ninja builds. The script updates itself through the userscript manager.', ver: 'version', enabled: 'Script enabled' },
};
let host = null;

function build() {
  const doc = new DOMParser().parseFromString(optionsHtml, 'text/html');
  doc.querySelector('#update')?.remove();
  doc.querySelectorAll('script').forEach((s) => s.remove());
  const css = uiCss.replace(/:root\b/g, ':host').replace(/(^|\})\s*body\b/g, '$1 .pnp-body');
  host = document.createElement('div');
  host.id = 'pnp-settings-host';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${css}
    :host { all: initial; }
    .pnp-back { position: fixed; inset: 0; z-index: 2147483646; background: rgba(0, 0, 0, 0.6); display: flex; align-items: flex-start; justify-content: center; overflow: auto; padding: 32px 12px; }
    .pnp-body { position: relative; width: min(760px, 100%); border-radius: 10px; border: 1px solid #2a313b; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6); }
    .pnp-body main { padding: 24px 24px 28px; }
    .pnp-x { position: absolute; top: 14px; right: 14px; }
  </style><div class="pnp-back"><div class="pnp-body"><button type="button" class="pnp-x"></button>${doc.querySelector('main').outerHTML}</div></div>`;
  const $ = (id) => root.getElementById(id);
  let settings = { ...DEFAULTS };

  const fill = () => {
    const l = lang(settings); const L = S[l]; const X = EXTRA[l];
    for (const f of FIELDS) { const e = $(f); if (!e) continue; if (e.type === 'checkbox') e.checked = !!settings[f]; else e.value = String(settings[f]); }
    $('minRollPctVal').textContent = `${settings.minRollPct}%`;
    $('leagueManual').disabled = settings.leagueMode !== 'manual';
    for (const e of root.querySelectorAll('[data-i]')) { const v = X[e.dataset.i] ?? L[e.dataset.i]; if (v !== undefined) e.textContent = v; }
    root.querySelector('.lead').textContent = `${X.lead} (${X.ver} ${chrome.runtime.getManifest().version})`;
    root.querySelector('.pnp-x').textContent = X.close;
  };

  root.addEventListener('change', async (e) => {
    const f = e.target.id; if (!FIELDS.includes(f)) return;
    let val;
    if (e.target.type === 'checkbox') val = e.target.checked;
    else if (typeof DEFAULTS[f] === 'number') val = Number(e.target.value);
    else val = e.target.value.trim();
    settings = await saveSettings({ [f]: val });
    fill();
  });
  root.addEventListener('input', (e) => { if (e.target.id === 'minRollPct') $('minRollPctVal').textContent = `${e.target.value}%`; });
  for (const id of ['clearCache', 'clearAll']) {
    $(id).addEventListener('click', async () => {
      const r = await chrome.runtime.sendMessage({ type: id });
      $('msg').textContent = `${S[lang(settings)].cleared} ${r?.removed ?? 0}`;
      setTimeout(() => { $('msg').textContent = ''; }, 3000);
    });
  }
  root.querySelector('.pnp-x').addEventListener('click', closeSettings);
  root.querySelector('.pnp-back').addEventListener('mousedown', (e) => { if (e.target.classList.contains('pnp-back')) closeSettings(); });
  host.refresh = async () => { settings = await loadSettings(); fill(); };
}

export async function openSettings() {
  if (!host) build();
  await host.refresh();
  if (!host.isConnected) document.documentElement.appendChild(host);
}
export function closeSettings() { host?.remove(); }
