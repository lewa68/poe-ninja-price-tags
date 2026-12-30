// Таблица тиров: сборка из базы модов и самообновление с запасным вариантом.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTiers, TierStore } from '../src/core/tiers.js';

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
  const env = { now: () => now, storage: { get: async (k) => mem.get(k), set: async (k, v) => { mem.set(k, v); } }, fetch: async () => { calls++; return { ok: true, json: async () => big }; } };
  const bundled = { v: 1, k: [], m: { Old: [0, 1, [], []] } };
  const store = new TierStore({ id: 'poe2' }, env, bundled);
  assert.equal(store.get(), bundled); // сразу отдаёт вшитую, никого не задерживая
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(store.source, 'fresh');
  assert.equal(Object.keys(store.get().m).length, 600);
  // новый запуск в тот же день: берём сохранённую, в сеть не ходим
  const again = new TierStore({ id: 'poe2' }, env, bundled); again.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(again.source, 'cached'); assert.equal(calls, 1);
  // источник лёг: остаётся вшитая, повтор не раньше чем через несколько часов
  const mem2 = new Map(); let fails = 0;
  const env2 = { now: () => now, storage: { get: async (k) => mem2.get(k), set: async (k, v) => { mem2.set(k, v); } }, fetch: async () => { fails++; throw new Error('down'); } };
  const s2 = new TierStore({ id: 'poe2' }, env2, bundled); s2.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s2.get(), bundled); assert.equal(s2.source, 'bundled');
  const s3 = new TierStore({ id: 'poe2' }, env2, bundled); s3.get();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fails, 1);
});
