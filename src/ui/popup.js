import { loadSettings } from '../core/settings.js';
import { S, lang } from './strings.js';
document.getElementById('open').addEventListener('click', () => chrome.runtime.openOptionsPage());
document.getElementById('upd').addEventListener('click', (e) => chrome.runtime.sendMessage({ type: e.currentTarget.dataset.go || 'openSetup' }));
async function tick() {
  try {
    const s = await loadSettings(); const L = S[lang(s)];
    const st = await chrome.runtime.sendMessage({ type: 'getStatus' });
    const auth = Object.values(st?.tradeAuth || {})[0] || (s.useSession ? 'unknown' : 'off');
    document.getElementById('status').textContent = (st?.queued ? `${L.p_status_q} ${st.queued}${st.paused ? ` (${L.p_paused})` : ''}` : L.p_status_idle) + ` · ${L.p_auth}: ${L['p_auth_' + auth]}`;
    const u = document.getElementById('upd'); const pending = ['need-folder', 'need-permission', 'available'].includes(st?.upd?.state);
    const off = st?.upd && !st.upd.setup;
    u.hidden = !(pending || off); u.dataset.go = off ? 'openSetup' : 'openOptions';
    if (!u.hidden) u.textContent = pending ? `${L.upd_note} ${st.upd.latest}${off ? `: ${L.su_nudge.toLowerCase()}` : ''}` : L.su_nudge;
    document.getElementById('ver').textContent = `v${chrome.runtime.getManifest().version}`;
  } catch { /* фон ещё не проснулся */ }
}
tick(); setInterval(tick, 2000);
