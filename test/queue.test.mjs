// Очередь оценки: один поиск на вещь за заход, уточнения после того, как все получили первый ответ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Pricer } from '../src/core/pricer.js';
import { PriceService } from '../src/core/service.js';

const rates = new Map([['divine', 1], ['exalted', 0.01]]);
function fakePricer(totals) {
  const calls = { search: [], fetch: 0 };
  const trade = {
    search: async (_l, q) => { calls.search.push(q.i); const n = totals[q.i]; return { id: `id${q.i}`, total: n, result: Array.from({ length: Math.min(n, 10) }, (_, k) => `r${k}`) }; },
    fetchListings: async (ids) => { calls.fetch++; return ids.map((_, k) => ({ listing: { price: { amount: 10 + k, currency: 'exalted' } }, item: { baseType: 'Ring' } })); },
    pageUrl: async (q, _l, _d, _t, _k, id) => `link:${id || q.i}`,
  };
  const economy = { exchange: async () => ({ rates }) };
  const p = new Pricer({ id: 'poe2' }, { now: () => 0 }, trade, economy, () => ({ status: 'securable' }));
  const plan = { steps: totals.map((_, i) => ({ query: { i }, used: totals.length - i, total: totals.length })) };
  const st = { lo: 0, hi: totals.length - 1, best: null, weak: null, probes: 0, lastQuery: null, lastErr: null };
  const c = { league: 'L', dataLang: 'en', tradeLang: 'en', settings: { status: 'securable' } };
  const run = () => p.advance({ name: 'x', baseType: 'Ring' }, plan, st, c, { uid: 'u' }, null, null, 'guest');
  return { run, calls };
}

test('много лотов на средней ступени: сразу цена, потом уточнение строже', async () => {
  const { run, calls } = fakePricer([0, 0, 50, 200, 500]);
  const a = await run();
  assert.equal(a.more, true); assert.equal(a.partial.step, 3); assert.equal(a.partial.relaxed, true);
  const b = await run(); assert.equal(b.more, true); assert.equal(b.partial.step, 3);
  const fin = await run();
  assert.equal(fin.status, 'done'); assert.equal(fin.step, 3); assert.equal(fin.link, 'link:id2');
  assert.deepEqual(calls.search, [2, 0, 1]); assert.equal(calls.fetch, 1, 'лоты одной ступени читаются один раз');
});

test('горстка лотов: строже не ищем, хватает одного поиска', async () => {
  const { run, calls } = fakePricer([0, 0, 4, 200, 500]);
  const fin = await run();
  assert.equal(fin.status, 'done'); assert.equal(fin.step, 3); assert.equal(fin.total, 4);
  assert.deepEqual(calls.search, [2]);
});

test('пусто на средней: идём мягче, пусто везде: честное "нет лотов"', async () => {
  const hit = fakePricer([0, 0, 0, 0, 9]);
  assert.equal((await hit.run()).more, true); assert.equal((await hit.run()).more, true);
  const fin = await hit.run(); assert.equal(fin.step, 5); assert.deepEqual(hit.calls.search, [2, 3, 4]);
  const none = fakePricer([0, 0, 0]);
  await none.run(); const r = await none.run(); assert.equal(r.status, 'none');
});

test('один-два лота держим про запас и берём, если мягче ничего нет', async () => {
  const { run } = fakePricer([0, 2, 0]);
  let r = await run(); while (r.more) r = await run();
  assert.equal(r.status, 'done'); assert.equal(r.thin, true);
});

