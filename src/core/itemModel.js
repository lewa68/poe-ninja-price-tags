// Разбор предмета из JSON poe.ninja (формат как у API GGG) в удобную модель.
import { stripMarkup, scalarValue, normalizeLine, templateKey } from './statMatcher.js';
import { tagsFor, classRank, inferTier, calcWeapon } from './tiers.js';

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
const LEGACY_NAME_RE = /^(legacy of |наследие )|aldur.s legacy|наследие альдура/i;
const LEGACY_HINT_RE = /aldur.s legacy|наследие альдура/i;
// Руны в гнёздах вещи: название, строки модов (без названия класса вещи) и признак руны наследия.
function socketedRunes(d) {
  const out = [];
  for (const s of d.socketedItems || []) {
    if (!s || rarityOf(s) !== 'currency') continue;
    const name = stripMarkup(s.typeLine || s.baseType || s.name || '').trim();
    let hint = LEGACY_NAME_RE.test(name);
    if (!hint) { try { hint = LEGACY_HINT_RE.test(JSON.stringify([s.properties, s.descrText, s.secDescrText, s.limit, s.requirements, s.flavourText])); } catch { hint = false; } }
    const keys = new Set();
    for (const raw of [...(s.explicitMods || []), ...(s.runeMods || []), ...(s.enchantMods || []), ...(s.implicitMods || [])]) {
      for (const part of stripMarkup(raw).split(/\n/)) {
        // "Bows: 50% increased Attack Speed" -> сам мод без названия класса вещи
        const line = part.replace(/^[^:\d+\-−–%]{2,40}:\s+/, '').trim();
        if (line) keys.add(normalizeLine(line).key);
      }
    }
    out.push({ name, hint, keys });
  }
  return out;
}

// Помечает обязательными моды рун, которые нельзя купить отдельно (isBound решает, какие это руны).
// Строки берутся из общего списка модов рун на вещи. Если руна своих строк не назвала, ей достаются те,
// на которые не претендует ни одна обычная руна.
export function applyBoundRunes(item, isBound, tables) {
  const runes = item.runes || [];
  const bound = runes.filter((r) => isBound(r));
  if (!bound.length || !(item.runeLines || []).length) return 0;
  const free = new Set(); for (const r of runes) if (!bound.includes(r)) for (const k of r.keys) free.add(k);
  const own = new Set(); for (const r of bound) for (const k of r.keys) own.add(k);
  const claimed = item.runeLines.some((l) => own.has(l.key));
  let n = 0;
  for (const l of item.runeLines) {
    const mine = claimed ? own.has(l.key) : !free.has(l.key);
    if (!mine || item.mods.some((m) => m.must && m.runeKey === l.key)) continue;
    const m = tables.dataIndex.match(l.text, ['rune'], item.kind === 'armour' || item.martial);
    if (!m) continue;
    item.mods.push({ text: l.text, source: 'rune', ids: m.ids, values: m.values, value: scalarValue(m.values), negated: !!m.negated, enText: tables.enIndex.textOf(m.ids[0]) || l.text, must: true, runeKey: l.key });
    n++;
  }
  return n;
}

