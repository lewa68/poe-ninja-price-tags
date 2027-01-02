// Сверка лотов с вещью: цена берётся по лотам не хуже вещи, а не по самому дешёвому из ослабленного поиска.
import test from 'node:test';
import assert from 'node:assert/strict';
import { statKey, lotStats, lotScore, lotCompare, scoreTarget, estimate } from '../src/core/similarity.js';
import { resParts, tradeProps } from '../src/core/queryBuilder.js';
import { Pricer } from '../src/core/pricer.js';

const EN = { 'explicit.stat_1': '# to maximum Life', 'explicit.stat_2': '#% increased Movement Speed', 'explicit.stat_3': '#% to Fire Resistance', 'explicit.stat_4': '#% to Cold Resistance', 'implicit.stat_3': '#% to Fire Resistance' };
const enText = (id) => EN[id] || '';
const line = (id, description) => ({ hash: `stat.${id}`, description });
const lot = (price, mods, extra = {}) => ({ listing: { price: { amount: price, currency: 'divine' }, account: { name: extra.account || `a${price}` } }, item: { baseType: 'Boots', explicitMods: mods, corrupted: !!extra.corrupted, extended: extra.extended || {} } });
const filters = [
  { ids: ['explicit.stat_2'], value: 30, weight: 9, floorPct: 100 },
  { ids: ['explicit.stat_1'], value: 120, weight: 7, floorPct: 90 },
  { ids: ['pseudo.pseudo_total_elemental_resistance'], value: 60, weight: 5, pseudo: 'ele', floorPct: 85 },
];

test('ключ стата один для обычного, расколотого и осквернённого мода', () => {
  assert.equal(statKey('stat.explicit.stat_1'), statKey('fractured.stat_1'));
  assert.equal(statKey('desecrated.stat_1'), statKey('explicit.stat_1'));
  assert.notEqual(statKey('implicit.stat_1'), statKey('explicit.stat_1'));
});

test('лот разбирается по номерам статов, сопротивления складываются в сумму', () => {
  const st = lotStats(lot(1, [line('explicit.stat_1', '+118 to maximum [Life]'), line('explicit.stat_3', '+29% to [Resistances|Fire Resistance]'), line('explicit.stat_4', '+31% to Cold Resistance')]).item, enText, resParts);
  assert.equal(st.byKey.get('e:stat_1'), 118); assert.equal(st.ele, 60);
  assert.equal(lotStats({ explicitMods: ['+118 to maximum Life'] }, enText, resParts), null); // строки без номеров: сверять нечем
});

