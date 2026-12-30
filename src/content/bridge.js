// Работает в контексте самой страницы poe.ninja. Достаёт данные предметов,
// которые сайт уже загрузил и держит в памяти, и передаёт их расширению.
// Никаких дополнительных запросов к poe.ninja не делает.
(() => {
  if (window.__pnpBridge) return;
  window.__pnpBridge = true;
  const SRC = 'pnp-bridge';
  const GAME_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?(poe2|poe1)\//;

  const fiberOf = (el) => { for (const k in el) if (k.startsWith('__reactFiber$')) return el[k]; return null; };
  const looksItem = (o) => !!o && typeof o === 'object' && typeof o.icon === 'string' && ('typeLine' in o || 'baseType' in o) && ('frameType' in o || 'frameTypeId' in o);
  const looksChar = (o) => !!o && typeof o === 'object' && !Array.isArray(o) && typeof o.league === 'string' && Array.isArray(o.items) && Array.isArray(o.skills);

  function findItem(el) {
    let f = fiberOf(el); let depth = 0;
    while (f && depth < 30) {
      const p = f.memoizedProps;
      if (p && typeof p === 'object') {
        for (const k of Object.keys(p)) {
          const v = p[k];
          if (looksItem(v)) return v;
          if (v && typeof v === 'object' && looksItem(v.itemData)) return v.itemData;
        }
      }
      f = f.return; depth++;
    }
    return null;
  }

  function findChar(el) {
    let f = fiberOf(el); let depth = 0;
    while (f && depth < 140) {
      const p = f.memoizedProps;
      if (p && typeof p === 'object') for (const k of Object.keys(p)) if (looksChar(p[k])) return p[k];
      let s = f.memoizedState; let i = 0;
      while (s && typeof s === 'object' && i < 30) { if (looksChar(s.memoizedState)) return s.memoizedState; s = s.next; i++; }
      f = f.return; depth++;
    }
    return null;
  }

  const DROP = new Set(['gemTabs', 'flavourText', 'descrText', 'secDescrText', 'additionalProperties', 'socketedIcon', 'hybrid']);
  function clean(item) {
    const out = {};
    for (const k of Object.keys(item)) {
      if (DROP.has(k)) continue;
      const v = item[k];
      if (k === 'socketedItems') {
        // моды и свойства руны нужны, чтобы узнать руну наследия и понять, какая строка вещи от неё
        out[k] = (v || []).map((s) => ({ id: s.id, typeLine: s.typeLine, baseType: s.baseType, name: s.name, icon: s.icon, frameType: s.frameType, frameTypeId: s.frameTypeId, support: s.support, explicitMods: s.explicitMods, implicitMods: s.implicitMods, enchantMods: s.enchantMods, runeMods: s.runeMods, properties: s.properties, descrText: s.descrText, secDescrText: s.secDescrText }));
      } else out[k] = v; // mods (внутренние имена модов и выпавшие числа) тоже идут дальше: по ним определяется тир
    }
    try { return JSON.parse(JSON.stringify(out)); } catch { return null; }
  }

  function context(char) {
    if (!char) return null;
    const skills = [];
    for (const s of char.skills || []) {
      const d = (s.dps || [])[0];
      if (!d) continue;
      const gem = (s.allGems || [])[0];
      skills.push({ name: d.name, dps: d.dps, damageTypes: d.damageTypes, tags: gem?.itemData?.properties?.[0]?.name || '' });
    }
    const ds = char.defensiveStats || {};
    return {
      league: char.league, class: char.class, level: char.level, name: char.name, account: char.account,
      defensiveStats: { life: ds.life, energyShield: ds.energyShield, mana: ds.mana, armour: ds.armour, evasionRating: ds.evasionRating },
      skills,
    };
  }

  // Карточки-подсказки и окно поиска трейда тоже рисуют картинку предмета — их не трогаем.
  function inPopup(img) {
    if (img.closest('dialog, [role="tooltip"], [role="dialog"], [class*="_item-body_"], .pnp-tip, .pnp-panel')) return true;
    const a = img.closest('article');
    if (!a) return false;
    if (a.parentElement && a.parentElement.closest('article')) return true;
    return (a.getAttribute('style') || '').includes('--item-');
  }

  let charCtx = null; let lastHref = location.href; let timer = null;

  function scan(force) {
    timer = null;
    const m = GAME_RE.exec(location.pathname);
    if (!m) return;
    if (location.href !== lastHref) { lastHref = location.href; charCtx = null; force = true; }
    const batch = [];
    const imgs = document.querySelectorAll('img[src*="poecdn.com/"]');
    for (const img of imgs) {
      if (!force && img.dataset.pnpSrc === img.src) continue;
      if (inPopup(img)) continue;
      let item = null;
      try { item = findItem(img); } catch { /* другая версия React — пропустим */ }
      img.dataset.pnpSrc = img.src;
      if (!item || !item.id) { delete img.dataset.pnpUid; continue; }
      if (item.icon !== img.src) { delete img.dataset.pnpUid; continue; } // картинка руны в гнезде, а не сам предмет
      if (!charCtx) { try { charCtx = context(findChar(img)); } catch { /* без описания билда тоже работаем */ } }
      img.dataset.pnpUid = item.id;
      const c = clean(item);
      if (c) batch.push({ uid: item.id, item: c });
    }
    if (batch.length || force) window.postMessage({ source: SRC, type: 'items', game: m[1], href: location.href, items: batch, ctx: charCtx }, location.origin);
  }

  const schedule = (force) => { if (force) { clearTimeout(timer); timer = null; scan(true); return; } if (!timer) timer = setTimeout(() => scan(false), 500); };

  new MutationObserver(() => schedule(false)).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'pnp-content') return;
    if (e.data.type === 'rescan') schedule(true);
  });
  setInterval(() => { if (location.href !== lastHref) schedule(true); }, 1000);
  schedule(false);
})();
