// Таблица тиров модов: какой диапазон у каждого тира каждого мода. Собирается из открытой базы RePoE,
// которую обновляют после патчей игры. Скрипт сам перечитывает её раз в несколько дней, поэтому под новую
// лигу или патч выпускать обновление не нужно. Пока свежей таблицы нет, работает та, что вшита в сборку.
import { normalizeLine, stripMarkup } from './statMatcher.js';

export const TIERS_SRC = { poe2: 'https://repoe-fork.github.io/poe2/mods.min.json' };
const FORMAT = 1;
const REFRESH_MS = 3 * 24 * 3600 * 1000;
const RETRY_MS = 6 * 3600 * 1000;
const RANGE = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)/g;
const TOKEN = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;

// mods — содержимое mods.min.json. Результат: { v, k: [ключи строк], m: { имяМода: [тир с верха, всего тиров, статы, строки] } }
export function buildTiers(mods) {
  const keys = []; const keyIdx = new Map();
  const kid = (k) => { if (!keyIdx.has(k)) { keyIdx.set(k, keys.length); keys.push(k); } return keyIdx.get(k); };
  const series = new Map(); // серия тиров: один и тот же мод разной силы
  const out = {};
  for (const [id, m] of Object.entries(mods || {})) {
    if (!m || !['prefix', 'suffix'].includes(m.generation_type) || !['item', 'desecrated', 'misc'].includes(m.domain)) continue;
    if (!m.text || !m.stats?.length) continue;
    const stats = m.stats.map((s) => [s.id, s.min, s.max]);
    let ptr = 0; const lines = [];
    for (const raw of String(m.text).split('\n')) {
      const text = stripMarkup(raw);
      const idxs = [];
      // числа шаблона сопоставляем со статами мода по порядку: диапазон (a-b) это стат с min=a и max=b
      for (const t of text.matchAll(TOKEN)) {
        const a = t[1] !== undefined ? Number(t[1]) : Number(t[0]); const b = t[2] !== undefined ? Number(t[2]) : a;
        for (let j = ptr; j < stats.length; j++) {
          const mn = Math.abs(stats[j][1]); const mx = Math.abs(stats[j][2]);
          if ((mn === Math.abs(a) && mx === Math.abs(b)) || (mn === Math.abs(b) && mx === Math.abs(a))) { idxs.push(j); ptr = j + 1; break; }
        }
      }
      const key = normalizeLine(text.replace(RANGE, '$1')).key;
      if (key) lines.push([kid(key), ...idxs]);
    }
    const sk = `${m.domain}|${m.generation_type}|${id.replace(/\d+_*$/, '')}`;
    if (!series.has(sk)) series.set(sk, []);
    series.get(sk).push({ id, num: Number((id.match(/(\d+)_*$/) || [])[1] || 0), lvl: m.required_level || 0 });
    out[id] = [0, 1, stats, lines];
  }
  for (const list of series.values()) {
    list.sort((a, b) => b.num - a.num || b.lvl - a.lvl); // старший номер = сильнейший тир
    list.forEach((x, i) => { out[x.id][0] = i; out[x.id][1] = list.length; });
  }
  return { v: FORMAT, k: keys, m: out };
}

export class TierStore {
  // bundled — таблица из сборки; env: { fetch, storage, now }
  constructor(game, env, bundled) {
    this.game = game; this.env = env; this.data = bundled || null;
    this.url = TIERS_SRC[game.id] || null;
    this.started = false; this.source = bundled ? 'bundled' : 'none';
  }

  // Отдаёт лучшую таблицу из тех, что есть прямо сейчас; обновление идёт в фоне и никого не задерживает.
  get() { if (!this.started) { this.started = true; this.refresh().catch(() => {}); } return this.data; }

  async refresh() {
    if (!this.url) return;
    const key = `td:tiers:${this.game.id}`;
    const now = this.env.now();
    const st = await this.env.storage.get(key).catch(() => null);
    if (st?.data?.v === FORMAT && st.data.m) { this.data = st.data; this.source = 'cached'; }
    const age = now - (st?.ts || 0); const tried = now - (st?.tried || 0);
    if (st?.data && age < REFRESH_MS) return;
    if (st?.tried && tried < RETRY_MS) return; // недавно не получилось: не долбим
    try {
      const res = await this.env.fetch(this.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = buildTiers(await res.json());
      if (Object.keys(data.m).length < 500) throw new Error('table looks broken');
      this.data = data; this.source = 'fresh';
      await this.env.storage.set(key, { ts: now, data });
    } catch {
      await this.env.storage.set(key, { ...(st || {}), tried: now }).catch(() => {});
    }
  }
}
