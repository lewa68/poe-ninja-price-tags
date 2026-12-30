// Настройка самообновления: два шага, один раз.
// 1) показать расширению его папку; 2) разрешить запись "при каждом посещении", чтобы разрешение пережило перезапуски.
import { loadSettings } from '../core/settings.js';
import { S, lang, applyStrings } from './strings.js';
import { loadDir, saveDir, dirPermission, isOwnFolder } from '../core/updater.js';

const $ = (id) => document.getElementById(id);
const settings = await loadSettings();
const L = S[lang(settings)];
applyStrings(lang(settings));
document.title = L.su_title;

let dir = null; let perm = 'prompt'; let flags = {}; let err = '';

// В части браузеров на Chromium (прежде всего Brave) доступ к папкам выключен переключателем в flags.
const FLAG_URL = 'chrome://flags/#file-system-access-api';
const canPick = typeof window.showDirectoryPicker === 'function';
function browserName() {
  if (navigator.brave) return 'Brave';
  const skip = /chromium|not.?a.?brand|google chrome/i;
  const b = (navigator.userAgentData?.brands || []).map((x) => x.brand).find((x) => !skip.test(x));
  return b || '';
}

async function refresh() {
  dir = await loadDir();
  perm = dir ? await dirPermission(dir) : 'prompt';
  flags = (await chrome.storage.local.get('updSetup')).updSetup || {};
  render();
}

function render() {
  $('step0').hidden = canPick;
  if (!canPick) {
    const name = browserName();
    $('s0title').textContent = name ? L.su_s0.replace('{b}', name) : L.su_s0_any;
    $('s0text').textContent = L.su_s0_h;
    $('flagUrl').textContent = (navigator.brave ? 'brave' : 'chrome') + FLAG_URL.slice(6);
    $('step1').classList.add('is-off'); $('pick').disabled = true;
  }
  const s1 = !!dir;
  const s2 = s1 && perm === 'granted' && !!flags.asked;
  $('step1').classList.toggle('is-done', s1);
  $('step2').classList.toggle('is-done', s2);
  $('step2').classList.toggle('is-off', !s1);
  $('pick').textContent = s1 ? L.su_repick : L.su_pick;
  $('pick').classList.toggle('primary', !s1);
  $('ok1').textContent = s1 ? `✔ ${L.su_ok1} ${dir.name}` : '';
  $('allow').disabled = !s1;
  $('allow').hidden = s2;
  $('ok2').textContent = s2 ? `✔ ${L.su_ok2}` : '';
  $('done').hidden = !s2;
  $('done').textContent = s2 ? `${L.su_done} ${L.upd_installed} ${chrome.runtime.getManifest().version}.` : '';
  $('err').textContent = err;
}

$('pick').addEventListener('click', async () => {
  err = '';
  try {
    if (!canPick) return;
    const picked = await window.showDirectoryPicker({ id: 'pnp-ext', mode: 'readwrite' });
    const loaded = await (await fetch(chrome.runtime.getURL('manifest.json'), { cache: 'no-store' })).text();
    if (!(await isOwnFolder(picked, loaded))) { err = L.upd_pick_bad; render(); return; }
    await saveDir(picked);
    await chrome.storage.local.set({ updSetup: { linked: true, asked: false } });
    // Вкладка на секунду уйдёт на пустую страницу и вернётся: так расширение "отпускает" папку,
    // и только после этого браузер на втором шаге предложит постоянное разрешение.
    await chrome.runtime.sendMessage({ type: 'setupBounce' });
  } catch (e) {
    if (e?.name !== 'AbortError') err = String(e?.message || e);
    render();
  }
});

$('allow').addEventListener('click', async () => {
  err = '';
  try {
    // разовое разрешение ещё действует: браузер ничего не спросит, и постоянным оно не станет
    if (await dirPermission(dir) === 'granted') { await chrome.runtime.sendMessage({ type: 'setupBounce' }); return; }
    const p = await dir.requestPermission({ mode: 'readwrite' });
    if (p !== 'granted') { err = L.upd_denied; await refresh(); return; }
    await chrome.storage.local.set({ updSetup: { linked: true, asked: true } });
    await refresh();
    await checkNow();
  } catch (e) { err = String(e?.message || e); render(); }
});

// Сразу проверяем выпуски: если новая версия уже вышла, она ставится прямо сейчас (вкладка после этого откроется заново).
async function checkNow() {
  $('upd').textContent = L.su_checking;
  let r = null;
  for (let i = 0; i < 2 && !r; i++) { try { r = await chrome.runtime.sendMessage({ type: 'updCheck' }); } catch { await new Promise((res) => setTimeout(res, 500)); } }
  const u = r?.upd;
  if (!u) $('upd').textContent = '';
  else if (u.state === 'uptodate') $('upd').textContent = L.upd_st_uptodate;
  else if (u.state === 'error') $('upd').textContent = L[`upd_e_${u.error}`] || L.upd_e_error;
  else $('upd').textContent = L[`upd_st_${u.state}`] || '';
}

$('flag').addEventListener('click', () => chrome.tabs.create({ url: FLAG_URL }));
$('where').addEventListener('click', () => chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` }));
await refresh();
