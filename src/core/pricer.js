// Оценка одного предмета: экономика poe.ninja, затем трейд с постепенным ослаблением запроса.
import { parseItem, buildProfile } from './itemModel.js';
import { planRare, planUnique, queryCost, BUDGET } from './queryBuilder.js';
import { toPrimary } from './economy.js';
import { TradeError } from './tradeApi.js';

function hash(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

const hasCyr = (s) => /[А-Яа-яЁё]/.test(String(s || ''));

export function detectLang(d) {
  const sample = [d.typeLine, d.baseType, ...(d.explicitMods || []).slice(0, 3), ...(d.implicitMods || []).slice(0, 1)].join(' ');
  return hasCyr(sample) ? 'ru' : 'en';
}

function summarize(listings, rates) {
  const rows = [];
  for (const l of listings) {
    const p = l?.listing?.price; if (!p) continue;
    const v = toPrimary(p, rates); if (v === null) continue;
    rows.push({ amount: p.amount, currency: p.currency, value: v });
  }
  rows.sort((a, b) => a.value - b.value);
  if (!rows.length) return null;
  const mid = rows[Math.floor((rows.length - 1) / 2)].value;
  // одиночные лоты за копейки — обычно приманка или ошибка, пропускаем их
  const floor = rows.find((r) => r.value >= mid * 0.2) || rows[0];
  return { value: floor.value, min: rows[0].value, median: mid, rows: rows.slice(0, 8) };
}

export class Pricer {
  constructor(game, env, trade, economy, getSettings) {
    this.game = game; this.env = env; this.trade = trade; this.economy = economy; this.getSettings = getSettings;
  }

  async context(raw, ctx) {
    const settings = this.getSettings();
    const dataLang = detectLang(raw);
    const charLeague = ctx?.league || raw.league || 'Standard';
    const { league, substituted } = await this.economy.resolveLeague(charLeague, settings);
    const [dataTables, enTables] = await Promise.all([this.trade.tables(dataLang), this.trade.tables('en')]);
    const types = await this.trade.typeSet(dataLang).catch(() => null);
    const tables = { dataIndex: dataTables.index, enIndex: enTables.index, categories: dataTables.categories, types };
    let tradeLang = settings.tradeLang;
    // по умолчанию ссылка ведёт ровно на тот поиск, которым нашлась цена: на языке данных предмета
    if (tradeLang === 'auto') tradeLang = dataLang;
    return { settings, dataLang, tradeLang, league, charLeague, substituted, tables };
  }

  async enName(name, dataLang) {
    if (dataLang === 'en' || !name) return name;
    try { const m = await this.trade.nameMap(dataLang, 'en'); return m.type.get(name) || m.name.get(name) || name; } catch { return name; }
  }

  cacheKey(item, c) {
    const s = c.settings;
    const sig = {
      v: 4, g: this.game.id, l: c.league, tl: c.tradeLang, st: s.status, p: s.minRollPct, ms: s.maxSteps, ru: s.refineUniques,
      k: item.kind, r: item.rarity, n: item.rarity === 'unique' ? item.name : '', b: item.baseType, c: item.category,
      pr: [item.props.armour, item.props.evasion, item.props.es, item.props.block, Math.round(item.props.dps || 0), Math.round(item.props.pdps || 0), item.props.spirit],
      m: item.mods.map((m) => `${m.ids[0] || m.text}:${m.values.join('/')}`).sort(),
      bt: c.buildTag,
    };
    return `pc:${hash(JSON.stringify(sig))}`;
  }

  // Возвращает { result } сразу или { result?, task } если нужен трейд.
  async prepare(raw, ctx) {
    const c = await this.context(raw, ctx);
    const item = parseItem(raw, this.game, c.tables);
    const build = buildProfile(ctx);
    c.buildTag = build.known ? `${build.attack ? 'a' : ''}${build.spell ? 's' : ''}${build.minion ? 'm' : ''}${Math.round(build.phys / 25)}${Math.round(build.ele / 25)}${Math.round(build.chaos / 25)}` : '';
    const base = { uid: item.uid, league: c.league, substituted: c.substituted, charLeague: c.charLeague, kind: item.kind, rarity: item.rarity, title: [item.name, item.typeLine].filter(Boolean).join(' ') };
    const ex = await this.economy.exchange(c.league).catch(() => null);
    if (ex) { base.rates = ex.coreRates; base.primary = ex.primary; }

    if (item.kind === 'currency' || (item.kind === 'gem' && item.lineage)) {
      if (item.kind === 'gem' && !c.settings.priceGems) return { result: { ...base, status: 'skip' } };
      const name = await this.enName(item.baseType || item.typeLine, c.dataLang);
      const rec = ex?.byName.get(String(name).toLowerCase());
      if (!rec) return { result: { ...base, status: 'none', source: 'exchange', note: 'no-economy' } };
      const link = this.game.ninja.economyUrl?.(c.league, rec.type, rec.detailsId) || null;
      return { result: { ...base, status: 'done', source: 'exchange', value: rec.value, exchangeType: rec.type, link, linkKind: link ? 'ninja' : undefined } };
    }
    if (item.kind === 'gem') return { result: { ...base, status: 'skip' } };
    if (item.kind === 'flask' && item.rarity !== 'unique' && !c.settings.priceFlasks) return { result: { ...base, status: 'skip' } };

    // руны и ядра в гнёздах
    let augments = [];
    if (c.settings.showAugments && item.augments.length && ex) {
      for (const a of item.augments) {
        const name = await this.enName(a.name, c.dataLang);
        const rec = ex.byName.get(String(name).toLowerCase());
        augments.push({ name: a.name, value: rec ? rec.value : null });
      }
    }
    base.augments = augments;

    const hasStat = (id) => c.tables.enIndex.byId.has(id);
    let ninja = null;
    if (item.rarity === 'unique') {
      const u = await this.economy.uniques(c.league).catch(() => null);
      const enNameU = await this.enName(item.name, c.dataLang);
      const enBase = await this.enName(item.baseType, c.dataLang);
      ninja = u ? (u.byKey.get(`${enNameU}|${enBase}`.toLowerCase()) || u.byName.get(String(enNameU).toLowerCase())) : null;
      if (ninja) { base.ninjaValue = ninja.value; base.ninjaListings = ninja.listingCount; }
    }
    const makePlan = (tier) => {
      const budget = Math.min(BUDGET.auth, this.trade.authBudget ?? BUDGET.auth);
      if (item.rarity !== 'unique') {
        const hasType = c.tables.types ? (n) => c.tables.types.has(n) : null;
        const plan = planRare(item, build, c.settings, hasStat, tier, hasType, budget);
        // потолок оказался ниже ожидаемого и от подробного плана почти ничего не осталось
        if (tier === 'auth' && plan.steps.length < 2 && plan.filters.length) return planRare(item, build, c.settings, hasStat, 'guest', hasType);
        return plan;
      }
      const plan = planUnique(item, build, c.settings, hasStat, ninja, tier, budget);
      if (ninja) {
        // цена poe.ninja уже отвечает на вопрос "почём такой уник без учёта роллов"
        plan.steps = plan.steps.filter((s) => !s.nameOnly);
        if (!c.settings.refineUniques) plan.steps = [];
      }
      return plan;
    };
    let tier = this.trade.tier();
    let plan = makePlan(tier);
    base.mods = plan.filters.map((f) => ({ text: f.text, weight: f.weight }));

    const preliminary = ninja ? { ...base, status: plan.steps.length ? 'pending' : 'done', source: 'ninja', value: ninja.value } : null;
    if (preliminary) {
      // пока идёт уточнение, ценник уже ведёт на все лоты этого уника
      const q = { status: { option: c.settings.status }, name: item.name, type: item.baseType, stats: [{ type: 'and', filters: [] }] };
      preliminary.link = await this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => null);
      if (plan.steps.length === 0) return { result: preliminary };
    }

    const keyOf = (t) => `${this.cacheKey(item, c)}${t === 'guest' ? 'g' : ''}`;
    const fresh = async (t) => {
      const hit = await this.env.storage.get(keyOf(t)).catch(() => null);
      return hit && this.env.now() - hit.ts < c.settings.cacheHours * 3600 * 1000 ? hit.data : null;
    };
    // пока неизвестно, есть ли вход на трейде, годится и гостевая оценка из кэша
    const cached = await fresh(tier) || (tier === 'auth' && this.trade.loggedIn !== true ? await fresh('guest') : null);
    if (cached) return { result: { ...base, ...cached, uid: item.uid, augments, cached: true } };

    const priority = item.kind === 'flask' ? 4 : item.rarity === 'unique' ? 3 : item.kind === 'jewel' ? 2 : 1;
    const run = async (onProgress) => {
      // пока стояли в очереди, могло выясниться, что входа на трейде нет
      if (this.trade.tier() !== tier) { tier = this.trade.tier(); plan = makePlan(tier); }
      const hit = await fresh(tier);
      if (hit) return { ...base, ...hit, uid: item.uid, augments, cached: true };
      let res = await this.runPlan(item, plan, c, base, ninja, onProgress, tier);
      if (res.tooComplex) {
        // трейд не пустил тяжёлый запрос: повторяем по гостевым правилам
        this.trade.noteTooComplex(res.cost);
        tier = 'guest'; plan = makePlan(tier);
        res = await this.runPlan(item, plan, c, base, ninja, onProgress, tier);
      }
      if (res.status === 'done' || res.status === 'none') {
        const { uid, augments: _a, ...data } = res;
        this.env.storage.set(keyOf(tier), { ts: this.env.now(), data }).catch(() => {});
      }
      return res;
    };
    return { result: preliminary || { ...base, status: 'queued' }, task: { key: keyOf(tier), priority, run } };
  }

  async runPlan(item, plan, c, base, ninja, onProgress, tier) {
    const ex = await this.economy.exchange(c.league);
    const steps = plan.steps;
    let lastQuery = null; let lastErr = null;
    // Шаги идут от строгого к мягкому, поэтому самый строгий шаг с лотами ищем делением пополам:
    // это 2-3 поиска вместо 5, а лимиты трейда жёсткие.
    const maxProbes = Math.max(1, Math.ceil(Math.log2(steps.length + 1)));
    // Один-два лота на весь рынок — это чаще чья-то фантазия, чем цена: такой ответ держим про запас
    // и идём к более мягкой ступени, где лотов хватает.
    const MIN_LISTINGS = 3;
    let lo = 0, hi = steps.length - 1, best = null, weak = null, probes = 0;
    while (lo <= hi) {
      const i = (lo + hi) >> 1;
      const s = steps[i];
      lastQuery = s.query;
      probes++;
      onProgress?.({ stage: 'search', step: Math.min(probes, maxProbes), of: maxProbes });
      let found = null;
      try { found = await this.trade.search(c.league, s.query, c.dataLang); }
      catch (e) {
        if (!(e instanceof TradeError) || e.kind !== 'query') throw e;
        if (tier === 'auth' && /too complex/i.test(e.message)) return { tooComplex: true, cost: queryCost(s.query) };
        lastErr = e; // этот вариант запроса трейд не понял — пробуем мягче
      }
      const n = found && found.result?.length ? found.total : 0;
      if (n >= MIN_LISTINGS) { best = { i, s, found }; hi = i - 1; }
      else { if (n > 0 && (!weak || i > weak.i)) weak = { i, s, found }; lo = i + 1; }
    }
    for (const pick of [best, weak]) {
      if (!pick) continue;
      const { i, s, found } = pick;
      onProgress?.({ stage: 'fetch', step: maxProbes, of: maxProbes });
      // лоты читаем на языке трейда: цены от языка не зависят, зато получаем точные названия для ссылки
      const listings = await this.trade.fetchListings(found.result, found.id, c.tradeLang);
      const sum = summarize(listings, ex.rates);
      const sample = listings.find((l) => l?.item?.baseType)?.item;
      const known = sample ? { type: sample.baseType, name: s.query.name && sample.name ? sample.name : undefined } : null;
      const link = await this.trade.pageUrl(s.query, c.league, c.dataLang, c.tradeLang, known, found.id).catch(() => null);
      lastQuery = s.query;
      if (sum) {
        return {
          ...base, status: 'done', source: 'trade', value: sum.value, min: sum.min, median: sum.median, rows: sum.rows,
          total: found.total, step: i + 1, steps: steps.length, used: s.used, of: s.total,
          relaxed: i > 0 || s.used < s.total, propsOnly: !!s.propsOnly, nameOnly: !!s.nameOnly, link, tier, thin: found.total < MIN_LISTINGS,
        };
      }
    }
    const link = lastQuery ? await this.trade.pageUrl(lastQuery, c.league, c.dataLang, c.tradeLang).catch(() => null) : null;
    if (ninja) {
      // с такими роллами на трейде пусто: оставляем цену poe.ninja, а ссылку ведём на все лоты этого уника
      const q = { status: { option: c.settings.status }, name: item.name, type: item.baseType, stats: [{ type: 'and', filters: [] }] };
      const all = await this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => link);
      return { ...base, status: 'done', source: 'ninja', value: ninja.value, link: all, note: 'no-listings', noTrade: true, tier };
    }
    return { ...base, status: 'none', source: 'trade', link, note: lastErr ? `query: ${lastErr.message}` : 'no-listings', steps: steps.length, tier };
  }
}
