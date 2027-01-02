// Сердце оценки, общее для расширения и пользовательского скрипта: принимает предметы со страницы,
// держит очередь запросов к трейду и рассылает результаты подписчикам.
// Про окружение не знает ничего: сеть, хранилище и настройки приходят снаружи.
import { GAMES } from './games.js';
import { TradeApi, TradeError } from './tradeApi.js';
import { Economy } from './economy.js';
import { Pricer } from './pricer.js';

export class PriceService {
  // env: { fetch, storage: { get, set, remove, keys }, now, sleep }
  // getSettings(): текущие настройки; ready: промис, после которого настройки загружены
  // extraStatus(): что добавить в сообщение о состоянии (например, сведения об обновлении)
  constructor({ env, getSettings, ready = Promise.resolve(), extraStatus = () => ({}) }) {
    this.env = env; this.getSettings = getSettings; this.ready = ready; this.extraStatus = extraStatus;
    this.engines = new Map();
    this.ports = new Set();
    this.tasks = new Map(); // key -> { key, priority, run, subs: Map(port -> Set(uid)), seq }
    this.focus = new Map(); // port -> Set(uid): что сейчас на виду; остальное считается в фоне
    this.seq = 0; this.running = null; this.paused = false; this.haltedUntil = 0; this.haltReason = null;
  }

  engine(gameId) {
    if (this.engines.has(gameId)) return this.engines.get(gameId);
    const game = GAMES[gameId];
    if (!game || !game.enabled) return null;
    const trade = new TradeApi(game, this.env, this.getSettings);
    const economy = new Economy(game, this.env);
    const pricer = new Pricer(game, this.env, trade, economy, this.getSettings);
    const e = { game, trade, economy, pricer };
    const onWait = (kind) => (ms, reason) => this.broadcast({ type: 'wait', kind, ms, reason });
    trade.limiters.search.onWait = onWait('search');
    trade.limiters.fetch.onWait = onWait('fetch');
    this.engines.set(gameId, e);
    return e;
  }

  broadcast(msg) { for (const p of this.ports) this.send(p, msg); }
  send(port, msg) { try { port.postMessage(msg); } catch { /* вкладка закрылась */ } }
  broadcastStatus() { this.broadcast(this.status()); }

  tradeAuth() {
    const s = this.getSettings(); const o = {};
    for (const [id, e] of this.engines) o[id] = e.trade.tier() === 'auth' ? (e.trade.loggedIn === true ? 'yes' : 'unknown') : (s.useSession ? 'no' : 'off');
    return o;
  }

  status() {
    return { type: 'status', queued: this.tasks.size + (this.running ? 1 : 0), paused: this.paused, haltedUntil: this.haltedUntil, haltReason: this.haltReason, tradeAuth: this.tradeAuth(), ...this.extraStatus() };
  }

  notify(task, patch) {
    for (const [port, uids] of task.subs) for (const uid of uids) this.send(port, { type: 'update', uid, result: { ...patch, uid } });
  }

  // Очерёдность задачи: то, что не на виду (другие пресеты билда), идёт после всего видимого.
  rank(t) {
    if (t.boost) return -1; // на эту вещь навели курсор: её цена нужна прямо сейчас
    for (const [port, uids] of t.subs) {
      const f = this.focus.get(port);
      if (!f) return t.priority;
      for (const uid of uids) if (f.has(uid)) return t.priority;
    }
    return t.priority + 100;
  }

  async pump() {
    if (this.running || this.paused) return;
    if (this.haltedUntil > this.env.now()) { setTimeout(() => this.pump(), Math.min(this.haltedUntil - this.env.now() + 50, 20000)); return; }
    let next = null; let best = Infinity;
    for (const t of this.tasks.values()) {
      if (!t.subs.size) continue;
      const pr = this.rank(t);
      if (!next || pr < best || (pr === best && t.seq < next.seq)) { next = t; best = pr; }
    }
    if (!next) { for (const [k, t] of this.tasks) if (!t.subs.size) this.tasks.delete(k); this.broadcastStatus(); return; }
    this.tasks.delete(next.key);
    this.running = next;
    this.broadcastStatus();
    try {
      const res = await next.run((pr) => this.notify(next, { status: 'pending', progress: pr, ...(next.preliminary || {}) }));
      if (res?.more) {
        // Задача сделала один поиск и просит продолжения. Показываем, что уже есть, и ставим её
        // за теми, кто ещё не искал ни разу: так вся страница получает цены быстро, а уточнения идут следом.
        if (res.partial) next.preliminary = res.partial;
        this.notify(next, next.preliminary ? { ...next.preliminary, status: 'pending' } : { status: 'queued' });
        if (!next.resumed) { next.resumed = true; next.priority += 10; }
        next.seq = this.seq++;
        if (next.subs.size) this.tasks.set(next.key, next);
      } else this.notify(next, res);
      this.haltReason = null;
    } catch (e) {
      const kind = e instanceof TradeError ? e.kind : 'error';
      this.notify(next, { ...(next.preliminary || {}), status: next.preliminary?.value !== undefined ? 'done' : 'error', error: kind, message: String(e?.message || e) });
      if (kind === 'auth' || kind === 'network' || kind === 'ratelimit') {
        // дальше долбить бессмысленно: ждём и говорим, в чём дело
        this.haltedUntil = this.env.now() + (kind === 'ratelimit' ? 120000 : 60000); this.haltReason = kind;
        next.attempts = (next.attempts || 0) + 1;
        if (next.attempts < 3) this.tasks.set(next.key, next); // вернём задачу в очередь, но не бесконечно
      } else { this.haltReason = null; }
    } finally {
      this.running = null;
      this.broadcastStatus();
      this.pump();
    }
  }

