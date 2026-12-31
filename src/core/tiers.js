// Таблица тиров модов: какой диапазон у каждого тира каждого мода. Собирается из открытой базы RePoE,
// которую обновляют после патчей игры. Скрипт сам перечитывает её раз в несколько дней, поэтому под новую
// лигу или патч выпускать обновление не нужно. Пока свежей таблицы нет, работает та, что вшита в сборку.
import { normalizeLine, stripMarkup } from './statMatcher.js';

export const TIERS_SRC = { poe2: 'https://repoe-fork.github.io/poe2/' };
const FILES = ['mods.min.json', 'base_items.min.json', 'augments.min.json'];
const FORMAT = 4;
const REFRESH_MS = 3 * 24 * 3600 * 1000;
const RETRY_MS = 6 * 3600 * 1000;
const RANGE = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)/g;
const SCALES = [60, 100];
const TOKEN = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;

const WEAPON_CLASSES = new Set(['Two Hand Sword', 'One Hand Sword', 'Dagger', 'One Hand Axe', 'Two Hand Axe', 'One Hand Mace', 'Two Hand Mace', 'Spear', 'Claw', 'Warstaff', 'Flail', 'Bow', 'Crossbow', 'Talisman']);
const slug = (name) => String(name || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// что руна или ядро души добавляет к урону в секунду самого оружия
const RUNE_DPS = [
  [/^Adds (\d+(?:\.\d+)?) to (\d+(?:\.\d+)?) (Physical|Fire|Cold|Lightning|Chaos) Damage$/i, (m) => ['a', m[3].toLowerCase(), Number(m[1]), Number(m[2])]],
  [/^(\d+(?:\.\d+)?)% increased Physical Damage$/i, (m) => ['p', Number(m[1])]],
  [/^(\d+(?:\.\d+)?)% increased Attack Speed$/i, (m) => ['s', Number(m[1])]],
];

// Базовый урон и скорость оружия: { имя базы: [мин, макс, время атаки в мс] }. Базы-тёзки с разными числами пропускаем.
export function buildBases(bases) {
  const out = {}; const bad = new Set();
  for (const b of Object.values(bases || {})) {
    const p = b && b.properties;
    if (!p || !b.name || !WEAPON_CLASSES.has(b.item_class) || b.domain !== 'item' || !(p.attack_time > 0)) continue;
    const rec = [p.physical_damage_min || 0, p.physical_damage_max || 0, p.attack_time];
    if (out[b.name] && out[b.name].join() !== rec.join()) bad.add(b.name);
    out[b.name] = rec;
  }
  for (const n of bad) delete out[n];
  return out;
}

// Руны и ядра, меняющие урон оружия: { slug: [[для каких вещей, эффект...], ...] }.
export function buildRunes(augments, bases) {
  const out = {};
  for (const [id, a] of Object.entries(augments || {})) {
    const name = bases?.[id]?.name; if (!name) continue;
    const list = [];
    for (const c of Object.values(a.categories || {})) {
      const target = stripMarkup(Array.isArray(c.target) ? c.target.join(', ') : String(c.target || ''));
      for (const raw of c.stat_text || []) for (const line of stripMarkup(raw).split('\n')) {
        for (const [re, fn] of RUNE_DPS) { const m = re.exec(line.trim()); if (m) list.push([target, ...fn(m)]); }
      }
    }
    if (list.length) out[slug(name)] = list;
  }
  return out;
}

const CLASS_WORDS = {
  claw: 'claw', dagger: 'dagger', onesword: 'sword', twosword: 'sword', oneaxe: 'axe', twoaxe: 'axe', onemace: 'mace', twomace: 'mace',
  spear: 'spear', flail: 'flail', warstaff: 'quarterstaff', talisman: 'talisman', bow: 'bow', crossbow: 'crossbow',
};
// Подходит ли руна, написанная "для луков, арбалетов и копий", оружию этой категории трейда.
function runeFits(target, sub) {
  const t = target.toLowerCase();
  if (/martial weapon|^weapon$|all equipment/.test(t)) return true;
  const w = CLASS_WORDS[sub]; if (!w) return false;
  const hand = /^one/.test(sub) ? 'one' : /^two/.test(sub) ? 'two' : null;
  const stem = w === 'quarterstaff' ? 'quarterstaff|quarterstaves' : `${w}s?`;
  if (hand && new RegExp(`\\b${hand} hand (${stem})\\b`).test(t)) return true;
  return new RegExp(`\\b(${stem})\\b`).test(t.replace(/\b(one|two) hand \w+/g, ''));
}

// Урон в секунду оружия, собранный из базы, качества, модов и рун: источник (Mobalytics) его не показывает.
// mods: разобранные моды вещи, runes: названия вставленных рун. Возвращает свойства и моды, которые в них вошли.
const W_ADD = /^adds # to # (physical|fire|cold|lightning|chaos) damage$/i;
const W_INC = /^#% increased physical damage$/i;
const W_SPD = /^#% increased attack speed$/i;
export function calcWeapon(table, baseName, category, mods, quality, runes) {
  const base = table?.b?.[baseName];
  if (!base) return null;
  const sub = String(category || '').split('.')[1];
  const flat = { physical: [0, 0], fire: [0, 0], cold: [0, 0], lightning: [0, 0], chaos: [0, 0] };
  let inc = 0; let spd = 0; const used = [];
  for (const m of mods) {
    if (m.source === 'implicit' || !m.ids.length) continue;
    const en = String(m.enText || '').replace(/\s*\(Local\)\s*$/i, '');
    const a = W_ADD.exec(en);
    if (a && m.values.length === 2) { flat[a[1].toLowerCase()][0] += m.values[0]; flat[a[1].toLowerCase()][1] += m.values[1]; used.push(m); }
    else if (W_INC.test(en) && m.value !== null) { inc += m.negated ? -m.value : m.value; used.push(m); }
    else if (W_SPD.test(en) && m.value !== null) { spd += m.negated ? -m.value : m.value; used.push(m); }
  }
  for (const r of runes || []) for (const e of table.r?.[slug(r)] || []) {
    if (!runeFits(e[0], sub)) continue;
    if (e[1] === 'a') { flat[e[2]][0] += e[3]; flat[e[2]][1] += e[4]; } else if (e[1] === 'p') inc += e[2]; else if (e[1] === 's') spd += e[2];
  }
  const mul = (1 + inc / 100) * (1 + (quality || 0) / 100); // качество в PoE 2 умножает урон отдельно от модов
  const avg = (a) => (a[0] + a[1]) / 2;
  const phys = (base[0] + base[1] + flat.physical[0] + flat.physical[1]) / 2 * mul;
  const ele = avg(flat.fire) + avg(flat.cold) + avg(flat.lightning);
  const chaos = avg(flat.chaos);
  const aps = Math.round(1000 / base[2] * (1 + spd / 100) * 100) / 100;
  if (!(aps > 0) || !(phys + ele + chaos > 0)) return null;
  return { props: { phys, ele, chaos, aps, pdps: phys * aps, edps: ele * aps, dps: (phys + ele + chaos) * aps, computed: true }, used };
}

// mods — содержимое mods.min.json. Результат: { v, k: [ключи строк], m: { имяМода: [тир с верха, всего тиров, статы, строки] } }
export function buildTiers(mods, bases = null, augments = null) {
  const keys = []; const keyIdx = new Map();
  const kid = (k) => { if (!keyIdx.has(k)) { keyIdx.set(k, keys.length); keys.push(k); } return keyIdx.get(k); };
  const tags = []; const tagIdx = new Map();
  const tid = (t) => { if (!tagIdx.has(t)) { tagIdx.set(t, tags.length); tags.push(t); } return tagIdx.get(t); };
  const series = new Map(); // серия тиров: один и тот же мод разной силы
  const out = {};
  for (const [id, m] of Object.entries(mods || {})) {
    if (!m || !['prefix', 'suffix'].includes(m.generation_type) || !['item', 'desecrated', 'misc', 'flask'].includes(m.domain)) continue;
    if (!m.text || !m.stats?.length) continue;
    const stats = m.stats.map((s) => [s.id, s.min, s.max]);
    let ptr = 0; const lines = [];
    for (const raw of String(m.text).split('\n')) {
      const text = stripMarkup(raw);
      const idxs = [];
      // числа шаблона сопоставляем со статами мода по порядку: диапазон (a-b) это стат с min=a и max=b
      for (const t of text.matchAll(TOKEN)) {
        const a = Math.abs(t[1] !== undefined ? Number(t[1]) : Number(t[0])); const b = t[2] !== undefined ? Math.abs(Number(t[2])) : a;
        const same = (x, y) => Math.abs(x - y) < 1e-9;
        let hit = -1; let div = 1;
        for (let j = ptr; j < stats.length && hit < 0; j++) {
          const mn = Math.abs(stats[j][1]); const mx = Math.abs(stats[j][2]);
          if ((same(mn, a) && same(mx, b)) || (same(mn, b) && same(mx, a))) hit = j;
        }
        // игра хранит часть чисел в других единицах (в минуту вместо секунды, сотые доли процента), а пишет уже пересчитанные
        for (const k of SCALES) for (let j = ptr; j < stats.length && hit < 0; j++) {
          const mn = Math.abs(stats[j][1]) / k; const mx = Math.abs(stats[j][2]) / k;
          const near = (x, y) => Math.abs(x - y) <= 0.051;
          if (mn > 0 && ((near(mn, a) && near(mx, b)) || (near(mn, b) && near(mx, a)))) { hit = j; div = k; }
        }
        if (hit >= 0) { idxs.push(hit); ptr = hit + 1; if (div !== 1) stats[hit][3] = div; }
      }
      const key = normalizeLine(text.replace(RANGE, '$1')).key;
      if (key) lines.push([kid(key), ...idxs]);
    }
    const sk = `${m.domain}|${m.generation_type}|${id.replace(/\d+_*$/, '')}`;
    if (!series.has(sk)) series.set(sk, []);
    series.get(sk).push({ id, num: Number((id.match(/(\d+)_*$/) || [])[1] || 0), lvl: m.required_level || 0 });
    // на каких вещах мод бывает: теги по порядку, младший бит говорит, разрешён ли мод для этого тега
    const tg = [];
    for (const w of m.spawn_weights || []) if (w && w.tag && w.tag !== 'default') tg.push(tid(w.tag) * 2 + (w.weight > 0 ? 1 : 0));
    out[id] = [0, 1, stats, lines, tg];
  }
  for (const list of series.values()) {
    list.sort((a, b) => b.num - a.num || b.lvl - a.lvl); // старший номер = сильнейший тир
    list.forEach((x, i) => { out[x.id][0] = i; out[x.id][1] = list.length; });
  }
  return { v: FORMAT, k: keys, t: tags, m: out, b: buildBases(bases), r: buildRunes(augments, bases) };
}

// ---- Чтение таблицы: класс вещи, тир относительно класса, тир по значению ----

const WEAPON_TAGS = {
  claw: ['claw', 1], dagger: ['dagger', 1], onesword: ['sword', 1], oneaxe: ['axe', 1], onemace: ['mace', 1], spear: ['spear', 1], flail: ['flail', 1],
  twosword: ['sword', 2], twoaxe: ['axe', 2], twomace: ['mace', 2], warstaff: ['warstaff', 2], talisman: ['talisman', 2],
  bow: ['bow', 2, 'ranged'], crossbow: ['crossbow', 2, 'ranged'], wand: ['wand', 1], sceptre: ['sceptre', 1], staff: ['staff', 2], trap: ['trap', 1],
};
const ARMOUR_TAGS = { helmet: 'helmet', chest: 'body_armour', gloves: 'gloves', boots: 'boots', quiver: 'quiver', focus: 'focus', shield: 'shield', towershield: 'shield', targe: 'shield', crestshield: 'shield', buckler: 'shield' };
const ATTR_SETS = [['str'], ['dex'], ['int'], ['str', 'dex'], ['str', 'int'], ['dex', 'int'], ['str', 'dex', 'int']];

// Теги базы вещи по категории трейда. props нужны, чтобы понять, силовая это броня, ловкая или колдовская.
export function tagsFor(category, props) {
  if (!category) return null;
  const [kind, sub] = String(category).split('.');
  const T = new Set();
  if (kind === 'accessory') { if (!sub) return null; T.add(sub); return T; }
  if (kind === 'jewel') { for (const a of ['str', 'dex', 'int']) { T.add(`${a}jewel`); T.add(`${a}_radius_jewel`); } T.add('radius_jewel'); return T; }
  if (kind === 'weapon') {
    const w = WEAPON_TAGS[sub]; if (!w) return null;
    T.add(w[0]); T.add('weapon'); T.add(w[1] === 1 ? 'one_hand_weapon' : 'two_hand_weapon'); if (w[2]) T.add(w[2]);
    return T;
  }
  if (kind === 'armour') {
    const a = ARMOUR_TAGS[sub]; if (!a) return null;
    T.add(a); if (a !== 'quiver') T.add('armour');
    const own = [props?.armour && 'str', props?.evasion && 'dex', props?.es && 'int'].filter(Boolean);
    const sets = own.length ? [own] : ATTR_SETS; // защита неизвестна: годится любой вид брони
    for (const set of sets) { T.add(`${set.join('_')}_armour`); if (a === 'shield') T.add(`${set.join('_')}_shield`); }
    return T;
  }
  return null;
}

// 2: мод точно бывает на такой вещи, 1: скорее бывает (в данных нет весов), 0: не бывает.
function applies(rec, T, names) {
  const tg = rec[4];
  if (!T || !tg || !tg.length) return 1;
  if (!tg.some((x) => x & 1)) return tg.some((x) => T.has(names[x >> 1])) ? 1 : 0;
  for (const x of tg) if (T.has(names[x >> 1])) return (x & 1) ? 2 : 0; // решает первый подошедший тег
  return 0;
}

const seriesOf = (id) => id.replace(/\d+_*$/, '');
const indexes = new WeakMap();
function indexOf(tiers) {
  let ix = indexes.get(tiers);
  if (ix) return ix;
  ix = { keyIdx: new Map(tiers.k.map((k, i) => [k, i])), byKey: new Map(), series: new Map() };
  for (const [id, rec] of Object.entries(tiers.m)) {
    for (const line of rec[3]) {
      if (!ix.byKey.has(line[0])) ix.byKey.set(line[0], []);
      ix.byKey.get(line[0]).push({ id, rec, line });
    }
    const sk = seriesOf(id);
    if (!ix.series.has(sk)) ix.series.set(sk, []);
    ix.series.get(sk).push({ id, rec });
  }
  indexes.set(tiers, ix);
  return ix;
}

// Тир относительно класса вещи: у кольца верхний тир жизни ниже, чем у нагрудника, и это всё равно T1.
export function classRank(tiers, id, T) {
  const rec = tiers.m[id];
  if (!rec) return null;
  const names = tiers.t || [];
  if (!T || !rec[4] || !applies(rec, T, names)) return { rank: rec[0], count: rec[1] };
  const mates = indexOf(tiers).series.get(seriesOf(id)).filter((x) => x.rec[1] === rec[1] && applies(x.rec, T, names));
  return { rank: mates.filter((x) => x.rec[0] < rec[0]).length, count: mates.length };
}

// Тир по значению: источник не говорит, какой мод дал строку, зато видно число.
// Ищем моды с такой же строкой, которые бывают на вещи этого класса и в диапазон которых число попадает.
// prefer: имена модов, на которые указывает сам источник (Mobalytics угадывает их при импорте).
export function inferTier(tiers, key, values, T, prefer) {
  if (!tiers || !values || !values.length) return null;
  const ix = indexOf(tiers);
  const cands = ix.byKey.get(ix.keyIdx.get(key));
  if (!cands) return null;
  const names = tiers.t || [];
  const act = values.reduce((s, v) => s + v, 0);
  if (!(act > 0)) return null;
  const pool = [];
  for (const c of cands) {
    const idxs = c.line.slice(1);
    if (idxs.length !== values.length) continue;
    const lo = []; const hi = []; let ok = true;
    for (const si of idxs) {
      const st = c.rec[2][si]; const div = st[3] || 1;
      if (!(st[1] > 0) || !(st[2] > 0)) { ok = false; break; }
      lo.push(Math.min(st[1], st[2]) / div); hi.push(Math.max(st[1], st[2]) / div);
    }
    if (!ok) continue;
    const ap = applies(c.rec, T, names); // догадка источника ничего не значит, если мод на такой вещи не бывает
    if (ap) pool.push({ id: c.id, rec: c.rec, lo, hi, ap: ap + (prefer?.has(c.id) ? 10 : 0), pure: c.rec[3].length === 1, slack: idxs.some((si) => c.rec[2][si][3]) ? 0.006 : 1e-9 });
  }
  const inside = (lo, hi, slack = 1e-9) => values.every((v, i) => v >= lo[i] - slack && v <= hi[i] + slack);
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  let best = null;
  for (const c of pool) {
    if (!inside(c.lo, c.hi, c.slack)) continue;
    const score = c.ap * 10 + (c.pure ? 1 : 0); const fl = sum(c.lo);
    if (!best || score > best.score || (score === best.score && fl < best.fl)) best = { score, fl, c };
  }
  if (best) { const r = classRank(tiers, best.c.id, T); return { fl: best.fl, act, rank: r.rank, count: r.count, id: best.c.id }; }
  // Игра складывает одинаковые строки двух модов в одну (чистый мод и составной). Берём самую осторожную пару.
  let pair = null;
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    const a = pool[i]; const b = pool[j];
    if (seriesOf(a.id) === seriesOf(b.id) || (a.pure && b.pure)) continue;
    if (!inside(a.lo.map((v, k) => v + b.lo[k]), a.hi.map((v, k) => v + b.hi[k]))) continue;
    const fl = sum(a.lo) + sum(b.lo);
    if (!pair || fl < pair.fl) pair = { fl };
  }
  return pair ? { fl: pair.fl, act } : null;
}