test('оценка: дешёвый лот без половины модов не считается, цена идёт по сравнимым', () => {
  const full = [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+125 to maximum Life'), line('explicit.stat_3', '+30% to Fire Resistance'), line('explicit.stat_4', '+30% to Cold Resistance')];
  const junk = [line('explicit.stat_2', '30% increased Movement Speed')];
  const lots = [lot(0.1, junk), lot(0.2, junk), lot(3, full), lot(4, full), lot(9, full)];
  const target = scoreTarget(filters, null, 80);
  const rows = lots.map((l) => ({ value: l.listing.price.amount, account: l.listing.account.name, corrupted: false, score: lotScore(l, filters, null, lotStats(l.item, enText, resParts)) }));
  assert.ok(rows[0].score < 0.6 && rows[0].score < target && rows[2].score >= target);
  const e = estimate(rows, target, false);
  assert.equal(e.value, 3); assert.equal(e.comparable, 3); assert.equal(e.bound, false);
  // сравнимых нет: нижняя граница по самому похожему лоту, а не по самому дешёвому
  const half = [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+125 to maximum Life')];
  const rows2 = [lot(0.1, junk), lot(1.5, half), lot(2, half)].map((l) => ({ value: l.listing.price.amount, score: lotScore(l, filters, null, lotStats(l.item, enText, resParts)) }));
  const e2 = estimate(rows2, target, false);
  assert.equal(e2.value, 1.5); assert.equal(e2.bound, true); assert.equal(e2.comparable, 0);
  // осквернённый лот с чистой вещью не сравниваем, пачка лотов одного продавца считается один раз
  const rows3 = [{ value: 1, score: 1, corrupted: true }, { value: 5, score: 1, account: 'x' }, { value: 6, score: 1, account: 'x' }];
  assert.equal(estimate(rows3, target, false).value, 5);
  assert.equal(estimate(rows3, target, true).value, 1);
});

test('избыток одного мода покрывает нехватку другого только частично', () => {
  const over = lot(1, [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+400 to maximum Life')]);
  const s = lotScore(over, filters, null, lotStats(over.item, enText, resParts));
  assert.ok(s < scoreTarget(filters, null, 80), `лот без сопротивлений не сравним: ${s}`);
});

test('свойства вещи приводятся к качеству 20%, как их видит трейд', () => {
  assert.equal(Math.round(tradeProps({ es: 73 }).es), 88);
  assert.equal(tradeProps({ es: 88, quality: 20 }).es, 88);
  assert.equal(tradeProps({ armour: 100, quality: 25 }).armour, 100);
  const w = tradeProps({ pdps: 100, edps: 50, aps: 1.5, quality: 0 });
  assert.equal(Math.round(w.pdps), 120); assert.equal(w.edps, 50); assert.equal(Math.round(w.dps), 170);
});

// Порядок поисков у вошедшего: сначала аналоги по силе, лесенка только если они не помогли.
function authPricer({ alikeLots, stepTotals }) {
  const calls = [];
  const full = [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+125 to maximum Life'), line('explicit.stat_3', '+30% to Fire Resistance'), line('explicit.stat_4', '+30% to Cold Resistance')];
  const junk = [line('explicit.stat_2', '30% increased Movement Speed')];
  const byId = { alike: alikeLots === 'good' ? [lot(5, full), lot(6, full), lot(7, full)] : alikeLots === 'junk' ? [lot(0.1, junk), lot(0.2, junk)] : [] };
  const trade = {
    search: async (_l, q) => { calls.push(q.tag); const lots = q.tag === 'alike' ? byId.alike : Array.from({ length: Math.min(stepTotals[q.tag] || 0, 10) }, (_, k) => lot(8 + k, q.tag === 0 ? full : junk)); byId[q.tag] = lots; return { id: String(q.tag), total: q.tag === 'alike' ? lots.length : (stepTotals[q.tag] || 0), result: lots.map((_, k) => `${q.tag}:${k}`) }; },
    fetchListings: async (ids) => ids.map((id) => { const [tag, k] = id.split(':'); return byId[tag === 'alike' ? 'alike' : Number(tag)][Number(k)]; }),
    pageUrl: async (q) => `link:${q.tag}`,
  };
  const p = new Pricer({ id: 'poe2' }, { now: () => 0 }, trade, { exchange: async () => ({ rates: new Map([['divine', 1]]) }) }, () => ({}));
  const plan = { filters, prop: null, alike: { query: { tag: 'alike' }, used: 3, total: 3 }, steps: stepTotals.map((_, i) => ({ query: { tag: i }, used: 3 - i, total: 3 })) };
  const st = { lo: 0, hi: stepTotals.length - 1, best: null, weak: null, probes: 0, lastQuery: null, lastErr: null, alikeDone: false, alikeRes: null };
  const c = { league: 'L', dataLang: 'en', tradeLang: 'en', settings: { minRollPct: 80 }, tables: { enIndex: { textOf: enText } } };
  const run = async () => { let r = await p.advance({ rarity: 'rare', baseType: 'Boots' }, plan, st, c, { uid: 'u' }, null, null, 'auth'); while (r.more) r = await p.advance({ rarity: 'rare', baseType: 'Boots' }, plan, st, c, { uid: 'u' }, null, null, 'auth'); return r; };
  return { run, calls };
}

test('вошедший: сравнимые аналоги нашлись, хватает одного поиска', async () => {
  const { run, calls } = authPricer({ alikeLots: 'good', stepTotals: [0, 40, 900] });
  const r = await run();
  assert.deepEqual(calls, ['alike']);
  assert.equal(r.value, 5); assert.equal(r.relaxed, false); assert.equal(r.byPower, true); assert.equal(r.comparable, 3);
});

test('вошедший: аналоги есть, но хуже вещи: дальше обычная лесенка, она и находит сравнимые', async () => {
  const exact = authPricer({ alikeLots: 'junk', stepTotals: [4, 40, 900] });
  const r = await exact.run();
  assert.deepEqual(exact.calls, ['alike', 1, 0]);
  assert.equal(r.value, 8); assert.equal(r.relaxed, false);
  // сравнимых нет нигде: остаётся нижняя граница, из двух одинаково похожих берётся осторожная
  const none = authPricer({ alikeLots: 'junk', stepTotals: [0, 40, 900] });
  const r2 = await none.run();
  assert.equal(r2.relaxed, true); assert.equal(r2.value, 0.1); assert.equal(r2.comparable, 0);
});

test('лот с чужими сильными модами границу цены не задаёт', () => {
  const weightOf = (en) => (/Spirit/.test(en) ? 8 : /Rarity/.test(en) ? 7 : 2);
  const EN2 = { ...EN, 'explicit.stat_8': '# to Spirit', 'explicit.stat_9': '#% increased Rarity of Items found' };
  const rich = lot(180, [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+60 to maximum Life'), line('explicit.stat_8', '+50 to Spirit'), line('explicit.stat_9', '20% increased Rarity')]);
  const poor = lot(2, [line('explicit.stat_2', '30% increased Movement Speed'), line('explicit.stat_1', '+60 to maximum Life')]);
  const cmp = (l) => lotCompare(l, filters, null, lotStats(l.item, (id) => EN2[id] || '', resParts), weightOf);
  assert.ok(cmp(rich).extra > 0.2 && cmp(poor).extra === 0);
  const target = scoreTarget(filters, null, 80);
  const rows = [rich, poor].map((l) => ({ value: l.listing.price.amount, ...cmp(l) }));
  const e = estimate(rows, target, false);
  assert.equal(e.value, 2); assert.equal(e.bound, true); assert.equal(e.grounded, true);
  // кроме богатого лота ничего нет: граница ни на чём не стоит, и это помечено
  const only = estimate([rows[0]], target, false);
  assert.equal(only.grounded, false);
});

test('вошедший: рынок не дотягивает даже по сумме: сразу ищем нижнюю границу мягче', async () => {
  const { run, calls } = authPricer({ alikeLots: 'none', stepTotals: [0, 0, 900] });
  const r = await run();
  assert.equal(calls[0], 'alike'); assert.ok(!calls.includes(0), 'точные моды не ищем: их заведомо нет');
  assert.equal(r.relaxed, true);
});
