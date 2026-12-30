import { loadSettings } from '../core/settings.js';
import { S, lang } from './strings.js';
document.getElementById('open').addEventListener('click', () => chrome.runtime.openOptionsPage());
document.getElementById('upd').addEventListener('click', () => chrome.runtime.openOptionsPage());
async function tick() {
  try {
    const s = await loadSettings(); const L = S[lang(s)];
    const st = await chrome.runtime.sendMessage({ type: 'getStatus' });
    const auth = Object.values(st?.tradeAuth || {})[0] || (s.useSession ? 'unknown' : 'off');
    document.getElementById('status').textContent = (st?.queued ? `${L.p_status_q} ${st.queued}${st.paused ? ` (${L.p_paused})` : ''}` : L.p_status_idle) + ` · ${L.p_auth}: ${L['p_auth_' + auth]}`;
    const u = document.getElementById('upd'); const need = ['need-folder', 'need-permission', 'available'].includes(st?.upd?.state);
    u.hidden = !need; if (need) u.textContent = `${L.upd_note} ${st.upd.latest}`;
    document.getElementById('ver').textContent = `v${chrome.runtime.getManifest().version}`;
  } catch { /* фон ещё не проснулся */ }
}
tick(); setInterval(tick, 2000);
