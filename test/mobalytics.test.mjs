// Mobalytics: предметы из данных страницы превращаются в понятные оценщику и дают разумные запросы.
// Нужны сохранённые справочники трейда и данные билда (см. пути ниже); без них проверка пропускается.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { StatIndex } from '../src/core/statMatcher.js';
import { parseItem, buildProfile } from '../src/core/itemModel.js';
import { planRare, planUnique } from '../src/core/queryBuilder.js';
import { GAMES } from '../src/core/games.js';
import { DEFAULTS } from '../src/core/settings.js';

const STATS = '/tmp/pathofexile2.com_api_trade_data_stats.json';
const FILTERS = '/tmp/pathofexile2.com_api_trade_data_filters.json';
const ITEMS = '/tmp/pathofexile2.com_api_trade_data_items.json';
const STATE = '/tmp/moba/state.json';
const have = [STATS, FILTERS, STATE].every((f) => fs.existsSync(f));

async function loadBridge() {
  const noop = () => {};
  globalThis.window = { addEventListener: noop, postMessage: noop };
  globalThis.document = { querySelectorAll: () => [], documentElement: {} };
  globalThis.location = { pathname: '/', origin: 'https://mobalytics.gg', href: 'https://mobalytics.gg/' };
  globalThis.MutationObserver = class { observe() {} };
  const realSetInterval = globalThis.setInterval; const realSetTimeout = globalThis.setTimeout;
  globalThis.setInterval = noop; globalThis.setTimeout = noop;
  (0, eval)(fs.readFileSync(new URL('../src/content/bridge-mobalytics.js', import.meta.url), 'utf8'));
  globalThis.setInterval = realSetInterval; globalThis.setTimeout = realSetTimeout;
  return globalThis.window.__pnpBridgeApi;
}

test('предметы Mobalytics разбираются и дают запросы', { skip: !have }, async () => {
  const api = await loadBridge();
  const idx = new StatIndex(JSON.parse(fs.readFileSync(STATS, 'utf8')).result);
  const categories = new Map();
  for (const g of JSON.parse(fs.readFileSync(FILTERS, 'utf8')).result) for (const f of g.filters) if (f.id === 'category') for (const o of f.option.options) if (o.id) categories.set(o.text.toLowerCase(), o.id);
  const types = new Set();
  if (fs.existsSync(ITEMS)) for (const g of JSON.parse(fs.readFileSync(ITEMS, 'utf8')).result) for (const e of g.entries) if (e.type) types.add(e.type);
  const tables = { dataIndex: idx, enIndex: idx, categories, types: types.size ? types : null };
  const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  const big = state.poe2State.apollo.graphqlV2.queries.sort((a, b) => JSON.stringify(b).length - JSON.stringify(a).length)[0];
  const variants = big.state.data[0].game.documents.userGeneratedDocumentBySlug.data.data.buildVariants.values;
  const slots = api.variantSlots(variants[0]);
  assert.ok(slots.length >= 12, `вещей в пресете: ${slots.length}`);
  const build = buildProfile(null);
  const hasStat = (id) => idx.byId.has(id);
  let matched = 0; let total = 0; const seen = {};
  for (const slot of slots) {
    const raw = await api.toRaw(slot, api.keyOf(slot));
    const item = parseItem(raw, GAMES.poe2, tables);
    const plan = item.rarity === 'unique' ? planUnique(item, build, DEFAULTS, hasStat, null, 'guest') : planRare(item, build, DEFAULTS, hasStat, 'guest', types.size ? (n) => types.has(n) : null);
    total += item.mods.length; matched += item.mods.filter((m) => m.ids.length).length;
    seen[item.kind] = (seen[item.kind] || 0) + 1;
    if (process.env.VERBOSE) {
      console.log(`\n== ${item.name} | ${item.baseType} | ${item.rarity} ${item.kind} ${item.category} | руны: ${item.augments.map((a) => a.name).join(', ')}`);
      for (const m of item.mods) console.log(`   ${m.ids.length ? 'ok ' : 'НЕТ'} ${m.text} ${m.fixed ? '(граница)' : ''}`);
      for (const s of plan.steps) console.log('   ШАГ', `${s.used}/${s.total}`, JSON.stringify(s.query));
    }
    assert.ok(plan.steps.length >= 1, `нет запросов для ${item.name || item.baseType}`);
    for (const s of plan.steps) assert.ok(s.query.type || s.query.name || s.query.filters?.type_filters?.filters?.category, `запрос без базы и категории: ${JSON.stringify(s.query)}`);
  }
  console.log('виды:', seen, `модов распознано: ${matched}/${total}`);
  assert.ok(matched / total > 0.85, `распознано модов ${matched}/${total}`);
  assert.ok(seen.jewel >= 1 && seen.weapon >= 1 && seen.armour >= 3 && seen.accessory >= 2 && seen.flask >= 1);
});