export class TierStore {
  // bundled — таблица из сборки; env: { fetch, storage, now }
  constructor(game, env, bundled) {
    this.game = game; this.env = env; this.data = bundled?.v === FORMAT ? bundled : null;
    this.url = TIERS_SRC[game.id] || null;
    this.started = false; this.source = this.data ? 'bundled' : 'none';
  }

  // Отдаёт лучшую таблицу из тех, что есть прямо сейчас; обновление идёт в фоне и никого не задерживает.
  get() { if (!this.started) { this.started = true; this.refresh().catch(() => {}); } return this.data; }

  async refresh() {
    if (!this.url) return;
    const key = `td:tiers:${this.game.id}`;
    const now = this.env.now();
    const st = await this.env.storage.get(key).catch(() => null);
    const valid = st?.data?.v === FORMAT && !!st.data.m; // таблица старого формата не годится: перечитываем
    if (valid) { this.data = st.data; this.source = 'cached'; }
    const age = now - (st?.ts || 0); const tried = now - (st?.tried || 0);
    if (valid && age < REFRESH_MS) return;
    if (st?.tried && tried < RETRY_MS) return; // недавно не получилось: не долбим
    try {
      const [mods, bases, augments] = await Promise.all(FILES.map(async (f) => {
        const res = await this.env.fetch(this.url + f);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      }));
      const data = buildTiers(mods, bases, augments);
      if (Object.keys(data.m).length < 500) throw new Error('table looks broken');
      this.data = data; this.source = 'fresh';
      await this.env.storage.set(key, { ts: now, data });
    } catch {
      await this.env.storage.set(key, { ...(st || {}), tried: now }).catch(() => {});
    }
  }
}
