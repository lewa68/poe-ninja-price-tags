// Работает в контексте страницы mobalytics.gg. Достаёт предметы билда из данных, которые сайт уже держит
// в памяти: видимые на странице и те, что лежат в остальных пресетах. Своих запросов не делает.
(() => {
  if (window.__pnpBridge) return;
  window.__pnpBridge = true;
  const SRC = 'pnp-bridge';
  const PATH_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?poe-2\//;
  const SEL = 'img[src*="/2DItems/"]';

  const fiberOf = (el) => { for (const k in el) if (k.startsWith('__reactFiber$')) return el[k]; return null; };
  const isGear = (o) => !!o && typeof o === 'object' && typeof o.itemClassSlug === 'string' && typeof o.iconURL === 'string';
  const isJewel = (o) => !!o && typeof o === 'object' && typeof o.jewelSlug === 'string' && typeof o.iconURL === 'string';
  // CDN подставляет перед путём /cdn-cgi/image/<параметры>/, сравниваем без этой приставки
  const iconPath = (u) => new URL(u, location.href).pathname.replace(/^\/cdn-cgi\/image\/[^/]+/, '');
  const sameIcon = (a, b) => { try { return iconPath(a) === iconPath(b); } catch { return a === b; } };

  // Что нарисовано этой картинкой: вещь из экипировки, самоцвет из дерева или родовой камень.
  function find(img) {
    let f = fiberOf(img); let depth = 0; let tip = null;
    while (f && depth < 16) {
      const p = f.memoizedProps;
      if (p && typeof p === 'object') {
        if (!tip && p.data && typeof p.data === 'object' && typeof p.data.title === 'string') tip = p.data;
        if (isGear(p.item)) return sameIcon(p.item.iconURL, img.src) ? { kind: 'gear', item: p.item, runes: p.runes, tip } : null;
        const j = isJewel(p.jewelsState) ? p.jewelsState : (isJewel(p.item) ? p.item : null);
        if (j) return sameIcon(j.iconURL, img.src) ? { kind: 'jewel', item: j, tip } : null;
      }
      f = f.return; depth++;
    }
    if (tip && tip.type === 'supportSkillGems' && /\/Lineage\//.test(img.src)) return { kind: 'gem', item: { title: tip.title, iconURL: img.src }, tip };
    return null;
  }

  // Хранилище документа: в нём все пресеты билда и отметка, какой выбран.
  function docState(img) {
    let f = fiberOf(img); let depth = 0;
    while (f && depth < 120) {
      const ds = f.memoizedProps?.documentState;
      if (ds && typeof ds === 'object' && ds.document) return ds;
      f = f.return; depth++;
    }
    return null;
  }

  function variantSlots(v) {
    const out = [];
    const push = (s) => { if (s && typeof s === 'object' && isGear(s.commonItem)) out.push({ kind: 'gear', item: s.commonItem, runes: s.runes }); };
    for (const val of Object.values(v?.equipment || {})) {
      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
      if ('commonItem' in val) push(val);
      else for (const sub of Object.values(val)) push(sub); // наборы оружия: set1, set2
    }
    for (const j of v?.passiveTree?.jewels || []) if (isJewel(j)) out.push({ kind: 'jewel', item: j });
    return out;
  }

  function hash(str) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
  }
  const linesOf = (it) => (it.explicitDescriptions || []).map((d) => d && d.description).filter((x) => typeof x === 'string' && x.trim());
  // Одинаковые вещи в разных пресетах получают один и тот же ключ: цена ищется один раз.
  function keyOf(slot) {
    const it = slot.item;
    if (slot.kind === 'gem') return `mb${hash(`gem|${it.title}`)}`;
    return `mb${hash(JSON.stringify([slot.kind, it.slug || it.jewelSlug, !!it.isUnique, linesOf(it), (it.stats || []).map((x) => x && `${x.name}=${x.value}`), it.poe2TradeRequest?.url || '', (slot.runes || []).map((r) => r && r.slug)]))}`;
  }

  // Mobalytics сам строит ссылку на трейд: в ней лига, категория и статы с нижними границами.
  const decoded = new Map();
  async function decode(url) {
    if (!url) return null;
    if (decoded.has(url)) return decoded.get(url);
    let res = null;
    try {
      const m = /\/trade\/search\/[^/]+\/([^/]+)\/([^/?#]+)/.exec(url);
      const bin = atob(m[2].replace(/-/g, '+').replace(/_/g, '/'));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      res = { league: decodeURIComponent(m[1]), query: JSON.parse(text) };
    } catch { /* ссылка другого вида: обойдёмся названием и модами */ }
    decoded.set(url, res);
    return res;
  }

  const SMALL = new Set(['of', 'the', 'to', 'and', 'in']);
  const titleCase = (slug) => String(slug || '').split('-').filter(Boolean).map((w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ');
  let league = null;

  async function toRaw(slot, uid) {
    const it = slot.item;
    if (slot.kind === 'gem') return { id: uid, icon: it.iconURL, typeLine: it.title, baseType: it.title, frameType: 4, support: true, pnpLineage: true };
    const dq = await decode(it.poe2TradeRequest?.url);
    const q = dq?.query || {};
    if (dq?.league) league = dq.league;
    const unique = !!it.isUnique;
    const jewel = slot.kind === 'jewel';
    const lines = linesOf(it);
    const stats = [];
    for (const g of q.stats || []) if (!g.type || g.type === 'and') for (const f of g.filters || []) if (f && f.id && !f.disabled) stats.push({ id: f.id, min: f.value?.min, max: f.value?.max });
    const title = slot.tip?.title || '';
    let name = ''; let base = '';
    if (unique) { name = it.name || q.name || title; base = slot.tip?.poe2BaseName || q.type || ''; }
    else base = it.name || q.type || (jewel ? title : '');
    // Итоговая защита вещи: по ней броня ищется так же, как на poe.ninja (сумма защиты вместо локальных модов).
    const num = (n) => { const st = (it.stats || []).find((x) => x && x.name === n); const v = st ? parseFloat(String(st.value).replace(/[^\d.]/g, '')) : NaN; return v > 0 ? v : undefined; };
    const props = { armour: num('Armour'), evasion: num('Evasion Rating'), es: num('Energy Shield'), quality: num('Quality') };
    const hasDef = !!(props.armour || props.evasion || props.es);
    // Имена модов, которые Mobalytics подобрал при импорте. Это догадки сайта, оценщик сверяет их со значениями.
    const ids = [...(it.prefixes || []), ...(it.suffixes || [])].map((p) => p && p.slug).filter((x) => typeof x === 'string' && x);
    return {
      id: uid, icon: it.iconURL, name, typeLine: base, baseType: base, frameType: unique ? 3 : 2,
      explicitMods: lines,
      mods: !unique && ids.length ? { explicit: ids.map((id) => ({ id })) } : undefined,
      pnpProps: hasDef ? props : undefined,
      pnpQuality: props.quality || 0,
      // точных значений нет (самоцветы, вещи без описания): берём статы из запроса Mobalytics
      pnpStats: !unique && !lines.length ? stats : [],
      pnpCategory: q.filters?.type_filters?.filters?.category?.option || null,
      pnpSlug: unique ? null : (it.jewelSlug || it.slug || null),
      pnpNoProps: !hasDef,
      inventoryId: jewel ? 'PassiveJewels' : (/flask$/.test(it.itemClassSlug || '') ? 'Flask' : ''),
      corrupted: (it.modifiers || []).includes('Corrupted'),
      socketedItems: (slot.runes || []).filter((r) => r && r.slug).map((r) => ({ typeLine: titleCase(r.slug), frameType: 5 })),
    };
  }

  window.__pnpBridgeApi = { toRaw, variantSlots, keyOf }; // для проверок из консоли и тестов

  const sent = new Set(); let lastPage = ''; let lastSig = ''; let busy = false; let again = false; let timer = null;

  async function scan() {
    timer = null;
    if (busy) { again = true; return; }
    busy = true;
    try {
      if (!PATH_RE.test(location.pathname)) return;
      const page = location.origin + location.pathname; // выбранный пресет живёт в параметрах адреса, страница та же
      if (page !== lastPage) { lastPage = page; sent.clear(); lastSig = ''; }
      const batch = []; const bg = []; const focus = new Set(); const counts = new Map(); let anchor = null;
      const uidFor = (slot, seen) => { const k = keyOf(slot); const n = seen.get(k) || 0; seen.set(k, n + 1); return `${k}#${n}`; };
      for (const img of document.querySelectorAll(SEL)) {
        let slot = null;
        try { slot = find(img); } catch { /* другая версия сайта — пропустим */ }
        const w = slot ? img.getBoundingClientRect().width : 0;
        // мелкие значки в списке приоритетов повторяют экипировку: ценник там только мешает
        if (!slot || !w || (w < 30 && slot.kind !== 'gem')) { if (img.dataset.pnpUid) delete img.dataset.pnpUid; continue; }
        const uid = uidFor(slot, counts);
        if (img.dataset.pnpUid !== uid) img.dataset.pnpUid = uid;
        focus.add(uid);
        if (slot.kind === 'gear' && !anchor) anchor = img;
        if (!sent.has(uid)) { sent.add(uid); batch.push({ uid, item: await toRaw(slot, uid) }); }
      }
      // остальные пресеты: выбранный целиком (вместе со вторым набором оружия) на виду, прочие в фоне.
      // Какой пресет открыт, смотрим по вещам на экране: состояние страницы при переключении вкладок
      // может отставать, а нарисованные ячейки не врут. Состояние решает только при равном счёте.
      try {
        const ds = anchor && docState(anchor);
        const declared = new Set(ds?.activeVariantIds || []);
        const visible = new Set(focus);
        const per = [];
        for (const v of ds?.document?.data?.buildVariants?.values || []) {
          const seen = new Map();
          const slots = variantSlots(v).map((slot) => ({ slot, uid: uidFor(slot, seen) }));
          const hit = slots.filter((x) => visible.has(x.uid)).length;
          per.push({ v, slots, hit, score: hit + (declared.has(v.id) ? 0.5 : 0) });
        }
        const best = per.reduce((a, b) => (!a || b.score > a.score ? b : a), null);
        for (const p of per) {
          const on = best && best.hit > 0 ? p === best : declared.has(p.v.id);
          for (const { slot, uid } of p.slots) {
            if (on) focus.add(uid);
            if (!sent.has(uid)) { sent.add(uid); (on ? batch : bg).push({ uid, item: await toRaw(slot, uid) }); }
          }
        }
      } catch { /* без остальных пресетов тоже работаем */ }
      const sig = [...focus].sort().join('|');
      if (batch.length || bg.length || sig !== lastSig) {
        lastSig = sig;
        window.postMessage({ source: SRC, type: 'items', game: 'poe2', href: page, items: batch, bg, focus: [...focus], ctx: { league: league || '' } }, location.origin);
      }
    } finally {
      busy = false;
      if (again) { again = false; schedule(); }
    }
  }

  const schedule = () => { if (!timer) timer = setTimeout(scan, 400); };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'pnp-content') return;
    if (e.data.type === 'rescan') { sent.clear(); lastSig = ''; schedule(); }
  });
  setInterval(schedule, 2000); // переключение пресета иногда меняет только данные, без новых узлов
  schedule();
})();
