// Построение запросов к трейду: от строгого к мягкому.
import { threshold, normalizeLine } from './statMatcher.js';
import { modWeight } from './weights.js';

const PROP_SLACK = 0.85; // запас на качество и руны, которые раздувают свойства надетой вещи
const MIN_WEIGHT = 1.5;  // моды слабее в фильтры не идут
const MAX_FILTERS = 9;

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

// Превращает моды предмета в список "кандидатов в фильтры" с весами.
export function collectFilters(item, build, pct, hasStat) {
  const out = [];
  let ele = 0, chaos = 0; const resTexts = [];
  for (const m of item.mods) {
    if (!m.ids.length || m.inProps) continue;
    const en = m.enText.replace(/\s*\(Local\)\s*$/i, '');
    if (m.source !== 'implicit' && m.value !== null) {
      if (RES_RE.fire.test(en) || RES_RE.cold.test(en) || RES_RE.lightning.test(en)) { ele += m.value; resTexts.push(m.text); continue; }
      if (RES_RE.all.test(en)) { ele += m.value * 3; resTexts.push(m.text); continue; }
      if (RES_RE.chaos.test(en)) { chaos += m.value; resTexts.push(m.text); continue; }
      const h = en.match(RES_RE.hybrid);
      if (h) { for (const part of [h[1], h[2]]) { if (part.toLowerCase() === 'chaos') chaos += m.value; else ele += m.value; } resTexts.push(m.text); continue; }
    }
    const weight = modWeight(en, build) * (m.source === 'implicit' ? 0.5 : 1);
    // Два мода с одним и тем же статом (префикс и крафт, например) трейд складывает: и мы ищем по сумме.
    const twin = m.value !== null ? out.find((f) => f.source === m.source && f.value !== null && !f.fixed === !m.fixed && f.ids.join() === m.ids.join()) : null;
    if (twin) { twin.value += m.value; twin.text += ` + ${m.text}`; twin.weight = Math.max(twin.weight, weight); continue; }
    out.push({ ids: m.ids, value: m.value, negated: m.negated, weight, text: m.text, source: m.source, fixed: m.fixed });
  }
  if (ele > 0) {
    const id = 'pseudo.pseudo_total_elemental_resistance';
    if (hasStat(id)) out.push({ ids: [id], value: ele, weight: Math.round(Math.min(7.5, 3 + ele / 22) * 100) / 100, text: `+${ele}% total Elemental Resistance`, source: 'pseudo', pseudo: 'ele' });
  }
  if (chaos > 0) {
    const id = 'pseudo.pseudo_total_chaos_resistance';
    if (hasStat(id)) out.push({ ids: [id], value: chaos, weight: Math.round(Math.min(7, 3.5 + chaos / 12) * 100) / 100, text: `+${chaos}% total Chaos Resistance`, source: 'pseudo', pseudo: 'chaos' });
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.filter((f) => f.weight >= MIN_WEIGHT).slice(0, MAX_FILTERS);
}

function statGroups(required, optional, optionalMin, pct) {
  const groups = [];
  const and = { type: 'and', filters: [] };
  const pctOf = (f) => (f.fixed ? 100 : pct); // у готового стата значение уже нижняя граница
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
  if (item.rarity !== 'unique' && !opts.noProps) {
    const eq = {};
    const k = pct / 100 * PROP_SLACK;
    const p = item.props;
    if (item.kind === 'armour') {
      const defs = [['ar', p.armour], ['ev', p.evasion], ['es', p.es]].filter((d) => d[1]).sort((a, b) => b[1] - a[1]);
      // в гостевом режиме берём только главную защиту
      for (const [id, v] of opts.mainProp ? defs.slice(0, 1) : defs) eq[id] = { min: Math.floor(v * k) };
      if (p.block && !opts.mainProp) eq.block = { min: Math.floor(p.block * k) };
    } else if (item.martial) {
      if (p.dps) eq.dps = { min: Math.floor(p.dps * k) };
      if (!opts.mainProp && p.pdps && p.pdps >= p.dps * 0.6) eq.pdps = { min: Math.floor(p.pdps * k) };
    }
    if (!opts.mainProp && p.spirit && item.kind === 'weapon') eq.spirit = { min: Math.floor(p.spirit * k) };
    if (Object.keys(eq).length) filters.equipment_filters = { filters: eq };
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

function planGuestRare(item, F, settings, hasType) {
  const pct = settings.minRollPct;
  const n = F.length;
  const budget = BUDGET.guest;
  const onlyType = item.kind === 'jewel' || item.kind === 'flask' || item.kind === 'other' || !item.category;
  const hasProps = item.kind === 'armour' || item.martial;
  const steps = [];
  const add = (opts, limit, meta = {}) => {
    const q = baseQuery(item, settings, pct, { noRarity: true, mainProp: true, ...opts });
    const used = limit > 0 ? fitStats(q, F, limit, pct, budget) : (q.stats = [{ type: 'and', filters: [] }], 0);
    if (limit > 0 && !used) return;
    if (queryCost(q) > budget) return;
    pushStep(steps, q, { used, total: n, ...meta });
  };
  const fitCount = (opts) => { const q = baseQuery(item, settings, pct, { noRarity: true, mainProp: true, ...opts }); return fitStats(q, F, 9, pct, budget); };
  // лесенка: точная база и сколько влезет модов -> на мод меньше -> любая база этого класса -> всё меньше модов
  // трейд может не знать базу (старая или переименованная): тогда ищем только по классу
  const typeOk = onlyType || !hasType || hasType(item.baseType);
  const kT = typeOk ? fitCount({ byType: true }) : 0;
  const kC = onlyType ? 0 : fitCount({ byType: false });
  for (let k = kT; k >= 1 && k > kC && (onlyType || k >= kT - 1); k--) add({ byType: true }, k);
  for (let k = kC; k >= 1; k--) add({ byType: false }, k);
  // у брони свойство защиты съедает место трёх модов: пробуем и вариант без него, только по модам
  if (item.kind === 'armour' && !onlyType) for (let k = Math.min(3, n); k >= 2; k--) add({ byType: false, noProps: true }, k);
  // моды могли исчезнуть из игры (старая лига): последний шанс — любой из трёх главных модов
  if (onlyType && n >= 3 && item.kind !== 'flask') {
    const top = F.filter((f) => f.ids.length === 1).slice(0, 3); // четыре стата в группе трейд гостю уже не прощает
    const q = baseQuery(item, settings, pct, { byType: true, noRarity: true, noProps: true });
    const min = Math.max(1, Math.floor(top.length / 2));
    q.stats = statGroups([], top, min, pct);
    if (top.length >= 2 && queryCost(q) <= budget) pushStep(steps, q, { used: min, total: n, anyOf: true });
  }
  if (hasProps) {
    const q = baseQuery(item, settings, pct, { byType: onlyType, noRarity: false, mainProp: true });
    q.stats = [{ type: 'and', filters: [] }];
    if (queryCost(q) > budget) add({ byType: onlyType }, 0, { propsOnly: true });
    else pushStep(steps, q, { used: 0, total: n, propsOnly: true });
  } else if (!n || item.kind === 'flask') {
    add({ byType: onlyType || item.kind === 'flask', noProps: true }, 0, { propsOnly: true });
  }
  const max = item.kind === 'flask' ? Math.min(2, settings.maxSteps) : settings.maxSteps;
  return { steps: trimSteps(steps, Math.max(1, max)), filters: F, tier: 'guest' };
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

// Редкие, волшебные и обычные вещи: экипировка, самоцветы.
export function planRare(item, build, settings, hasStat, tier = 'auth', hasType = null, authBudget = BUDGET.auth) {
  const pct = settings.minRollPct;
  const F = collectFilters(item, build, pct, hasStat);
  const n = F.length;
  if (tier === 'guest') return planGuestRare(item, F, settings, hasType);
  const byType = item.kind === 'jewel' || item.kind === 'flask' || item.kind === 'other';
  const steps = [];
  const mk = (required, optional, optMin) => {
    const q = baseQuery(item, settings, pct, { byType });
    q.stats = statGroups(required, optional, optMin, pct);
    return q;
  };
  if (n) {
    const core = F.slice(0, Math.min(2, n));
    const rest = F.slice(core.length);
    const r = rest.length;
    pushStep(steps, mk(F, [], 0), { used: n, total: n });
    if (r >= 1) pushStep(steps, mk(core, rest, r - 1), { used: core.length + r - 1, total: n });
    if (r >= 3) pushStep(steps, mk(core, rest, Math.ceil(r / 2)), { used: core.length + Math.ceil(r / 2), total: n });
    pushStep(steps, mk(core, [], 0), { used: core.length, total: n });
    pushStep(steps, mk(F.slice(0, 1), [], 0), { used: 1, total: n });
    // моды могли исчезнуть из игры (старая лига): последний шанс — любая половина модов
    if (n >= 3) pushStep(steps, mk([], F, Math.max(1, Math.floor(n / 2))), { used: Math.max(1, Math.floor(n / 2)), total: n, anyOf: true });
  }
  const hasProps = (item.kind === 'armour' || item.martial);
  if (hasProps || !n || item.kind === 'flask') {
    const q = baseQuery(item, settings, pct, { byType });
    q.stats = [{ type: 'and', filters: [] }];
    pushStep(steps, q, { used: 0, total: n, propsOnly: true });
  }
  const max = item.kind === 'flask' ? Math.min(2, settings.maxSteps) : settings.maxSteps;
  return { steps: trimSteps(steps.filter((x) => queryCost(x.query) <= authBudget), Math.max(1, max)), filters: F, tier: 'auth' };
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
