import { DEFAULTS, loadSettings, saveSettings } from '../core/settings.js';
import { S, lang, applyStrings } from './strings.js';

const FIELDS = ['enabled', 'uiLang', 'tradeLang', 'displayCurrency', 'showPanel', 'bgPresets', 'minRollPct', 'status', 'maxSteps', 'refineUniques', 'priceFlasks', 'priceGems', 'showAugments', 'leagueMode', 'leagueManual', 'limitUsage', 'useSession', 'cacheHours', 'autoUpdate'];
const $ = (id) => document.getElementById(id);
let settings = { ...DEFAULTS };

function fill() {
  for (const f of FIELDS) {
    const e = $(f); if (!e) continue;
    if (e.type === 'checkbox') e.checked = !!settings[f]; else e.value = String(settings[f]);
  }
  const v = $('minRollPctVal'); if (v) v.textContent = `${settings.minRollPct}%`;
  const lm = $('leagueManual'); if (lm) lm.disabled = settings.leagueMode !== 'manual';
  applyStrings(lang(settings));
  document.dispatchEvent(new CustomEvent('pnp-settings', { detail: settings }));
}

async function onChange(e) {
  const f = e.target.id; if (!FIELDS.includes(f)) return;
  let val;
  if (e.target.type === 'checkbox') val = e.target.checked;
  else if (typeof DEFAULTS[f] === 'number') val = Number(e.target.value);
  else val = e.target.value.trim();
  settings = await saveSettings({ [f]: val });
  fill();
}

document.addEventListener('change', onChange);
document.addEventListener('input', (e) => { if (e.target.id === 'minRollPct') $('minRollPctVal').textContent = `${e.target.value}%`; });
for (const id of ['clearCache', 'clearAll']) {
  $(id)?.addEventListener('click', async () => {
    const r = await chrome.runtime.sendMessage({ type: id });
    $('msg').textContent = `${S[lang(settings)].cleared} ${r?.removed ?? 0}`;
    setTimeout(() => { $('msg').textContent = ''; }, 3000);
  });
}
settings = await loadSettings();
fill();
