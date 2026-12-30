// Сопоставление строк модов с идентификаторами статов трейда.
// Работает на любом языке: шаблоны берутся из /data/stats того же языка, что и текст предмета.

const NUM_RE = /[+\-−–]?\d+(?:[.,]\d+)?/g;

export function stripMarkup(text) {
  return String(text || '')
    .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
    .replace(/\[([^\]]*)\]/g, '$1');
}

// Возвращает ключ шаблона и числа, стоявшие на местах '#'.
export function normalizeLine(text) {
  const values = [];
  let s = stripMarkup(text).replace(/\r/g, '').replace(/\s*\n\s*/g, ' ');
  s = s.replace(NUM_RE, (m) => {
    values.push(parseFloat(m.replace(',', '.').replace(/[−–]/, '-')));
    return '#';
  });
  s = s.replace(/\s+/g, ' ').trim().toLowerCase();
  return { key: s, values };
}

// Шаблон трейда: '#' — подстановка, цифры — литералы. Приводим к тому же ключу.
function normalizeTemplate(text) {
  let local = false;
  let s = String(text || '').replace(/\r/g, '').replace(/\s*\n\s*/g, ' ');
  if (/\s*\((local|локальн[а-я]*)\)\s*$/i.test(s)) { local = true; s = s.replace(/\s*\([^()]*\)\s*$/, ''); }
  const slots = []; // для каждого '#' в ключе: null (подстановка) или число-литерал
  s = s.replace(/#|[+\-−–]?\d+(?:[.,]\d+)?/g, (m) => {
    if (m === '#') { slots.push(null); return '#'; }
    slots.push(parseFloat(m.replace(',', '.').replace(/[−–]/, '-')));
    return '#';
  });
  // "+#" в шаблоне и "+12" в предмете должны дать один ключ
  s = s.replace(/\+#/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  return { key: s, slots, local };
}

// Ключ шаблона трейда: тот же, что даёт normalizeLine для строки предмета на том же языке.
export const templateKey = (text) => normalizeTemplate(text).key;

const SWAPS = [
  ['increased', 'reduced'], ['more', 'less'],
  ['увеличение', 'уменьшение'], ['увеличен', 'уменьшен'], ['увеличена', 'уменьшена'], ['увеличено', 'уменьшено'],
  ['повышение', 'снижение'], ['повышен', 'снижен'], ['повышена', 'снижена'], ['повышено', 'снижено'],
  ['больше', 'меньше'],
];

function swapWords(key) {
  for (const [a, b] of SWAPS) {
    const ra = new RegExp(`(^|[^\\p{L}])${a}(?=$|[^\\p{L}])`, 'u');
    const rb = new RegExp(`(^|[^\\p{L}])${b}(?=$|[^\\p{L}])`, 'u');
    if (rb.test(key)) return key.replace(rb, `$1${a}`);
    if (ra.test(key)) return key.replace(ra, `$1${b}`);
  }
  return null;
}

export class StatIndex {
  // statsResult — поле result из /api/trade/data/stats
  constructor(statsResult) {
    this.byDomain = new Map(); // domain -> Map(key -> [{id, slots, local, text}])
    this.byId = new Map();
    for (const group of statsResult || []) {
      for (const e of group.entries || []) {
        const domain = String(e.id).split('.')[0];
        const t = normalizeTemplate(e.text);
        const rec = { id: e.id, slots: t.slots, local: t.local, text: e.text };
        this.byId.set(e.id, rec);
        if (!this.byDomain.has(domain)) this.byDomain.set(domain, new Map());
        const m = this.byDomain.get(domain);
        if (!m.has(t.key)) m.set(t.key, []);
        m.get(t.key).push(rec);
      }
    }
  }

  textOf(id) { return this.byId.get(id)?.text || null; }

  // domains — в каком порядке пробовать ('explicit', 'desecrated', ...)
  // preferLocal — предмет с собственными свойствами (броня, оружие)
  match(line, domains, preferLocal) {
    const n = normalizeLine(line);
    const tryKey = (key, negate) => {
      for (const domain of domains) {
        const cands = this.byDomain.get(domain)?.get(key);
        if (!cands || !cands.length) continue;
        // литералы шаблона должны совпасть с числами строки
        const scored = cands.map((c) => {
          let ok = true; const vals = [];
          if (c.slots.length !== n.values.length) ok = false;
          else c.slots.forEach((lit, i) => {
            if (lit === null) vals.push(n.values[i]);
            else if (Math.abs(lit - n.values[i]) > 1e-9) ok = false;
          });
          return { c, ok, vals };
        });
        let pool = scored.filter((x) => x.ok);
        if (!pool.length) pool = scored.map((x) => ({ ...x, vals: n.values.filter((_, i) => x.c.slots[i] === null || x.c.slots[i] === undefined) }));
        const locals = pool.filter((x) => x.c.local);
        const globals = pool.filter((x) => !x.c.local);
        let pick;
        if (preferLocal && locals.length) pick = locals;
        else if (globals.length) pick = globals;
        else pick = pool;
        const vals = pick[0].vals.map((v) => (negate ? -v : v));
        return { ids: pick.map((x) => x.c.id), values: vals, domain, key, negated: !!negate };
      }
      return null;
    };
    const direct = tryKey(n.key, false);
    if (direct) return direct;
    const swapped = swapWords(n.key);
    if (swapped) { const r = tryKey(swapped, true); if (r) return r; }
    // "an additional Arrow" на вещи против "# additional Arrows" в справочнике трейда
    const one = n.key.match(/^(.*\b)an? additional (\w+)(.*)$/);
    if (one) {
      for (const plural of [`${one[2]}s`, one[2]]) {
        const cands = domains.map((d) => this.byDomain.get(d)?.get(`${one[1]}# additional ${plural}${one[3]}`)).find((c) => c && c.length);
        if (cands) return { ids: cands.map((c) => c.id), values: [1], domain: cands[0].id.split('.')[0], key: `${one[1]}# additional ${plural}${one[3]}`, negated: false };
      }
    }
    return null;
  }
}

// Одно число для порога: у "Adds # to #" берём среднее.
export function scalarValue(values) {
  if (!values || !values.length) return null;
  if (values.length === 1) return values[0];
  if (values.length === 2) return (values[0] + values[1]) / 2;
  return values[0];
}

export function threshold(value, pct) {
  if (value === null || value === undefined || !isFinite(value)) return null;
  const t = value * pct / 100;
  const a = Math.abs(value);
  if (!Number.isInteger(value)) return Math.round(t * 10) / 10;
  if (a <= 3) return value; // +1 к стрелам, +2 к уровню умений: на таких числах "чуть меньше" значит другой мод
  if (a < 10) return Math.round(t);
  return value >= 0 ? Math.floor(t + 1e-6) : Math.ceil(t - 1e-6);
}
