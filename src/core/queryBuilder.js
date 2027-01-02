// Построение запросов к трейду: от строгого к мягкому.
import { threshold, normalizeLine } from './statMatcher.js';
import { modWeight } from './weights.js';
import { power } from './similarity.js';

const PROP_SLACK = 0.9;  // запас на руны, которые раздувают свойства надетой вещи (качество учтено отдельно)
const MIN_WEIGHT = 1.5;  // моды слабее в фильтры не идут
const MAX_FILTERS = 9;
const MUST_WEIGHT = 100; // мод, без которого сравнивать вещи бессмысленно (руна наследия)
const MIXED_SHARE = 0.15; // если второго типа урона на оружии меньше этой доли, оно считается чистым
const CORE = 2;          // сколько самых весомых модов держим до последнего

// Трейд считает "сложность" запроса и режет слишком тяжёлые. Без входа на сайт потолок очень низкий.
// Цены сняты замерами: база 20, имя и тип по 5, блок filters 5 + 5 за каждую группу + 5 за каждый фильтр,
// стат в группе "и" 5, группа "количество" 5 + 5 за стат. Гостю дают 50, после входа заметно больше.
export const BUDGET = { guest: 50, auth: 150 };
export function queryCost(q) {
  let c = 20;
  if (q.name) c += 5;
  if (q.type) c += 5;
  const groups = Object.values(q.filters || {}).filter((g) => g?.filters && Object.keys(g.filters).length);
  if (groups.length) c += 5 + groups.reduce((n, g) => n + 5 + 5 * Object.keys(g.filters).length, 0);
  for (const g of q.stats || []) c += g.type === 'and' ? 5 * g.filters.length : 5 + 5 * g.filters.length;
  return c;
}
const filterCost = (f) => (f.ids.length === 1 ? 5 : 5 + 5 * f.ids.length);

const RES_RE = {
  fire: /^#% to fire resistance$/i, cold: /^#% to cold resistance$/i, lightning: /^#% to lightning resistance$/i,
  all: /^#% to all elemental resistances$/i, chaos: /^#% to chaos resistance$/i,
  hybrid: /^#% to (fire|cold|lightning|chaos) and (fire|cold|lightning|chaos) resistances$/i,
};

function statFilter(id, value, pct, negated) {
  const f = { id };
  const thr = threshold(value, pct);
  if (thr !== null && thr !== 0) f.value = (negated || value < 0) ? { max: thr } : { min: thr };
  return f;
}

// Тир мода меняет его вес: верхние тиры и делают цену, нижние почти ничего не стоят.
function tierFactor(m) {
  if (!m.tier || !(m.tiers >= 4)) return 1;
  if (m.tier === 1) return 1.2;
  if (m.tier === 2) return 1.1;
  if (m.tier === 3) return 1;
  if (m.tier <= 5) return 0.85;
  return 0.65;
}

