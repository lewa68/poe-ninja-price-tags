// Единый план поиска редких вещей: руна наследия обязательна, уровни умений точные, урон по преобладающему типу.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StatIndex } from '../src/core/statMatcher.js';
import { parseItem, buildProfile } from '../src/core/itemModel.js';
import { planRare, planAlike, queryCost, BUDGET } from '../src/core/queryBuilder.js';
import { GAMES } from '../src/core/games.js';
import { DEFAULTS } from '../src/core/settings.js';
const STATS = '/tmp/pathofexile2.com_api_trade_data_stats.json';
const FILTERS = '/tmp/pathofexile2.com_api_trade_data_filters.json';
const have = [STATS, FILTERS].every((f) => fs.existsSync(f));
const bow = { inventoryId: 'Weapon', name: 'Hate Mark', typeLine: 'Obliterator Bow', baseType: 'Obliterator Bow', frameType: 2, rarity: 'Rare', ilvl: 81, identified: true, corrupted: false,
  properties: [{ name: '[Bow]', values: [], displayMode: 0, type: 109 }, { name: '[Quality]', values: [['+21%', 1]], type: 6 }, { name: '[Physical] Damage', values: [['103-192', 1]], type: 9 }, { name: '[ElementalDamage|Elemental] Damage', values: [['58-89', 5], ['7-210', 6]], type: 10 }, { name: '[Critical|Critical Hit] Chance', values: [['5.00%', 0]], type: 12 }, { name: 'Attacks per Second', values: [['1.15', 0]], type: 13 }],
  runeMods: ['Bow [Attack|Attacks] fire an additional Arrow', 'Bow [Attack|Attacks] have +50% [Surpassing] chance to fire an additional [Projectile]'],
  enchantMods: [], implicitMods: ['Bow [Rain] Skills fire 50% increased number of [Projectile|Projectiles]'],
  explicitMods: ['74% increased [Physical] Damage', '+165 to [Accuracy] Rating', 'Adds 7 to 210 [Lightning|Lightning] Damage', 'Adds 58 to 89 [Cold|Cold] Damage', '+4 to Level of all [Projectile] Skills', 'Bow [Attack|Attacks] have +142% [Surpassing] chance to fire an additional [Projectile]', '22% chance to gain [Onslaught] on Killing Hits with this Weapon'],
  sockets: [{ group: 0, type: 'rune' }, { group: 1, type: 'rune' }], socketedItems: [{ typeLine: 'Legacy of Test Bow', baseType: 'Legacy of Test Bow', frameType: 5, explicitMods: ['Bows: Bow [Attack|Attacks] fire an additional Arrow'], properties: [] }, { typeLine: 'Some Rune', frameType: 5, explicitMods: ['Bows: Bow [Attack|Attacks] have +50% [Surpassing] chance to fire an additional [Projectile]'] }] };

