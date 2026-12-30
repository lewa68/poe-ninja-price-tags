// Разбор предмета из JSON poe.ninja (формат как у API GGG) в удобную модель.
import { stripMarkup, scalarValue, normalizeLine } from './statMatcher.js';

const MOD_SOURCES = [
  // поле, домены трейда по очереди, метка источника
  ['explicitMods', ['explicit'], 'explicit'],
  ['fracturedMods', ['explicit', 'fractured'], 'fractured'],
  ['desecratedMods', ['explicit', 'desecrated'], 'desecrated'],
  ['craftedMods', ['explicit', 'crafted'], 'crafted'],
  ['implicitMods', ['implicit'], 'implicit'],
];

function rarityOf(d) {
  const f = String(d.frameTypeId || d.rarity || '').toLowerCase();
  if (f.includes('unique') || d.frameType === 3) return 'unique';
  if (f.includes('rare') || d.frameType === 2) return 'rare';
  if (f.includes('magic') || d.frameType === 1) return 'magic';
  if (f.includes('currency') || d.frameType === 5) return 'currency';
  if (f.includes('gem') || d.frameType === 4) return 'gem';
  return 'normal';
}

function avgOfRange(s) {
  const nums = String(s).match(/\d+(?:[.,]\d+)?/g);
  if (!nums) return 0;
  const v = nums.map((x) => parseFloat(x.replace(',', '.')));
  return v.length >= 2 ? (v[0] + v[1]) / 2 : v[0];
}
function firstNum(s) { const m = String(s).match(/-?\d+(?:[.,]\d+)?/); return m ? parseFloat(m[0].replace(',', '.')) : 0; }

function parseProps(d, P) {
  const out = {};
  for (const p of d.properties || []) {
    const vals = p.values || [];
    switch (p.type) {
      case P.itemClass: out.classText = stripMarkup(p.name).trim(); break;
      case P.quality: out.quality = firstNum(vals[0]?.[0]); break;
      case P.physDamage: out.phys = avgOfRange(vals[0]?.[0]); break;
      case P.eleDamage: out.ele = vals.reduce((s, v) => s + avgOfRange(v[0]), 0); break;
      case P.chaosDamage: out.chaos = avgOfRange(vals[0]?.[0]); break;
      case P.crit: out.crit = firstNum(vals[0]?.[0]); break;
      case P.aps: out.aps = firstNum(vals[0]?.[0]); break;
      case P.block: out.block = firstNum(vals[0]?.[0]); break;
      case P.armour: out.armour = firstNum(vals[0]?.[0]); break;
      case P.evasion: out.evasion = firstNum(vals[0]?.[0]); break;
      case P.energyShield: out.es = firstNum(vals[0]?.[0]); break;
      case P.ward: out.ward = firstNum(vals[0]?.[0]); break;
      case P.spirit: out.spirit = firstNum(vals[0]?.[0]); break;
      default: break;
    }
  }
  if (!out.classText && d.properties?.[0] && !(d.properties[0].values || []).length) out.classText = stripMarkup(d.properties[0].name).trim();
  if (out.aps) {
    out.pdps = (out.phys || 0) * out.aps;
    out.edps = (out.ele || 0) * out.aps;
    out.dps = ((out.phys || 0) + (out.ele || 0) + (out.chaos || 0)) * out.aps;
  }
  return out;
}

