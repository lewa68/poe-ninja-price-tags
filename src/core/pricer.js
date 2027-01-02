// Оценка одного предмета: экономика poe.ninja, затем трейд с постепенным ослаблением запроса.
import { parseItem, buildProfile, applyBoundRunes } from './itemModel.js';
import { planRare, planUnique, planAlike, queryCost, resParts, BUDGET } from './queryBuilder.js';
import { lotStats, lotCompare, scoreTarget, estimate } from './similarity.js';
import { modWeight } from './weights.js';
import { toPrimary } from './economy.js';
import { TradeError } from './tradeApi.js';
import poe2Tiers from '../data/poe2-tiers.js';
import { TierStore } from './tiers.js';

const BUNDLED_TIERS = { poe2: poe2Tiers }; // запасные таблицы тиров, свежие скрипт подтягивает сам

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

const MIN_LISTINGS = 3;      // один-два лота на весь рынок — чаще чья-то фантазия, чем цена
const FEW_LISTINGS = 12;     // при таком улове более строгая ступень почти наверняка пуста: её не проверяем
const REFINE_UNIQUE_MIN = 1; // в основной валюте (divine): уники дешевле на трейде по роллам не уточняем

const dataLangIsEn = (c) => c.dataLang === 'en';
const hasCyr = (s) => /[А-Яа-яЁё]/.test(String(s || ''));

export function detectLang(d) {
  const sample = [d.typeLine, d.baseType, ...(d.explicitMods || []).slice(0, 3), ...(d.implicitMods || []).slice(0, 1)].join(' ');
  return hasCyr(sample) ? 'ru' : 'en';
}

const ALIKE_CORE = 2;        // сколько главных модов обязательны в поиске аналогов, по которому считается цена
const STALE_HOURS = 72;      // устаревшую цену показываем сразу, пока идёт пересчёт, но не старше этого
const MORE_LOTS_AFTER = 10;  // если среди первых лотов нет сравнимых, читаем ещё столько же

// Лоты -> цена. cmp: { filters, prop, target, enText, corrupted } — с чем сверять лоты; без него сверки нет.
function summarize(listings, rates, cmp = null) {
  const rows = [];
  for (const l of listings) {
    const p = l?.listing?.price; if (!p) continue;
    const v = toPrimary(p, rates); if (v === null) continue;
    let score = null; let extra = 0;
    if (cmp) {
      const st = lotStats(l.item, cmp.enText, resParts);
      if (st) ({ score, extra } = lotCompare(l, cmp.filters, cmp.prop, st, cmp.weightOf));
    }
    rows.push({ amount: p.amount, currency: p.currency, value: v, score, extra, account: l.listing?.account?.name || null, corrupted: !!l.item?.corrupted });
  }
  return estimate(rows, cmp ? cmp.target : 0, cmp ? cmp.corrupted : true);
}

export class Pricer {
  constructor(game, env, trade, economy, getSettings) {
    this.game = game; this.env = env; this.trade = trade; this.economy = economy; this.getSettings = getSettings;
    this.tiers = new TierStore(game, env, BUNDLED_TIERS[game.id] || null);
  }