// Тиры модов. Источник (poe.ninja) называет каждый мод вещи по внутреннему имени ("IncreasedLife8") и даёт
// выпавшие числа, таблица тиров знает диапазон этого тира. Отсюда для каждой строки вещи получаем:
// какую долю от её значения составляет нижняя граница тира (floorPct) и какой это тир по счёту.
// Доля, а не само число: качество и катализаторы раздувают значение на вещи, а граница тира дана без них.
const TIER_GROUPS = ['explicit', 'fractured', 'desecrated', 'crafted'];
function tierLines(d, tiers, tags) {
  const acc = new Map();
  if (!tiers || !d.mods || typeof d.mods !== 'object') return acc;
  for (const grp of TIER_GROUPS) {
    for (const mm of d.mods[grp] || []) {
      const t = mm && mm.stats && tiers.m[mm.id];
      if (!t) continue;
      const [, , stats, lines] = t;
      const cr = classRank(tiers, mm.id, tags);
      for (const line of lines) {
        if (line.length < 2) continue;
        let act = 0; let fl = 0; let ok = true;
        for (const si of line.slice(1)) {
          const st = stats[si]; let a = mm.stats?.[st[0]];
          if (typeof a !== 'number' || a <= 0 || st[1] <= 0) { ok = false; break; }
          // число может прийти уже пересчитанным в единицы текста (в секунду вместо минуты): возвращаем к единицам таблицы
          if (st[3] && a < st[1] / 2 && a * st[3] <= st[2] * 1.5) a *= st[3];
          act += a; fl += Math.min(st[1], a);
        }
        if (!ok || act <= 0) continue;
        const k = `${grp}|${tiers.k[line[0]]}`;
        const e = acc.get(k) || { act: 0, fl: 0, rank: Infinity, count: 1 };
        e.act += act; e.fl += fl;
        if (cr.rank < e.rank) { e.rank = cr.rank; e.count = cr.count; }
        acc.set(k, e);
      }
    }
  }
  return acc;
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
  if (d.pnpProps) Object.assign(props, d.pnpProps); // источник отдаёт свойства готовыми числами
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

  let martial = kind === 'weapon' && !!props.aps && (props.dps || 0) > 0;
  // У предмета без свойств (урон, защита) их роль играют сами локальные моды: в фильтры идут они.
  const noProps = !!d.pnpNoProps;
  const preferLocal = kind === 'armour' || martial || (noProps && kind === 'weapon');

  const mods = [];
  const tiered = kind !== 'currency' && kind !== 'gem' && rarity !== 'unique' && !!tables.tiers;
  const tags = tiered ? tagsFor(category, props) : null;
  const tierMap = tiered ? tierLines(d, tables.tiers, tags) : new Map();
  // Источник без выпавших чисел по каждому моду (Mobalytics): тир определяем по значению строки.
  const byValue = tiered && !tierMap.size;
  const prefer = byValue ? new Set(TIER_GROUPS.flatMap((g) => (d.mods?.[g] || []).map((x) => x && x.id).filter(Boolean))) : null;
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
        if (m && tierMap.size && mod.value !== null && mod.value > 0) {
          const enTpl = enIndex.textOf(m.ids[0]);
          const ti = tierMap.get(`${source}|${enTpl ? templateKey(enTpl) : m.key}`) || tierMap.get(`${source}|${m.key}`);
          if (ti) { mod.floorPct = Math.min(100, 100 * ti.fl / ti.act); mod.tier = ti.rank + 1; mod.tiers = ti.count; }
        } else if (m && byValue && source === 'explicit' && m.values.length && !m.negated) {
          const enTpl = enIndex.textOf(m.ids[0]);
          const ti = (enTpl && inferTier(tables.tiers, templateKey(enTpl), m.values, tags, prefer)) || inferTier(tables.tiers, m.key, m.values, tags, prefer);
          if (ti) {
            mod.floorPct = Math.min(100, 100 * ti.fl / ti.act);
            if (ti.rank !== undefined) { mod.tier = ti.rank + 1; mod.tiers = ti.count; }
          }
        }
        mods.push(mod);
      }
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

  const equip = kind !== 'currency' && kind !== 'gem';
  const runes = equip ? socketedRunes(d) : [];

  // Источник не показывает урон оружия (Mobalytics): считаем урон в секунду сами и ищем по нему, как на poe.ninja.
  if (noProps && kind === 'weapon' && rarity !== 'unique' && !martial && tables.tiers?.b) {
    const w = calcWeapon(tables.tiers, baseType, category, mods, d.pnpQuality || 0, runes.map((r) => r.name));
    if (w) { Object.assign(props, w.props, { quality: d.pnpQuality || 0 }); martial = true; for (const m of w.used) m.inProps = true; }
  }
  const runeLines = equip ? (d.runeMods || []).flatMap((l) => stripMarkup(l).split(/\n/)).map((l) => l.trim()).filter(Boolean).map((text) => ({ text, key: normalizeLine(text).key })) : [];

  const augments = (d.socketedItems || [])
    .filter((s) => rarityOf(s) === 'currency')
    .map((s) => ({ name: s.typeLine || s.baseType, icon: s.icon }));

  const item = {
    uid: d.id, name: d.name || '', typeLine: d.typeLine || baseType, baseType,
    rarity, inventoryId: inv, ilvl: d.ilvl || 0, corrupted: !!d.corrupted, icon: d.icon,
    kind, category, props, mods, martial, augments,
    runes, runeLines,
    support: !!d.support, lineage: (!!d.pnpLineage || /LineageSupports|Lineage|Родов/i.test(d.properties?.[0]?.name || '')) && !!d.support,
    tagsText,
  };
  // руну наследия видно уже по названию; остальные непродаваемые руны найдёт оценщик по экономике
  applyBoundRunes(item, (r) => r.hint, tables);
  return item;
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
