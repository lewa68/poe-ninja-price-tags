// Таблица тиров: сборка из базы модов и самообновление с запасным вариантом.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTiers, TierStore, tagsFor, classRank, inferTier, calcWeapon } from '../src/core/tiers.js';

const MODS = {
  IncreasedLife1: { domain: 'item', generation_type: 'prefix', required_level: 1, text: '+(10-19) to maximum Life', stats: [{ id: 'base_maximum_life', min: 10, max: 19 }] },
  IncreasedLife2: { domain: 'item', generation_type: 'prefix', required_level: 10, text: '+(20-29) to maximum Life', stats: [{ id: 'base_maximum_life', min: 20, max: 29 }] },
  AddedColdDamage1: { domain: 'item', generation_type: 'prefix', required_level: 1, text: 'Adds (1-2) to (3-5) [Cold] damage to [Attack|Attacks]', stats: [{ id: 'min_cold', min: 1, max: 2 }, { id: 'max_cold', min: 3, max: 5 }] },
  UniqueThing1: { domain: 'item', generation_type: 'unique', text: '+(1-2) to maximum Life', stats: [{ id: 'base_maximum_life', min: 1, max: 2 }] },
};

test('тиры: старший номер серии это первый тир, строки привязаны к статам', () => {
  const t = buildTiers(MODS);
  assert.deepEqual(Object.keys(t.m).sort(), ['AddedColdDamage1', 'IncreasedLife1', 'IncreasedLife2']);
  assert.deepEqual(t.m.IncreasedLife2.slice(0, 2), [0, 2]);
  assert.deepEqual(t.m.IncreasedLife1.slice(0, 2), [1, 2]);
  const [k, ...idx] = t.m.AddedColdDamage1[3][0];
  assert.equal(t.k[k], 'adds # to # cold damage to attacks');
  assert.deepEqual(idx, [0, 1]);
});

test('тиры: свежая таблица подтягивается сама, при сбое остаётся вшитая', async () => {
  const mem = new Map(); let now = 1e12; let calls = 0;
  const big = Object.fromEntries(Array.from({ length: 600 }, (_, i) => [`Mod${i}_`, { domain: 'item', generation_type: 'suffix', text: `+(${i}-${i + 1}) to Thing${i}`, stats: [{ id: `s${i}`, min: i, max: i + 1 }] }]));
  const env = { now: () => now, storage: { get: async (k) => mem.get(k), set: async (k, v) => { mem.set(k, v); } }, fetch: async (url) => { calls++; return { ok: true, json: async () => (/mods\.min/.test(url) ? big : {}) }; } };
  const bundled = { ...buildTiers(MODS) };
  const store = new TierStore({ id: 'poe2' }, env, bundled);
  assert.equal(store.get(), bundled); // сразу отдаёт вшитую, никого не задерживая
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(store.source, 'fresh');
  assert.equal(Object.keys(store.get().m).length, 600);
  // новый запуск в тот же день: берём сохранённую, в сеть не ходим
  const again = new TierStore({ id: 'poe2' }, env, bundled); again.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(again.source, 'cached'); assert.equal(calls, 3); // три файла источника, один раз
  // источник лёг: остаётся вшитая, повтор не раньше чем через несколько часов
  const mem2 = new Map(); let fails = 0;
  const env2 = { now: () => now, storage: { get: async (k) => mem2.get(k), set: async (k, v) => { mem2.set(k, v); } }, fetch: async () => { fails++; throw new Error('down'); } };
  const s2 = new TierStore({ id: 'poe2' }, env2, bundled); s2.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s2.get(), bundled); assert.equal(s2.source, 'bundled');
  const s3 = new TierStore({ id: 'poe2' }, env2, bundled); s3.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fails, 3); // вторая попытка в сеть не пошла
});

const sw = (...tags) => [...tags.map((tag) => ({ tag, weight: 1 })), { tag: 'default', weight: 0 }];
const life = (n, min, max, tags) => ({ domain: 'item', generation_type: 'prefix', required_level: n, text: `+(${min}-${max}) to maximum Life`, stats: [{ id: 'base_maximum_life', min, max }], spawn_weights: sw(...tags) });
const CLASSED = {
  IncreasedLife1: life(1, 10, 19, ['ring', 'body_armour']),
  IncreasedLife2: life(10, 20, 29, ['ring', 'body_armour']),
  IncreasedLife3: life(20, 30, 39, ['body_armour']),
  RingOnlyLife1: life(1, 25, 35, ['amulet']),
  LocalArmourAndLife1: { domain: 'item', generation_type: 'prefix', text: '(10-20)% increased [Armour]\n+(5-8) to maximum Life', stats: [{ id: 'local_armour_+%', min: 10, max: 20 }, { id: 'base_maximum_life', min: 5, max: 8 }], spawn_weights: sw('str_armour') },
  LifeRegeneration1: { domain: 'item', generation_type: 'suffix', text: '(1-2) Life Regeneration per second', stats: [{ id: 'base_life_regeneration_rate_per_minute', min: 60, max: 120 }], spawn_weights: sw('ring') },
};

