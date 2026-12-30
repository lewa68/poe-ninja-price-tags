// Цены из экономики poe.ninja: валюта, руны, ядра, родовые камни, уники.

const TTL_MS = 60 * 60 * 1000;
const normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9а-яё]+/g, '');

export class Economy {
  constructor(game, env) { this.game = game; this.env = env; this.mem = new Map(); }

  async getJson(url, cacheKey, ttl = TTL_MS) {
    if (this.mem.has(cacheKey)) return this.mem.get(cacheKey);
    const p = (async () => {
      const cached = await this.env.storage.get(cacheKey).catch(() => null);
      if (cached && this.env.now() - cached.ts < ttl) return cached.data;
      try {
        const res = await this.env.fetch(url, { headers: { Accept: 'application/json' }, credentials: 'omit' });
        if (!res.ok) throw new Error(`poe.ninja ${res.status}`);
        const data = await res.json();
        this.env.storage.set(cacheKey, { ts: this.env.now(), data }).catch(() => {});
        return data;
      } catch (e) {
        if (cached) return cached.data; // лучше устаревшее, чем ничего
        throw e;
      }
    })();
    this.mem.set(cacheKey, p);
    p.catch(() => this.mem.delete(cacheKey));
    return p;
  }

  async leagues() {
    const n = this.game.ninja;
    const list = await this.getJson(`${n.apiBase}${n.leaguesPath}`, `eco:${this.game.id}:leagues`, 6 * TTL_MS);
    return (list || []).map((l) => l.id || l.name).filter(Boolean);
  }

  // Лига, по которой реально есть цены. Лига персонажа могла закончиться.
  async resolveLeague(charLeague, settings) {
    if (settings.leagueMode === 'manual' && settings.leagueManual) return { league: settings.leagueManual, substituted: settings.leagueManual !== charLeague };
    let list = [];
    try { list = await this.leagues(); } catch { /* нет списка — верим лиге персонажа */ }
    if (!list.length || list.includes(charLeague)) return { league: charLeague, substituted: false };
    const hc = /^(HC |Hardcore)/i.test(charLeague || '');
    const pick = list.find((l) => /^(HC |Hardcore)/i.test(l) === hc && !/^(Standard|Hardcore|Early Access|HC Early Access)$/i.test(l))
      || list.find((l) => /^(HC |Hardcore)/i.test(l) === hc) || list[0];
    return { league: pick, substituted: true };
  }

  async exchange(league) {
    const key = `exch:${league}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = (async () => {
      const n = this.game.ninja;
      const byName = new Map(); const byNorm = new Map(); const rates = new Map(); let primary = 'divine'; let core = null;
      const known = new Set(); const loaded = new Set(); // все названия категории, даже без сделок; какие категории пришли
      const types = [...n.exchangeTypes];
      const worker = async () => {
        for (;;) {
          const type = types.shift(); if (!type) return;
          try {
            const url = `${n.apiBase}${n.exchangePath}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
            const j = await this.getJson(url, `eco:${this.game.id}:x:${league}:${type}`);
            const names = new Map((j.items || []).map((i) => [i.id, i]));
            if ((j.items || []).length) loaded.add(type);
            for (const i of j.items || []) { known.add(String(i.name).toLowerCase()); known.add(normName(i.name)); }
            for (const l of j.lines || []) {
              const it = names.get(l.id); if (!it) continue;
              const rec = { value: l.primaryValue, type, id: l.id, name: it.name, detailsId: it.detailsId };
              byName.set(String(it.name).toLowerCase(), rec);
              byNorm.set(normName(it.name), rec);
              if (type === n.currencyType) rates.set(l.id, l.primaryValue);
            }
            if (type === n.currencyType && j.core) { core = j.core; primary = j.core.primary || primary; }
          } catch { /* категории может не быть в этой лиге */ }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      rates.set(primary, 1);
      // курсы из core: сколько единиц валюты за одну основную
      const coreRates = {};
      for (const [id, r] of Object.entries(core?.rates || {})) { if (r > 0) { coreRates[id] = r; if (!rates.has(id)) rates.set(id, 1 / r); } }
      // find: точное название, а если его нет (источник знает только slug) — без пробелов и знаков
      const find = (name) => byName.get(String(name).toLowerCase()) || byNorm.get(normName(name)) || null;
      // knows: такая вещь в обменнике вообще бывает (пусть сейчас и без цены)
      const knows = (name) => known.has(String(name).toLowerCase()) || known.has(normName(name));
      return { byName, find, knows, loaded, rates, primary, coreRates };
    })();
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }

  async uniques(league) {
    const key = `uniq:${league}`;
    if (this.mem.has(key)) return this.mem.get(key);
    const p = (async () => {
      const n = this.game.ninja;
      const byKey = new Map(); const byName = new Map();
      await Promise.all(n.stashTypes.map(async (type) => {
        try {
          const url = `${n.apiBase}${n.stashPath}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
          const j = await this.getJson(url, `eco:${this.game.id}:s:${league}:${type}`);
          for (const l of j.lines || []) {
            const rec = { value: l.primaryValue, listingCount: l.listingCount, name: l.name, baseType: l.baseType, corrupted: !!l.corrupted, explicitModifiers: l.explicitModifiers || [], detailsId: l.detailsId, type };
            const k = `${l.name}|${l.baseType}`.toLowerCase();
            // у уника может быть несколько строк (варианты): держим самую дешёвую как нижнюю границу
            if (!byKey.has(k) || byKey.get(k).value > rec.value) byKey.set(k, rec);
            const nk = String(l.name).toLowerCase();
            if (!byName.has(nk) || byName.get(nk).value > rec.value) byName.set(nk, rec);
          }
        } catch { /* пропускаем категорию */ }
      }));
      return { byKey, byName };
    })();
    this.mem.set(key, p);
    p.catch(() => this.mem.delete(key));
    return p;
  }
}

// Перевод цены лота в основную валюту (divine).
export function toPrimary(price, rates) {
  if (!price || !isFinite(price.amount)) return null;
  const r = rates.get(price.currency);
  if (r === undefined) return null;
  return price.amount * r;
}
