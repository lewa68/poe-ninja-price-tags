// Работа с сайтом трейда: справочники, поиск, выдача лотов, ссылки.
import { StatIndex } from './statMatcher.js';
import { RateLimiter } from './limiter.js';

const DATA_TTL_MS = 24 * 60 * 60 * 1000;

export class TradeError extends Error {
  constructor(kind, status, message) { super(message || kind); this.kind = kind; this.status = status; }
}

export async function encodeQuery(query) {
  const bytes = new TextEncoder().encode(JSON.stringify(query));
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class TradeApi {
  constructor(game, env, getSettings) {
    this.game = game; this.env = env; this.getSettings = getSettings;
    this.mem = new Map();
    const usage = () => this.getSettings().limitUsage;
    const dl = game.trade.defaultLimits;
    this.limiters = {
      search: new RateLimiter(`${game.id}:search`, dl.search, env, usage),
      fetch: new RateLimiter(`${game.id}:fetch`, dl.fetch, env, usage),
    };
    for (const l of Object.values(this.limiters)) l.reserve = 2;
  }

  headers(lang, json) {
    const h = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'Accept-Language': this.game.trade.acceptLanguage[lang] || this.game.trade.acceptLanguage.en };
    if (json) h['Content-Type'] = 'application/json';
    return h;
  }

  creds() { return this.getSettings().useSession ? 'include' : 'omit'; }

  // 'auth' — в браузере есть вход на сайте трейда и его разрешено использовать: можно слать подробные запросы.
  // 'guest' — трейд режет сложность запроса, шлём укороченные.
  tier() {
    if (!this.getSettings().useSession) return 'guest';
    if (this.loggedIn === false) return 'guest';
    if (this.loggedIn === undefined && this.complexFails > 0) return 'guest';
    if (this.authBudget !== undefined && this.authBudget <= 55) return 'guest';
    return 'auth';
  }
  // Трейд отверг запрос стоимостью cost: запоминаем, что потолок ниже.
  noteTooComplex(cost) {
    this.complexFails = (this.complexFails || 0) + 1;
    if (cost) this.authBudget = Math.min(this.authBudget ?? Infinity, cost - 5);
  }
  // После входа или выхода пользователя всё проверяем заново.
  resetAuth() { this.loggedIn = undefined; this.complexFails = 0; this.authBudget = undefined; }

  async data(kind, lang) {
    const key = `td:${this.game.id}:${kind}:${lang}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = (async () => {
      const cached = await this.env.storage.get(key).catch(() => null);
      if (cached && this.env.now() - cached.ts < DATA_TTL_MS) return cached.data;
      try {
        const res = await this.env.fetch(this.game.trade.dataUrl(kind), { headers: this.headers(lang), credentials: this.creds() });
        if (!res.ok) throw new TradeError(res.status === 401 || res.status === 403 ? 'auth' : 'http', res.status, `trade data ${kind}: ${res.status}`);
        const data = (await res.json()).result;
        this.env.storage.set(key, { ts: this.env.now(), data }).catch(() => {});
        return data;
      } catch (e) {
        if (cached) return cached.data;
        throw e;
      }
    })();
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }

  async tables(lang) {
    const key = `tables:${lang}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = (async () => {
      const [stats, filters] = await Promise.all([this.data('stats', lang), this.data('filters', lang).catch(() => [])]);
      const categories = new Map();
      for (const g of filters || []) for (const f of g.filters || []) {
        if (f.id !== 'category') continue;
        for (const o of f.option?.options || []) if (o.id) categories.set(String(o.text).toLowerCase(), o.id);
      }
      return { index: new StatIndex(stats), categories };
    })();
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }

  // Все базы, которые знает трейд на этом языке.
  async typeSet(lang) {
    const key = `types:${lang}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = this.data('items', lang).then((groups) => { const set = new Set(); for (const g of groups || []) for (const e of g.entries || []) if (e.type) set.add(e.type); return set; });
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }

  // Словарь названий баз и уников между языками. Списки на разных языках идут почти в одном порядке,
  // но местами сдвинуты (замечено на оружии), поэтому доверяем только парам без противоречий.
  async nameMap(from, to) {
    const key = `names:${from}:${to}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = (async () => {
      const [a, b] = await Promise.all([this.data('items', from), this.data('items', to)]);
      const type = new Map(); const name = new Map();
      const add = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
      for (const ga of a || []) {
        const gb = (b || []).find((g) => g.id === ga.id);
        if (!gb || gb.entries.length !== ga.entries.length) continue;
        const fwd = new Map(); const back = new Map(); const anchored = new Set(); const nf = new Map(); const nb = new Map();
        let aligned = true;
        ga.entries.forEach((ea, i) => {
          const eb = gb.entries[i];
          if (!!ea.name !== !!eb.name) aligned = false;
          if (ea.type && eb.type) { add(fwd, ea.type, eb.type); add(back, eb.type, ea.type); if (ea.name && eb.name) anchored.add(ea.type); }
          if (ea.name && eb.name) { add(nf, ea.name, eb.name); add(nb, eb.name, ea.name); }
        });
        if (!aligned) continue;
        const clean = [...fwd.values()].every((v) => v.size === 1) && [...back.values()].every((v) => v.size === 1);
        for (const [t, set] of fwd) {
          if (set.size !== 1) continue;
          const r = [...set][0];
          if (back.get(r).size !== 1) continue;
          // в группе со сдвигом верим только базам, подтверждённым хотя бы одним уником
          if (!clean && !anchored.has(t)) continue;
          type.set(t, r);
        }
        for (const [n, set] of nf) {
          if (set.size !== 1) continue;
          const r = [...set][0];
          if (nb.get(r).size === 1) name.set(n, r);
        }
      }
      return { type, name };
    })();
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }

  async request(kind, url, init) {
    const lim = this.limiters[kind];
    for (let attempt = 0; attempt < 3; attempt++) {
      await lim.acquire();
      let res;
      try { res = await this.env.fetch(url, init); }
      catch (e) { throw new TradeError('network', 0, String(e?.message || e)); }
      lim.update(res.headers, res.status);
      // у вошедшего пользователя лимиты считаются по аккаунту, это видно в заголовках
      const rules = res.headers.get('x-rate-limit-rules');
      if (kind === 'search' && rules) this.loggedIn = /account/i.test(rules);
      if (res.status === 429) continue;
      let body = null;
      try { body = await res.json(); } catch { /* не JSON: проверка Cloudflare или страница входа */ }
      if (res.ok && body && !body.error) return body;
      const msg = body?.error?.message || `HTTP ${res.status}`;
      if (res.status === 401 || res.status === 403) throw new TradeError('auth', res.status, msg);
      if (res.status === 400) throw new TradeError('query', 400, msg);
      throw new TradeError('http', res.status, msg);
    }
    throw new TradeError('ratelimit', 429, 'rate limited');
  }

  search(league, query, lang) {
    return this.request('search', this.game.trade.searchUrl(league), {
      method: 'POST', headers: this.headers(lang, true), credentials: this.creds(),
      body: JSON.stringify({ query, sort: { price: 'asc' } }),
    });
  }

  async fetchListings(ids, queryId, lang) {
    if (!ids.length) return [];
    const body = await this.request('fetch', this.game.trade.fetchUrl(ids.slice(0, 10), queryId), { headers: this.headers(lang), credentials: this.creds() });
    return (body.result || []).filter(Boolean);
  }

  // Ссылка на поиск на нужном языке сайта. Запрос кодируется прямо в адрес.
  // Названия базы и уника привязаны к языку сайта: known — названия на языке трейда, взятые из найденного лота.
  // searchId — идентификатор, который трейд сам выдал на этот поиск: если язык тот же, ссылка ведёт ровно на него.
  async pageUrl(query, league, dataLang, tradeLang, known = null, searchId = null) {
    let q = query; let lang = tradeLang;
    if (tradeLang !== dataLang && (query.type || query.name)) {
      let t = query.type ? known?.type : undefined;
      let n = query.name ? known?.name : undefined;
      if ((query.type && !t) || (query.name && !n)) {
        try {
          const map = await this.nameMap(dataLang, tradeLang);
          if (query.type && !t) t = map.type.get(query.type);
          if (query.name && !n) n = map.name.get(query.name);
        } catch { /* перевода нет — откроем на языке данных */ }
      }
      if ((query.type && !t) || (query.name && !n)) lang = dataLang;
      else q = { ...query, ...(t ? { type: t } : {}), ...(n ? { name: n } : {}) };
    }
    if (searchId && q === query && lang === dataLang) return this.game.trade.pageUrl(lang, league, searchId);
    return this.game.trade.pageUrl(lang, league, await encodeQuery(q));
  }
}
