import fs from 'node:fs';
import { StatIndex, normalizeLine, threshold } from '../src/core/statMatcher.js';
const stats = JSON.parse(fs.readFileSync('/tmp/pathofexile2.com_api_trade_data_stats.json', 'utf8')).result;
const idx = new StatIndex(stats);
const ch = JSON.parse(fs.readFileSync(process.env.HOME + '/Downloads/char_ResurrectGodAura.json', 'utf8'));
let total = 0, hit = 0; const miss = [];
const all = [...ch.items, ...ch.flasks, ...ch.jewels];
for (const it of all) {
  const d = it.itemData; if (d.frameTypeId === 'Currency') continue;
  const local = ['Weapon','Offhand','Weapon2','Offhand2','Helm','BodyArmour','Gloves','Boots'].includes(d.inventoryId);
  for (const [field, doms] of [['explicitMods',['explicit']],['fracturedMods',['explicit','fractured']],['desecratedMods',['explicit','desecrated']],['craftedMods',['explicit','crafted']],['implicitMods',['implicit']],['enchantMods',['enchant']]]) {
    for (const line of d[field] || []) { total++; const m = idx.match(line, doms, local); if (m) hit++; else miss.push(`${d.inventoryId} ${field}: ${line}`); }
  }
}
console.log(`matched ${hit}/${total}`); console.log(miss.join('\n'));
console.log(idx.match('+54% to [Resistances|Lightning Resistance]', ['explicit'], false));
console.log(idx.match('Adds 2 to 99 [Lightning] damage to [Attack|Attacks]', ['explicit'], false));
console.log(idx.match('+193 to [Evasion] Rating', ['explicit'], true), idx.match('+193 to [Evasion] Rating', ['explicit'], false));
console.log(idx.match('50% reduced [BuffEffect|effect] of [Curse|Curses] on you', ['explicit'], false));
console.log(threshold(2, 80), threshold(54, 80), threshold(50.5, 80), threshold(1, 80), threshold(-15, 80));