  async handlePrice(port, msg) {
    await this.ready;
    const skip = () => this.send(port, { type: 'update', uid: msg.uid, result: { uid: msg.uid, status: 'skip' } });
    if (!this.getSettings().enabled) { skip(); return; }
    const eng = this.engine(msg.game);
    if (!eng) { skip(); return; }
    try {
      const { result, task } = await eng.pricer.prepare(msg.item, msg.ctx);
      this.send(port, { type: 'update', uid: msg.uid, result: { ...result, uid: msg.uid } });
      if (!task) return;
      let t = this.tasks.get(task.key);
      if (this.running && this.running.key === task.key) t = this.running;
      if (!t) { t = { ...task, subs: new Map(), seq: this.seq++, preliminary: result.value !== undefined ? result : null }; this.tasks.set(task.key, t); }
      else if (t.preliminary && t.preliminary !== result) this.send(port, { type: 'update', uid: msg.uid, result: { ...t.preliminary, status: 'pending', uid: msg.uid } });
      if (!t.subs.has(port)) t.subs.set(port, new Set());
      t.subs.get(port).add(msg.uid);
      this.broadcastStatus();
      this.pump();
    } catch (e) {
      const kind = e instanceof TradeError ? e.kind : 'error';
      this.send(port, { type: 'update', uid: msg.uid, result: { uid: msg.uid, status: 'error', error: kind, message: String(e?.message || e) } });
    }
  }

  dropPort(port) {
    this.ports.delete(port); this.focus.delete(port);
    for (const t of this.tasks.values()) t.subs.delete(port);
    if (this.running) this.running.subs.delete(port);
  }

  async removeKeys(re) {
    const keys = (await this.env.storage.keys()).filter((k) => re.test(k));
    for (const k of keys) await this.env.storage.remove(k);
    return keys.length;
  }
  clearPriceCache() { return this.removeKeys(/^pc:/); }
  async clearAllData() { const n = await this.removeKeys(/^(pc:|td:|eco:)/); this.engines.clear(); return n; }

  // port: { postMessage(msg), onMessage: { addListener(fn) }, onDisconnect: { addListener(fn) } }
  connect(port) {
    this.ports.add(port);
    port.onDisconnect.addListener(() => this.dropPort(port));
    port.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'price') this.handlePrice(port, msg);
      else if (msg.type === 'ping') this.send(port, { type: 'pong' });
      else if (msg.type === 'pause') { this.paused = !!msg.value; this.broadcastStatus(); if (!this.paused) this.pump(); }
      else if (msg.type === 'focus') { if (Array.isArray(msg.uids)) this.focus.set(port, new Set(msg.uids)); else this.focus.delete(port); }
      else if (msg.type === 'boost') { for (const t of this.tasks.values()) if (t.subs.get(port)?.has(msg.uid)) t.boost = true; }
      else if (msg.type === 'userSearch') { try { this.engine(msg.game || 'poe2').trade.limiters.search.note(1); } catch { /* не страшно */ } }
      else if (msg.type === 'forget') { for (const t of this.tasks.values()) t.subs.get(port)?.delete(msg.uid); }
      else if (msg.type === 'reset') {
        for (const t of this.tasks.values()) t.subs.delete(port);
        this.haltedUntil = 0; this.haltReason = null;
        for (const e of this.engines.values()) e.trade.resetAuth();
        this.clearPriceCache().then(() => this.send(port, { type: 'resetDone' }));
      } else if (msg.type === 'status') this.send(port, this.status());
    });
    this.ready.then(() => this.send(port, { ...this.status(), type: 'hello', settings: this.getSettings() }));
  }
}