// Моды, эффект которых уже сидит в свойствах предмета (броня, урон оружия).
const ARMOUR_LOCAL_RE = /^#%? (increased |to )?(maximum )?(armour|evasion|energy shield|ward|runic ward)/i;
// что уже сидит в уроне в секунду: сам урон и скорость атаки (шанс крита и меткость туда не входят)
const WEAPON_LOCAL_RE = /^(adds # to # (physical|fire|cold|lightning|chaos) damage$|#% increased physical damage$|#% increased attack speed)/i;
// уровни умений не округляем вниз: +3 и +4 стоят совсем разных денег
const EXACT_RE = /to level of /i;
// Руна наследия (Aldur's Legacy превращает уник в руну и намертво вставляет её в вещь): отдельно такую
// руну не купить, поэтому её мод ищем на самой вещи и держим в запросе до последнего.
const LEGACY_NAME_RE = /^(legacy of |наследие )/i;
const LEGACY_HINT_RE = /aldur.s legacy|наследие альдура/i;
function legacyKeys(d) {
  const keys = new Set();
  for (const s of d.socketedItems || []) {
    const name = stripMarkup(s.typeLine || s.baseType || s.name || '');
    if (LEGACY_HINT_RE.test(name)) continue; // сама заготовка, в редкой вещи ей делать нечего
    let hint = LEGACY_NAME_RE.test(name);
    if (!hint) { try { hint = LEGACY_HINT_RE.test(JSON.stringify([s.properties, s.descrText, s.secDescrText, s.limit, s.requirements])); } catch { hint = false; } }
    if (!hint) continue;
    for (const raw of s.explicitMods || []) {
      for (const part of stripMarkup(raw).split(/\n/)) {
        // "Bows: 50% increased Attack Speed" -> сам мод без названия класса вещи
        const line = part.replace(/^[^:\d+\-−–%]{2,40}:\s+/, '').trim();
        if (line) keys.add(normalizeLine(line).key);
      }
    }
  }
  return keys;
}

export const slugOf = (name) => String(name || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const slugMaps = new WeakMap();
function typeBySlug(types, slug) {
  let m = slugMaps.get(types);
  if (!m) { m = new Map(); for (const t of types) m.set(slugOf(t), t); slugMaps.set(types, m); }
  return m.get(slug) || null;
}

export function parseItem(d, game, tables) {
  const { dataIndex, enIndex, categories } = tables;
  const P = game.prop;
  const rarity = rarityOf(d);
  const props = parseProps(d, P);
  const inv = d.inventoryId || '';
  const tagsText = stripMarkup(d.properties?.[0]?.name || '');

  let kind = 'other';
  let category = null;
  if (rarity === 'currency') kind = 'currency';
  else if (rarity === 'gem') kind = 'gem';
  else if (inv === 'Flask') kind = 'flask';
  else if (inv === 'PassiveJewels' || /jewel|самоцвет/i.test(props.classText || '')) { kind = 'jewel'; category = 'jewel'; }
  else if (d.pnpCategory) {
    // источник сам знает категорию трейда (Mobalytics берёт её из своего запроса)
    category = d.pnpCategory; kind = category.split('.')[0];
    if (kind === 'flask') category = null;
  } else if (game.slotCategory[inv]) {
    category = game.slotCategory[inv];
    kind = category.split('.')[0];
  } else {
    const byText = props.classText ? categories.get(props.classText.toLowerCase()) : null;
    if (byText) { category = byText; kind = byText.split('.')[0]; }
    else if (props.aps) { kind = 'weapon'; category = 'weapon'; }
    else if (props.block) { kind = 'armour'; category = 'armour.shield'; }
    else if (props.es || props.armour || props.evasion) { kind = 'armour'; category = 'armour'; }
    else if (/^(Weapon|Offhand)/.test(inv)) { kind = 'weapon'; category = null; }
  }
  if (kind !== 'weapon' && kind !== 'armour' && kind !== 'accessory' && kind !== 'jewel' && kind !== 'flask' && kind !== 'currency' && kind !== 'gem') kind = 'other';

  const martial = kind === 'weapon' && !!props.aps && (props.dps || 0) > 0;
  // У предмета без свойств (урон, защита) их роль играют сами локальные моды: в фильтры идут они.
  const noProps = !!d.pnpNoProps;
  const preferLocal = kind === 'armour' || martial || (noProps && kind === 'weapon');

  const mods = [];
  if (kind !== 'currency' && kind !== 'gem') {
    for (const [field, domains, source] of MOD_SOURCES) {
      for (const line of d[field] || []) {
        const text = stripMarkup(line).replace(/\s*\n\s*/g, ' ');
        const m = dataIndex.match(line, domains, preferLocal);
        const mod = { text, source, ids: m ? m.ids : [], values: m ? m.values : [], value: m ? scalarValue(m.values) : null, negated: !!m?.negated };
        mod.enText = m ? (enIndex.textOf(m.ids[0]) || text) : text;
        const en = mod.enText.replace(/\s*\(Local\)\s*$/i, '');
        if (source !== 'implicit' && !noProps) {
          if (kind === 'armour' && ARMOUR_LOCAL_RE.test(en) && !/global/i.test(en)) mod.inProps = true;
          if (martial && WEAPON_LOCAL_RE.test(en)) mod.inProps = true;
        }
        if (EXACT_RE.test(en) && mod.value !== null) mod.fixed = true;
        mods.push(mod);
      }
    }
  }

  // Моды руны наследия: из общего списка модов рун берём только те, что даёт она.
  const legacy = kind !== 'currency' && kind !== 'gem' ? legacyKeys(d) : new Set();
  if (legacy.size) {
    // общий список модов рун на вещи; если источник его не дал, берём строки самой руны
    const lines = (d.runeMods && d.runeMods.length ? d.runeMods : []).flatMap((l) => stripMarkup(l).split(/\n/)).map((l) => l.trim()).filter(Boolean);
    const seen = new Set();
    for (const line of lines) {
      const key = normalizeLine(line).key;
      if (!legacy.has(key) || seen.has(key)) continue;
      seen.add(key);
      const m = dataIndex.match(line, ['rune'], preferLocal);
      if (!m) continue;
      mods.push({ text: line, source: 'rune', ids: m.ids, values: m.values, value: scalarValue(m.values), negated: !!m.negated, enText: enIndex.textOf(m.ids[0]) || line, must: true });
    }
  }

  // Готовые статы трейда с нижней границей вместо текста модов (самоцветы Mobalytics).
  if (kind !== 'currency' && kind !== 'gem') {
    for (const st of d.pnpStats || []) {
      const en = enIndex.textOf(st.id) || dataIndex.textOf(st.id);
      if (!en) continue;
      const v = st.min ?? st.max ?? null;
      const text = v === null ? en : en.replace(/#/g, String(v));
      mods.push({ text, source: st.id.split('.')[0], ids: [st.id], values: v === null ? [] : [v], value: v, negated: st.min === undefined && st.max !== undefined, enText: en, fixed: true });
    }
  }

  // Источник знает базу только как slug ("time-lost-diamond"): ищем её среди баз трейда.
  let baseType = d.baseType || d.typeLine || '';
  if (!baseType && d.pnpSlug && tables.types) baseType = typeBySlug(tables.types, d.pnpSlug) || '';

  const augments = (d.socketedItems || [])
    .filter((s) => rarityOf(s) === 'currency')
    .map((s) => ({ name: s.typeLine || s.baseType, icon: s.icon }));

  return {
    uid: d.id, name: d.name || '', typeLine: d.typeLine || baseType, baseType,
    rarity, inventoryId: inv, ilvl: d.ilvl || 0, corrupted: !!d.corrupted, icon: d.icon,
    kind, category, props, mods, martial, augments,
    support: !!d.support, lineage: (!!d.pnpLineage || /LineageSupports|Lineage|Родов/i.test(d.properties?.[0]?.name || '')) && !!d.support,
    tagsText,
  };
}

// Короткое описание билда для весов модов.
export function buildProfile(ctx) {
  const p = { attack: false, spell: false, minion: false, tags: new Set(), phys: 0, ele: 0, chaos: 0, life: 0, es: 0, known: false };
  if (!ctx) return p;
  const ds = ctx.defensiveStats || {};
  p.life = ds.life || 0; p.es = ds.energyShield || 0;
  let best = null;
  for (const s of ctx.skills || []) if (s.dps > 0 && (!best || s.dps > best.dps)) best = s;
  if (best) {
    p.known = true;
    const tags = stripMarkup(String(best.tags || '')).toLowerCase();
    for (const t of tags.split(/[,\s]+/)) if (t) p.tags.add(t);
    p.attack = /attack|атак/.test(tags); p.spell = /spell|чары|заклин/.test(tags); p.minion = /minion|приспешник/.test(tags);
    const dt = best.damageTypes || [];
    p.phys = dt[0] || 0; p.ele = (dt[1] || 0) + (dt[2] || 0) + (dt[3] || 0); p.chaos = dt[4] || 0;
  }
  return p;
}