test('тиры: тир по значению учитывает класс вещи, догадку источника и сложенные строки', () => {
  const t = buildTiers(CLASSED);
  const ring = tagsFor('accessory.ring', {});
  const chest = tagsFor('armour.chest', { armour: 500 });
  assert.ok(chest.has('str_armour') && chest.has('body_armour') && !chest.has('dex_armour'));
  // у кольца второй тир жизни это потолок, у нагрудника нет
  assert.deepEqual(classRank(t, 'IncreasedLife2', ring), { rank: 0, count: 2 });
  assert.deepEqual(classRank(t, 'IncreasedLife2', chest), { rank: 1, count: 3 });
  const key = '# to maximum life';
  const r = inferTier(t, key, [27], ring, null);
  assert.equal(r.id, 'IncreasedLife2'); assert.equal(r.fl, 20); assert.equal(r.rank, 0);
  // 33 жизни на кольце не бывает: тир не выдумываем, даже если источник настаивает
  assert.equal(inferTier(t, key, [33], ring, new Set(['IncreasedLife3'])), null);
  assert.equal(inferTier(t, key, [33], chest, null).id, 'IncreasedLife3');
  // строка сложена из чистого мода и составного: берётся осторожная нижняя граница, тир не подписывается
  const pair = inferTier(t, key, [45], chest, null);
  assert.equal(pair.fl, 35); assert.equal(pair.rank, undefined);
  // числа в других единицах: в таблице в минуту, в тексте в секунду
  assert.equal(inferTier(t, '# life regeneration per second', [1.5], ring, null).fl, 1);
});

test('урон оружия считается из базы, качества, модов и рун', () => {
  const bases = {
    'Metadata/Spear': { name: 'Grand Spear', item_class: 'Spear', domain: 'item', properties: { attack_time: 714, physical_damage_min: 56, physical_damage_max: 84 } },
    'Metadata/Iron': { name: 'Perfect Iron Rune' }, 'Metadata/BowRune': { name: 'Bow Rune' },
  };
  const augments = {
    'Metadata/Iron': { categories: { 'Martial Weapon': { stat_text: ['20% increased [Physical] Damage'], target: '[MartialWeapon|Martial Weapon]' }, Armour: { stat_text: ['20% increased [Armour]'], target: 'Armour' } } },
    'Metadata/BowRune': { categories: { Bow: { stat_text: ['Adds 10 to 20 [Fire|Fire] Damage'], target: ['Bows'] } } },
  };
  const t = buildTiers({}, bases, augments);
  assert.deepEqual(t.b['Grand Spear'], [56, 84, 714]);
  const mod = (enText, values) => ({ source: 'explicit', ids: ['x'], enText, values, value: values.length === 2 ? (values[0] + values[1]) / 2 : values[0], negated: false });
  // копьё The Ordained с poe.ninja: 218-327 физического урона, 1-262 молнии, 1.40 атаки в секунду при качестве 25%
  const mods = [mod('#% increased Physical Damage', [211]), mod('Adds # to # Lightning Damage', [1, 262]), mod('#% to Critical Hit Chance', [7.53])];
  const w = calcWeapon(t, 'Grand Spear', 'weapon.spear', mods, 25, []);
  assert.ok(Math.abs(w.props.phys - 272.5) < 1, `физический урон ${w.props.phys}`);
  assert.equal(w.props.ele, 131.5); assert.equal(w.props.aps, 1.4);
  assert.equal(w.used.length, 2); // шанс крита в урон в секунду не входит
  // руна для оружия учитывается, руна для луков на копьё не действует
  const r = calcWeapon(t, 'Grand Spear', 'weapon.spear', mods, 25, ['Perfect Iron Rune', 'Bow Rune']);
  assert.ok(Math.abs(r.props.phys - 70 * 3.31 * 1.25) < 0.01); assert.equal(r.props.ele, 131.5);
  assert.equal(calcWeapon(t, 'Unknown Base', 'weapon.spear', mods, 0, []), null);
});
