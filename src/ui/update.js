// Раздел "Обновления" в настройках: привязка папки расширения и ручной запуск.
import { loadSettings } from '../core/settings.js';
import { S, lang } from './strings.js';
import { loadDir, forgetDir, dirPermission } from '../core/updater.js';

const $ = (id) => document.getElementById(id);
let settings = await loadSettings();
let L = S[lang(settings)];
let upd = {}; let dir = null; let perm = 'prompt'; let note = '';

function ago(ts) {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  const ru = L === S.ru;
  if (m < 1) return ru ? 'только что' : 'just now';
  if (m < 60) return ru ? `${m} мин назад` : `${m} min ago`;
  return ru ? `${Math.round(m / 60)} ч назад` : `${Math.round(m / 60)} h ago`;
}

function action() {
  if (!dir) return 'pick';
  if (perm !== 'granted') return 'allow';
  return ['need-folder', 'need-permission', 'available', 'error'].includes(upd.state) && upd.latest && upd.latest !== upd.current ? 'install' : null;
}

function render() {
  L = S[lang(settings)];
  const ver = chrome.runtime.getManifest().version;
  $('updLine').textContent = `${L.upd_installed} ${ver} · ${L.upd_latest}: ${upd.latest || '?'} (${upd.checkedAt ? `${L.upd_checked} ${ago(upd.checkedAt)}` : L.upd_never}) · ${L.upd_folder}: ${dir ? dir.name : L.upd_nofolder}`;
  let st = '';
  if (upd.state === 'error') st = `${L[`upd_e_${upd.error}`] || L.upd_e_error}${upd.message && !L[`upd_e_${upd.error}`] ? ` ${upd.message}` : ''}`;
  else if (upd.state === 'need-folder' && upd.message === 'wrong-folder') st = L.upd_st_wrong;
  else if (upd.state) st = L[`upd_st_${upd.state}`] || '';
  const perma = dir && perm !== 'granted' && !['need-permission', 'error'].includes(upd.state) ? L.upd_perma : '';
  $('updState').textContent = [st, perma, note].filter(Boolean).join(' ');
  $('updState').classList.toggle('pnp-warn', ['error', 'need-folder', 'need-permission'].includes(upd.state) || !!perma);
  const a = action();
  $('updAct').hidden = !a;
  if (a) $('updAct').textContent = L[`upd_act_${a}`];
  $('updForget').hidden = !dir;
}

async function refresh() {
  dir = await loadDir();
  perm = dir ? await dirPermission(dir) : 'prompt';
  try { upd = (await chrome.runtime.sendMessage({ type: 'updState' }))?.upd || {}; } catch { /* фон спит */ }
  render();
}

async function check() {
  note = '';
  $('updCheck').disabled = true;
  try { upd = (await chrome.runtime.sendMessage({ type: 'updCheck' }))?.upd || upd; } catch { /* перезапуск после установки */ }
  $('updCheck').disabled = false;
  await refresh();
if (location.hash === '#update' || ['need-folder', 'need-permission'].includes(upd.state)) document.getElementById('update').scrollIntoView();
}

$('updAct').addEventListener('click', async () => {
  if (action() === 'install') { await check(); return; }
  chrome.runtime.sendMessage({ type: 'openSetup' });
});
$('updCheck').addEventListener('click', check);
$('updForget').addEventListener('click', async () => { await forgetDir(); await chrome.storage.local.remove('updSetup'); note = ''; await refresh(); });
document.addEventListener('pnp-settings', (e) => { settings = e.detail; render(); });
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.upd) { upd = c.upd.newValue || {}; render(); } if (area === 'local' && c.updSetup) refresh(); });
await refresh();
if (location.hash === '#update' || ['need-folder', 'need-permission'].includes(upd.state)) document.getElementById('update').scrollIntoView();
