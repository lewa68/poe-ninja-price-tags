import fs from 'node:fs';
import { StatIndex } from '../src/core/statMatcher.js';
import { parseItem, buildProfile } from '../src/core/itemModel.js';
import { planRare, planUnique } from '../src/core/queryBuilder.js';
import { GAMES } from '../src/core/games.js';
import { DEFAULTS } from '../src/core/settings.js';
const stats = JSON.parse(fs.readFileSync('/tmp/pathofexile2.com_api_trade_data_stats.json', 'utf8')).result;
const filters = JSON.parse(fs.readFileSync('/tmp/pathofexile2.com_api_trade_data_filters.json', 'utf8')).result;
const idx = new StatIndex(stats);
const categories = new Map();
for (const g of filters) for (const f of g.filters) if (f.id === 'category') for (const o of f.option.options) if (o.id) categories.set(o.text.toLowerCase(), o.id);
const ch = JSON.parse(fs.readFileSync(process.env.HOME + '/Downloads/char_ResurrectGodAura.json', 'utf8'));
const ctx = { defensiveStats: ch.defensiveStats, skills: ch.skills.filter(s => s.dps?.length).map(s => ({ name: s.dps[0].name, dps: s.dps[0].dps, damageTypes: s.dps[0].damageTypes, tags: s.allGems[0]?.itemData?.properties?.[0]?.name })) };
const build = buildProfile(ctx);
console.log('build', { ...build, tags: [...build.tags] });
const tiers = (await import('../src/data/poe2-tiers.js')).default;
const tables = { dataIndex: idx, enIndex: idx, categories, tiers };
for (const it of [...ch.items, ...ch.flasks.slice(0, 2), ...ch.jewels]) {
  const item = parseItem(it.itemData, GAMES.poe2, tables);
  if (item.kind === 'currency') continue;
  const plan = item.rarity === 'unique' ? planUnique(item, build, DEFAULTS, (id) => idx.byId.has(id), null) : planRare(item, build, DEFAULTS, (id) => idx.byId.has(id));
  console.log(`\n== ${item.inventoryId} | ${item.name} ${item.typeLine} | ${item.rarity} ${item.kind} ${item.category} | props ${JSON.stringify(item.props)}`);
  for (const f of plan.filters) console.log(`   w=${f.weight} ${f.text} -> ${f.ids.join(',')} v=${f.value}${f.tier ? ` T${f.tier}/${f.tiers}` : ''}${f.floorPct ? ` floor ${Math.round(f.floorPct)}%` : ''}`);
  console.log('   skipped:', item.mods.filter(m => !m.ids.length || m.inProps).map(m => (m.inProps ? '[props] ' : '[nomatch] ') + m.text).join(' ; '));
  if (['Ring2', 'BodyArmour'].includes(item.inventoryId)) for (const s of plan.steps) console.log('   STEP', s.used + '/' + s.total, JSON.stringify(s.query));
  else console.log('   steps:', plan.steps.map(s => s.used + '/' + s.total).join(' -> '));
}
