// Сверка лота с вещью. Поиск на трейде отвечает "вот самые дешёвые лоты, прошедшие фильтры", но ослабленный
// запрос пропускает и вещи заметно хуже. Поэтому каждый лот оценивается по тем же весам модов, что и сама вещь:
// сколько от каждого мода вещи на нём есть. Цена берётся по лотам, которые не хуже вещи, а не по самому дешёвому.
import { stripMarkup } from './statMatcher.js';

const CAP = 1.15;        // избыток одного мода покрывает нехватку другого, но не больше чем на столько
const MUST_CAP = 10;     // обязательный мод и так гарантирован запросом: в сравнении он весит как сильный мод
// Цену вещи делают два-три главных мода, а не их сумма: вещь без главного мода стоит в разы меньше, а без
// проходного почти столько же. Поэтому в сравнении вес мода берётся в квадрате.
export const power = (w) => { const x = Math.min(w, MUST_CAP); return x * x; };
const MARGIN = 0.03;     // допуск на округления
const BAIT = 0.2;        // лот дешевле пятой части медианы сравнимых считается приманкой или ошибкой
const EXPLICIT_LIKE = new Set(['explicit', 'fractured', 'desecrated', 'crafted']);
const NUM = /-?\d+(?:\.\d+)?/g;
const FIELDS = ['explicitMods', 'fracturedMods', 'desecratedMods', 'craftedMods', 'implicitMods', 'runeMods', 'enchantMods'];
const EXTRA_MAX = 0.2;   // лот, у которого лишних модов набралось больше этой доли силы вещи, сам лучше вещи
const MIN_EXTRA_W = 1.5; // проходные моды лота лишними не считаем

// "stat.explicit.stat_123" и "fractured.stat_123" это один и тот же стат на вещи: сводим к общему ключу
export function statKey(id) {
  const m = /^(?:stat\.)?([a-z]+)\.(.+)$/.exec(String(id || ''));
  if (!m) return String(id || '');
  return `${EXPLICIT_LIKE.has(m[1]) ? 'e' : m[1]}:${m[2]}`;
}

function lineValue(text) {
  const nums = (stripMarkup(String(text || '')).match(NUM) || []).map(Number);
  if (!nums.length) return null;
  return nums.length === 2 ? (Math.abs(nums[0]) + Math.abs(nums[1])) / 2 : Math.abs(nums[0]);
}

// Статы лота: { byKey: ключ стата -> значение, ele, chaos } или null, если трейд отдал строки без номеров статов.
export function lotStats(lotItem, enText, resParts) {
  const byKey = new Map(); let ele = 0; let chaos = 0; const lines = [];
  for (const field of FIELDS) {
    for (const line of lotItem?.[field] || []) {
      if (!line || typeof line !== 'object' || !line.hash) continue;
      const id = String(line.hash).replace(/^stat\./, '');
      const v = lineValue(line.description);
      const k = statKey(id);
      const en = enText?.(id) || '';
      byKey.set(k, (byKey.get(k) || 0) + (v === null ? 1 : v));
      const r = v !== null && resParts ? resParts(en, v) : { ele: 0, chaos: 0 };
      ele += r.ele; chaos += r.chaos;
      lines.push({ key: k, domain: id.split('.')[0], en, res: r.ele > 0 ? 'ele' : r.chaos > 0 ? 'chaos' : null });
    }
  }
  return lines.length ? { byKey, ele, chaos, lines } : null;
}

// Насколько лот покрывает вещь: 1 значит "не хуже по каждому моду", 0.5 значит "половина силы".
// filters — моды вещи с весами, prop — итоговое свойство вещи ({ weight, target: { dps | ar | ev | es... } }).
export function lotScore(lot, filters, prop, stats) { return lotCompare(lot, filters, prop, stats).score; }