// Превращает моды предмета в список "кандидатов в фильтры" с весами.
export function collectFilters(item, build, pct, hasStat) {
  const out = [];
  let ele = 0, chaos = 0, eleLow = 0, chaosLow = 0; const resTexts = [];
  for (const m of item.mods) {
    if (!m.ids.length || m.inProps) continue;
    const en = m.enText.replace(/\s*\(Local\)\s*$/i, '');
    if (m.source !== 'implicit' && m.value !== null) {
      // нижняя граница суммы сопротивлений: у каждой строки свой тир, без тира берём общий процент
      const low = m.value * Math.max(pct, m.floorPct || 0) / 100;
      if (RES_RE.fire.test(en) || RES_RE.cold.test(en) || RES_RE.lightning.test(en)) { ele += m.value; eleLow += low; resTexts.push(m.text); continue; }
      if (RES_RE.all.test(en)) { ele += m.value * 3; eleLow += low * 3; resTexts.push(m.text); continue; }
      if (RES_RE.chaos.test(en)) { chaos += m.value; chaosLow += low; resTexts.push(m.text); continue; }
      const h = en.match(RES_RE.hybrid);
      if (h) { for (const part of [h[1], h[2]]) { if (part.toLowerCase() === 'chaos') { chaos += m.value; chaosLow += low; } else { ele += m.value; eleLow += low; } } resTexts.push(m.text); continue; }
    }
    const weight = m.must ? MUST_WEIGHT : Math.round(modWeight(en, build) * (m.source === 'implicit' ? 0.5 : 1) * tierFactor(m) * 100) / 100;
    // Два мода с одним и тем же статом (префикс и крафт, например) трейд складывает: и мы ищем по сумме.
    const twin = m.value !== null ? out.find((f) => f.source === m.source && f.value !== null && !f.fixed === !m.fixed && f.ids.join() === m.ids.join()) : null;
    if (twin) {
      const lowSum = twin.value * Math.max(pct, twin.floorPct || 0) + m.value * Math.max(pct, m.floorPct || 0);
      twin.value += m.value; twin.text += ` + ${m.text}`; twin.weight = Math.max(twin.weight, weight);
      twin.floorPct = twin.value ? lowSum / twin.value : twin.floorPct;
      if (m.tier && (!twin.tier || m.tier < twin.tier)) { twin.tier = m.tier; twin.tiers = m.tiers; } // подписываем лучший из сложенных тиров
      continue;
    }
    out.push({ ids: m.ids, value: m.value, negated: m.negated, weight, text: m.text, source: m.source, fixed: m.fixed, must: !!m.must, floorPct: m.floorPct, tier: m.tier, tiers: m.tiers });
  }
  if (ele > 0) {
    const id = 'pseudo.pseudo_total_elemental_resistance';
    if (hasStat(id)) out.push({ ids: [id], value: ele, weight: Math.round(Math.min(7.5, 3 + ele / 22) * 100) / 100, text: `+${ele}% total Elemental Resistance`, source: 'pseudo', pseudo: 'ele', floorPct: 100 * eleLow / ele });
  }
  if (chaos > 0) {
    const id = 'pseudo.pseudo_total_chaos_resistance';
    if (hasStat(id)) out.push({ ids: [id], value: chaos, weight: Math.round(Math.min(7, 3.5 + chaos / 12) * 100) / 100, text: `+${chaos}% total Chaos Resistance`, source: 'pseudo', pseudo: 'chaos', floorPct: 100 * chaosLow / chaos });
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.filter((f) => f.weight >= MIN_WEIGHT).slice(0, MAX_FILTERS);
}

function statGroups(required, optional, optionalMin, pct) {
  const groups = [];
  const and = { type: 'and', filters: [] };
  // у готового стата значение уже нижняя граница; у мода с известным тиром граница — низ этого тира,
  // то есть ищем "такой же тир или лучше", а не "на пятую часть хуже"
  const pctOf = (f) => (f.fixed ? 100 : Math.min(100, Math.max(pct, f.floorPct || 0)));
  for (const f of required) {
    if (f.ids.length === 1) and.filters.push(statFilter(f.ids[0], f.value, pctOf(f), f.negated));
    else groups.push({ type: 'count', value: { min: 1 }, filters: f.ids.map((id) => statFilter(id, f.value, pctOf(f), f.negated)) });
  }
  groups.unshift(and);
  if (optional.length && optionalMin > 0) {
    groups.push({ type: 'count', value: { min: optionalMin }, filters: optional.map((f) => statFilter(f.ids[0], f.value, pctOf(f), f.negated)) });
  }
  return groups;
}

function baseQuery(item, settings, pct, opts = {}) {
  const q = { status: { option: settings.status || 'securable' }, stats: [] };
  const filters = {};
  if (item.rarity === 'unique') {
    if (item.name) q.name = item.name;
    if (item.baseType) q.type = item.baseType;
  } else if ((opts.byType || !item.category) && item.baseType) {
    q.type = item.baseType;
    if (!opts.noRarity) filters.type_filters = { filters: { rarity: { option: 'nonunique' } } };
  } else if (!item.category) {
    if (!opts.noRarity) filters.type_filters = { filters: { rarity: { option: 'nonunique' } } };
  } else {
    filters.type_filters = { filters: { category: { option: item.category }, ...(opts.noRarity ? {} : { rarity: { option: 'nonunique' } }) } };
  }
  if (Object.keys(filters).length) q.filters = filters;
  return q;
}

// Гостевой режим: набираем самые весомые моды, пока запрос влезает в потолок сложности.
function fitStats(q, F, limit, pct, budget) {
  const used = [];
  let cost = queryCost({ ...q, stats: [] });
  for (const f of F) {
    if (used.length >= limit) break;
    const fc = filterCost(f);
    if (cost + fc > budget) continue;
    used.push(f); cost += fc;
  }
  q.stats = statGroups(used, [], 0, pct);
  return used.length;
}

function pushStep(steps, query, meta) {
  const key = JSON.stringify(query);
  if (steps.some((s) => s.key === key)) return;
  steps.push({ key, query, ...meta });
}

function trimSteps(steps, max) {
  if (steps.length <= max) return steps;
  return [...steps.slice(0, max - 1), steps[steps.length - 1]];
}

// Итоговое свойство вещи как ещё один кандидат в фильтры. Так вещи и ищут руками: у брони смотрят не на
// отдельные моды защиты, а на то, сколько её на вещи в сумме; у оружия на урон в секунду: общий, если на нём
// намешаны физика и стихии, и своего типа, если оно чистое.
// Трейд сравнивает защиту и урон так, будто качество у вещи не ниже 20%. Приводим свойства вещи к тому же виду,
// иначе вещь без качества искалась бы на пятую часть слабее, чем она есть.
export function tradeProps(p = {}) {
  const q = p.quality || 0;
  const k = q < 20 ? 1.2 / (1 + q / 100) : 1;
  const pd = (p.pdps || 0) * k; const ed = p.edps || 0;
  const cd = (p.chaos || 0) * (p.aps || 0);
  const total = p.aps ? pd + ed + cd : (p.dps || 0);
  return { armour: (p.armour || 0) * k, evasion: (p.evasion || 0) * k, es: (p.es || 0) * k, block: p.block || 0, spirit: p.spirit || 0, pdps: pd, edps: ed, dps: total };
}

// Вклад строки сопротивлений в суммарные: { ele, chaos }.
export function resParts(en, value) {
  const t = String(en || '').replace(/\s*\(Local\)\s*$/i, '');
  if (RES_RE.fire.test(t) || RES_RE.cold.test(t) || RES_RE.lightning.test(t)) return { ele: value, chaos: 0 };
  if (RES_RE.all.test(t)) return { ele: value * 3, chaos: 0 };
  if (RES_RE.chaos.test(t)) return { ele: 0, chaos: value };
  const h = t.match(RES_RE.hybrid);
  if (!h) return { ele: 0, chaos: 0 };
  const out = { ele: 0, chaos: 0 };
  for (const part of [h[1], h[2]]) { if (part.toLowerCase() === 'chaos') out.chaos += value; else out.ele += value; }
  return out;
}

function propCandidate(item, pct, lean) {
  const p = tradeProps(item.props);
  const k = pct / 100 * PROP_SLACK;
  const eq = {}; const target = {}; let weight = 0; let text = '';
  if (item.kind === 'armour') {
    const defs = [['ar', p.armour, 'Armour'], ['ev', p.evasion, 'Evasion'], ['es', p.es, 'Energy Shield']].filter((d) => d[1]).sort((a, b) => b[1] - a[1]);
    // когда запрос должен быть коротким, берём только главную защиту
    for (const [id, v] of lean ? defs.slice(0, 1) : defs) eq[id] = { min: Math.floor(v * k) };
    for (const [id, v] of defs) target[id] = v;
    if (p.block && !lean) eq.block = { min: Math.floor(p.block * k) };
    if (defs.length) { weight = 6.5; text = defs.map((d) => `${d[2]} ${Math.round(d[1])}`).join(', '); }
  } else if (item.martial) {
    // Чистое оружие ищем по своему типу урона, смешанное по общему: у лука с физикой и стихиями
    // цену делает сумма, а не большая из половин.
    const pd = p.pdps || 0; const ed = p.edps || 0; const total = p.dps || pd + ed;
    const minor = Math.min(pd, ed);
    if (total > 0 && minor < total * MIXED_SHARE) {
      const phys = pd >= ed;
      eq[phys ? 'pdps' : 'edps'] = { min: Math.floor((phys ? pd : ed) * k) }; target[phys ? 'pdps' : 'edps'] = phys ? pd : ed;
      text = `${phys ? 'Physical' : 'Elemental'} DPS ${Math.round(phys ? pd : ed)}`;
    } else if (total > 0) { eq.dps = { min: Math.floor(total * k) }; target.dps = total; text = `DPS ${Math.round(total)}`; }
    weight = 9.5;
  }
  if (p.spirit && item.kind === 'weapon' && (!lean || !Object.keys(eq).length)) {
    eq.spirit = { min: Math.floor(p.spirit * k) };
    if (!weight) { weight = 8; text = `Spirit ${p.spirit}`; }
  }
  return Object.keys(eq).length ? { prop: true, eq, target, floor: k, weight, text, ids: [] } : null;
}

// Редкие, волшебные и обычные вещи. Механизм один для всех: кандидаты в фильтры (моды и итоговое свойство)
// выстраиваются по весу, в запрос идёт столько самых весомых, сколько трейд пропускает, а дальше запрос
// ослабляется с конца: сначала "любой один мод может отсутствовать", потом половина, потом только главное.
// Вход на трейде меняет лишь потолок сложности, то есть сколько кандидатов влезает.
export function planRare(item, build, settings, hasStat, tier = 'auth', hasType = null, authBudget = BUDGET.auth) {
  const pct = settings.minRollPct;
  const guest = tier === 'guest';
  const budget = guest ? BUDGET.guest : authBudget;
  const F = collectFilters(item, build, pct, hasStat);
  const n = F.length;
  const prop = propCandidate(item, pct, guest);
  const C = [...F, ...(prop ? [prop] : [])].sort((a, b) => b.weight - a.weight);
  const must = F.filter((f) => f.must);
  const onlyType = item.kind === 'jewel' || item.kind === 'flask' || item.kind === 'other' || !item.category;
  const steps = [];

  const make = (base, req, opt = [], optMin = 0) => {
    const q = baseQuery(item, settings, pct, base);
    const pr = req.find((c) => c.prop);
    if (pr) q.filters = { ...(q.filters || {}), equipment_filters: { filters: pr.eq } };
    q.stats = statGroups(req.filter((c) => !c.prop), opt, optMin, pct);
    return q;
  };
  const fits = (q) => queryCost(q) <= budget;
  // k самых весомых кандидатов, которые помещаются в потолок сложности
  const pack = (base, k) => {
    const req = [];
    for (const c of C) {
      if (req.length >= k) break;
      if (fits(make(base, [...req, c]))) req.push(c);
    }
    return req;
  };
  const usedOf = (req, extra = 0) => req.filter((c) => !c.prop).length + extra;
  const add = (q, meta) => { if (fits(q)) pushStep(steps, q, { total: n, ...meta }); };

  // Основа запроса: класс вещи (база неважна, её роль играют защита или урон). У самоцветов, фляг и прочего
  // без класса основа одна: сама база. Гостю точная база обходится дешевле класса, и с ней влезает больше модов,
  // поэтому сначала пробуем её, но только пока она даёт взять больше, чем класс.
  const wide = { byType: onlyType, noRarity: guest };
  const kWide = pack(wide, MAX_FILTERS + 1).length;
  const typeOk = !hasType || hasType(item.baseType);
  if (guest && !onlyType && typeOk && item.baseType) {
    const exact = { byType: true, noRarity: true };
    const kExact = pack(exact, MAX_FILTERS + 1).length;
    for (let k = kExact; k > kWide && k >= kExact - 1 && k >= 1; k--) { const req = pack(exact, k); add(make(exact, req), { used: usedOf(req) }); }
  }
  if (kWide) {
    const all = pack(wide, kWide);
    add(make(wide, all), { used: usedOf(all) });
    const core = pack(wide, Math.min(kWide, must.length + CORE));
    // необязательная часть: одиночные статы из набранных (итоговое свойство остаётся обязательным)
    const rest = all.filter((c) => !core.includes(c) && !c.prop && c.ids.length === 1);
    const keep = all.filter((c) => !rest.includes(c));
    const r = rest.length;
    const counted = r >= 2 && fits(make(wide, keep, rest, r - 1));
    if (counted) {
      add(make(wide, keep, rest, r - 1), { used: usedOf(keep, r - 1) });
      if (r >= 4) add(make(wide, keep, rest, Math.ceil(r / 2)), { used: usedOf(keep, Math.ceil(r / 2)) });
    } else {
      // группа "количество" в потолок не влезла (гость) или собирать её не из чего: убираем по одному моду с конца
      for (let k = kWide - 1; k > core.length; k--) { const req = pack(wide, k); add(make(wide, req), { used: usedOf(req) }); }
    }
    add(make(wide, core), { used: usedOf(core) });
    const top = pack(wide, must.length + 1);
    add(make(wide, top), { used: usedOf(top) });
  }
  // моды могли исчезнуть из игры (старая лига): последний шанс — любая половина главных модов
  const loose = F.filter((f) => !f.must && f.ids.length === 1).slice(0, guest ? 3 : MAX_FILTERS);
  if (loose.length >= 3 && item.kind !== 'flask') {
    const min = Math.max(1, Math.floor(loose.length / 2));
    add(make({ byType: onlyType, noRarity: guest }, must, loose, min), { used: must.length + min, anyOf: true });
  }
  // пол цены: только итоговое свойство (и обязательные моды, если они есть), потом совсем голая основа
  const floorBase = { byType: onlyType, noRarity: false };
  if (prop) {
    const q = make(floorBase, [...must, prop]);
    if (fits(q)) pushStep(steps, q, { used: must.length, total: n, propsOnly: true });
    else add(make({ ...floorBase, noRarity: true }, [...must, prop]), { used: must.length, propsOnly: true });
  }
  if (must.length) add(make({ byType: onlyType, noRarity: guest }, must), { used: must.length });
  if (!prop && !must.length && (!n || item.kind === 'flask')) add(make({ byType: onlyType || item.kind === 'flask', noRarity: guest }, []), { used: 0, propsOnly: true });
  const max = item.kind === 'flask' ? Math.min(2, settings.maxSteps) : settings.maxSteps;
  return { steps: trimSteps(steps, Math.max(1, max)), filters: F, prop: prop ? { text: prop.text, weight: prop.weight, target: prop.target, floor: prop.floor } : null, tier: guest ? 'guest' : 'auth' };
}

// Поиск аналогов по силе. Обычный запрос требует те же моды, а этот считает взвешенную сумму: каждый мод вещи
// стоит столько очков, сколько весит для билда, и лот проходит, если набрал не меньше очков, чем сама вещь
// на нижних границах своих тиров. Недостающий мод лот может покрыть избытком другого, поэтому находятся вещи
// той же силы, которые продавцы оценили дешевле. Обязательными остаются только руны наследия, уровни умений
// и итоговое свойство (урон в секунду или защита).
const ALIKE_MIN_MODS = 2;
// core: сколько самых весомых модов сделать обязательными. Без них в выдачу лезут лоты, набравшие сумму одной
// жизнью и сопротивлениями; с ними остаются вещи с теми же главными модами и той же общей силой.
export function planAlike(item, build, settings, hasStat, tier = 'auth', authBudget = BUDGET.auth, core = 0) {
  if (item.rarity === 'unique' || !item.category || !['weapon', 'armour', 'accessory'].includes(item.kind)) return null;
  const guest = tier !== 'auth';
  const budget = guest ? BUDGET.guest : authBudget;
  const pct = settings.minRollPct;
  const F = collectFilters(item, build, pct, hasStat);
  const floorOf = (f) => (f.fixed ? 100 : Math.min(100, Math.max(pct, f.floorPct || 0)));
  const must = F.filter((f) => f.must || f.fixed);
  const pool = F.filter((f) => !must.includes(f) && f.ids.length >= 1 && f.value > 0 && !f.negated).sort((a, b) => b.weight - a.weight).slice(0, MAX_FILTERS);
  // Гостю трейд пропускает только короткие запросы: вместо класса вещи берём точную базу (она дешевле) и
  // обходимся без итогового свойства. Оружию без урона в секунду такой поиск не годится, его гостю не предлагаем.
  if (guest && (item.martial || !item.baseType)) return null;
  const prop = guest ? null : propCandidate(item, pct, false);
  const make = (list) => {
    const q = baseQuery(item, settings, pct, { byType: guest, noRarity: guest });
    if (prop) q.filters = { ...(q.filters || {}), equipment_filters: { filters: prop.eq } };
    const and = { type: 'and', filters: [] };
    q.stats = [and];
    for (const f of [...must, ...list.slice(0, core)]) {
      if (f.ids.length === 1) and.filters.push(statFilter(f.ids[0], f.value, floorOf(f), f.negated));
      else q.stats.push({ type: 'count', value: { min: 1 }, filters: f.ids.map((id) => statFilter(id, f.value, floorOf(f), f.negated)) });
    }
    // вес стата: очки за единицу значения, чтобы вещь целиком набирала сумму весов своих модов
    // вес в квадрате: главные моды решают, проходные почти не влияют (так же считается сверка лотов)
    const ws = list.map((f) => ({ f, w: Math.max(0.01, Math.round(power(f.weight) / f.value * 1000) / 100) }));
    const min = Math.floor(ws.reduce((sum, x) => sum + x.w * x.f.value * floorOf(x.f) / 100, 0));
    // у мода с несколькими вариантами стата на трейде в сумму идёт любой из них
    q.stats.push({ type: 'weight2', value: { min }, filters: ws.flatMap((x) => x.f.ids.map((id) => ({ id, value: { weight: x.w } }))) });
    return q;
  };
  for (let k = pool.length; k >= ALIKE_MIN_MODS; k--) {
    const q = make(pool.slice(0, k));
    if (queryCost(q) <= budget) return { query: q, used: k, total: pool.length };
  }
  return null;
}

// Шаблон мода уника из экономики poe.ninja: "(10-24)% increased ..." -> ключ и признак разброса.
function uniqueTemplates(line) {
  const out = new Map();
  for (const m of [...(line?.explicitModifiers || [])]) {
    const ranged = /\(-?\d+(?:\.\d+)?\s*[-–—]+\s*-?\d+(?:\.\d+)?\)/.test(m.text);
    const text = m.text.replace(/\((-?\d+(?:\.\d+)?)\s*[-–—]+\s*-?\d+(?:\.\d+)?\)/g, '$1');
    out.set(normalizeLine(text).key, { ranged, optional: !!m.optional });
  }
  return out;
}

// Уники: имя + база, в фильтры идут только моды с разбросом значений и вариативные.
export function planUnique(item, build, settings, hasStat, ninjaLine, tier = 'auth', authBudget = BUDGET.auth) {
  const pct = settings.minRollPct;
  const tpl = uniqueTemplates(ninjaLine);
  const F = [];
  for (const m of item.mods) {
    if (!m.ids.length || m.source === 'implicit') continue;
    const t = tpl.get(normalizeLine(m.text).key);
    let rolls;
    if (tpl.size) rolls = !!t && (t.ranged || t.optional);
    else rolls = m.value !== null; // про уник ничего не известно: считаем, что числа роллятся
    if (!rolls) continue;
    const en = m.enText.replace(/\s*\(Local\)\s*$/i, '');
    F.push({ ids: m.ids, value: t && !t.ranged ? null : m.value, negated: m.negated, weight: modWeight(en, build) + (t?.optional ? 3 : 0), text: m.text, source: m.source, optional: !!t?.optional, fixed: m.fixed });
  }
  F.sort((a, b) => b.weight - a.weight);
  const budget = tier === 'guest' ? BUDGET.guest : authBudget;
  const steps = [];
  const blank = () => baseQuery(item, settings, pct);
  // сколько модов влезает в потолок сложности вместе с именем и базой
  const fit = (list) => { const q = blank(); const k = fitStats(q, list, MAX_FILTERS, pct, budget); return { q, k }; };
  const full = fit(F);
  const use = F.slice(0, Math.max(full.k, 0));
  if (full.k) {
    pushStep(steps, full.q, { used: full.k, total: F.length });
    if (full.k > 2) { const h = fit(F.slice(0, Math.ceil(full.k / 2))); pushStep(steps, h.q, { used: h.k, total: F.length }); }
    const opt = F.filter((f) => f.optional);
    if (opt.length && opt.length < full.k) { const o = fit(opt); if (o.k) pushStep(steps, o.q, { used: o.k, total: F.length }); }
  }
  const q = blank(); q.stats = [{ type: 'and', filters: [] }];
  pushStep(steps, q, { used: 0, total: F.length, nameOnly: true });
  return { steps: trimSteps(steps, Math.max(1, Math.min(settings.maxSteps, 4))), filters: F.slice(0, MAX_FILTERS), tier };
}