test('сервис: сначала по одному поиску на каждую вещь, потом уточнения; уники в хвосте', async () => {
  const order = [];
  const svc = new PriceService({ env: { now: () => 0, storage: { keys: async () => [] } }, getSettings: () => ({ enabled: true, useSession: false }) });
  const mk = (name, priority, runs) => { let n = 0; return { key: name, priority, run: async () => { order.push(`${name}${++n}`); return n < runs ? { more: true, partial: { value: n, status: 'done' } } : { status: 'done', value: 99 }; } }; };
  const tasks = { a: mk('a', 1, 2), u: mk('u', 20, 1), b: mk('b', 1, 3), f: mk('f', 3, 1) };
  svc.engine = () => ({ pricer: { prepare: async (item) => ({ result: { status: 'queued' }, task: tasks[item] }) } });
  const got = [];
  const port = { postMessage: (m) => { if (m.type === 'update') got.push(`${m.uid}:${m.result.status}:${m.result.value ?? ''}`); } };
  svc.ports.add(port);
  svc.paused = true;
  for (const k of ['a', 'u', 'b', 'f']) await svc.handlePrice(port, { game: 'poe2', uid: k, item: k });
  svc.paused = false; svc.pump();
  for (let i = 0; i < 50 && (svc.running || svc.tasks.size); i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(order, ['a1', 'b1', 'f1', 'a2', 'b2', 'b3', 'u1']);
  assert.ok(got.includes('a:pending:1'), 'предварительная цена ушла на страницу');
  assert.ok(got.includes('a:done:99') && got.includes('b:done:99') && got.includes('u:done:99'));
});

test('сервис: вещи выбранного пресета идут раньше остальных, и очередь перестраивается при переключении', async () => {
  const order = [];
  const svc = new PriceService({ env: { now: () => 0, storage: { keys: async () => [] } }, getSettings: () => ({ enabled: true, useSession: false }) });
  let gate = null; // первая задача ждёт, пока мы переключим пресет
  const mk = (name) => ({ key: name, priority: 1, run: async () => { order.push(name); if (name === 'a1' && gate) await gate.p; return { status: 'done', value: 1 }; } });
  const tasks = Object.fromEntries(['a1', 'a2', 'b1', 'b2', 'c1'].map((n) => [n, mk(n)]));
  svc.engine = () => ({ pricer: { prepare: async (item) => ({ result: { status: 'queued' }, task: tasks[item] }) } });
  const port = { postMessage: () => {}, onMessage: { addListener: (fn) => { port.emit = fn; } }, onDisconnect: { addListener: () => {} } };
  svc.connect(port);
  svc.paused = true;
  port.emit({ type: 'focus', uids: ['a1', 'a2'] });
  // чужие пресеты пришли в очередь раньше выбранного
  for (const k of ['b1', 'c1', 'b2', 'a1', 'a2']) await svc.handlePrice(port, { game: 'poe2', uid: k, item: k });
  gate = {}; gate.p = new Promise((r) => { gate.open = r; });
  svc.paused = false; svc.pump();
  await new Promise((r) => setTimeout(r, 10));
  port.emit({ type: 'focus', uids: ['b1', 'b2'] }); // пользователь переключил пресет, пока считалась первая вещь
  gate.open();
  for (let i = 0; i < 50 && (svc.running || svc.tasks.size); i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(order, ['a1', 'b1', 'b2', 'c1', 'a2']);
});

test('ограничитель: два запроса в окне остаются человеку, открытая ссылка отодвигает очередь', async () => {
  const { RateLimiter } = await import('../src/core/limiter.js');
  let now = 1_000_000;
  const env = { now: () => now, sleep: async (ms) => { now += ms; }, storage: { get: async () => null, set: async () => {} } };
  const lim = new RateLimiter('t', [[5, 10, 60]], env, () => 0.9);
  lim.reserve = 2; lim.minGapMs = 0;
  for (let i = 0; i < 3; i++) await lim.acquire();
  assert.equal(now, 1_000_000); // три запроса из пяти уходят сразу
  assert.ok(lim.waitMs(now) > 0); // четвёртый ждёт: два места держим под сайт трейда
  now += 11_000;
  assert.equal(lim.waitMs(now), 0);
  lim.note(1); // человек открыл ссылку на трейд
  await lim.acquire(); await lim.acquire();
  assert.ok(lim.waitMs(now) > 0); // вместе с его запросом снова три: очередь ждёт
});

test('сервис: вещь под курсором считается вне очереди', async () => {
  const order = [];
  const svc = new PriceService({ env: { now: () => 0, storage: { keys: async () => [] } }, getSettings: () => ({ enabled: true, useSession: false }) });
  const mk = (name) => ({ key: name, priority: 1, run: async () => { order.push(name); return { status: 'done', value: 1 }; } });
  svc.paused = true;
  svc.engine = () => ({ pricer: { prepare: async (item) => ({ result: { status: 'queued' }, task: mk(item) }) } });
  const listeners = [];
  const port = { postMessage() {}, onMessage: { addListener: (fn) => listeners.push(fn) }, onDisconnect: { addListener() {} } };
  svc.connect(port);
  for (const n of ['a', 'b', 'c']) await svc.handlePrice(port, { type: 'price', game: 'poe2', uid: n, item: n });
  listeners[0]({ type: 'boost', uid: 'c' });
  svc.paused = false; await svc.pump();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(order, ['c', 'a', 'b']);
});