// То же и обратная сторона: extra — сколько на лоте сильных модов, которых у вещи нет, в долях силы вещи.
// Лот с большим extra сам лучше вещи: его цена ничего не говорит о том, сколько стоит вещь.
// weightOf(en) — вес произвольного мода для билда; без него лишнее не считается.
export function lotCompare(lot, filters, prop, stats, weightOf = null) {
  let sum = 0; let total = 0; const own = new Set(); const pseudo = new Set();
  for (const f of filters) {
    const w = power(f.weight);
    let v = 0; let present = false;
    if (f.pseudo === 'ele') { v = stats.ele; present = v > 0; pseudo.add('ele'); }
    else if (f.pseudo === 'chaos') { v = stats.chaos; present = v > 0; pseudo.add('chaos'); }
    else for (const k of new Set(f.ids.map(statKey))) { own.add(k); if (stats.byKey.has(k)) { v += stats.byKey.get(k); present = true; } }
    let r = 0;
    if (present) r = f.negated || !(f.value > 0) ? 1 : Math.min(v / f.value, CAP);
    sum += w * r; total += w;
  }
  let extra = 0;
  if (prop?.target) {
    const ext = lot?.item?.extended || {};
    const keys = Object.keys(prop.target).filter((k) => prop.target[k] > 0);
    if (keys.length) {
      const raw = keys.reduce((s, k) => s + (Number(ext[k]) || 0) / prop.target[k], 0) / keys.length;
      sum += power(prop.weight) * Math.min(raw, CAP); total += power(prop.weight);
      if (raw > 1.25) extra += power(prop.weight) * (raw - 1);
    }
  }
  if (weightOf) {
    for (const l of stats.lines || []) {
      if (l.domain === 'rune' || l.domain === 'enchant' || own.has(l.key)) continue; // руны меняются, их в расчёт не берём
      if (l.res && pseudo.has(l.res)) continue;
      const w = (weightOf(l.en) || 0) * (l.domain === 'implicit' ? 0.5 : 1);
      if (w >= MIN_EXTRA_W) extra += power(w);
    }
  }
  return { score: total > 0 ? sum / total : null, extra: total > 0 ? extra / total : 0 };
}

// Планка сравнимости: вещь, у которой каждый мод стоит на нижней границе своего тира, обязана её проходить.
export function scoreTarget(filters, prop, pct) {
  let sum = 0; let total = 0;
  for (const f of filters) {
    const w = power(f.weight);
    const floor = f.fixed || f.negated ? 100 : Math.min(100, Math.max(pct, f.floorPct || 0));
    sum += w * floor / 100; total += w;
  }
  if (prop?.target && Object.keys(prop.target).length) { sum += power(prop.weight) * (prop.floor ?? pct / 100); total += power(prop.weight); }
  return total > 0 ? sum / total - MARGIN : 0;
}

// Цена по списку лотов. rows: [{ value, score, account, corrupted, amount, currency }], отсортированы как пришли.
// Возвращает { value, min, median, rows, comparable, similar, bound, grounded }:
// bound = true, когда сравнимых лотов нет и цена это нижняя граница по самому похожему лоту.
export function estimate(rows, target, itemCorrupted) {
  const priced = rows.filter((r) => r.value !== null && r.value !== undefined).sort((a, b) => a.value - b.value);
  if (!priced.length) return null;
  const mid = priced[Math.floor((priced.length - 1) / 2)].value;
  const out = { min: priced[0].value, median: mid, rows: priced.slice(0, 8) };
  const scored = priced.filter((r) => r.score !== null && r.score !== undefined);
  if (!scored.length) {
    // сверить не с чем: прежнее правило, самый дешёвый лот без явных приманок
    const floor = priced.find((r) => r.value >= mid * BAIT) || priced[0];
    return { ...out, value: floor.value, comparable: null, similar: null, bound: false };
  }
  // осквернённая вещь дешевле такой же чистой: чистую вещь с осквернёнными лотами не сравниваем
  const ok = scored.filter((r) => r.score >= target && (itemCorrupted || !r.corrupted));
  if (ok.length) {
    // один продавец с пачкой лотов не должен сдвигать медиану: от каждого берём самый дешёвый
    const perSeller = []; const seen = new Set();
    for (const r of ok) { const a = r.account || `?${perSeller.length}`; if (!seen.has(a)) { seen.add(a); perSeller.push(r); } }
    const m = perSeller[Math.floor((perSeller.length - 1) / 2)].value;
    const pick = perSeller.length >= 4 ? (perSeller.find((r) => r.value >= m * BAIT) || perSeller[0]) : perSeller[0];
    return { ...out, value: pick.value, comparable: ok.length, similar: Math.max(...ok.map((r) => r.score)), bound: false, rows: ok.slice(0, 8) };
  }
  // Сравнимых нет: вещь лучше всего найденного. Нижнюю границу даёт самый похожий лот, но только из тех,
  // что сами не лучше вещи: лот с кучей чужих сильных модов стоит дорого не из-за сходства с ней.
  const worse = scored.filter((r) => (r.extra || 0) <= EXTRA_MAX);
  if (worse.length) {
    const best = Math.max(...worse.map((r) => r.score));
    const near = worse.filter((r) => r.score >= best - 0.05);
    return { ...out, value: near[0].value, comparable: 0, similar: best, bound: true, grounded: true };
  }
  // все найденные лоты про другое: честной границы нет, остаётся самый дешёвый
  const floor = priced.find((r) => r.value >= mid * BAIT) || priced[0];
  return { ...out, value: floor.value, comparable: 0, similar: floor.score ?? null, bound: true, grounded: false };
}