test('лук с руной наследия: руна в каждом запросе, +4 остаётся +4, урон общий', { skip: !have }, () => {
  const stats = JSON.parse(fs.readFileSync(STATS, 'utf8')).result;
  const filters = JSON.parse(fs.readFileSync(FILTERS, 'utf8')).result;
  const idx = new StatIndex(stats);
  const categories = new Map();
  for (const g of filters) for (const f of g.filters) if (f.id === 'category') for (const o of f.option.options) if (o.id) categories.set(o.text.toLowerCase(), o.id);
  const build = buildProfile({ defensiveStats: {}, skills: [{ name: 'Ice Shot', dps: 1e6, damageTypes: [0, 0, 80, 20, 0], tags: ['Attack', 'Projectile', 'Cold'] }] });
  const item = parseItem(bow, GAMES.poe2, { dataIndex: idx, enIndex: idx, categories });
  const rune = 'rune.stat_3885405204'; const proj = 'explicit.stat_1202301673';
  for (const tier of ['guest', 'auth']) {
    const plan = planRare(item, build, DEFAULTS, (id) => idx.byId.has(id), tier, () => true);
    assert.equal(plan.filters[0].must, true);
    assert.ok(plan.steps.length >= 3);
    for (const s of plan.steps) {
      const and = s.query.stats[0].filters;
      assert.ok(and.some((f) => f.id === rune), `${tier}: руна наследия есть в каждом шаге`);
      const p = and.find((f) => f.id === proj);
      if (p) assert.equal(p.value.min, 4);
      assert.ok(queryCost(s.query) <= BUDGET[tier]);
      assert.equal(s.query.type, undefined); // ищем по классу вещи, не по базе
    }
    // первый шаг держит и уровни умений, и шанс доп. снаряда
    assert.ok(plan.steps[0].query.stats[0].filters.some((f) => f.id === proj));
    assert.ok(plan.steps[0].query.stats[0].filters.some((f) => f.id === 'explicit.stat_2463230181'));
    assert.match(plan.prop.text, /^DPS 379/); // физика и стихии вместе: общий урон
  }
  const auth = planRare(item, build, DEFAULTS, (id) => idx.byId.has(id), 'auth', () => true);
  assert.deepEqual(auth.steps[0].query.filters.equipment_filters.filters, { dps: { min: 272 } });
  // чистое оружие ищется по своему типу урона
  const pure = (props) => planRare({ ...item, props: { ...item.props, ...props } }, build, DEFAULTS, (id) => idx.byId.has(id), 'auth', () => true).prop.text;
  assert.match(pure({ pdps: 400, edps: 20, dps: 420 }), /^Physical DPS 400/);
  assert.match(pure({ pdps: 0, edps: 350, dps: 350 }), /^Elemental DPS 350/);
});

test('тиры: порог ставится по нижней границе тира, а не по общему проценту', { skip: !have || !fs.existsSync(process.env.HOME + '/Downloads/char_ResurrectGodAura.json') }, async () => {
  const tiers = (await import('../src/data/poe2-tiers.js')).default;
  const stats = JSON.parse(fs.readFileSync(STATS, 'utf8')).result;
  const idx = new StatIndex(stats);
  const ch = JSON.parse(fs.readFileSync(process.env.HOME + '/Downloads/char_ResurrectGodAura.json', 'utf8'));
  const raw = ch.items.map((i) => i.itemData).find((d) => d.inventoryId === 'Ring2');
  const item = parseItem(raw, GAMES.poe2, { dataIndex: idx, enIndex: idx, categories: new Map(), tiers });
  const cold = item.mods.find((m) => /Cold damage to Attacks/.test(m.text));
  assert.equal(cold.tier, 1); // старший тир серии
  assert.ok(cold.floorPct > 90 && cold.floorPct <= 100);
  const build = buildProfile({ defensiveStats: {}, skills: [] });
  const plan = planRare(item, build, { ...DEFAULTS, minRollPct: 80 }, (id) => idx.byId.has(id), 'auth', () => true);
  const f = plan.steps[0].query.stats[0].filters.find((x) => x.id === 'explicit.stat_4067062424');
  assert.ok(f.value.min >= 26, `порог по тиру (${f.value.min}) выше, чем 80% от 28`);
  // без таблицы тиров остаётся общий процент
  const plain = parseItem(raw, GAMES.poe2, { dataIndex: idx, enIndex: idx, categories: new Map() });
  const plan2 = planRare(plain, build, { ...DEFAULTS, minRollPct: 80 }, (id) => idx.byId.has(id), 'auth', () => true);
  assert.equal(plan2.steps[0].query.stats[0].filters.find((x) => x.id === 'explicit.stat_4067062424').value.min, 22);
});