  async context(raw, ctx) {
    const settings = this.getSettings();
    const dataLang = detectLang(raw);
    const charLeague = ctx?.league || raw.league || 'Standard';
    const { league, substituted } = await this.economy.resolveLeague(charLeague, settings);
    const [dataTables, enTables] = await Promise.all([this.trade.tables(dataLang), this.trade.tables('en')]);
    const types = await this.trade.typeSet(dataLang).catch(() => null);
    const tables = { dataIndex: dataTables.index, enIndex: enTables.index, categories: dataTables.categories, types, tiers: this.tiers.get() };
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
      v: 13, g: this.game.id, l: c.league, tl: c.tradeLang, st: s.status, p: s.minRollPct, ms: s.maxSteps, ru: s.refineUniques,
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
      const rec = ex?.find(name);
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
        const rec = ex.find(name);
        augments.push({ name: a.name, value: rec ? rec.value : null });
      }
    }
    base.augments = augments;

    // Руна, которой в обменнике не бывает, намертво сидит в вещи (руны наследия): её моды обязаны быть в запросе.
    // Проверяем только когда список рун poe.ninja действительно пришёл, иначе обязательным стало бы всё подряд.
    if (ex?.loaded?.has('Runes') && item.rarity !== 'unique' && item.runes?.length) {
      const names = new Map();
      for (const r of item.runes) {
        const en = await this.enName(r.name, c.dataLang);
        // название не перевелось на английский: сверять его с экономикой нельзя
        names.set(r, c.dataLang === 'en' || en !== r.name ? en : '');
      }
      const added = applyBoundRunes(item, (r) => r.hint || (!!names.get(r) && !ex.knows(names.get(r))), c.tables);
      if (added) base.boundRunes = item.runes.filter((r) => r.hint || (!!names.get(r) && !ex.knows(names.get(r)))).map((r) => r.name);
    }

    const hasStat = (id) => c.tables.enIndex.byId.has(id);
    let ninja = null;
    if (item.rarity === 'unique') {
      const u = await this.economy.uniques(c.league).catch(() => null);
      const enNameU = await this.enName(item.name, c.dataLang);
      const enBase = await this.enName(item.baseType, c.dataLang);
      ninja = u ? (u.byKey.get(`${enNameU}|${enBase}`.toLowerCase()) || u.byName.get(String(enNameU).toLowerCase())) : null;
      if (ninja) { base.ninjaValue = ninja.value; base.ninjaListings = ninja.listingCount; }
      // источник мог не знать базу уника: берём её у poe.ninja
      if (ninja?.baseType && !item.baseType) { item.baseType = dataLangIsEn(c) ? ninja.baseType : ''; if (item.baseType) base.title = [item.name, item.baseType].filter(Boolean).join(' '); }
    }
    const makePlan = (tier) => {
      const budget = Math.min(BUDGET.auth, this.trade.authBudget ?? BUDGET.auth);
      if (item.rarity !== 'unique') {
        const hasType = c.tables.types ? (n) => c.tables.types.has(n) : null;
        let plan = planRare(item, build, c.settings, hasStat, tier, hasType, budget);
        // потолок оказался ниже ожидаемого и от подробного плана почти ничего не осталось
        if (tier === 'auth' && plan.steps.length < 2 && plan.filters.length) plan = planRare(item, build, c.settings, hasStat, 'guest', hasType);
        // Вошедшему первым делом ищем аналоги по силе: те же два главных мода и та же сумма по остальным. Один поиск
        // сразу даёт лоты уровня вещи, без лесенки ослаблений. Гостю трейд пропускает этот запрос только урезанным,
        // на живых вещах он ни разу не дал сравнимых лотов, поэтому гость идёт по лесенке сразу.
        plan.weightOf = (en) => modWeight(String(en || '').replace(/\s*\(Local\)\s*$/i, ''), build);
        if ((plan.tier || tier) === 'auth') plan.alike = planAlike(item, build, c.settings, hasStat, 'auth', budget, ALIKE_CORE);
        return plan;
      }
      const plan = planUnique(item, build, c.settings, hasStat, ninja, tier, budget);
      if (ninja) {
        // цена poe.ninja уже отвечает на вопрос "почём такой уник без учёта роллов"
        plan.steps = plan.steps.filter((s) => !s.nameOnly);
        // дешёвый уник уточнять незачем: на сумму билда его роллы не влияют, а поиски на трейде считаные
        if (!c.settings.refineUniques || !(ninja.value >= REFINE_UNIQUE_MIN)) plan.steps = [];
      }
      return plan;
    };
    let tier = this.trade.tier();
    let plan = makePlan(tier);
    base.mods = [...plan.filters.map((f) => ({ text: f.tier ? `${f.text} (T${f.tier})` : f.text, weight: f.weight })), ...(plan.prop ? [plan.prop] : [])].sort((a, b) => b.weight - a.weight);

    // Вторая ссылка для редких вещей (Shift+клик). Если цена посчитана по аналогам, вторая ссылка ведёт на поиск
    // точно таких же модов, и наоборот. Это только адреса: на лимит трейда они не влияют.
    const altOf = async (p, t) => {
      if (item.rarity === 'unique') return {};
      const url = (q) => this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => null);
      const alike = planAlike(item, build, c.settings, hasStat, t, Math.min(BUDGET.auth, this.trade.authBudget ?? BUDGET.auth));
      p.links = { same: p.steps[0] ? await url(p.steps[0].query) : null, alike: alike ? await url(alike.query) : null };
      return p.links.alike ? { alt: p.links.alike, altKind: 'alike' } : {};
    };
    Object.assign(base, await altOf(plan, tier));

    const preliminary = ninja ? { ...base, status: plan.steps.length ? 'pending' : 'done', source: 'ninja', value: ninja.value } : null;
    if (preliminary) {
      // пока идёт уточнение, ценник уже ведёт на все лоты этого уника
      const q = { status: { option: c.settings.status }, name: item.name, ...(item.baseType ? { type: item.baseType } : {}), stats: [{ type: 'and', filters: [] }] };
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
    // Цена устарела, но не протухла совсем: показываем её сразу, а пересчёт ставим в конец очереди.
    const old = await this.env.storage.get(keyOf(tier)).catch(() => null);
    const stale = old && old.data?.value !== undefined && this.env.now() - old.ts < STALE_HOURS * 3600 * 1000 ? old : null;

    // Порядок: сначала по одному поиску на каждую вещь без цены, потом уточнения, в самом конце уники,
    // у которых цена poe.ninja и так уже показана.
    const priority = (item.rarity === 'unique' ? 20 : item.kind === 'flask' ? 3 : item.kind === 'jewel' ? 2 : 1) + (stale ? 40 : 0);
    let st = null; // состояние поиска между заходами
    const begin = () => ({ lo: 0, hi: plan.steps.length - 1, best: null, weak: null, probes: 0, lastQuery: null, lastErr: null, alikeDone: false, alikeRes: null });
    // Один заход = один поиск на трейде. Ответ с more: true значит "ещё не всё, верни меня в очередь".
    const run = async (onProgress) => {
      // пока стояли в очереди, могло выясниться, что входа на трейде нет
      if (this.trade.tier() !== tier) { tier = this.trade.tier(); plan = makePlan(tier); st = null; Object.assign(base, { alt: undefined, altKind: undefined }, await altOf(plan, tier)); }
      if (!st) {
        const hit = await fresh(tier);
        if (hit) return { ...base, ...hit, uid: item.uid, augments, cached: true };
        st = begin();
      }
      let res = await this.advance(item, plan, st, c, base, ninja, onProgress, tier);
      if (res.tooComplex) {
        // трейд не пустил тяжёлый запрос: повторяем по гостевым правилам
        this.trade.noteTooComplex(res.cost);
        tier = 'guest'; plan = makePlan(tier); st = begin();
        Object.assign(base, { alt: undefined, altKind: undefined }, await altOf(plan, tier));
        res = await this.advance(item, plan, st, c, base, ninja, onProgress, tier);
      }
      if (res.more) return res;
      if (res.status === 'done' || res.status === 'none') {
        const { uid, augments: _a, ...data } = res;
        this.env.storage.set(keyOf(tier), { ts: this.env.now(), data }).catch(() => {});
      }
      return res;
    };
    const shown = preliminary || (stale ? { ...base, ...stale.data, uid: item.uid, augments, status: 'pending', stale: true } : { ...base, status: 'queued' });
    return { result: shown, task: { key: keyOf(tier), priority, run } };
  }

  // Делает один поиск и либо отдаёт окончательный ответ, либо { more: true, partial } — то, что уже можно показать.
  // Шаги идут от строгого к мягкому, поэтому самый строгий шаг с лотами ищем делением пополам.
  async advance(item, plan, st, c, base, ninja, onProgress, tier) {
    const ex = await this.economy.exchange(c.league);
    const steps = plan.steps;
    const maxProbes = Math.max(1, Math.ceil(Math.log2(steps.length + 1)));
    // С чем сверять лоты: моды вещи с весами и её итоговое свойство. У уников сверять нечего, они одинаковые.
    const cmp = item.rarity !== 'unique' && plan.filters?.length ? {
      filters: plan.filters, prop: plan.prop, target: scoreTarget(plan.filters, plan.prop, c.settings.minRollPct),
      enText: (id) => c.tables.enIndex.textOf(id), corrupted: !!item.corrupted, weightOf: plan.weightOf || null,
    } : null;
    // лоты найденной ступени -> готовый ответ; запоминаем, чтобы не читать их дважды
    const price = async (pick) => {
      if (pick.res !== undefined) return pick.res;
      const { i, s, found } = pick;
      onProgress?.({ stage: 'fetch', step: Math.min(st.probes, maxProbes), of: maxProbes });
      // лоты читаем на языке трейда: цены от языка не зависят, зато получаем точные названия для ссылки
      let listings = await this.trade.fetchListings(found.result, found.id, c.tradeLang);
      let sum = summarize(listings, ex.rates, cmp);
      // среди самых дешёвых нет ни одного сравнимого: заглядываем на десяток лотов дальше
      if (sum && sum.comparable === 0 && found.result.length > MORE_LOTS_AFTER) {
        const more = await this.trade.fetchListings(found.result.slice(MORE_LOTS_AFTER, MORE_LOTS_AFTER * 2), found.id, c.tradeLang).catch(() => []);
        if (more.length) { listings = [...listings, ...more]; sum = summarize(listings, ex.rates, cmp); }
      }
      const sample = listings.find((l) => l?.item?.baseType)?.item;
      const known = sample ? { type: sample.baseType, name: s.query.name && sample.name ? sample.name : undefined } : null;
      const link = await this.trade.pageUrl(s.query, c.league, c.dataLang, c.tradeLang, known, found.id).catch(() => null);
      const scored = !!sum && sum.comparable !== null;
      pick.res = sum ? {
        ...base, status: 'done', source: 'trade', value: sum.value, min: sum.min, median: sum.median, rows: sum.rows,
        total: found.total, step: s.alike ? 1 : i + 1, steps: steps.length, used: s.used, of: s.total,
        // со сверкой лотов цена точная, когда нашлись сравнимые; без сверки остаётся прежнее правило
        relaxed: scored ? sum.bound : (i > 0 || s.used < s.total),
        comparable: sum.comparable, checked: scored ? listings.length : undefined, similar: sum.similar, grounded: sum.grounded,
        propsOnly: !!s.propsOnly && !(scored && !sum.bound), nameOnly: !!s.nameOnly, byPower: !!s.alike,
        link, tier, thin: scored && !sum.bound ? sum.comparable < 2 : found.total < MIN_LISTINGS,
        ...(s.alike && plan.links?.same ? { alt: plan.links.same, altKind: 'same' } : {}),
      } : null;
      return pick.res;
    };
    // Первый поиск вошедшего: аналоги по силе. Лоты этого поиска набирают по весам модов не меньше самой вещи,
    // поэтому сравнимые находятся сразу, одним запросом.
    if (plan.alike && !st.alikeDone) {
      st.alikeDone = true; st.probes++;
      st.lastQuery = plan.alike.query;
      onProgress?.({ stage: 'search', step: 1, of: maxProbes });
      let found = null;
      try { found = await this.trade.search(c.league, plan.alike.query, c.dataLang); }
      catch (e) {
        if (!(e instanceof TradeError) || e.kind !== 'query') throw e;
        if (tier === 'auth' && /too complex/i.test(e.message)) return { tooComplex: true, cost: queryCost(plan.alike.query) };
        st.lastErr = e; // трейд не понял запрос: идём по обычной лесенке
      }
      if (found?.result?.length) {
        const res = await price({ i: 0, s: { query: plan.alike.query, used: plan.alike.used, total: plan.alike.total, alike: true }, found });
        if (res && !res.relaxed) return res;
        // Сравнимых среди дешёвых нет (прошли за счёт избытка одного мода или сами заметно лучше вещи).
        // Дальше обычная лесенка: её строгие фильтры по каждому моду найдут сравнимые лоты, если они вообще есть.
        st.alikeRes = res && res.grounded ? res : null;
      } else if (found) {
        // рынок не дотягивает до вещи даже по сумме: точных совпадений тем более нет, ищем нижнюю границу
        st.lo = Math.min(1, steps.length);
      }
      if (st.lo <= st.hi) return { more: true, partial: st.alikeRes };
      if (st.alikeRes) return st.alikeRes;
    }
    if (st.lo <= st.hi) {
      const i = (st.lo + st.hi) >> 1;
      const s = steps[i];
      st.lastQuery = s.query;
      st.probes++;
      onProgress?.({ stage: 'search', step: Math.min(st.probes, maxProbes), of: maxProbes });
      let found = null;
      try { found = await this.trade.search(c.league, s.query, c.dataLang); }
      catch (e) {
        if (!(e instanceof TradeError) || e.kind !== 'query') throw e;
        if (tier === 'auth' && /too complex/i.test(e.message)) return { tooComplex: true, cost: queryCost(s.query) };
        st.lastErr = e; // этот вариант запроса трейд не понял — пробуем мягче
      }
      const n = found && found.result?.length ? found.total : 0;
      if (n >= MIN_LISTINGS) {
        st.best = { i, s, found };
        // лотов и так кот наплакал: строже искать бессмысленно, экономим поиск
        st.hi = n <= FEW_LISTINGS ? st.lo - 1 : i - 1;
      } else {
        if (n > 0 && (!st.weak || i > st.weak.i)) st.weak = { i, s, found };
        st.lo = i + 1;
      }
      if (st.lo <= st.hi) {
        // поиск не закончен: показываем, что уже нашли, и пропускаем вперёд остальные вещи
        return { more: true, partial: st.best ? await price(st.best) : null };
      }
    }
    for (const pick of [st.best, st.weak]) {
      if (!pick) continue;
      const res = await price(pick);
      if (!res) continue;
      // у поиска аналогов мог остаться более похожий лот, чем у лесенки: берём тот ответ, что ближе к вещи
      if (st.alikeRes && res.relaxed) {
        const d = (st.alikeRes.similar || 0) - (res.similar || 0);
        // при равной похожести осторожнее та граница, что ниже
        if (!res.grounded || d > 0.03 || (d >= -0.03 && st.alikeRes.value < res.value)) return st.alikeRes;
      }
      return res;
    }
    if (st.alikeRes) return st.alikeRes;
    const link = st.lastQuery ? await this.trade.pageUrl(st.lastQuery, c.league, c.dataLang, c.tradeLang).catch(() => null) : null;
    if (ninja) {
      // с такими роллами на трейде пусто: оставляем цену poe.ninja, а ссылку ведём на все лоты этого уника
      const q = { status: { option: c.settings.status }, name: item.name, ...(item.baseType ? { type: item.baseType } : {}), stats: [{ type: 'and', filters: [] }] };
      const all = await this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => link);
      return { ...base, status: 'done', source: 'ninja', value: ninja.value, link: all, note: 'no-listings', noTrade: true, tier };
    }
    return { ...base, status: 'none', source: 'trade', link, note: st.lastErr ? `query: ${st.lastErr.message}` : 'no-listings', steps: steps.length, tier };
  }
}
