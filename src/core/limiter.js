// Ограничитель частоты запросов под правила GGG (max:окно:штраф).
// Состояние хранится снаружи, чтобы перезапуск фонового скрипта не давал всплеска.

function parseRules(str) {
  return String(str || '').split(',').map((s) => s.split(':').map(Number)).filter((r) => r.length >= 2 && r.every((x) => isFinite(x)));
}

export class RateLimiter {
  constructor(name, defaults, env, getUsage) {
    this.name = name; this.env = env; this.getUsage = getUsage;
    this.rules = defaults.map((r) => [...r]);
    this.hits = [];
    this.blockedUntil = 0;
    this.minGapMs = 700;
    this.chain = Promise.resolve();
    this.loaded = false;
    this.onWait = null; // (ms, reason) => void
    this.reserve = 0;   // сколько запросов в каждом окне не трогаем
  }

  async load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const st = await this.env.storage.get(`rl:${this.name}`);
      if (st) { this.hits = st.hits || []; this.blockedUntil = st.blockedUntil || 0; if (st.rules?.length) this.rules = st.rules; }
    } catch { /* без сохранённого состояния тоже работаем */ }
  }

  save() { this.env.storage.set(`rl:${this.name}`, { hits: this.hits, blockedUntil: this.blockedUntil, rules: this.rules }).catch(() => {}); }

  maxWindowMs() { return Math.max(...this.rules.map((r) => r[1])) * 1000; }

  waitMs(now) {
    let wait = Math.max(0, this.blockedUntil - now);
    const usage = Math.min(1, Math.max(0.2, this.getUsage()));
    for (const [max, win] of this.rules) {
      // два запроса в каждом окне всегда остаются человеку: он открывает ссылку, и сайт трейда ищет уже сам
      const allowed = Math.max(1, Math.min(Math.floor(max * usage), max - this.reserve));
      const inWin = this.hits.filter((t) => t > now - win * 1000);
      if (inWin.length >= allowed) {
        const idx = inWin.length - allowed; // сколько старых записей должно выпасть из окна
        wait = Math.max(wait, inWin[idx] + win * 1000 - now + 250);
      }
    }
    const last = this.hits[this.hits.length - 1];
    if (last) wait = Math.max(wait, last + this.minGapMs - now);
    return wait;
  }

  nextInMs() { return this.waitMs(this.env.now()); }

  acquire() {
    const run = async () => {
      await this.load();
      for (;;) {
        const now = this.env.now();
        this.hits = this.hits.filter((t) => t > now - this.maxWindowMs());
        const w = this.waitMs(now);
        if (w <= 0) break;
        if (this.onWait) this.onWait(w, this.blockedUntil > now ? 'blocked' : 'limit');
        // Во вкладке, ушедшей в фон, браузер будит цепочки таймеров раз в минуту. Короткие "проверочные" сны
        // как раз такая цепочка, поэтому в фоне ждём весь срок одним таймером.
        await this.env.sleep(Math.min(w, this.env.hidden?.() ? 120000 : 5000));
      }
      this.hits.push(this.env.now());
      this.save();
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  // Запрос, который сделаем не мы: пользователь открыл поиск на сайте трейда. Считаем его своим заранее,
  // чтобы очередь подвинулась и сайт не получил отказ по лимиту.
  note(n = 1) {
    const now = this.env.now();
    for (let i = 0; i < n; i++) this.hits.push(now);
    this.hits.sort((a, b) => a - b);
    this.save();
  }

  // Заголовки ответа: актуальные правила и то, что сервер насчитал сам.
  update(headers, status) {
    const now = this.env.now();
    const rulesHdr = headers.get('x-rate-limit-rules');
    if (rulesHdr) {
      let rules = null; let block = 0; const server = new Map(); // окно -> сколько запросов насчитал сервер
      for (const name of rulesHdr.split(',').map((s) => s.trim()).filter(Boolean)) {
        const lim = parseRules(headers.get(`x-rate-limit-${name}`));
        const st = parseRules(headers.get(`x-rate-limit-${name}-state`));
        if (!lim.length) continue;
        // при нескольких наборах (ip, account) берём самый строгий по каждому окну
        if (!rules) rules = lim.map((r) => [...r]);
        else for (const r of lim) { const same = rules.find((x) => x[1] === r[1]); if (same) same[0] = Math.min(same[0], r[0]); else rules.push([...r]); }
        for (const [hits, win, pen] of st) {
          if (pen > 0) block = Math.max(block, pen);
          server.set(win, Math.max(server.get(win) || 0, hits));
        }
      }
      if (rules) this.rules = rules;
      if (block) this.blockedUntil = Math.max(this.blockedUntil, now + block * 1000);
      // Если сервер видит больше запросов, чем мы сделали сами (открыт сайт трейда, другая программа),
      // дописываем недостающие. Кладём их на дальний край окна, но вне меньшего окна.
      let prevWin = 0;
      for (const win of [...server.keys()].sort((a, b) => a - b)) {
        const local = this.hits.filter((t) => t > now - win * 1000).length;
        const extra = server.get(win) - local;
        const at = prevWin ? now - prevWin * 1000 - 1 : now;
        for (let i = 0; i < extra; i++) this.hits.push(at);
        prevWin = win;
      }
      this.hits.sort((a, b) => a - b);
    }
    if (status === 429) {
      const ra = parseFloat(headers.get('retry-after'));
      this.blockedUntil = Math.max(this.blockedUntil, now + (isFinite(ra) ? ra : 60) * 1000 + 1000);
    }
    this.save();
  }
}