test('аналоги по силе: руна и уровни умений обязательны, остальное идёт взвешенной суммой', { skip: !have }, () => {
  const idx = new StatIndex(JSON.parse(fs.readFileSync(STATS, 'utf8')).result);
  const categories = new Map();
  for (const g of JSON.parse(fs.readFileSync(FILTERS, 'utf8')).result) for (const f of g.filters) if (f.id === 'category') for (const o of f.option.options) if (o.id) categories.set(o.text.toLowerCase(), o.id);
  const build = buildProfile(null);
  const tables = { dataIndex: idx, enIndex: idx, categories };
  const hasStat = (id) => idx.byId.has(id);
  const item = parseItem(bow, GAMES.poe2, tables);
  const a = planAlike(item, build, DEFAULTS, hasStat, 'auth');
  assert.ok(a, 'для входа запрос аналогов есть');
  const and = a.query.stats.find((g) => g.type === 'and').filters;
  assert.ok(and.some((f) => f.id === 'rune.stat_3885405204'), 'руна наследия обязательна');
  assert.equal(and.find((f) => f.id === 'explicit.stat_1202301673')?.value.min, 4);
  const w = a.query.stats.find((g) => g.type === 'weight2');
  assert.ok(w && w.filters.length >= 2 && w.value.min > 0);
  assert.ok(w.filters.every((f) => f.value.weight > 0 && !and.some((x) => x.id === f.id)));
  assert.ok(a.query.filters.equipment_filters.filters.dps, 'урон в секунду остаётся обязательным');
  assert.ok(queryCost(a.query) <= BUDGET.auth);
  // гостю трейд пропустит только короткий запрос, а оружие без урона в секунду так искать нельзя
  assert.equal(planAlike(item, build, DEFAULTS, hasStat, 'guest'), null);
  const ring = { inventoryId: 'Ring', name: 'Test Loop', typeLine: 'Ruby Ring', baseType: 'Ruby Ring', frameType: 2, explicitMods: ['+120 to maximum Life', '+35% to Fire Resistance', '+30% to Cold Resistance', '+20 to Strength', '+15% to Chaos Resistance'] };
  const g = planAlike(parseItem(ring, GAMES.poe2, tables), build, DEFAULTS, hasStat, 'guest');
  assert.ok(g && g.query.type === 'Ruby Ring' && queryCost(g.query) <= BUDGET.guest);
  // вещь на нижних границах своих модов обязана проходить собственный порог
  const gw = g.query.stats.find((x) => x.type === 'weight2');
  assert.ok(gw.value.min > 0 && gw.filters.length >= 2);
});

test('аналоги для цены: два главных мода обязательны и всё равно входят в сумму', { skip: !have }, () => {
  const idx = new StatIndex(JSON.parse(fs.readFileSync(STATS, 'utf8')).result);
  const ring = { inventoryId: 'Ring', name: 'Test Loop', typeLine: 'Ruby Ring', baseType: 'Ruby Ring', frameType: 2, explicitMods: ['+120 to maximum Life', '+35% to Fire Resistance', '+30% to Cold Resistance', '+20 to Strength', '+15% to Chaos Resistance', '25% increased Rarity of Items found'] };
  const item = parseItem(ring, GAMES.poe2, { dataIndex: idx, enIndex: idx, categories: new Map() });
  const hasStat = (id) => idx.byId.has(id);
  const loose = planAlike(item, buildProfile(null), DEFAULTS, hasStat, 'auth');
  const tight = planAlike(item, buildProfile(null), DEFAULTS, hasStat, 'auth', BUDGET.auth, 2);
  const and = (q) => q.stats.find((g) => g.type === 'and').filters;
  assert.equal(and(loose.query).length, 0); assert.equal(and(tight.query).length, 2);
  const w = tight.query.stats.find((g) => g.type === 'weight2');
  for (const f of and(tight.query)) assert.ok(w.filters.some((x) => x.id === f.id) && f.value.min > 0);
  assert.equal(w.value.min, loose.query.stats.find((g) => g.type === 'weight2').value.min);
});
