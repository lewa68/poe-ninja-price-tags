// Живой прогон всей цепочки из Node: экономика poe.ninja + трейд (без входа).
import fs from 'node:fs';
import { GAMES } from '../src/core/games.js';
import { DEFAULTS } from '../src/core/settings.js';
import { TradeApi, encodeQuery } from '../src/core/tradeApi.js';
import { Economy } from '../src/core/economy.js';
import { Pricer } from '../src/core/pricer.js';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const mem = new Map();
const cacheFile = '/tmp/pnp-test-cache.json';
if (!process.env.NOCACHE && fs.existsSync(cacheFile)) for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(cacheFile, 'utf8')))) mem.set(k, v);
const env = {
  fetch: (url, init = {}) => fetch(url, { ...init, headers: { ...(init.headers || {}), 'User-Agent': UA } }),
  storage: { get: async (k) => mem.get(k), set: async (k, v) => { mem.set(k, v); }, remove: async (k) => { mem.delete(k); } },
  now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
const settings = { ...DEFAULTS, tradeLang: process.env.TLANG || 'en' };
const game = GAMES.poe2;
const trade = new TradeApi(game, env, () => settings);
const economy = new Economy(game, env);
const pricer = new Pricer(game, env, trade, economy, () => settings);
trade.limiters.search.onWait = (ms) => process.stdout.write(`  [wait search ${Math.round(ms / 1000)}s]\n`);
const ch = JSON.parse(fs.readFileSync(process.env.HOME + '/Downloads/char_ResurrectGodAura.json', 'utf8'));
const ctx = { league: ch.league, uiLang: 'ru', defensiveStats: ch.defensiveStats, skills: ch.skills.filter(s => s.dps?.length).map(s => ({ name: s.dps[0].name, dps: s.dps[0].dps, damageTypes: s.dps[0].damageTypes, tags: s.allGems[0]?.itemData?.properties?.[0]?.name })) };
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const raws = [...ch.items, ...ch.flasks, ...ch.jewels].map(i => i.itemData);
for (const s of ch.skills) for (const g of s.allGems) for (const x of g.itemData.socketedItems || []) if (/Lineage/.test(x.properties?.[0]?.name || '')) raws.push(x);
const fmt = (r) => r.value === undefined ? '' : (r.value >= 1 ? r.value.toFixed(2) + ' div' : (r.value * (r.rates?.exalted || 0)).toFixed(1) + ' ex');
for (const raw of raws) {
  if (only.length && !only.includes(raw.inventoryId) && !only.includes(raw.typeLine)) continue;
  const t0 = Date.now();
  const p = await pricer.prepare(raw, ctx);
  let r = p.result;
  if (p.task) r = await p.task.run((pr) => process.stdout.write(`  [${pr.stage} ${pr.step}/${pr.of}]\n`)).catch((e) => ({ ...p.result, status: 'error', error: `${e.kind}: ${e.message}` }));
  console.log(`${(raw.inventoryId || 'gem').padEnd(13)} ${(r.title || '').slice(0, 44).padEnd(44)} ${r.status.padEnd(7)} ${String(r.source || '').padEnd(8)} ${fmt(r).padEnd(12)} ${r.total !== undefined ? `listings=${r.total} mods ${r.used}/${r.of} step ${r.step}/${r.steps}` : ''} ${r.ninjaValue !== undefined ? `ninja=${r.ninjaValue}` : ''} ${r.error || r.note || ''} ${Date.now() - t0}ms`);
  if (process.env.VERBOSE) console.log('   ', r.link, JSON.stringify(r.rows || []).slice(0, 300), JSON.stringify(r.augments || []));
}
if (!process.env.NOCACHE) fs.writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(mem)));
console.log('league:', (await economy.resolveLeague(ch.league, settings)));
