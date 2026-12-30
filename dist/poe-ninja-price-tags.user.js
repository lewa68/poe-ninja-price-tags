// ==UserScript==
// @name         poe.ninja Price Tags
// @name:ru      poe.ninja Price Tags: цены на предметы в билдах poe.ninja и Mobalytics
// @namespace    https://github.com/lewa68/poe-ninja-price-tags
// @version      0.5.0
// @description  Price tags on items in poe.ninja and Mobalytics builds (PoE 2): trade listings plus the poe.ninja economy.
// @description:ru Ценники на предметах в билдах poe.ninja и Mobalytics (PoE 2): лоты трейда и экономика poe.ninja.
// @author       lewa68
// @match        https://poe.ninja/*
// @match        https://mobalytics.gg/*
// @icon         https://raw.githubusercontent.com/lewa68/poe-ninja-price-tags/main/icons/icon48.png
// @homepageURL  https://github.com/lewa68/poe-ninja-price-tags
// @supportURL   https://github.com/lewa68/poe-ninja-price-tags/issues
// @updateURL    https://raw.githubusercontent.com/lewa68/poe-ninja-price-tags/main/dist/poe-ninja-price-tags.meta.js
// @downloadURL  https://raw.githubusercontent.com/lewa68/poe-ninja-price-tags/main/dist/poe-ninja-price-tags.user.js
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_addStyle
// @grant        GM_addElement
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        unsafeWindow
// @connect      pathofexile2.com
// @connect      pathofexile.com
// @connect      poe.ninja
// @connect      repoe-fork.github.io
// @run-at       document-idle
// @noframes
// ==/UserScript==

(() => {
  // src/userscript/platform.js
  function parseHeaders(raw) {
    const map = /* @__PURE__ */ new Map();
    for (const line of String(raw || "").split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) map.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
    }
    return map;
  }
  function gmFetch(url, init = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: init.method || "GET",
        url,
        headers: init.headers || {},
        data: init.body,
        anonymous: init.credentials === "omit",
        responseType: "text",
        timeout: 3e4,
        onload: (r) => {
          const headers = parseHeaders(r.responseHeaders);
          const text = r.responseText ?? "";
          const res = {
            ok: r.status >= 200 && r.status < 300,
            status: r.status,
            headers: { get: (k) => headers.get(String(k).toLowerCase()) ?? null },
            json: async () => JSON.parse(text),
            text: async () => text,
            clone: () => res
          };
          resolve(res);
        },
        onerror: (e) => reject(new Error(e?.error || "network error")),
        ontimeout: () => reject(new Error("timeout")),
        onabort: () => reject(new Error("aborted"))
      });
    });
  }
  function platformFetch(url, init = {}) {
    let same = false;
    try {
      same = new URL(url, location.href).origin === location.origin;
    } catch {
    }
    if (same) {
      const { credentials: _c, ...rest } = init;
      return fetch(url, rest);
    }
    return gmFetch(url, init);
  }
  var dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open("pnp-userscript", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction("kv", mode);
      const req = fn(t.objectStore("kv"));
      t.oncomplete = () => resolve(req?.result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }
  var dataStore = {
    get: (k) => tx("readonly", (s) => s.get(k)),
    set: (k, v) => tx("readwrite", (s) => s.put(v, k)),
    remove: (k) => tx("readwrite", (s) => s.delete(k)),
    keys: () => tx("readonly", (s) => s.getAllKeys())
  };
  var changeListeners = /* @__PURE__ */ new Set();
  var fireChanged = (changes, area) => {
    for (const fn of changeListeners) {
      try {
        fn(changes, area);
      } catch (e) {
        console.error("[pnp]", e);
      }
    }
  };
  var messageHandler = () => void 0;
  var portHandler = () => {
  };
  var setMessageHandler = (fn) => {
    messageHandler = fn;
  };
  var setPortHandler = (fn) => {
    portHandler = fn;
  };
  function emitter() {
    const fns = /* @__PURE__ */ new Set();
    return { addListener: (fn) => fns.add(fn), fire: (...a) => {
      for (const fn of fns) {
        try {
          fn(...a);
        } catch (e) {
          console.error("[pnp]", e);
        }
      }
    } };
  }
  function portPair() {
    const a = { onMessage: emitter(), onDisconnect: emitter() };
    const b = { onMessage: emitter(), onDisconnect: emitter() };
    a.postMessage = (m) => {
      setTimeout(() => b.onMessage.fire(m), 0);
    };
    b.postMessage = (m) => {
      setTimeout(() => a.onMessage.fire(m), 0);
    };
    return [a, b];
  }
  var chrome = {
    runtime: {
      id: "pnp-userscript",
      connect() {
        const [page, svc] = portPair();
        portHandler(svc);
        return page;
      },
      sendMessage: async (msg) => messageHandler(msg),
      getManifest: () => ({ name: "poe.ninja Price Tags", version: true ? "0.5.0" : "0.0.0" })
    },
    storage: {
      sync: {
        get: async (key) => ({ [key]: GM_getValue(key) }),
        set: async (obj) => {
          const changes = {};
          for (const [k, v] of Object.entries(obj)) {
            changes[k] = { oldValue: GM_getValue(k), newValue: v };
            GM_setValue(k, v);
          }
          fireChanged(changes, "sync");
        }
      },
      onChanged: { addListener: (fn) => changeListeners.add(fn) }
    }
  };
  try {
    GM_addValueChangeListener("settings", (_n, oldValue, newValue, remote) => {
      if (remote) fireChanged({ settings: { oldValue, newValue } }, "sync");
    });
  } catch {
  }

  // src/content/content.css
  var content_default = '.pnp-badge {\n  all: initial;\n  position: absolute; left: 50%; bottom: 2px; transform: translateX(-50%);\n  z-index: 5; box-sizing: border-box; max-width: calc(100% + 12px);\n  padding: 1px 5px; border-radius: 3px;\n  font: 600 11px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;\n  white-space: nowrap; letter-spacing: 0.01em;\n  color: #d9dde3; background: rgba(8, 10, 14, 0.88); border: 1px solid rgba(255, 255, 255, 0.14);\n  pointer-events: auto; cursor: default; user-select: none;\n  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.6);\n}\n/* Mobalytics: внизу ячейки стоят кнопка трейда и номер приоритета, поэтому ценник живёт наверху */\n.pnp-badge.pnp-top { top: 2px; bottom: auto; max-width: none; padding: 0 4px; font-size: 10px; line-height: 1.4; }\n/* Mobalytics: у строки камня с названием ценник уходит в конец строки (pnp-end), у свёрнутого столбика значков встаёт справа от значка */\n.pnp-badge.pnp-side { left: calc(100% + 6px); top: 50%; bottom: auto; max-width: none; transform: translateY(-50%); padding: 0 4px; font-size: 10px; line-height: 1.4; }\n.pnp-badge.pnp-link { cursor: pointer; }\n.pnp-badge.pnp-link:hover { border-color: rgba(255, 255, 255, 0.5); }\n.pnp-badge.pnp-inline { position: static; transform: none; margin-left: 8px; flex: 0 0 auto; display: inline-block; }\n.pnp-badge.pnp-inline.pnp-end { margin-left: auto; max-width: none; padding: 0 4px; font-size: 10px; line-height: 1.4; }\n.pnp-badge.pnp-s-wait { color: #7d8794; font-weight: 500; }\n.pnp-badge.pnp-s-work { color: #8ab4f8; }\n.pnp-badge.pnp-s-none { color: #7d8794; }\n.pnp-badge.pnp-s-err { color: #ff8a80; border-color: rgba(255, 138, 128, 0.5); }\n.pnp-badge.pnp-t0 { color: #aab2bd; }\n.pnp-badge.pnp-t1 { color: #e6e9ee; }\n.pnp-badge.pnp-t2 { color: #f3d98b; border-color: rgba(243, 217, 139, 0.35); }\n.pnp-badge.pnp-t3 { color: #ffb648; border-color: rgba(255, 182, 72, 0.55); }\n.pnp-badge.pnp-t4 { color: #ff7a59; border-color: rgba(255, 122, 89, 0.7); background: rgba(40, 10, 4, 0.92); }\n.pnp-badge.pnp-refining { border-style: dashed; }\n.pnp-badge.pnp-notrade { border-style: dotted; opacity: 0.85; }\n\n.pnp-tip {\n  all: initial;\n  position: absolute; z-index: 2147483000; box-sizing: border-box; width: max-content; max-width: 360px;\n  padding: 10px 12px; border-radius: 6px;\n  font: 400 12px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;\n  color: #d9dde3; background: #0c0f14; border: 1px solid #2a313b; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.6);\n  pointer-events: none;\n}\n.pnp-tip > div { display: block; }\n.pnp-tip .pnp-tip-title { font-weight: 600; color: #fff; margin-bottom: 2px; }\n.pnp-tip .pnp-tip-price { font-size: 14px; font-weight: 700; color: #f3d98b; margin-bottom: 4px; }\n.pnp-tip .pnp-tip-hdr { margin-top: 8px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #7d8794; }\n.pnp-tip .pnp-tip-mods > div { display: block; }\n.pnp-tip .pnp-tip-note { margin-top: 4px; color: #8ab4f8; }\n.pnp-tip .pnp-tip-foot { margin-top: 8px; color: #7d8794; font-size: 11px; }\n.pnp-tip .pnp-dim { color: #6b7480; }\n.pnp-tip .pnp-warn { color: #ff8a80; }\n\n.pnp-panel {\n  all: initial;\n  position: fixed; right: 16px; bottom: 16px; z-index: 2147482000; box-sizing: border-box; width: 268px;\n  font: 400 12px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;\n  color: #d9dde3; background: #0c0f14; border: 1px solid #2a313b; border-radius: 8px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);\n}\n.pnp-panel div { display: block; }\n.pnp-panel .pnp-p-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px 8px 12px; border-bottom: 1px solid #1c222b; }\n.pnp-panel .pnp-p-title { font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.07em; color: #9aa4b1; }\n.pnp-panel button {\n  all: initial; font: 500 11px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #d9dde3; cursor: pointer;\n  padding: 6px 8px; border-radius: 4px; background: #1a2029; border: 1px solid #2a313b;\n}\n.pnp-panel button:hover { background: #232b36; }\n.pnp-panel .pnp-p-min { padding: 2px 7px; background: transparent; border-color: transparent; color: #9aa4b1; }\n.pnp-panel .pnp-p-body { padding: 10px 12px 12px; }\n.pnp-panel .pnp-p-total { font-size: 22px; font-weight: 700; color: #f3d98b; line-height: 1.2; }\n.pnp-panel .pnp-p-sub { color: #7d8794; font-size: 11px; margin-top: 2px; }\n.pnp-panel .pnp-p-status { margin-top: 8px; }\n.pnp-panel .pnp-p-status.pnp-warn { color: #ff8a80; }\n.pnp-panel .pnp-p-league { color: #7d8794; font-size: 11px; margin-top: 2px; }\n.pnp-panel .pnp-p-note { color: #c9a45c; font-size: 11px; margin-top: 4px; line-height: 1.35; }\n.pnp-panel .pnp-p-btns { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }\n.pnp-panel.pnp-collapsed { width: auto; }\n.pnp-panel.pnp-collapsed .pnp-p-body { display: none; }\n.pnp-panel.pnp-collapsed .pnp-p-head { border-bottom: 0; gap: 8px; }\n.pnp-panel.pnp-collapsed .pnp-p-title { color: #f3d98b; font-size: 13px; text-transform: none; letter-spacing: 0; }\n.pnp-panel .pnp-p-login { display: block; box-sizing: border-box; text-align: center; margin-top: 6px; width: 100%; background: #2a3340; color: #e6d3a3; border: 1px solid #5b4a26; border-radius: 4px; padding: 4px 8px; font: inherit; font-size: 11px; cursor: pointer; }\n.pnp-panel .pnp-p-login:hover { background: #343f4f; }\n';

  // raw:/home/user/workspace/poe-ninja-prices/src/content/bridge.js
  var bridge_default = `// Работает в контексте самой страницы poe.ninja. Достаёт данные предметов,
// которые сайт уже загрузил и держит в памяти, и передаёт их расширению.
// Никаких дополнительных запросов к poe.ninja не делает.
(() => {
  if (window.__pnpBridge) return;
  window.__pnpBridge = true;
  const SRC = 'pnp-bridge';
  const GAME_RE = /^\\/(?:[a-z]{2}(?:-[a-z]{2,4})?\\/)?(poe2|poe1)\\//;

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
`;

  // raw:/home/user/workspace/poe-ninja-prices/src/content/bridge-mobalytics.js
  var bridge_mobalytics_default = "// Работает в контексте страницы mobalytics.gg. Достаёт предметы билда из данных, которые сайт уже держит\n// в памяти: видимые на странице и те, что лежат в остальных пресетах. Своих запросов не делает.\n(() => {\n  if (window.__pnpBridge) return;\n  window.__pnpBridge = true;\n  const SRC = 'pnp-bridge';\n  const PATH_RE = /^\\/(?:[a-z]{2}(?:-[a-z]{2,4})?\\/)?poe-2\\//;\n  const SEL = 'img[src*=\"/2DItems/\"]';\n\n  const fiberOf = (el) => { for (const k in el) if (k.startsWith('__reactFiber$')) return el[k]; return null; };\n  const isGear = (o) => !!o && typeof o === 'object' && typeof o.itemClassSlug === 'string' && typeof o.iconURL === 'string';\n  const isJewel = (o) => !!o && typeof o === 'object' && typeof o.jewelSlug === 'string' && typeof o.iconURL === 'string';\n  // CDN подставляет перед путём /cdn-cgi/image/<параметры>/, сравниваем без этой приставки\n  const iconPath = (u) => new URL(u, location.href).pathname.replace(/^\\/cdn-cgi\\/image\\/[^/]+/, '');\n  const sameIcon = (a, b) => { try { return iconPath(a) === iconPath(b); } catch { return a === b; } };\n\n  // Что нарисовано этой картинкой: вещь из экипировки, самоцвет из дерева или родовой камень.\n  function find(img) {\n    let f = fiberOf(img); let depth = 0; let tip = null;\n    while (f && depth < 16) {\n      const p = f.memoizedProps;\n      if (p && typeof p === 'object') {\n        if (!tip && p.data && typeof p.data === 'object' && typeof p.data.title === 'string') tip = p.data;\n        if (isGear(p.item)) return sameIcon(p.item.iconURL, img.src) ? { kind: 'gear', item: p.item, runes: p.runes, tip } : null;\n        const j = isJewel(p.jewelsState) ? p.jewelsState : (isJewel(p.item) ? p.item : null);\n        if (j) return sameIcon(j.iconURL, img.src) ? { kind: 'jewel', item: j, tip } : null;\n      }\n      f = f.return; depth++;\n    }\n    if (tip && tip.type === 'supportSkillGems' && /\\/Lineage\\//.test(img.src)) return { kind: 'gem', item: { title: tip.title, iconURL: img.src }, tip };\n    return null;\n  }\n\n  // Хранилище документа: в нём все пресеты билда и отметка, какой выбран.\n  function docState(img) {\n    let f = fiberOf(img); let depth = 0;\n    while (f && depth < 120) {\n      const ds = f.memoizedProps?.documentState;\n      if (ds && typeof ds === 'object' && ds.document) return ds;\n      f = f.return; depth++;\n    }\n    return null;\n  }\n\n  function variantSlots(v) {\n    const out = [];\n    const push = (s) => { if (s && typeof s === 'object' && isGear(s.commonItem)) out.push({ kind: 'gear', item: s.commonItem, runes: s.runes }); };\n    for (const val of Object.values(v?.equipment || {})) {\n      if (!val || typeof val !== 'object' || Array.isArray(val)) continue;\n      if ('commonItem' in val) push(val);\n      else for (const sub of Object.values(val)) push(sub); // наборы оружия: set1, set2\n    }\n    for (const j of v?.passiveTree?.jewels || []) if (isJewel(j)) out.push({ kind: 'jewel', item: j });\n    return out;\n  }\n\n  function hash(str) {\n    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;\n    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }\n    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);\n    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);\n    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);\n  }\n  const linesOf = (it) => (it.explicitDescriptions || []).map((d) => d && d.description).filter((x) => typeof x === 'string' && x.trim());\n  // Одинаковые вещи в разных пресетах получают один и тот же ключ: цена ищется один раз.\n  function keyOf(slot) {\n    const it = slot.item;\n    if (slot.kind === 'gem') return `mb${hash(`gem|${it.title}`)}`;\n    return `mb${hash(JSON.stringify([slot.kind, it.slug || it.jewelSlug, !!it.isUnique, linesOf(it), it.poe2TradeRequest?.url || '', (slot.runes || []).map((r) => r && r.slug)]))}`;\n  }\n\n  // Mobalytics сам строит ссылку на трейд: в ней лига, категория и статы с нижними границами.\n  const decoded = new Map();\n  async function decode(url) {\n    if (!url) return null;\n    if (decoded.has(url)) return decoded.get(url);\n    let res = null;\n    try {\n      const m = /\\/trade\\/search\\/[^/]+\\/([^/]+)\\/([^/?#]+)/.exec(url);\n      const bin = atob(m[2].replace(/-/g, '+').replace(/_/g, '/'));\n      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));\n      const text = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();\n      res = { league: decodeURIComponent(m[1]), query: JSON.parse(text) };\n    } catch { /* ссылка другого вида: обойдёмся названием и модами */ }\n    decoded.set(url, res);\n    return res;\n  }\n\n  const SMALL = new Set(['of', 'the', 'to', 'and', 'in']);\n  const titleCase = (slug) => String(slug || '').split('-').filter(Boolean).map((w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ');\n  let league = null;\n\n  async function toRaw(slot, uid) {\n    const it = slot.item;\n    if (slot.kind === 'gem') return { id: uid, icon: it.iconURL, typeLine: it.title, baseType: it.title, frameType: 4, support: true, pnpLineage: true };\n    const dq = await decode(it.poe2TradeRequest?.url);\n    const q = dq?.query || {};\n    if (dq?.league) league = dq.league;\n    const unique = !!it.isUnique;\n    const jewel = slot.kind === 'jewel';\n    const lines = linesOf(it);\n    const stats = [];\n    for (const g of q.stats || []) if (!g.type || g.type === 'and') for (const f of g.filters || []) if (f && f.id && !f.disabled) stats.push({ id: f.id, min: f.value?.min, max: f.value?.max });\n    const title = slot.tip?.title || '';\n    let name = ''; let base = '';\n    if (unique) { name = it.name || q.name || title; base = slot.tip?.poe2BaseName || q.type || ''; }\n    else base = it.name || q.type || (jewel ? title : '');\n    return {\n      id: uid, icon: it.iconURL, name, typeLine: base, baseType: base, frameType: unique ? 3 : 2,\n      explicitMods: lines,\n      // точных значений нет (самоцветы, вещи без описания): берём статы из запроса Mobalytics\n      pnpStats: !unique && !lines.length ? stats : [],\n      pnpCategory: q.filters?.type_filters?.filters?.category?.option || null,\n      pnpSlug: unique ? null : (it.jewelSlug || it.slug || null),\n      pnpNoProps: true,\n      inventoryId: jewel ? 'PassiveJewels' : (/flask$/.test(it.itemClassSlug || '') ? 'Flask' : ''),\n      corrupted: (it.modifiers || []).includes('Corrupted'),\n      socketedItems: (slot.runes || []).filter((r) => r && r.slug).map((r) => ({ typeLine: titleCase(r.slug), frameType: 5 })),\n    };\n  }\n\n  window.__pnpBridgeApi = { toRaw, variantSlots, keyOf }; // для проверок из консоли и тестов\n\n  const sent = new Set(); let lastPage = ''; let lastSig = ''; let busy = false; let again = false; let timer = null;\n\n  async function scan() {\n    timer = null;\n    if (busy) { again = true; return; }\n    busy = true;\n    try {\n      if (!PATH_RE.test(location.pathname)) return;\n      const page = location.origin + location.pathname; // выбранный пресет живёт в параметрах адреса, страница та же\n      if (page !== lastPage) { lastPage = page; sent.clear(); lastSig = ''; }\n      const batch = []; const bg = []; const focus = new Set(); const counts = new Map(); let anchor = null;\n      const uidFor = (slot, seen) => { const k = keyOf(slot); const n = seen.get(k) || 0; seen.set(k, n + 1); return `${k}#${n}`; };\n      for (const img of document.querySelectorAll(SEL)) {\n        let slot = null;\n        try { slot = find(img); } catch { /* другая версия сайта — пропустим */ }\n        const w = slot ? img.getBoundingClientRect().width : 0;\n        // мелкие значки в списке приоритетов повторяют экипировку: ценник там только мешает\n        if (!slot || !w || (w < 30 && slot.kind !== 'gem')) { if (img.dataset.pnpUid) delete img.dataset.pnpUid; continue; }\n        const uid = uidFor(slot, counts);\n        if (img.dataset.pnpUid !== uid) img.dataset.pnpUid = uid;\n        focus.add(uid);\n        if (slot.kind === 'gear' && !anchor) anchor = img;\n        if (!sent.has(uid)) { sent.add(uid); batch.push({ uid, item: await toRaw(slot, uid) }); }\n      }\n      // остальные пресеты: выбранный целиком (вместе со вторым набором оружия) на виду, прочие в фоне.\n      // Какой пресет открыт, смотрим по вещам на экране: состояние страницы при переключении вкладок\n      // может отставать, а нарисованные ячейки не врут. Состояние решает только при равном счёте.\n      try {\n        const ds = anchor && docState(anchor);\n        const declared = new Set(ds?.activeVariantIds || []);\n        const visible = new Set(focus);\n        const per = [];\n        for (const v of ds?.document?.data?.buildVariants?.values || []) {\n          const seen = new Map();\n          const slots = variantSlots(v).map((slot) => ({ slot, uid: uidFor(slot, seen) }));\n          const hit = slots.filter((x) => visible.has(x.uid)).length;\n          per.push({ v, slots, hit, score: hit + (declared.has(v.id) ? 0.5 : 0) });\n        }\n        const best = per.reduce((a, b) => (!a || b.score > a.score ? b : a), null);\n        for (const p of per) {\n          const on = best && best.hit > 0 ? p === best : declared.has(p.v.id);\n          for (const { slot, uid } of p.slots) {\n            if (on) focus.add(uid);\n            if (!sent.has(uid)) { sent.add(uid); (on ? batch : bg).push({ uid, item: await toRaw(slot, uid) }); }\n          }\n        }\n      } catch { /* без остальных пресетов тоже работаем */ }\n      const sig = [...focus].sort().join('|');\n      if (batch.length || bg.length || sig !== lastSig) {\n        lastSig = sig;\n        window.postMessage({ source: SRC, type: 'items', game: 'poe2', href: page, items: batch, bg, focus: [...focus], ctx: { league: league || '' } }, location.origin);\n      }\n    } finally {\n      busy = false;\n      if (again) { again = false; schedule(); }\n    }\n  }\n\n  const schedule = () => { if (!timer) timer = setTimeout(scan, 400); };\n  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });\n  window.addEventListener('message', (e) => {\n    if (e.source !== window || !e.data || e.data.source !== 'pnp-content') return;\n    if (e.data.type === 'rescan') { sent.clear(); lastSig = ''; schedule(); }\n  });\n  setInterval(schedule, 2000); // переключение пресета иногда меняет только данные, без новых узлов\n  schedule();\n})();\n";

  // src/core/games.js
  var LANG_PREFIX = { en: "", ru: "/ru" };
  var ACCEPT_LANGUAGE = { en: "en-US,en;q=0.9", ru: "ru-RU,ru;q=0.9" };
  var GAMES = {
    poe2: {
      id: "poe2",
      enabled: true,
      ninja: {
        // /poe2/builds/... и /ru/poe2/builds/...
        pathRe: /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?poe2\//,
        apiBase: "https://poe.ninja/poe2/api",
        leaguesPath: "/economy/leagues",
        exchangePath: "/economy/exchange/current/overview",
        stashPath: "/economy/stash/current/item/overview",
        currencyType: "Currency",
        exchangeTypes: [
          "Currency",
          "Runes",
          "SoulCores",
          "Idols",
          "LineageSupportGems",
          "UncutGems",
          "Abyss",
          "Essences",
          "Ritual",
          "Expedition",
          "Delirium",
          "Breach",
          "Verisium",
          "Forgemarks",
          "Fragments"
        ],
        stashTypes: [
          "UniqueWeapons",
          "UniqueArmours",
          "UniqueAccessories",
          "UniqueFlasks",
          "UniqueCharms",
          "UniqueJewels"
        ],
        // адрес страницы предмета в экономике: /poe2/economy/<лига>/<раздел>/<предмет>
        economyTypeSlug: {
          Currency: "currency",
          Fragments: "fragments",
          Runes: "runes",
          SoulCores: "soul-cores",
          Idols: "idols",
          LineageSupportGems: "lineage-support-gems",
          UncutGems: "uncut-gems",
          Essences: "essences",
          Breach: "breach-catalyst"
        },
        economyUrl(league, type, detailsId) {
          const slug = this.economyTypeSlug[type];
          if (!slug || !detailsId || !league) return null;
          return `https://poe.ninja/poe2/economy/${String(league).toLowerCase().replace(/[^a-z0-9]/g, "")}/${slug}/${detailsId}`;
        }
      },
      trade: {
        origin: "https://pathofexile2.com",
        apiPath: "/api/trade",
        realm: "poe2",
        searchUrl(league) {
          return `${this.origin}${this.apiPath}/search/${this.realm}/${encodeURIComponent(league)}`;
        },
        fetchUrl(ids, queryId) {
          return `${this.origin}${this.apiPath}/fetch/${ids.join(",")}?query=${encodeURIComponent(queryId)}&realm=${this.realm}`;
        },
        dataUrl(kind) {
          return `${this.origin}${this.apiPath}/data/${kind}`;
        },
        pageUrl(lang2, league, queryId) {
          return `${this.origin}${LANG_PREFIX[lang2] ?? ""}/trade/search/${this.realm}/${encodeURIComponent(league)}/${queryId}`;
        },
        acceptLanguage: ACCEPT_LANGUAGE,
        defaultLimits: {
          search: [[5, 10, 60], [15, 60, 300], [30, 300, 1800]],
          fetch: [[12, 4, 10], [16, 12, 300], [50, 300, 300]]
        }
      },
      // inventoryId -> категория трейда (если класс не удалось узнать по свойствам предмета)
      slotCategory: {
        Helm: "armour.helmet",
        BodyArmour: "armour.chest",
        Gloves: "armour.gloves",
        Boots: "armour.boots",
        Ring: "accessory.ring",
        Ring2: "accessory.ring",
        Ring3: "accessory.ring",
        Amulet: "accessory.amulet",
        Belt: "accessory.belt",
        PassiveJewels: "jewel"
      },
      // числовые коды свойств в JSON предмета (не зависят от языка)
      prop: {
        itemClass: 109,
        quality: 6,
        physDamage: 9,
        eleDamage: 10,
        chaosDamage: 11,
        crit: 12,
        aps: 13,
        block: 15,
        armour: 16,
        evasion: 17,
        energyShield: 18,
        spirit: 25,
        ward: 54
      }
    },
    // Заготовка под первую PoE. Сайт тот же, отличаются адреса трейда и экономики.
    // Чтобы включить: проверить пути ниже, выставить enabled: true и добавить
    // "https://poe.ninja/*" уже есть в манифесте, www.pathofexile.com тоже.
    poe1: {
      id: "poe1",
      enabled: false,
      ninja: {
        pathRe: /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?poe1\//,
        apiBase: "https://poe.ninja/poe1/api",
        leaguesPath: "/economy/leagues",
        exchangePath: "/economy/exchange/current/overview",
        stashPath: "/economy/stash/current/item/overview",
        currencyType: "Currency",
        exchangeTypes: ["Currency", "Fragment", "Essence", "Fossil", "Resonator", "Scarab", "Oil", "Tattoo", "Runegraft", "Omen", "DeliriumOrb"],
        stashTypes: ["UniqueWeapon", "UniqueArmour", "UniqueAccessory", "UniqueFlask", "UniqueJewel", "SkillGem", "ClusterJewel"]
      },
      trade: {
        origin: "https://www.pathofexile.com",
        apiPath: "/api/trade",
        realm: "pc",
        searchUrl(league) {
          return `${this.origin}${this.apiPath}/search/${encodeURIComponent(league)}`;
        },
        fetchUrl(ids, queryId) {
          return `${this.origin}${this.apiPath}/fetch/${ids.join(",")}?query=${encodeURIComponent(queryId)}`;
        },
        dataUrl(kind) {
          return `${this.origin}${this.apiPath}/data/${kind}`;
        },
        pageUrl(lang2, league, queryId) {
          const host2 = lang2 === "ru" ? "https://ru.pathofexile.com" : this.origin;
          return `${host2}/trade/search/${encodeURIComponent(league)}/${queryId}`;
        },
        acceptLanguage: ACCEPT_LANGUAGE,
        defaultLimits: {
          search: [[5, 10, 60], [15, 60, 300], [30, 300, 1800]],
          fetch: [[12, 4, 10], [16, 12, 300]]
        }
      },
      slotCategory: {
        Helm: "armour.helmet",
        BodyArmour: "armour.chest",
        Gloves: "armour.gloves",
        Boots: "armour.boots",
        Ring: "accessory.ring",
        Ring2: "accessory.ring",
        Amulet: "accessory.amulet",
        Belt: "accessory.belt",
        PassiveJewels: "jewel"
      },
      prop: {
        itemClass: 109,
        quality: 6,
        physDamage: 9,
        eleDamage: 10,
        chaosDamage: 11,
        crit: 12,
        aps: 13,
        block: 15,
        armour: 16,
        evasion: 17,
        energyShield: 18,
        ward: 54
      }
    }
  };

  // src/core/settings.js
  var DEFAULTS = {
    enabled: true,
    uiLang: "auto",
    // auto | ru | en
    tradeLang: "auto",
    // auto | ru | en  — язык сайта трейда, на который ведут ссылки
    minRollPct: 80,
    // минимальный процент от значения мода
    status: "securable",
    // securable | available | online | any
    leagueMode: "auto",
    // auto | manual
    leagueManual: "",
    maxSteps: 5,
    // сколько раз можно ослаблять запрос на один предмет
    refineUniques: true,
    // уточнять уники на трейде по роллам
    priceFlasks: true,
    // оценивать флаконы и чармы
    priceGems: true,
    // родовые (lineage) камни по экономике poe.ninja
    showAugments: true,
    // руны и ядра в гнёздах — в подсказке
    limitUsage: 0.9,
    // доля лимита GGG, которую разрешено занимать
    useSession: true,
    // слать запросы с куками pathofexile2.com: вошедшему трейд разрешает подробные запросы
    cacheHours: 6,
    displayCurrency: "auto",
    // auto | divine | exalted | chaos
    showPanel: true,
    bgPresets: true,
    // Mobalytics: оценивать и невыбранные пресеты билда, после выбранного
    sv: 2,
    // версия набора настроек, для переноса старых значений
    autoUpdate: true
    // ставить новые выпуски с GitHub без вопросов
  };
  function migrate(s, stored) {
    if (stored && (stored.sv || 1) < 2) {
      if (s.limitUsage === 0.7) s.limitUsage = 0.9;
      s.sv = 2;
    }
    return s;
  }
  async function loadSettings() {
    const { settings } = await chrome.storage.sync.get("settings");
    return migrate({ ...DEFAULTS, ...settings || {} }, settings);
  }
  async function saveSettings(patch) {
    const cur = await loadSettings();
    const next = { ...cur, ...patch };
    await chrome.storage.sync.set({ settings: next });
    return next;
  }

  // src/core/statMatcher.js
  var NUM_RE = /[+\-−–]?\d+(?:[.,]\d+)?/g;
  function stripMarkup(text) {
    return String(text || "").replace(/\[([^\]|]*)\|([^\]]*)\]/g, "$2").replace(/\[([^\]]*)\]/g, "$1");
  }
  function normalizeLine(text) {
    const values = [];
    let s = stripMarkup(text).replace(/\r/g, "").replace(/\s*\n\s*/g, " ");
    s = s.replace(NUM_RE, (m) => {
      values.push(parseFloat(m.replace(",", ".").replace(/[−–]/, "-")));
      return "#";
    });
    s = s.replace(/\s+/g, " ").trim().toLowerCase();
    return { key: s, values };
  }
  function normalizeTemplate(text) {
    let local = false;
    let s = String(text || "").replace(/\r/g, "").replace(/\s*\n\s*/g, " ");
    if (/\s*\((local|локальн[а-я]*)\)\s*$/i.test(s)) {
      local = true;
      s = s.replace(/\s*\([^()]*\)\s*$/, "");
    }
    const slots = [];
    s = s.replace(/#|[+\-−–]?\d+(?:[.,]\d+)?/g, (m) => {
      if (m === "#") {
        slots.push(null);
        return "#";
      }
      slots.push(parseFloat(m.replace(",", ".").replace(/[−–]/, "-")));
      return "#";
    });
    s = s.replace(/\+#/g, "#").replace(/\s+/g, " ").trim().toLowerCase();
    return { key: s, slots, local };
  }
  var templateKey = (text) => normalizeTemplate(text).key;
  var SWAPS = [
    ["increased", "reduced"],
    ["more", "less"],
    ["увеличение", "уменьшение"],
    ["увеличен", "уменьшен"],
    ["увеличена", "уменьшена"],
    ["увеличено", "уменьшено"],
    ["повышение", "снижение"],
    ["повышен", "снижен"],
    ["повышена", "снижена"],
    ["повышено", "снижено"],
    ["больше", "меньше"]
  ];
  function swapWords(key) {
    for (const [a, b] of SWAPS) {
      const ra = new RegExp(`(^|[^\\p{L}])${a}(?=$|[^\\p{L}])`, "u");
      const rb = new RegExp(`(^|[^\\p{L}])${b}(?=$|[^\\p{L}])`, "u");
      if (rb.test(key)) return key.replace(rb, `$1${a}`);
      if (ra.test(key)) return key.replace(ra, `$1${b}`);
    }
    return null;
  }
  var StatIndex = class {
    // statsResult — поле result из /api/trade/data/stats
    constructor(statsResult) {
      this.byDomain = /* @__PURE__ */ new Map();
      this.byId = /* @__PURE__ */ new Map();
      for (const group of statsResult || []) {
        for (const e of group.entries || []) {
          const domain = String(e.id).split(".")[0];
          const t = normalizeTemplate(e.text);
          const rec = { id: e.id, slots: t.slots, local: t.local, text: e.text };
          this.byId.set(e.id, rec);
          if (!this.byDomain.has(domain)) this.byDomain.set(domain, /* @__PURE__ */ new Map());
          const m = this.byDomain.get(domain);
          if (!m.has(t.key)) m.set(t.key, []);
          m.get(t.key).push(rec);
        }
      }
    }
    textOf(id) {
      return this.byId.get(id)?.text || null;
    }
    // domains — в каком порядке пробовать ('explicit', 'desecrated', ...)
    // preferLocal — предмет с собственными свойствами (броня, оружие)
    match(line, domains, preferLocal) {
      const n = normalizeLine(line);
      const tryKey = (key, negate) => {
        for (const domain of domains) {
          const cands = this.byDomain.get(domain)?.get(key);
          if (!cands || !cands.length) continue;
          const scored = cands.map((c) => {
            let ok = true;
            const vals2 = [];
            if (c.slots.length !== n.values.length) ok = false;
            else c.slots.forEach((lit, i) => {
              if (lit === null) vals2.push(n.values[i]);
              else if (Math.abs(lit - n.values[i]) > 1e-9) ok = false;
            });
            return { c, ok, vals: vals2 };
          });
          let pool = scored.filter((x) => x.ok);
          if (!pool.length) pool = scored.map((x) => ({ ...x, vals: n.values.filter((_, i) => x.c.slots[i] === null || x.c.slots[i] === void 0) }));
          const locals = pool.filter((x) => x.c.local);
          const globals = pool.filter((x) => !x.c.local);
          let pick;
          if (preferLocal && locals.length) pick = locals;
          else if (globals.length) pick = globals;
          else pick = pool;
          const vals = pick[0].vals.map((v) => negate ? -v : v);
          return { ids: pick.map((x) => x.c.id), values: vals, domain, key, negated: !!negate };
        }
        return null;
      };
      const direct = tryKey(n.key, false);
      if (direct) return direct;
      const swapped = swapWords(n.key);
      if (swapped) {
        const r = tryKey(swapped, true);
        if (r) return r;
      }
      const one = n.key.match(/^(.*\b)an? additional (\w+)(.*)$/);
      if (one) {
        for (const plural of [`${one[2]}s`, one[2]]) {
          const cands = domains.map((d) => this.byDomain.get(d)?.get(`${one[1]}# additional ${plural}${one[3]}`)).find((c) => c && c.length);
          if (cands) return { ids: cands.map((c) => c.id), values: [1], domain: cands[0].id.split(".")[0], key: `${one[1]}# additional ${plural}${one[3]}`, negated: false };
        }
      }
      return null;
    }
  };
  function scalarValue(values) {
    if (!values || !values.length) return null;
    if (values.length === 1) return values[0];
    if (values.length === 2) return (values[0] + values[1]) / 2;
    return values[0];
  }
  function threshold(value, pct) {
    if (value === null || value === void 0 || !isFinite(value)) return null;
    const t = value * pct / 100;
    const a = Math.abs(value);
    if (!Number.isInteger(value)) return Math.round(t * 10) / 10;
    if (a <= 3) return value;
    if (a < 10) return Math.round(t);
    return value >= 0 ? Math.floor(t + 1e-6) : Math.ceil(t - 1e-6);
  }

  // src/core/limiter.js
  function parseRules(str) {
    return String(str || "").split(",").map((s) => s.split(":").map(Number)).filter((r) => r.length >= 2 && r.every((x) => isFinite(x)));
  }
  var RateLimiter = class {
    constructor(name, defaults, env, getUsage) {
      this.name = name;
      this.env = env;
      this.getUsage = getUsage;
      this.rules = defaults.map((r) => [...r]);
      this.hits = [];
      this.blockedUntil = 0;
      this.minGapMs = 700;
      this.chain = Promise.resolve();
      this.loaded = false;
      this.onWait = null;
      this.reserve = 0;
    }
    async load() {
      if (this.loaded) return;
      this.loaded = true;
      try {
        const st = await this.env.storage.get(`rl:${this.name}`);
        if (st) {
          this.hits = st.hits || [];
          this.blockedUntil = st.blockedUntil || 0;
          if (st.rules?.length) this.rules = st.rules;
        }
      } catch {
      }
    }
    save() {
      this.env.storage.set(`rl:${this.name}`, { hits: this.hits, blockedUntil: this.blockedUntil, rules: this.rules }).catch(() => {
      });
    }
    maxWindowMs() {
      return Math.max(...this.rules.map((r) => r[1])) * 1e3;
    }
    waitMs(now) {
      let wait = Math.max(0, this.blockedUntil - now);
      const usage = Math.min(1, Math.max(0.2, this.getUsage()));
      for (const [max, win] of this.rules) {
        const allowed = Math.max(1, Math.min(Math.floor(max * usage), max - this.reserve));
        const inWin = this.hits.filter((t) => t > now - win * 1e3);
        if (inWin.length >= allowed) {
          const idx = inWin.length - allowed;
          wait = Math.max(wait, inWin[idx] + win * 1e3 - now + 250);
        }
      }
      const last = this.hits[this.hits.length - 1];
      if (last) wait = Math.max(wait, last + this.minGapMs - now);
      return wait;
    }
    nextInMs() {
      return this.waitMs(this.env.now());
    }
    acquire() {
      const run = async () => {
        await this.load();
        for (; ; ) {
          const now = this.env.now();
          this.hits = this.hits.filter((t) => t > now - this.maxWindowMs());
          const w = this.waitMs(now);
          if (w <= 0) break;
          if (this.onWait) this.onWait(w, this.blockedUntil > now ? "blocked" : "limit");
          await this.env.sleep(Math.min(w, this.env.hidden?.() ? 12e4 : 5e3));
        }
        this.hits.push(this.env.now());
        this.save();
      };
      const p = this.chain.then(run, run);
      this.chain = p.catch(() => {
      });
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
      const rulesHdr = headers.get("x-rate-limit-rules");
      if (rulesHdr) {
        let rules = null;
        let block = 0;
        const server = /* @__PURE__ */ new Map();
        for (const name of rulesHdr.split(",").map((s) => s.trim()).filter(Boolean)) {
          const lim = parseRules(headers.get(`x-rate-limit-${name}`));
          const st = parseRules(headers.get(`x-rate-limit-${name}-state`));
          if (!lim.length) continue;
          if (!rules) rules = lim.map((r) => [...r]);
          else for (const r of lim) {
            const same = rules.find((x) => x[1] === r[1]);
            if (same) same[0] = Math.min(same[0], r[0]);
            else rules.push([...r]);
          }
          for (const [hits, win, pen] of st) {
            if (pen > 0) block = Math.max(block, pen);
            server.set(win, Math.max(server.get(win) || 0, hits));
          }
        }
        if (rules) this.rules = rules;
        if (block) this.blockedUntil = Math.max(this.blockedUntil, now + block * 1e3);
        let prevWin = 0;
        for (const win of [...server.keys()].sort((a, b) => a - b)) {
          const local = this.hits.filter((t) => t > now - win * 1e3).length;
          const extra = server.get(win) - local;
          const at = prevWin ? now - prevWin * 1e3 - 1 : now;
          for (let i = 0; i < extra; i++) this.hits.push(at);
          prevWin = win;
        }
        this.hits.sort((a, b) => a - b);
      }
      if (status === 429) {
        const ra = parseFloat(headers.get("retry-after"));
        this.blockedUntil = Math.max(this.blockedUntil, now + (isFinite(ra) ? ra : 60) * 1e3 + 1e3);
      }
      this.save();
    }
  };

  // src/core/tradeApi.js
  var DATA_TTL_MS = 24 * 60 * 60 * 1e3;
  var TradeError = class extends Error {
    constructor(kind, status, message) {
      super(message || kind);
      this.kind = kind;
      this.status = status;
    }
  };
  async function encodeQuery(query) {
    const bytes = new TextEncoder().encode(JSON.stringify(query));
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 32768));
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  var TradeApi = class {
    constructor(game, env, getSettings) {
      this.game = game;
      this.env = env;
      this.getSettings = getSettings;
      this.mem = /* @__PURE__ */ new Map();
      const usage = () => this.getSettings().limitUsage;
      const dl = game.trade.defaultLimits;
      this.limiters = {
        search: new RateLimiter(`${game.id}:search`, dl.search, env, usage),
        fetch: new RateLimiter(`${game.id}:fetch`, dl.fetch, env, usage)
      };
      for (const l of Object.values(this.limiters)) l.reserve = 2;
    }
    headers(lang2, json) {
      const h = { Accept: "application/json", "X-Requested-With": "XMLHttpRequest", "Accept-Language": this.game.trade.acceptLanguage[lang2] || this.game.trade.acceptLanguage.en };
      if (json) h["Content-Type"] = "application/json";
      return h;
    }
    creds() {
      return this.getSettings().useSession ? "include" : "omit";
    }
    // 'auth' — в браузере есть вход на сайте трейда и его разрешено использовать: можно слать подробные запросы.
    // 'guest' — трейд режет сложность запроса, шлём укороченные.
    tier() {
      if (!this.getSettings().useSession) return "guest";
      if (this.loggedIn === false) return "guest";
      if (this.loggedIn === void 0 && this.complexFails > 0) return "guest";
      if (this.authBudget !== void 0 && this.authBudget <= 55) return "guest";
      return "auth";
    }
    // Трейд отверг запрос стоимостью cost: запоминаем, что потолок ниже.
    noteTooComplex(cost) {
      this.complexFails = (this.complexFails || 0) + 1;
      if (cost) this.authBudget = Math.min(this.authBudget ?? Infinity, cost - 5);
    }
    // После входа или выхода пользователя всё проверяем заново.
    resetAuth() {
      this.loggedIn = void 0;
      this.complexFails = 0;
      this.authBudget = void 0;
    }
    async data(kind, lang2) {
      const key = `td:${this.game.id}:${kind}:${lang2}`;
      if (this.mem.has(key)) return this.mem.get(key);
      const p = (async () => {
        const cached = await this.env.storage.get(key).catch(() => null);
        if (cached && this.env.now() - cached.ts < DATA_TTL_MS) return cached.data;
        try {
          const res = await this.env.fetch(this.game.trade.dataUrl(kind), { headers: this.headers(lang2), credentials: this.creds() });
          if (!res.ok) throw new TradeError(res.status === 401 || res.status === 403 ? "auth" : "http", res.status, `trade data ${kind}: ${res.status}`);
          const data = (await res.json()).result;
          this.env.storage.set(key, { ts: this.env.now(), data }).catch(() => {
          });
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
    async tables(lang2) {
      const key = `tables:${lang2}`;
      if (this.mem.has(key)) return this.mem.get(key);
      const p = (async () => {
        const [stats, filters] = await Promise.all([this.data("stats", lang2), this.data("filters", lang2).catch(() => [])]);
        const categories = /* @__PURE__ */ new Map();
        for (const g of filters || []) for (const f of g.filters || []) {
          if (f.id !== "category") continue;
          for (const o of f.option?.options || []) if (o.id) categories.set(String(o.text).toLowerCase(), o.id);
        }
        return { index: new StatIndex(stats), categories };
      })();
      this.mem.set(key, p);
      p.catch(() => this.mem.delete(key));
      return p;
    }
    // Все базы, которые знает трейд на этом языке.
    async typeSet(lang2) {
      const key = `types:${lang2}`;
      if (this.mem.has(key)) return this.mem.get(key);
      const p = this.data("items", lang2).then((groups) => {
        const set = /* @__PURE__ */ new Set();
        for (const g of groups || []) for (const e of g.entries || []) if (e.type) set.add(e.type);
        return set;
      });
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
        const [a, b] = await Promise.all([this.data("items", from), this.data("items", to)]);
        const type = /* @__PURE__ */ new Map();
        const name = /* @__PURE__ */ new Map();
        const add = (m, k, v) => {
          if (!m.has(k)) m.set(k, /* @__PURE__ */ new Set());
          m.get(k).add(v);
        };
        for (const ga of a || []) {
          const gb = (b || []).find((g) => g.id === ga.id);
          if (!gb || gb.entries.length !== ga.entries.length) continue;
          const fwd = /* @__PURE__ */ new Map();
          const back = /* @__PURE__ */ new Map();
          const anchored = /* @__PURE__ */ new Set();
          const nf = /* @__PURE__ */ new Map();
          const nb = /* @__PURE__ */ new Map();
          let aligned = true;
          ga.entries.forEach((ea, i) => {
            const eb = gb.entries[i];
            if (!!ea.name !== !!eb.name) aligned = false;
            if (ea.type && eb.type) {
              add(fwd, ea.type, eb.type);
              add(back, eb.type, ea.type);
              if (ea.name && eb.name) anchored.add(ea.type);
            }
            if (ea.name && eb.name) {
              add(nf, ea.name, eb.name);
              add(nb, eb.name, ea.name);
            }
          });
          if (!aligned) continue;
          const clean = [...fwd.values()].every((v) => v.size === 1) && [...back.values()].every((v) => v.size === 1);
          for (const [t, set] of fwd) {
            if (set.size !== 1) continue;
            const r = [...set][0];
            if (back.get(r).size !== 1) continue;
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
        try {
          res = await this.env.fetch(url, init);
        } catch (e) {
          throw new TradeError("network", 0, String(e?.message || e));
        }
        lim.update(res.headers, res.status);
        const rules = res.headers.get("x-rate-limit-rules");
        if (kind === "search" && rules) this.loggedIn = /account/i.test(rules);
        if (res.status === 429) continue;
        let body = null;
        try {
          body = await res.json();
        } catch {
        }
        if (res.ok && body && !body.error) return body;
        const msg = body?.error?.message || `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) throw new TradeError("auth", res.status, msg);
        if (res.status === 400) throw new TradeError("query", 400, msg);
        throw new TradeError("http", res.status, msg);
      }
      throw new TradeError("ratelimit", 429, "rate limited");
    }
    search(league, query, lang2) {
      return this.request("search", this.game.trade.searchUrl(league), {
        method: "POST",
        headers: this.headers(lang2, true),
        credentials: this.creds(),
        body: JSON.stringify({ query, sort: { price: "asc" } })
      });
    }
    async fetchListings(ids, queryId, lang2) {
      if (!ids.length) return [];
      const body = await this.request("fetch", this.game.trade.fetchUrl(ids.slice(0, 10), queryId), { headers: this.headers(lang2), credentials: this.creds() });
      return (body.result || []).filter(Boolean);
    }
    // Ссылка на поиск на нужном языке сайта. Запрос кодируется прямо в адрес.
    // Названия базы и уника привязаны к языку сайта: known — названия на языке трейда, взятые из найденного лота.
    // searchId — идентификатор, который трейд сам выдал на этот поиск: если язык тот же, ссылка ведёт ровно на него.
    async pageUrl(query, league, dataLang, tradeLang, known = null, searchId = null) {
      let q = query;
      let lang2 = tradeLang;
      if (tradeLang !== dataLang && (query.type || query.name)) {
        let t = query.type ? known?.type : void 0;
        let n = query.name ? known?.name : void 0;
        if (query.type && !t || query.name && !n) {
          try {
            const map = await this.nameMap(dataLang, tradeLang);
            if (query.type && !t) t = map.type.get(query.type);
            if (query.name && !n) n = map.name.get(query.name);
          } catch {
          }
        }
        if (query.type && !t || query.name && !n) lang2 = dataLang;
        else q = { ...query, ...t ? { type: t } : {}, ...n ? { name: n } : {} };
      }
      if (searchId && q === query && lang2 === dataLang) return this.game.trade.pageUrl(lang2, league, searchId);
      return this.game.trade.pageUrl(lang2, league, await encodeQuery(q));
    }
  };

  // src/core/economy.js
  var TTL_MS = 60 * 60 * 1e3;
  var normName = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9а-яё]+/g, "");
  var Economy = class {
    constructor(game, env) {
      this.game = game;
      this.env = env;
      this.mem = /* @__PURE__ */ new Map();
    }
    async getJson(url, cacheKey, ttl = TTL_MS) {
      if (this.mem.has(cacheKey)) return this.mem.get(cacheKey);
      const p = (async () => {
        const cached = await this.env.storage.get(cacheKey).catch(() => null);
        if (cached && this.env.now() - cached.ts < ttl) return cached.data;
        try {
          const res = await this.env.fetch(url, { headers: { Accept: "application/json" }, credentials: "omit" });
          if (!res.ok) throw new Error(`poe.ninja ${res.status}`);
          const data = await res.json();
          this.env.storage.set(cacheKey, { ts: this.env.now(), data }).catch(() => {
          });
          return data;
        } catch (e) {
          if (cached) return cached.data;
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
      if (settings.leagueMode === "manual" && settings.leagueManual) return { league: settings.leagueManual, substituted: settings.leagueManual !== charLeague };
      let list = [];
      try {
        list = await this.leagues();
      } catch {
      }
      if (!list.length || list.includes(charLeague)) return { league: charLeague, substituted: false };
      const hc = /^(HC |Hardcore)/i.test(charLeague || "");
      const pick = list.find((l) => /^(HC |Hardcore)/i.test(l) === hc && !/^(Standard|Hardcore|Early Access|HC Early Access)$/i.test(l)) || list.find((l) => /^(HC |Hardcore)/i.test(l) === hc) || list[0];
      return { league: pick, substituted: true };
    }
    async exchange(league) {
      const key = `exch:${league}`;
      if (this.mem.has(key)) return this.mem.get(key);
      const p = (async () => {
        const n = this.game.ninja;
        const byName = /* @__PURE__ */ new Map();
        const byNorm = /* @__PURE__ */ new Map();
        const rates = /* @__PURE__ */ new Map();
        let primary = "divine";
        let core = null;
        const known = /* @__PURE__ */ new Set();
        const loaded = /* @__PURE__ */ new Set();
        const types = [...n.exchangeTypes];
        const worker = async () => {
          for (; ; ) {
            const type = types.shift();
            if (!type) return;
            try {
              const url = `${n.apiBase}${n.exchangePath}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
              const j = await this.getJson(url, `eco:${this.game.id}:x:${league}:${type}`);
              const names = new Map((j.items || []).map((i) => [i.id, i]));
              if ((j.items || []).length) loaded.add(type);
              for (const i of j.items || []) {
                known.add(String(i.name).toLowerCase());
                known.add(normName(i.name));
              }
              for (const l of j.lines || []) {
                const it = names.get(l.id);
                if (!it) continue;
                const rec = { value: l.primaryValue, type, id: l.id, name: it.name, detailsId: it.detailsId };
                byName.set(String(it.name).toLowerCase(), rec);
                byNorm.set(normName(it.name), rec);
                if (type === n.currencyType) rates.set(l.id, l.primaryValue);
              }
              if (type === n.currencyType && j.core) {
                core = j.core;
                primary = j.core.primary || primary;
              }
            } catch {
            }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
        rates.set(primary, 1);
        const coreRates = {};
        for (const [id, r] of Object.entries(core?.rates || {})) {
          if (r > 0) {
            coreRates[id] = r;
            if (!rates.has(id)) rates.set(id, 1 / r);
          }
        }
        const find = (name) => byName.get(String(name).toLowerCase()) || byNorm.get(normName(name)) || null;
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
        const byKey = /* @__PURE__ */ new Map();
        const byName = /* @__PURE__ */ new Map();
        await Promise.all(n.stashTypes.map(async (type) => {
          try {
            const url = `${n.apiBase}${n.stashPath}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
            const j = await this.getJson(url, `eco:${this.game.id}:s:${league}:${type}`);
            for (const l of j.lines || []) {
              const rec = { value: l.primaryValue, listingCount: l.listingCount, name: l.name, baseType: l.baseType, corrupted: !!l.corrupted, explicitModifiers: l.explicitModifiers || [], detailsId: l.detailsId, type };
              const k = `${l.name}|${l.baseType}`.toLowerCase();
              if (!byKey.has(k) || byKey.get(k).value > rec.value) byKey.set(k, rec);
              const nk = String(l.name).toLowerCase();
              if (!byName.has(nk) || byName.get(nk).value > rec.value) byName.set(nk, rec);
            }
          } catch {
          }
        }));
        return { byKey, byName };
      })();
      this.mem.set(key, p);
      p.catch(() => this.mem.delete(key));
      return p;
    }
  };
  function toPrimary(price, rates) {
    if (!price || !isFinite(price.amount)) return null;
    const r = rates.get(price.currency);
    if (r === void 0) return null;
    return price.amount * r;
  }

  // src/core/itemModel.js
  var MOD_SOURCES = [
    // поле, домены трейда по очереди, метка источника
    ["explicitMods", ["explicit"], "explicit"],
    ["fracturedMods", ["explicit", "fractured"], "fractured"],
    ["desecratedMods", ["explicit", "desecrated"], "desecrated"],
    ["craftedMods", ["explicit", "crafted"], "crafted"],
    ["implicitMods", ["implicit"], "implicit"]
  ];
  function rarityOf(d) {
    const f = String(d.frameTypeId || d.rarity || "").toLowerCase();
    if (f.includes("unique") || d.frameType === 3) return "unique";
    if (f.includes("rare") || d.frameType === 2) return "rare";
    if (f.includes("magic") || d.frameType === 1) return "magic";
    if (f.includes("currency") || d.frameType === 5) return "currency";
    if (f.includes("gem") || d.frameType === 4) return "gem";
    return "normal";
  }
  function avgOfRange(s) {
    const nums = String(s).match(/\d+(?:[.,]\d+)?/g);
    if (!nums) return 0;
    const v = nums.map((x) => parseFloat(x.replace(",", ".")));
    return v.length >= 2 ? (v[0] + v[1]) / 2 : v[0];
  }
  function firstNum(s) {
    const m = String(s).match(/-?\d+(?:[.,]\d+)?/);
    return m ? parseFloat(m[0].replace(",", ".")) : 0;
  }
  function parseProps(d, P) {
    const out = {};
    for (const p of d.properties || []) {
      const vals = p.values || [];
      switch (p.type) {
        case P.itemClass:
          out.classText = stripMarkup(p.name).trim();
          break;
        case P.quality:
          out.quality = firstNum(vals[0]?.[0]);
          break;
        case P.physDamage:
          out.phys = avgOfRange(vals[0]?.[0]);
          break;
        case P.eleDamage:
          out.ele = vals.reduce((s, v) => s + avgOfRange(v[0]), 0);
          break;
        case P.chaosDamage:
          out.chaos = avgOfRange(vals[0]?.[0]);
          break;
        case P.crit:
          out.crit = firstNum(vals[0]?.[0]);
          break;
        case P.aps:
          out.aps = firstNum(vals[0]?.[0]);
          break;
        case P.block:
          out.block = firstNum(vals[0]?.[0]);
          break;
        case P.armour:
          out.armour = firstNum(vals[0]?.[0]);
          break;
        case P.evasion:
          out.evasion = firstNum(vals[0]?.[0]);
          break;
        case P.energyShield:
          out.es = firstNum(vals[0]?.[0]);
          break;
        case P.ward:
          out.ward = firstNum(vals[0]?.[0]);
          break;
        case P.spirit:
          out.spirit = firstNum(vals[0]?.[0]);
          break;
        default:
          break;
      }
    }
    if (!out.classText && d.properties?.[0] && !(d.properties[0].values || []).length) out.classText = stripMarkup(d.properties[0].name).trim();
    if (out.aps) {
      out.pdps = (out.phys || 0) * out.aps;
      out.edps = (out.ele || 0) * out.aps;
      out.dps = ((out.phys || 0) + (out.ele || 0) + (out.chaos || 0)) * out.aps;
    }
    return out;
  }
  var ARMOUR_LOCAL_RE = /^#%? (increased |to )?(maximum )?(armour|evasion|energy shield|ward|runic ward)/i;
  var WEAPON_LOCAL_RE = /^(adds # to # (physical|fire|cold|lightning|chaos) damage$|#% increased physical damage$|#% increased attack speed)/i;
  var EXACT_RE = /to level of /i;
  var LEGACY_NAME_RE = /^(legacy of |наследие )|aldur.s legacy|наследие альдура/i;
  var LEGACY_HINT_RE = /aldur.s legacy|наследие альдура/i;
  function socketedRunes(d) {
    const out = [];
    for (const s of d.socketedItems || []) {
      if (!s || rarityOf(s) !== "currency") continue;
      const name = stripMarkup(s.typeLine || s.baseType || s.name || "").trim();
      let hint = LEGACY_NAME_RE.test(name);
      if (!hint) {
        try {
          hint = LEGACY_HINT_RE.test(JSON.stringify([s.properties, s.descrText, s.secDescrText, s.limit, s.requirements, s.flavourText]));
        } catch {
          hint = false;
        }
      }
      const keys = /* @__PURE__ */ new Set();
      for (const raw of [...s.explicitMods || [], ...s.runeMods || [], ...s.enchantMods || [], ...s.implicitMods || []]) {
        for (const part of stripMarkup(raw).split(/\n/)) {
          const line = part.replace(/^[^:\d+\-−–%]{2,40}:\s+/, "").trim();
          if (line) keys.add(normalizeLine(line).key);
        }
      }
      out.push({ name, hint, keys });
    }
    return out;
  }
  function applyBoundRunes(item, isBound, tables) {
    const runes = item.runes || [];
    const bound = runes.filter((r) => isBound(r));
    if (!bound.length || !(item.runeLines || []).length) return 0;
    const free = /* @__PURE__ */ new Set();
    for (const r of runes) if (!bound.includes(r)) for (const k of r.keys) free.add(k);
    const own = /* @__PURE__ */ new Set();
    for (const r of bound) for (const k of r.keys) own.add(k);
    const claimed = item.runeLines.some((l) => own.has(l.key));
    let n = 0;
    for (const l of item.runeLines) {
      const mine = claimed ? own.has(l.key) : !free.has(l.key);
      if (!mine || item.mods.some((m2) => m2.must && m2.runeKey === l.key)) continue;
      const m = tables.dataIndex.match(l.text, ["rune"], item.kind === "armour" || item.martial);
      if (!m) continue;
      item.mods.push({ text: l.text, source: "rune", ids: m.ids, values: m.values, value: scalarValue(m.values), negated: !!m.negated, enText: tables.enIndex.textOf(m.ids[0]) || l.text, must: true, runeKey: l.key });
      n++;
    }
    return n;
  }
  var TIER_GROUPS = ["explicit", "fractured", "desecrated", "crafted"];
  function tierLines(d, tiers) {
    const acc = /* @__PURE__ */ new Map();
    if (!tiers || !d.mods || typeof d.mods !== "object") return acc;
    for (const grp of TIER_GROUPS) {
      for (const mm of d.mods[grp] || []) {
        const t = mm && tiers.m[mm.id];
        if (!t) continue;
        const [rank, count, stats, lines] = t;
        for (const line of lines) {
          if (line.length < 2) continue;
          let act = 0;
          let fl = 0;
          let ok = true;
          for (const si of line.slice(1)) {
            const st = stats[si];
            const a = mm.stats?.[st[0]];
            if (typeof a !== "number" || a <= 0 || st[1] <= 0) {
              ok = false;
              break;
            }
            act += a;
            fl += Math.min(st[1], a);
          }
          if (!ok || act <= 0) continue;
          const k = `${grp}|${tiers.k[line[0]]}`;
          const e = acc.get(k) || { act: 0, fl: 0, rank: Infinity, count: 1 };
          e.act += act;
          e.fl += fl;
          if (rank < e.rank) {
            e.rank = rank;
            e.count = count;
          }
          acc.set(k, e);
        }
      }
    }
    return acc;
  }
  var slugOf = (name) => String(name || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  var slugMaps = /* @__PURE__ */ new WeakMap();
  function typeBySlug(types, slug) {
    let m = slugMaps.get(types);
    if (!m) {
      m = /* @__PURE__ */ new Map();
      for (const t of types) m.set(slugOf(t), t);
      slugMaps.set(types, m);
    }
    return m.get(slug) || null;
  }
  function parseItem(d, game, tables) {
    const { dataIndex, enIndex, categories } = tables;
    const P = game.prop;
    const rarity = rarityOf(d);
    const props = parseProps(d, P);
    const inv = d.inventoryId || "";
    const tagsText = stripMarkup(d.properties?.[0]?.name || "");
    let kind = "other";
    let category = null;
    if (rarity === "currency") kind = "currency";
    else if (rarity === "gem") kind = "gem";
    else if (inv === "Flask") kind = "flask";
    else if (inv === "PassiveJewels" || /jewel|самоцвет/i.test(props.classText || "")) {
      kind = "jewel";
      category = "jewel";
    } else if (d.pnpCategory) {
      category = d.pnpCategory;
      kind = category.split(".")[0];
      if (kind === "flask") category = null;
    } else if (game.slotCategory[inv]) {
      category = game.slotCategory[inv];
      kind = category.split(".")[0];
    } else {
      const byText = props.classText ? categories.get(props.classText.toLowerCase()) : null;
      if (byText) {
        category = byText;
        kind = byText.split(".")[0];
      } else if (props.aps) {
        kind = "weapon";
        category = "weapon";
      } else if (props.block) {
        kind = "armour";
        category = "armour.shield";
      } else if (props.es || props.armour || props.evasion) {
        kind = "armour";
        category = "armour";
      } else if (/^(Weapon|Offhand)/.test(inv)) {
        kind = "weapon";
        category = null;
      }
    }
    if (kind !== "weapon" && kind !== "armour" && kind !== "accessory" && kind !== "jewel" && kind !== "flask" && kind !== "currency" && kind !== "gem") kind = "other";
    const martial = kind === "weapon" && !!props.aps && (props.dps || 0) > 0;
    const noProps = !!d.pnpNoProps;
    const preferLocal = kind === "armour" || martial || noProps && kind === "weapon";
    const mods = [];
    const tierMap = kind !== "currency" && kind !== "gem" && rarity !== "unique" ? tierLines(d, tables.tiers) : /* @__PURE__ */ new Map();
    if (kind !== "currency" && kind !== "gem") {
      for (const [field, domains, source] of MOD_SOURCES) {
        for (const line of d[field] || []) {
          const text = stripMarkup(line).replace(/\s*\n\s*/g, " ");
          const m = dataIndex.match(line, domains, preferLocal);
          const mod = { text, source, ids: m ? m.ids : [], values: m ? m.values : [], value: m ? scalarValue(m.values) : null, negated: !!m?.negated };
          mod.enText = m ? enIndex.textOf(m.ids[0]) || text : text;
          const en = mod.enText.replace(/\s*\(Local\)\s*$/i, "");
          if (source !== "implicit" && !noProps) {
            if (kind === "armour" && ARMOUR_LOCAL_RE.test(en) && !/global/i.test(en)) mod.inProps = true;
            if (martial && WEAPON_LOCAL_RE.test(en)) mod.inProps = true;
          }
          if (EXACT_RE.test(en) && mod.value !== null) mod.fixed = true;
          if (m && tierMap.size && mod.value !== null && mod.value > 0) {
            const enTpl = enIndex.textOf(m.ids[0]);
            const ti = tierMap.get(`${source}|${enTpl ? templateKey(enTpl) : m.key}`) || tierMap.get(`${source}|${m.key}`);
            if (ti) {
              mod.floorPct = Math.min(100, 100 * ti.fl / ti.act);
              mod.tier = ti.rank + 1;
              mod.tiers = ti.count;
            }
          }
          mods.push(mod);
        }
      }
    }
    if (kind !== "currency" && kind !== "gem") {
      for (const st of d.pnpStats || []) {
        const en = enIndex.textOf(st.id) || dataIndex.textOf(st.id);
        if (!en) continue;
        const v = st.min ?? st.max ?? null;
        const text = v === null ? en : en.replace(/#/g, String(v));
        mods.push({ text, source: st.id.split(".")[0], ids: [st.id], values: v === null ? [] : [v], value: v, negated: st.min === void 0 && st.max !== void 0, enText: en, fixed: true });
      }
    }
    let baseType = d.baseType || d.typeLine || "";
    if (!baseType && d.pnpSlug && tables.types) baseType = typeBySlug(tables.types, d.pnpSlug) || "";
    const equip = kind !== "currency" && kind !== "gem";
    const runes = equip ? socketedRunes(d) : [];
    const runeLines = equip ? (d.runeMods || []).flatMap((l) => stripMarkup(l).split(/\n/)).map((l) => l.trim()).filter(Boolean).map((text) => ({ text, key: normalizeLine(text).key })) : [];
    const augments = (d.socketedItems || []).filter((s) => rarityOf(s) === "currency").map((s) => ({ name: s.typeLine || s.baseType, icon: s.icon }));
    const item = {
      uid: d.id,
      name: d.name || "",
      typeLine: d.typeLine || baseType,
      baseType,
      rarity,
      inventoryId: inv,
      ilvl: d.ilvl || 0,
      corrupted: !!d.corrupted,
      icon: d.icon,
      kind,
      category,
      props,
      mods,
      martial,
      augments,
      runes,
      runeLines,
      support: !!d.support,
      lineage: (!!d.pnpLineage || /LineageSupports|Lineage|Родов/i.test(d.properties?.[0]?.name || "")) && !!d.support,
      tagsText
    };
    applyBoundRunes(item, (r) => r.hint, tables);
    return item;
  }
  function buildProfile(ctx) {
    const p = { attack: false, spell: false, minion: false, tags: /* @__PURE__ */ new Set(), phys: 0, ele: 0, chaos: 0, life: 0, es: 0, known: false };
    if (!ctx) return p;
    const ds = ctx.defensiveStats || {};
    p.life = ds.life || 0;
    p.es = ds.energyShield || 0;
    let best = null;
    for (const s of ctx.skills || []) if (s.dps > 0 && (!best || s.dps > best.dps)) best = s;
    if (best) {
      p.known = true;
      const tags = stripMarkup(String(best.tags || "")).toLowerCase();
      for (const t of tags.split(/[,\s]+/)) if (t) p.tags.add(t);
      p.attack = /attack|атак/.test(tags);
      p.spell = /spell|чары|заклин/.test(tags);
      p.minion = /minion|приспешник/.test(tags);
      const dt = best.damageTypes || [];
      p.phys = dt[0] || 0;
      p.ele = (dt[1] || 0) + (dt[2] || 0) + (dt[3] || 0);
      p.chaos = dt[4] || 0;
    }
    return p;
  }

  // src/core/weights.js
  var RULES = [
    [/to level of all .*skills/i, 10],
    [/movement speed/i, 9],
    [/(attack|cast|skill) speed/i, 8],
    [/\bspirit\b/i, 8],
    [/gain #% of (damage|elemental damage|physical damage) as extra/i, 8],
    [/damage as extra/i, 7.5],
    [/critical (hit chance|damage bonus)/i, 7],
    [/rarity of items/i, 7],
    [/adds # to # .*damage/i, 6.5],
    [/#% increased .*damage/i, 6.5],
    [/more .*damage/i, 7],
    [/to maximum life/i, 7],
    [/increased maximum life/i, 7],
    [/maximum energy shield/i, 6],
    [/to maximum (fire|cold|lightning|chaos) resistance|to all maximum/i, 8],
    [/to all elemental resistances/i, 6],
    [/chaos resistance/i, 5.5],
    [/resistance/i, 5],
    [/additional (projectile|arrow|chain)/i, 8.5],
    [/penetrat/i, 6],
    [/presence|allies/i, 4],
    [/to all attributes/i, 4.5],
    [/to (strength|dexterity|intelligence)/i, 3.5],
    [/deflection|global defences|increased (armour|evasion)/i, 4.5],
    [/maximum mana/i, 4],
    [/mana regeneration/i, 3.5],
    [/accuracy/i, 3],
    [/cooldown recovery|area of effect|projectile speed|duration/i, 3.5],
    [/charm slot/i, 6],
    [/maximum quality/i, 2],
    [/(life|mana|energy shield) (regeneration|recharge|recoup)|leech/i, 2.5],
    [/gain # (life|mana) per enemy (killed|hit)|on kill/i, 2],
    [/stun|freeze buildup|ailment threshold|bleed|poison|ignite|shock|chill|daze/i, 2.5],
    [/flask|charm|charges/i, 2],
    [/thorns|light radius|attribute requirements|experience|reduced .* duration on you/i, 1]
  ];
  function modWeight(enText, build2) {
    const t = String(enText || "");
    let w = 3;
    for (const [re, score] of RULES) if (re.test(t)) {
      w = score;
      break;
    }
    if (!build2 || !build2.known) return w;
    const low = t.toLowerCase();
    const isSpellMod = /\bspell/.test(low);
    const isAttackMod = /\battack/.test(low);
    if (isSpellMod && !isAttackMod && build2.attack && !build2.spell) w *= 0.4;
    if (isAttackMod && !isSpellMod && build2.spell && !build2.attack) w *= 0.4;
    if (/\bminion/.test(low) && !build2.minion) w *= 0.3;
    if (/\bminion/.test(low) && build2.minion) w *= 1.3;
    const dmg = /damage|penetrat|skills/.test(low);
    if (dmg) {
      if (/\bphysical\b/.test(low)) w *= build2.phys >= 25 ? 1.2 : build2.phys < 10 ? 0.5 : 1;
      if (/\bchaos\b/.test(low) && !/resistance/.test(low)) w *= build2.chaos >= 25 ? 1.2 : build2.chaos < 10 ? 0.5 : 1;
      const el = low.match(/\b(fire|cold|lightning)\b/);
      if (el && !/resistance/.test(low)) {
        if (build2.tags.has(el[1])) w *= 1.25;
        else if (build2.ele < 10) w *= 0.5;
      }
      if (/\belemental\b/.test(low)) w *= build2.ele >= 25 ? 1.2 : build2.ele < 10 ? 0.5 : 1;
      for (const tag of ["projectile", "melee", "bow", "spear", "crossbow", "quarterstaff", "mace", "trap", "totem"]) {
        if (new RegExp(`\\b${tag}`).test(low) && build2.tags.size && !build2.tags.has(tag) && /skills|with /.test(low)) {
          w *= 0.7;
          break;
        }
      }
    }
    if (/maximum life/.test(low) && build2.es > 0 && build2.life < build2.es * 0.25) w *= 0.5;
    if (/maximum energy shield/.test(low) && build2.life > 0 && build2.es < build2.life * 0.15) w *= 0.5;
    return Math.round(w * 100) / 100;
  }

  // src/core/queryBuilder.js
  var PROP_SLACK = 0.85;
  var MIN_WEIGHT = 1.5;
  var MAX_FILTERS = 9;
  var MUST_WEIGHT = 100;
  var MIXED_SHARE = 0.15;
  var CORE = 2;
  var BUDGET = { guest: 50, auth: 150 };
  function queryCost(q) {
    let c = 20;
    if (q.name) c += 5;
    if (q.type) c += 5;
    const groups = Object.values(q.filters || {}).filter((g) => g?.filters && Object.keys(g.filters).length);
    if (groups.length) c += 5 + groups.reduce((n, g) => n + 5 + 5 * Object.keys(g.filters).length, 0);
    for (const g of q.stats || []) c += g.type === "and" ? 5 * g.filters.length : 5 + 5 * g.filters.length;
    return c;
  }
  var filterCost = (f) => f.ids.length === 1 ? 5 : 5 + 5 * f.ids.length;
  var RES_RE = {
    fire: /^#% to fire resistance$/i,
    cold: /^#% to cold resistance$/i,
    lightning: /^#% to lightning resistance$/i,
    all: /^#% to all elemental resistances$/i,
    chaos: /^#% to chaos resistance$/i,
    hybrid: /^#% to (fire|cold|lightning|chaos) and (fire|cold|lightning|chaos) resistances$/i
  };
  function statFilter(id, value, pct, negated) {
    const f = { id };
    const thr = threshold(value, pct);
    if (thr !== null && thr !== 0) f.value = negated || value < 0 ? { max: thr } : { min: thr };
    return f;
  }
  function tierFactor(m) {
    if (!m.tier || !(m.tiers >= 4)) return 1;
    if (m.tier === 1) return 1.2;
    if (m.tier === 2) return 1.1;
    if (m.tier === 3) return 1;
    if (m.tier <= 5) return 0.85;
    return 0.65;
  }
  function collectFilters(item, build2, pct, hasStat) {
    const out = [];
    let ele = 0, chaos = 0, eleLow = 0, chaosLow = 0;
    const resTexts = [];
    for (const m of item.mods) {
      if (!m.ids.length || m.inProps) continue;
      const en = m.enText.replace(/\s*\(Local\)\s*$/i, "");
      if (m.source !== "implicit" && m.value !== null) {
        const low = m.value * Math.max(pct, m.floorPct || 0) / 100;
        if (RES_RE.fire.test(en) || RES_RE.cold.test(en) || RES_RE.lightning.test(en)) {
          ele += m.value;
          eleLow += low;
          resTexts.push(m.text);
          continue;
        }
        if (RES_RE.all.test(en)) {
          ele += m.value * 3;
          eleLow += low * 3;
          resTexts.push(m.text);
          continue;
        }
        if (RES_RE.chaos.test(en)) {
          chaos += m.value;
          chaosLow += low;
          resTexts.push(m.text);
          continue;
        }
        const h = en.match(RES_RE.hybrid);
        if (h) {
          for (const part of [h[1], h[2]]) {
            if (part.toLowerCase() === "chaos") {
              chaos += m.value;
              chaosLow += low;
            } else {
              ele += m.value;
              eleLow += low;
            }
          }
          resTexts.push(m.text);
          continue;
        }
      }
      const weight = m.must ? MUST_WEIGHT : Math.round(modWeight(en, build2) * (m.source === "implicit" ? 0.5 : 1) * tierFactor(m) * 100) / 100;
      const twin = m.value !== null ? out.find((f) => f.source === m.source && f.value !== null && !f.fixed === !m.fixed && f.ids.join() === m.ids.join()) : null;
      if (twin) {
        const lowSum = twin.value * Math.max(pct, twin.floorPct || 0) + m.value * Math.max(pct, m.floorPct || 0);
        twin.value += m.value;
        twin.text += ` + ${m.text}`;
        twin.weight = Math.max(twin.weight, weight);
        twin.floorPct = twin.value ? lowSum / twin.value : twin.floorPct;
        continue;
      }
      out.push({ ids: m.ids, value: m.value, negated: m.negated, weight, text: m.text, source: m.source, fixed: m.fixed, must: !!m.must, floorPct: m.floorPct, tier: m.tier, tiers: m.tiers });
    }
    if (ele > 0) {
      const id = "pseudo.pseudo_total_elemental_resistance";
      if (hasStat(id)) out.push({ ids: [id], value: ele, weight: Math.round(Math.min(7.5, 3 + ele / 22) * 100) / 100, text: `+${ele}% total Elemental Resistance`, source: "pseudo", pseudo: "ele", floorPct: 100 * eleLow / ele });
    }
    if (chaos > 0) {
      const id = "pseudo.pseudo_total_chaos_resistance";
      if (hasStat(id)) out.push({ ids: [id], value: chaos, weight: Math.round(Math.min(7, 3.5 + chaos / 12) * 100) / 100, text: `+${chaos}% total Chaos Resistance`, source: "pseudo", pseudo: "chaos", floorPct: 100 * chaosLow / chaos });
    }
    out.sort((a, b) => b.weight - a.weight);
    return out.filter((f) => f.weight >= MIN_WEIGHT).slice(0, MAX_FILTERS);
  }
  function statGroups(required, optional, optionalMin, pct) {
    const groups = [];
    const and = { type: "and", filters: [] };
    const pctOf = (f) => f.fixed ? 100 : Math.min(100, Math.max(pct, f.floorPct || 0));
    for (const f of required) {
      if (f.ids.length === 1) and.filters.push(statFilter(f.ids[0], f.value, pctOf(f), f.negated));
      else groups.push({ type: "count", value: { min: 1 }, filters: f.ids.map((id) => statFilter(id, f.value, pctOf(f), f.negated)) });
    }
    groups.unshift(and);
    if (optional.length && optionalMin > 0) {
      groups.push({ type: "count", value: { min: optionalMin }, filters: optional.map((f) => statFilter(f.ids[0], f.value, pctOf(f), f.negated)) });
    }
    return groups;
  }
  function baseQuery(item, settings, pct, opts = {}) {
    const q = { status: { option: settings.status || "securable" }, stats: [] };
    const filters = {};
    if (item.rarity === "unique") {
      if (item.name) q.name = item.name;
      if (item.baseType) q.type = item.baseType;
    } else if ((opts.byType || !item.category) && item.baseType) {
      q.type = item.baseType;
      if (!opts.noRarity) filters.type_filters = { filters: { rarity: { option: "nonunique" } } };
    } else if (!item.category) {
      if (!opts.noRarity) filters.type_filters = { filters: { rarity: { option: "nonunique" } } };
    } else {
      filters.type_filters = { filters: { category: { option: item.category }, ...opts.noRarity ? {} : { rarity: { option: "nonunique" } } } };
    }
    if (Object.keys(filters).length) q.filters = filters;
    return q;
  }
  function fitStats(q, F, limit, pct, budget) {
    const used = [];
    let cost = queryCost({ ...q, stats: [] });
    for (const f of F) {
      if (used.length >= limit) break;
      const fc = filterCost(f);
      if (cost + fc > budget) continue;
      used.push(f);
      cost += fc;
    }
    q.stats = statGroups(used, [], 0, pct);
    return used.length;
  }
  function pushStep(steps, query, meta) {
    const key = JSON.stringify(query);
    if (steps.some((s) => s.key === key)) return;
    steps.push({ key, query, ...meta });
  }
  function trimSteps(steps, max) {
    if (steps.length <= max) return steps;
    return [...steps.slice(0, max - 1), steps[steps.length - 1]];
  }
  function propCandidate(item, pct, lean) {
    const p = item.props || {};
    const k = pct / 100 * PROP_SLACK;
    const eq = {};
    let weight = 0;
    let text = "";
    if (item.kind === "armour") {
      const defs = [["ar", p.armour, "Armour"], ["ev", p.evasion, "Evasion"], ["es", p.es, "Energy Shield"]].filter((d) => d[1]).sort((a, b) => b[1] - a[1]);
      for (const [id, v] of lean ? defs.slice(0, 1) : defs) eq[id] = { min: Math.floor(v * k) };
      if (p.block && !lean) eq.block = { min: Math.floor(p.block * k) };
      if (defs.length) {
        weight = 6.5;
        text = defs.map((d) => `${d[2]} ${Math.round(d[1])}`).join(", ");
      }
    } else if (item.martial) {
      const pd = p.pdps || 0;
      const ed = p.edps || 0;
      const total = p.dps || pd + ed;
      const minor = Math.min(pd, ed);
      if (total > 0 && minor < total * MIXED_SHARE) {
        const phys = pd >= ed;
        eq[phys ? "pdps" : "edps"] = { min: Math.floor((phys ? pd : ed) * k) };
        text = `${phys ? "Physical" : "Elemental"} DPS ${Math.round(phys ? pd : ed)}`;
      } else if (total > 0) {
        eq.dps = { min: Math.floor(total * k) };
        text = `DPS ${Math.round(total)}`;
      }
      weight = 9.5;
    }
    if (p.spirit && item.kind === "weapon" && (!lean || !Object.keys(eq).length)) {
      eq.spirit = { min: Math.floor(p.spirit * k) };
      if (!weight) {
        weight = 8;
        text = `Spirit ${p.spirit}`;
      }
    }
    return Object.keys(eq).length ? { prop: true, eq, weight, text, ids: [] } : null;
  }
  function planRare(item, build2, settings, hasStat, tier = "auth", hasType = null, authBudget = BUDGET.auth) {
    const pct = settings.minRollPct;
    const guest = tier === "guest";
    const budget = guest ? BUDGET.guest : authBudget;
    const F = collectFilters(item, build2, pct, hasStat);
    const n = F.length;
    const prop = propCandidate(item, pct, guest);
    const C = [...F, ...prop ? [prop] : []].sort((a, b) => b.weight - a.weight);
    const must = F.filter((f) => f.must);
    const onlyType = item.kind === "jewel" || item.kind === "flask" || item.kind === "other" || !item.category;
    const steps = [];
    const make = (base, req, opt = [], optMin = 0) => {
      const q = baseQuery(item, settings, pct, base);
      const pr = req.find((c) => c.prop);
      if (pr) q.filters = { ...q.filters || {}, equipment_filters: { filters: pr.eq } };
      q.stats = statGroups(req.filter((c) => !c.prop), opt, optMin, pct);
      return q;
    };
    const fits = (q) => queryCost(q) <= budget;
    const pack = (base, k) => {
      const req = [];
      for (const c of C) {
        if (req.length >= k) break;
        if (fits(make(base, [...req, c]))) req.push(c);
      }
      return req;
    };
    const usedOf = (req, extra = 0) => req.filter((c) => !c.prop).length + extra;
    const add = (q, meta) => {
      if (fits(q)) pushStep(steps, q, { total: n, ...meta });
    };
    const wide = { byType: onlyType, noRarity: guest };
    const kWide = pack(wide, MAX_FILTERS + 1).length;
    const typeOk = !hasType || hasType(item.baseType);
    if (guest && !onlyType && typeOk && item.baseType) {
      const exact = { byType: true, noRarity: true };
      const kExact = pack(exact, MAX_FILTERS + 1).length;
      for (let k = kExact; k > kWide && k >= kExact - 1 && k >= 1; k--) {
        const req = pack(exact, k);
        add(make(exact, req), { used: usedOf(req) });
      }
    }
    if (kWide) {
      const all = pack(wide, kWide);
      add(make(wide, all), { used: usedOf(all) });
      const core = pack(wide, Math.min(kWide, must.length + CORE));
      const rest = all.filter((c) => !core.includes(c) && !c.prop && c.ids.length === 1);
      const keep = all.filter((c) => !rest.includes(c));
      const r = rest.length;
      const counted = r >= 2 && fits(make(wide, keep, rest, r - 1));
      if (counted) {
        add(make(wide, keep, rest, r - 1), { used: usedOf(keep, r - 1) });
        if (r >= 4) add(make(wide, keep, rest, Math.ceil(r / 2)), { used: usedOf(keep, Math.ceil(r / 2)) });
      } else {
        for (let k = kWide - 1; k > core.length; k--) {
          const req = pack(wide, k);
          add(make(wide, req), { used: usedOf(req) });
        }
      }
      add(make(wide, core), { used: usedOf(core) });
      const top = pack(wide, must.length + 1);
      add(make(wide, top), { used: usedOf(top) });
    }
    const loose = F.filter((f) => !f.must && f.ids.length === 1).slice(0, guest ? 3 : MAX_FILTERS);
    if (loose.length >= 3 && item.kind !== "flask") {
      const min = Math.max(1, Math.floor(loose.length / 2));
      add(make({ byType: onlyType, noRarity: guest }, must, loose, min), { used: must.length + min, anyOf: true });
    }
    const floorBase = { byType: onlyType, noRarity: false };
    if (prop) {
      const q = make(floorBase, [...must, prop]);
      if (fits(q)) pushStep(steps, q, { used: must.length, total: n, propsOnly: true });
      else add(make({ ...floorBase, noRarity: true }, [...must, prop]), { used: must.length, propsOnly: true });
    }
    if (must.length) add(make({ byType: onlyType, noRarity: guest }, must), { used: must.length });
    if (!prop && !must.length && (!n || item.kind === "flask")) add(make({ byType: onlyType || item.kind === "flask", noRarity: guest }, []), { used: 0, propsOnly: true });
    const max = item.kind === "flask" ? Math.min(2, settings.maxSteps) : settings.maxSteps;
    return { steps: trimSteps(steps, Math.max(1, max)), filters: F, prop: prop ? { text: prop.text, weight: prop.weight } : null, tier: guest ? "guest" : "auth" };
  }
  function uniqueTemplates(line) {
    const out = /* @__PURE__ */ new Map();
    for (const m of [...line?.explicitModifiers || []]) {
      const ranged = /\(-?\d+(?:\.\d+)?\s*[-–—]+\s*-?\d+(?:\.\d+)?\)/.test(m.text);
      const text = m.text.replace(/\((-?\d+(?:\.\d+)?)\s*[-–—]+\s*-?\d+(?:\.\d+)?\)/g, "$1");
      out.set(normalizeLine(text).key, { ranged, optional: !!m.optional });
    }
    return out;
  }
  function planUnique(item, build2, settings, hasStat, ninjaLine, tier = "auth", authBudget = BUDGET.auth) {
    const pct = settings.minRollPct;
    const tpl = uniqueTemplates(ninjaLine);
    const F = [];
    for (const m of item.mods) {
      if (!m.ids.length || m.source === "implicit") continue;
      const t = tpl.get(normalizeLine(m.text).key);
      let rolls;
      if (tpl.size) rolls = !!t && (t.ranged || t.optional);
      else rolls = m.value !== null;
      if (!rolls) continue;
      const en = m.enText.replace(/\s*\(Local\)\s*$/i, "");
      F.push({ ids: m.ids, value: t && !t.ranged ? null : m.value, negated: m.negated, weight: modWeight(en, build2) + (t?.optional ? 3 : 0), text: m.text, source: m.source, optional: !!t?.optional, fixed: m.fixed });
    }
    F.sort((a, b) => b.weight - a.weight);
    const budget = tier === "guest" ? BUDGET.guest : authBudget;
    const steps = [];
    const blank = () => baseQuery(item, settings, pct);
    const fit = (list) => {
      const q2 = blank();
      const k = fitStats(q2, list, MAX_FILTERS, pct, budget);
      return { q: q2, k };
    };
    const full = fit(F);
    const use = F.slice(0, Math.max(full.k, 0));
    if (full.k) {
      pushStep(steps, full.q, { used: full.k, total: F.length });
      if (full.k > 2) {
        const h = fit(F.slice(0, Math.ceil(full.k / 2)));
        pushStep(steps, h.q, { used: h.k, total: F.length });
      }
      const opt = F.filter((f) => f.optional);
      if (opt.length && opt.length < full.k) {
        const o = fit(opt);
        if (o.k) pushStep(steps, o.q, { used: o.k, total: F.length });
      }
    }
    const q = blank();
    q.stats = [{ type: "and", filters: [] }];
    pushStep(steps, q, { used: 0, total: F.length, nameOnly: true });
    return { steps: trimSteps(steps, Math.max(1, Math.min(settings.maxSteps, 4))), filters: F.slice(0, MAX_FILTERS), tier };
  }

  // src/data/poe2-tiers.js
  var poe2_tiers_default = { "v": 1, "k": ["# to strength", "# to dexterity", "# to intelligence", "# to all attributes", "#% to fire resistance", "#% to cold resistance", "#% to lightning resistance", "#% to all elemental resistances", "allies in your presence have #% to all elemental resistances", "#% to chaos resistance", "# to maximum life", "#% increased maximum life", "# to maximum mana", "#% increased maximum mana", "# to armour", "# to evasion rating", "# to maximum energy shield", "#% increased armour", "#% increased evasion rating", "#% increased maximum energy shield", "#% increased energy shield", "#% increased armour and evasion", "#% increased armour and energy shield", "#% increased evasion and energy shield", "# to stun threshold", "#% increased armour, evasion and energy shield", "#% reduced attribute requirements", "#% increased movement speed", "# to # physical thorns damage", "adds # to # physical damage to attacks", "adds # to # fire damage to attacks", "adds # to # cold damage to attacks", "adds # to # lightning damage to attacks", "adds # to # physical damage", "adds # to # fire damage", "adds # to # cold damage", "adds # to # lightning damage", "allies in your presence deal # to # added attack physical damage", "allies in your presence deal # to # added attack fire damage", "allies in your presence deal # to # added attack cold damage", "allies in your presence deal # to # added attack lightning damage", "#% increased physical damage", "# to accuracy rating", "allies in your presence deal #% increased damage", "#% increased spell damage", "#% increased fire damage", "#% increased cold damage", "#% increased lightning damage", "#% increased chaos damage", "#% increased spell physical damage", "#% more spell damage", "#% increased cooldown recovery rate for throwing traps", "# to level of all spell skills", "# to level of all fire spell skills", "# to level of all cold spell skills", "# to level of all lightning spell skills", "# to level of all chaos spell skills", "# to level of all physical spell skills", "# to level of all minion skills", "# to level of all trap skills", "# to level of all melee skills", "# to level of all projectile skills", "# life regeneration per second", "allies in your presence regenerate # life per second", "#% increased mana regeneration rate", "leech #% of physical attack damage as life", "leeches #% of physical damage as life", "leech #% of physical attack damage as mana", "leeches #% of physical damage as mana", "gain # life per enemy killed", "gain # mana per enemy killed", "gain # life per enemy hit with attacks", "grants # life per enemy hit", "#% increased attack speed", "allies in your presence have #% increased attack speed", "#% increased cast speed", "allies in your presence have #% increased cast speed", "allies in your presence have # to accuracy rating", "#% increased critical hit chance", "#% to critical hit chance", "#% increased critical hit chance for spells", "#% increased critical hit chance for attacks", "allies in your presence have #% increased critical hit chance", "#% increased critical damage bonus", "#% to critical damage bonus", "#% increased critical spell damage bonus", "#% increased critical damage bonus for attack damage", "allies in your presence have #% increased critical damage bonus", "#% increased rarity of items found", "#% increased light radius", "#% increased block chance", "# to spirit", "#% increased spirit", "#% reduced duration of bleeding on you", "#% reduced poison duration on you", "#% reduced ignite duration on you", "#% reduced shock duration on you", "#% reduced chill duration on you", "#% reduced freeze duration on you", "hits against you have #% reduced critical damage bonus", "#% additional physical damage reduction", "#% to maximum fire resistance", "#% to maximum cold resistance", "#% to maximum lightning resistance", "#% to maximum chaos resistance", "#% to all maximum elemental resistances", "#% increased energy shield recharge rate", "#% faster start of energy shield recharge", "#% of armour also applies to elemental damage", "gain deflection rating equal to #% of evasion rating", "#% surpassing chance to pierce a target", "bow attacks fire an additional arrow", "bow attacks fire # additional arrows", "bow attacks have #% surpassing chance to fire an additional projectile", "loads an additional bolt", "loads # additional bolts", "#% increased flask life recovery rate", "#% increased flask mana recovery rate", "#% increased charm effect duration", "flasks gain # charges per second", "#% increased flask charges gained", "#% reduced flask charges used", "#% increased charm charges gained", "#% reduced charm charges used", "has # charm slot", "has # charm slots", "#% increased flammability magnitude", "#% increased freeze buildup", "#% increased chance to shock", "#% increased projectile speed", "#% of damage taken recouped as life", "#% of damage taken recouped as mana", "#% increased stun duration", "causes #% increased stun buildup", "#% increased elemental damage with attacks", "gain #% of damage as extra fire damage", "gain #% of damage as extra cold damage", "gain #% of damage as extra lightning damage", "#% increased damage with bow skills", "#% increased presence area of effect", "minions have #% increased maximum life", "# to trap limit", "# to maximum rage", "generate # glory when you kill an enemy", "skills which create fissures have a #% chance to create an additional fissure", "#% surpassing chance for slam skills you use yourself to cause an aftershock", "warcries empower an additional attack", "break #% increased armour", "#% chance when you gain an endurance charge to gain an additional endurance charge", "#% chance when you gain a frenzy charge to gain an additional frenzy charge", "#% chance when you gain a power charge to gain an additional power charge", "#% increased bonuses gained from shapeshifting forms", "#% reduced movement speed penalty from using skills while moving", "#% increased magnitude of damaging ailments you inflict", "# to shade limit", "# to maximum darkness", "#% increased curse magnitudes", "#% increased withered magnitude", "#% increased decay inflicted", "#% increased exposure effect", "# to maximum number of elemental infusions", "#% chance for spell skills to fire # additional projectiles", "#% surpassing chance to gain a puppet master stack whenever you use a command skill", "grenade skills have # cooldown use", "grenade skills have # cooldown uses", "grenade skills fire an additional projectile", "grenade skills fire # additional projectiles", "#% increased cooldown recovery rate for grenade skills", "#% increased accuracy rating", "#% increased chance to inflict ailments", "#% increased magnitude of ailments you inflict", "#% increased elemental ailment threshold", "#% increased area of effect", "#% increased armour break duration", "#% increased attack damage", "aura skills have #% increased magnitudes", "#% increased damage with axes", "#% increased attack speed with axes", "#% chance to inflict bleeding", "#% increased bleeding duration", "#% increased blind effect", "#% chance to blind enemies on hit with attacks", "#% increased damage with hits against rare and unique enemies", "#% increased accuracy rating with bows", "#% increased damage with bows", "#% increased attack speed with bows", "projectiles have #% chance to chain an additional time from terrain", "#% increased damage while you have an active charm", "#% increased chill duration on enemies", "damage penetrates #% cold resistance", "#% increased cooldown recovery rate", "#% increased damage if you have consumed a corpse recently", "#% increased magnitude of damaging ailments you inflict with critical hits", "#% increased damage with crossbows", "#% increased crossbow reload speed", "#% increased attack speed with crossbows", "#% increased area of effect of curses", "#% faster curse activation", "#% increased curse duration", "#% increased critical hit chance with daggers", "#% increased damage with daggers", "#% increased attack speed with daggers", "#% of damage is taken from mana before life", "#% increased damage against enemies with fully broken armour", "#% increased duration of damaging ailments on enemies", "#% chance to daze on hit", "debuffs on you expire #% faster", "#% increased duration of ignite, shock and chill on enemies", "#% increased elemental damage", "empowered attacks deal #% increased damage", "meta skills gain #% increased energy", "damaging ailments deal damage #% faster", "damage penetrates #% fire resistance", "#% increased critical hit chance with flails", "#% increased damage with flails", "#% increased flask effect duration", "#% increased energy shield from equipped focus", "projectiles have #% chance for an additional projectile when forking", "#% increased freeze threshold", "herald skills deal #% increased damage", "#% increased ignite magnitude", "#% increased skill effect duration", "#% increased knockback distance", "#% of skill mana costs converted to life costs", "#% increased life recovery from flasks", "#% increased life flask charges gained", "#% increased amount of life leeched", "recover #% of maximum life on kill", "#% increased life regeneration rate", "damage penetrates #% lightning resistance", "#% increased damage with maces", "#% increased stun buildup with maces", "#% increased mana recovery from flasks", "#% increased mana flask charges gained", "#% increased amount of mana leeched", "recover #% of maximum mana on kill", "mark skills have #% increased use speed", "mark skills have #% increased skill effect duration", "#% increased effect of your mark skills", "#% increased melee damage", "#% increased minion accuracy rating", "minions have #% increased area of effect", "minions have #% increased attack and cast speed", "minions have #% to chaos resistance", "minions have #% increased critical hit chance", "minions have #% increased critical damage bonus", "minions deal #% increased damage", "minions have #% additional physical damage reduction", "minions have #% to all elemental resistances", "minions revive #% faster", "offering skills have #% increased duration", "offerings have #% increased maximum life", "#% increased global physical damage", "#% increased pin buildup", "#% chance to poison on hit", "#% increased magnitude of poison you inflict", "#% increased poison duration", "#% increased projectile damage", "#% increased damage with quarterstaves", "#% increased freeze buildup with quarterstaves", "#% increased attack speed with quarterstaves", "#% increased bonuses gained from equipped quiver", "gain # rage on melee hit", "gain # rage when hit by an enemy", "#% increased armour, evasion and energy shield from equipped shield", "#% increased shock duration", "#% increased magnitude of shock you inflict", "#% reduced slowing potency of debuffs on you", "#% increased attack speed with spears", "#% increased critical damage bonus with spears", "#% increased damage with spears", "#% increased stun buildup", "#% increased stun threshold", "add #% of maximum energy shield to your stun threshold", "add #% of maximum energy shield to your ailment threshold", "#% increased stun threshold if you haven't been stunned recently", "#% increased magnitude of bleeding you inflict", "#% increased damage with swords", "#% increased attack speed with swords", "#% increased thorns damage", "#% increased totem damage", "#% increased totem life", "#% increased totem placement speed", "#% increased trap damage", "triggered spells deal #% increased spell damage", "#% increased damage with unarmed attacks", "#% increased warcry buff effect", "#% increased warcry cooldown recovery rate", "#% increased damage with warcries", "#% increased warcry speed", "#% increased weapon swap speed", "#% increased unarmed attack speed", "#% increased projectile damage if you've dealt a melee hit in the past eight seconds", "#% increased melee damage if you've dealt a projectile attack hit in the past eight seconds", "#% increased parry damage", "#% increased parried debuff duration", "#% increased stun threshold while parrying", "#% chance to gain volatility on kill", "companions deal #% increased damage", "companions have #% increased maximum life", "#% increased hazard damage", "#% chance for attack hits to apply incision", "#% increased glory generation for banner skills", "banner skills have #% increased area of effect", "banner skills have #% increased duration", "#% increased damage with ambushing skills", "#% increased impale magnitude", "#% surpassing chance to extract an additional impale", "you can apply # maximum impales on targets", "shades have #% increased maximum life", "#% increased shade duration", "hazards have #% surpassing chance to rearm", "fragment skills deal #% increased damage", "sand disks have #% increased area of effect", "#% increased sand disk travel distance", "#% surpassing chance to create an additional fissure", "upgrades radius to medium", "upgrades radius to large", "#% reduced effect of small passive skills in radius", "#% increased effect of small passive skills in radius", "#% increased effect of notable passive skills in radius", "increases and reductions to", "cold and lightning damage in radius are transformed to apply to fire damage", "fire and lightning damage in radius are transformed to apply to cold damage", "cold and fire damage in radius are transformed to apply to lightning damage", "#% increased effect of prefixes", "#% increased effect of suffixes", "upgrades radius to very large", "# prefix modifier allowed", "# suffix modifier allowed", "debilitate enemies on hit while you have an emerald and a sapphire socketed in your tree", "blind enemies on hit while you have a ruby and a sapphire socketed in your tree", "inflict elemental exposure on hit while you have a ruby and an emerald socketed in your tree", "#% increased effect of socketed augment items", "on corruption, item gains two enchantments", "bears the mark of the abyssal lord", "#% to maximum quality", "empowered spells inflict corrupted blood on", "hit equal to #% of damage dealt", "critical hits with this weapon inflicts corrupted blood on", "area contains # additional abysses", "area is overrun by the abyssal", "# additional rare monsters are spawned from abysses", "abysses spawn #% increased monsters", "abyssal monsters grant #% increased experience", "abysses lead to an abyssal depths", "abysses lead to an abyssal boss", "abyss cracks have #% chance to spawn all monsters as at least magic", "abyss pits have #% chance to spawn all monsters as at least magic", "abyssal monsters have increased difficulty and reward for each closed pit", "area contains an additional incubator queen", "area has patches of mana siphoning ground", "natural rare monsters in area have # extra abyssal modifier", "natural rare monsters in area eat the souls of slain monsters in their presence", "players steal the eaten souls of slain rare monsters in area", "abyss pits in area always have rewards", "monsters inflict # grasping vine on hit", "players have #% less movement and skill speed for each time they've used a skill recently", "players and their minions deal no damage for # out of every # seconds", "players are marked for death for # seconds", "after killing a rare or unique monster", "#% chance to avoid being shocked", "reflects # physical damage to melee attackers", "#% chance to avoid being frozen", "#% chance to block", "#% of physical damage from hits taken as fire damage", "#% chance to avoid being ignited", "#% chance to block projectile attack damage", "#% increased damage", "#% increased mana reservation efficiency of skills", "# to weapon range", "# life gained when you block", "# mana gained when you block", "#% increased fishing line strength", "#% reduced fishing pool consumption", "totemic wood lure", "eternal iron hook", "#% increased fishing range", "#% increased quantity of fish caught", "#% increased rarity of fish caught", "#% to chaos resistance during any flask effect", "# to level of socketed support gems", "leech life #% faster", "#% chance to inflict bleeding on hit", "always hits", "area is inhabited by an additional invasion boss", "#% chance to avoid elemental ailments", "#% increased attack and cast speed", "#% chance to avoid being stunned", "adds # to # fire damage to spells", "adds # to # cold damage to spells", "adds # to # lightning damage to spells", "adds # to # chaos damage", "cannot be poisoned", "adds # to # chaos damage to attacks", "socketed gems deal # to # added fire damage", "socketed gems have #% more attack and cast speed", "socketed gems deal #% more elemental damage", "#% reduced elemental damage taken while stationary", "#% of physical damage from hits taken as cold damage", "gain #% of physical damage as extra fire damage", "#% reduced chaos damage taken over time", "socketed gems have #% critical hit chance", "#% increased attack and cast speed during any flask effect", "#% increased movement speed during any flask effect", "# to # added cold damage per frenzy charge", "adds # to # fire damage if you've blocked recently", "socketed gems deal #% more damage while on low life", "damage penetrates #% elemental resistances during any flask effect", "#% additional physical damage reduction during any flask effect", "you and your minions take #% reduced reflected damage", "#% chance to gain a power charge when you block", "chill nearby enemies when you block", "#% chance to recover #% of maximum mana when you use a skill", "# to maximum fortification", "#% chance to crush on hit", "gain alchemist's genius when you use a flask", "#% chance to gain a power, frenzy, or endurance charge on kill", "socketed non-curse aura gems have #% increased aura effect", "# to level of socketed aura gems", "cast level # fire burst on hit", "triggers level # spectral spirits when equipped", "# to maximum number of spectral spirits", "gain onslaught for # seconds when hit", "you gain onslaught for # seconds when hit", "socketed gems deal #% more damage over time", "your hits inflict decay, dealing # chaos damage per second for # seconds", "#% increased movement speed while on burning, chilled or shocked ground", "#% increased mana regeneration rate while shocked", "recover #% of your maximum mana when you block", "grants level # aspect of the cat skill", "grants level # aspect of the avian skill", "grants level # aspect of the spider skill", "grants level # aspect of the crab skill", "#% to chaos damage over time multiplier", "#% to cold damage over time multiplier", "#% to fire damage over time multiplier", "#% to physical damage over time multiplier", "#% increased global armour, evasion and energy shield", "gain #% of damage as extra physical damage", "#% of fire damage taken recouped as life", "#% of cold damage taken recouped as life", "#% of lightning damage taken recouped as life", "#% of physical damage from hits taken as chaos damage", "# to level of all attack skills", "#% chance to gain onslaught on killing hits with this weapon", "#% increased mana cost efficiency", "#% increased strength", "#% increased dexterity", "#% increased intelligence", "#% increased quantity of gold dropped by slain enemies", "regenerate #% of maximum life per second", "hits have #% reduced critical hit chance against you", "mana flasks gain # charges per second", "life flasks gain # charges per second", "charms gain # charges per second", "#% increased chance to inflict bleeding", "#% increased chance to poison", "#% increased magnitude of abyssal wasting you inflict", "#% to lightning and chaos resistances", "# to strength and dexterity", "#% to fire and chaos resistances", "# to strength and intelligence", "#% to cold and chaos resistances", "# to dexterity and intelligence", "enemies you mark take #% increased damage", "#% increased life cost efficiency", "#% increased spirit reservation efficiency of skills", "#% increased glory generation", "#% increased effect of arcane surge on you", "#% chance to aggravate bleeding on targets you hit with attacks", "#% increased skill speed if you've consumed a frenzy charge recently", "#% of leech is instant", "#% increased immobilisation buildup", "#% chance to gain arcane surge when you deal a critical hit", "#% increased cast speed when on full life", "corrupted blood cannot be inflicted on you", "# metres to dodge roll distance", "#% increased mana cost efficiency if you have dodge rolled recently", "#% increased mana regeneration rate while stationary", "#% chance for flasks you use to not consume charges", "#% increased life regeneration rate during effect of any life flask", "#% reduced slowing potency of debuffs on you if you've used a charm recently", "# to # fire thorns damage per # maximum life", "#% chance for charms you use to not consume charges", "#% to thorns critical hit chance", "gain #% of maximum mana as armour", "#% reduced effect of curses on you", "#% of elemental damage taken recouped as energy shield", "#% of armour also applies to chaos damage", "prevent #% of damage from deflected hits", "#% increased reservation efficiency of companion skills", "#% to maximum block chance", "#% increased parried debuff magnitude", "#% of physical damage taken as lightning damage while blocking", "you take #% of damage from blocked hits while blocking", "shield skills fully break armour when they heavy stun targets", "your heavy stun buildup empties #% faster", "#% to all maximum resistances", "#% increased energy shield recharge rate if you've blocked recently", "# to maximum number of summoned totems which cast spells", "#% increased spell damage while wielding a melee weapon", "#% more spell damage while wielding a melee weapon", "#% of spell mana cost converted to life cost", "offering skills have #% increased buff effect", "invocated spells deal #% increased damage", "invocated spells deal #% more damage", "spell skills have #% increased area of effect", "#% chance when collecting an elemental infusion to gain an", "additional elemental infusion of the same type", "increases and reductions to projectile speed also apply to damage with bows", "projectile attacks have a #% chance to fire two additional projectiles while moving", "projectiles deal #% increased damage with hits against enemies within #m", "projectiles have #% increased critical damage bonus against enemies within #m", "projectiles deal #% increased damage with hits against enemies further than #m", "projectiles have #% increased critical hit chance against enemies further than #m", "#% increased attack damage while on low life", "#% increased skill speed", "remnants you create have #% increased effect", "minions deal #% increased damage if you've hit recently", "remnants can be collected from #% further away", "#% increased spell damage while on full energy shield", "#% increased magnitude of shock if you've consumed a frenzy charge recently", "#% increased magnitude of ignite if you've consumed an endurance charge recently", "#% increased freeze buildup if you've consumed an power charge recently", "#% increased evasion rating from equipped body armour", "#% increased deflection rating", "#% chance for skills to retain #% of glory on use", "#% increased reservation efficiency of herald skills", "# to level of all skills", "#% increased armour from equipped body armour", "equipment and skill gems have #% reduced attribute requirements", "#% increased energy shield from equipped body armour", "invocated spells have #% chance to consume half as much energy", "minions have #% increased cooldown recovery rate", "#% to quality of all skills", "#% increased spell damage per # maximum life", "#% increased cast speed when on low life", "#% increased spell damage with spells that cost life", "#% more spell damage with spells that cost life", "gain #% of damage as extra chaos damage", "#% increased archon buff duration", "#% to block chance", "#% increased spell damage per # maximum mana", "archon recovery period expires #% faster", "#% increased cast speed while on full mana", "# maximum stacks of puppet master", "#% increased damage over time", "break armour on critical hit with spells equal to #% of physical damage dealt", "enemies hindered by you take #% increased physical damage", "#% increased cost efficiency", "enemies hindered by you take #% increased elemental damage", "#% increased cast speed for each different non-instant spell you've cast recently", "enemies hindered by you take #% increased chaos damage", "hits with this weapon penetrate #% lightning resistance", "hits with this weapon penetrate #% fire resistance", "hits with this weapon penetrate #% cold resistance", "#% increased cost efficiency of attacks", "# to maximum number of summoned totems which use melee attacks", "#% reduced attack speed", "#% increased damage while you have a totem", "break armour equal to #% of physical damage dealt", "#% surpassing chance for mace slam skills you use yourself to cause an aftershock", "recover #% of maximum life when you expend at least # combo", "#% chance to build an additional combo on hit", "recover #% of maximum mana when you expend at least # combo", "# to ballista totem limit", "attacks chain an additional time", "#% increased grenade damage", "#% increased skill effect duration for grenade skills", "grenades have #% chance to activate a second time", "#% increased reload speed", "#% chance when you reload a crossbow to be immediate", "#% increased attack speed while your companion is in your presence", "#% increased damage while your companion is in your presence", "#% increased area of effect for attacks", "companions have #% increased attack speed", "warcries empower # additional attacks", "#% increased critical hit chance against marked enemies", "dagger skills have #% chance to double number of projectiles fired", "# metres to melee strike range with daggers", "#% chance to create an additional remnant", "#% increased damage with shades", "traps have #% surpassing chance to rearm", "#% increased critical hit chance with ambushing skills", "#% increased immobilisation buildup with ambushing skills", "skills which throw traps have # cooldown use", "#% increased hazard area of effect", "#% increased hazard immobilisation buildup", "#% increased damage if you have used a skill from ready stance recently", "#% reduced movement speed penalty while readied", "#% increased attack damage while surrounded", "skills used while readied have #% increased area of effect", "sword skills used from ready stance have #% chance to be echoed", "#% increased surrounded area of effect", "channelling skills deal #% increased damage", "#% increased damage while at least # buried blades are in your presence", "#% increased mana cost efficiency of channelling skills", "# to buried blade limit", "you have unholy might", "#% increased magnitude of unholy might buffs you grant", "enemies you kill have a #% chance to explode, dealing a quarter of their maximum life as chaos damage", "enemies you curse have #% to chaos resistance", "#% increased duration of elemental ailments on enemies", "#% increased skill speed while shapeshifted", "#% increased damage while shapeshifted", "#% increased damage with plant skills", "#% increased life regeneration rate while moving", "gain #% of physical damage as extra cold damage", "inflict anaemia on hit, increasing additional life loss from corrupted blood by #%", "#% to fire spell critical hit chance", "sealed skills have # to maximum seals", "minions have #% surpassing chance to fire an additional projectile", "sealed skills have #% increased seal gain frequency", "temporary minion skills have # to limit of minions summoned", "minions break armour equal to #% of physical damage dealt", "minions have #% increased magnitude of damaging ailments", "minions have #% increased skill speed with command skills", "gain #% of damage as extra lightning damage with spells", "gain #% of damage as extra fire damage with spells", "gain #% of damage as extra cold damage with spells", "spells gain #% of damage as extra chaos damage", "invocated skills have #% increased maximum energy", "#% increased magnitude of impales inflicted with spells", "#% increased fire damage if you've collected a fire infusion in the past # seconds", "#% increased lightning damage if you've collected a lightning infusion in the past # seconds", "#% increased cold damage if you've collected a cold infusion in the past # seconds", "#% increased effect of archon buffs on you", "skills have #% chance to not remove elemental infusions but still count as consuming them if you've lost an archon buff in the past # seconds", "#% increased magnitude of elemental ailments you inflict with spells", "#% chance to gain archon of undeath when you create an offering", "#% increased minion damage per different command skill used in the past # seconds", "your minions are gigantic if they have revived recently", "#% of damage from hits is taken from your spectres' life before you", "#% increased reservation efficiency of minion skills", "minions' strikes have melee splash", "#% increased minion duration", "# to maximum runic ward", "#% increased runic ward regeneration rate", "#% increased maximum runic ward", "recover # runic ward when you block", "gain #% of damage as extra fire damage while you are missing runic ward", "#% increased attack speed while missing runic ward", "recover # runic ward when a charm is used", "#% increased runic ward", "damage penetrates #% elemental resistances", "projectile attacks have #% chance to chain", "#% increased explicit resistance modifier magnitudes", "gain #% of elemental damage as extra cold damage", "#% chance to gain nature's archon when your plants overgrow", "# to limit for elemental skills", "tempest bells are destroyed after an additional # hits", "lightning damage from hits also contributes to flammability and ignite magnitudes", "#% surpassing chance to fire an additional projectile", "#% less damage taken while on low life", "#% more attack damage while on low mana", "has # to evasion rating per # player levels", "has # to maximum energy shield per # player levels", "#% more global evasion rating and energy shield", "#% of damage taken recouped as life, mana and energy shield", "attacks gain #% of damage as extra physical damage", "attacks gain #% of damage as extra fire damage", "attacks gain #% of damage as extra cold damage", "attacks gain #% of damage as extra lightning damage", "leech life #% slower", "leech mana #% slower", "gain # life per enemy hit with attacks if you have dealt a critical hit recently", "#% chance to gain onslaught for # seconds on hit", "#% increased strength and dexterity", "#% increased strength and intelligence", "#% increased dexterity and intelligence", "#% increased reservation efficiency of skills", "chance to poison is calculated from your base chance to inflict bleeding instead", "chance to inflict bleeding is calculated from your base chance to poison instead", "attack hits aggravate any bleeding on targets which is older than # seconds", "#% increased attack speed if you haven't been hit recently", "gain #% of physical damage as extra cold damage against dazed enemies", "life leech can overflow maximum life", "#% increased damage against immobilised enemies", "#% chance to gain a power charge on critical hit", "#% increased attack speed when on full life", "enemies killed by your hits are destroyed", "burning enemies you kill have a #% chance to explode, dealing a", "tenth of their maximum life as fire damage", "enemies you kill have a #% chance to explode, dealing a tenth of their maximum life as physical damage", "# to ailment threshold", "enemies take #% increased damage for each elemental ailment type among", "your ailments on them", "#% increased duration of ailments on enemies", "#% increased damage while leeching", "#% increased evasion while leeching", "damage with weapons penetrates #% chaos resistance", "you can apply an additional curse", "gain # life per cursed enemy hit with attacks", "gain # mana per cursed enemy hit with attacks", "melee attacks fire an additional projectile", "melee attacks fire # additional projectiles", "#% increased projectile damage per power charge", "projectiles pierce an additional target", "projectiles pierce # additional targets", "increases and reductions to projectile speed also apply to projectile damage", "projectiles have #% additional chance to chain", "projectiles have #% chance to fork if you've dealt a melee hit in the past eight seconds", "when your marks are consumed, they have #% chance to mark another enemy within # metres", "#% increased damage with hits against marked enemy", "projectiles have #% chance to fork", "#% chance for remnants you pick up to count as picking up an additional remnant", "#% chance to gain a power charge when you stun", "#% increased area of effect for attacks per # intelligence", "#% of damage taken from deflected hits recouped as life", "recover #% of your maximum mana when an enemy dies in your presence", "#% reduced mana cost of attacks", "non-channelling skills cost # mana", "attacks have added physical damage equal to #% of maximum life", "dazes on hit", "attacks have added chaos damage equal to #% of maximum life", "critical hits poison the enemy", "life leech effects are not removed when unreserved life is filled", "attacks have #% chance to inflict bleeding", "#% to chaos resistance per poison on you", "poison you inflict is reflected to you", "#% increased damage for each poison on you up to a maximum of #%", "#% increased movement speed for each poison on you up to a maximum of #%", "#% chance to avoid being chilled", "regenerate #% of maximum life per second while frozen", "#% increased damage with hits per curse on enemy", "gain #% of physical damage as extra fire damage per rage", "attack skills have added lightning damage equal to #% of maximum mana", "minions have #% increased movement speed", "minions deal #% increased damage with command skills", "minions have #% increased immobilisation buildup", "#% increased mana cost efficiency of spells", "#% increased spell damage during any flask effect", "#% increased cast speed during any mana flask effect", "spells have #% increased cooldown recovery rate", "allies in your presence deal # to # added attack chaos damage", "attacks with this weapon penetrate #% chaos resistance", "gain #% of damage as extra cold damage while you are missing runic ward", "gain #% of damage as extra lightning damage while you are missing runic ward", "gain #% of damage as extra chaos damage while you are missing runic ward", "#% increased movement speed while sprinting", "skills have #% chance to not remove charges but still count as consuming them", "#% reduced duration of ailments on you", "#% increased total power counted by warcries", "#% increased effect of fully broken armour", "#% increased rage cost efficiency", "inherent rage loss starts # seconds later", "warcry skills have #% increased area of effect", "recover #% of maximum life when you use a warcry", "#% increased explicit physical modifier magnitudes", "#% increased explicit fire modifier magnitudes", "#% increased explicit lightning modifier magnitudes", "#% increased explicit cold modifier magnitudes", "#% increased explicit elemental damage modifier magnitudes", "#% increased explicit chaos modifier magnitudes", "#% increased explicit mana modifier magnitudes", "#% increased explicit speed modifier magnitudes", "#% increased explicit critical modifier magnitudes", "# to level of all mark skills"], "m": { "Strength1": [8, 9, [["additional_strength", 5, 8]], [[0, 0]]], "Strength2": [7, 9, [["additional_strength", 9, 12]], [[0, 0]]], "Strength3": [6, 9, [["additional_strength", 13, 16]], [[0, 0]]], "Strength4": [5, 9, [["additional_strength", 17, 20]], [[0, 0]]], "Strength5": [4, 9, [["additional_strength", 21, 24]], [[0, 0]]], "Strength6": [3, 9, [["additional_strength", 25, 27]], [[0, 0]]], "Strength7": [2, 9, [["additional_strength", 28, 30]], [[0, 0]]], "Strength8": [1, 9, [["additional_strength", 31, 33]], [[0, 0]]], "Strength9": [0, 9, [["additional_strength", 34, 36]], [[0, 0]]], "Dexterity1": [8, 9, [["additional_dexterity", 5, 8]], [[1, 0]]], "Dexterity2": [7, 9, [["additional_dexterity", 9, 12]], [[1, 0]]], "Dexterity3": [6, 9, [["additional_dexterity", 13, 16]], [[1, 0]]], "Dexterity4": [5, 9, [["additional_dexterity", 17, 20]], [[1, 0]]], "Dexterity5": [4, 9, [["additional_dexterity", 21, 24]], [[1, 0]]], "Dexterity6": [3, 9, [["additional_dexterity", 25, 27]], [[1, 0]]], "Dexterity7": [2, 9, [["additional_dexterity", 28, 30]], [[1, 0]]], "Dexterity8": [1, 9, [["additional_dexterity", 31, 33]], [[1, 0]]], "Dexterity9": [0, 9, [["additional_dexterity", 34, 36]], [[1, 0]]], "Intelligence1": [8, 9, [["additional_intelligence", 5, 8]], [[2, 0]]], "Intelligence2": [7, 9, [["additional_intelligence", 9, 12]], [[2, 0]]], "Intelligence3": [6, 9, [["additional_intelligence", 13, 16]], [[2, 0]]], "Intelligence4": [5, 9, [["additional_intelligence", 17, 20]], [[2, 0]]], "Intelligence5": [4, 9, [["additional_intelligence", 21, 24]], [[2, 0]]], "Intelligence6": [3, 9, [["additional_intelligence", 25, 27]], [[2, 0]]], "Intelligence7": [2, 9, [["additional_intelligence", 28, 30]], [[2, 0]]], "Intelligence8": [1, 9, [["additional_intelligence", 31, 33]], [[2, 0]]], "Intelligence9": [0, 9, [["additional_intelligence", 34, 36]], [[2, 0]]], "AllAttributes1": [8, 9, [["additional_all_attributes", 2, 4]], [[3, 0]]], "AllAttributes2": [7, 9, [["additional_all_attributes", 5, 7]], [[3, 0]]], "AllAttributes3": [6, 9, [["additional_all_attributes", 8, 10]], [[3, 0]]], "AllAttributes4": [5, 9, [["additional_all_attributes", 11, 13]], [[3, 0]]], "AllAttributes5": [4, 9, [["additional_all_attributes", 14, 16]], [[3, 0]]], "AllAttributes6": [3, 9, [["additional_all_attributes", 17, 18]], [[3, 0]]], "AllAttributes7": [2, 9, [["additional_all_attributes", 19, 20]], [[3, 0]]], "AllAttributes8": [1, 9, [["additional_all_attributes", 21, 22]], [[3, 0]]], "AllAttributes9_": [0, 9, [["additional_all_attributes", 23, 24]], [[3, 0]]], "FireResist1": [7, 8, [["base_fire_damage_resistance_%", 6, 10]], [[4, 0]]], "FireResist2": [6, 8, [["base_fire_damage_resistance_%", 11, 15]], [[4, 0]]], "FireResist3": [5, 8, [["base_fire_damage_resistance_%", 16, 20]], [[4, 0]]], "FireResist4": [4, 8, [["base_fire_damage_resistance_%", 21, 25]], [[4, 0]]], "FireResist5": [3, 8, [["base_fire_damage_resistance_%", 26, 30]], [[4, 0]]], "FireResist6": [2, 8, [["base_fire_damage_resistance_%", 31, 35]], [[4, 0]]], "FireResist7": [1, 8, [["base_fire_damage_resistance_%", 36, 40]], [[4, 0]]], "FireResist8": [0, 8, [["base_fire_damage_resistance_%", 41, 45]], [[4, 0]]], "ColdResist1": [7, 8, [["base_cold_damage_resistance_%", 6, 10]], [[5, 0]]], "ColdResist2": [6, 8, [["base_cold_damage_resistance_%", 11, 15]], [[5, 0]]], "ColdResist3": [5, 8, [["base_cold_damage_resistance_%", 16, 20]], [[5, 0]]], "ColdResist4": [4, 8, [["base_cold_damage_resistance_%", 21, 25]], [[5, 0]]], "ColdResist5": [3, 8, [["base_cold_damage_resistance_%", 26, 30]], [[5, 0]]], "ColdResist6": [2, 8, [["base_cold_damage_resistance_%", 31, 35]], [[5, 0]]], "ColdResist7": [1, 8, [["base_cold_damage_resistance_%", 36, 40]], [[5, 0]]], "ColdResist8": [0, 8, [["base_cold_damage_resistance_%", 41, 45]], [[5, 0]]], "LightningResist1": [7, 8, [["base_lightning_damage_resistance_%", 6, 10]], [[6, 0]]], "LightningResist2": [6, 8, [["base_lightning_damage_resistance_%", 11, 15]], [[6, 0]]], "LightningResist3": [5, 8, [["base_lightning_damage_resistance_%", 16, 20]], [[6, 0]]], "LightningResist4": [4, 8, [["base_lightning_damage_resistance_%", 21, 25]], [[6, 0]]], "LightningResist5": [3, 8, [["base_lightning_damage_resistance_%", 26, 30]], [[6, 0]]], "LightningResist6": [2, 8, [["base_lightning_damage_resistance_%", 31, 35]], [[6, 0]]], "LightningResist7": [1, 8, [["base_lightning_damage_resistance_%", 36, 40]], [[6, 0]]], "LightningResist8": [0, 8, [["base_lightning_damage_resistance_%", 41, 45]], [[6, 0]]], "AllResistances1": [5, 6, [["base_resist_all_elements_%", 3, 5]], [[7, 0]]], "AllResistances2": [4, 6, [["base_resist_all_elements_%", 6, 8]], [[7, 0]]], "AllResistances3": [3, 6, [["base_resist_all_elements_%", 9, 11]], [[7, 0]]], "AllResistances4": [2, 6, [["base_resist_all_elements_%", 12, 14]], [[7, 0]]], "AllResistances5": [1, 6, [["base_resist_all_elements_%", 15, 16]], [[7, 0]]], "AllResistances6": [0, 6, [["base_resist_all_elements_%", 17, 18]], [[7, 0]]], "NearbyAlliesAllResistances1": [5, 6, [["allies_in_presence_resist_all_elements_%", 3, 5]], [[8, 0]]], "NearbyAlliesAllResistances2": [4, 6, [["allies_in_presence_resist_all_elements_%", 6, 8]], [[8, 0]]], "NearbyAlliesAllResistances3": [3, 6, [["allies_in_presence_resist_all_elements_%", 9, 11]], [[8, 0]]], "NearbyAlliesAllResistances4": [2, 6, [["allies_in_presence_resist_all_elements_%", 12, 14]], [[8, 0]]], "NearbyAlliesAllResistances5": [1, 6, [["allies_in_presence_resist_all_elements_%", 15, 16]], [[8, 0]]], "NearbyAlliesAllResistances6": [0, 6, [["allies_in_presence_resist_all_elements_%", 17, 18]], [[8, 0]]], "ChaosResist1": [5, 6, [["base_chaos_damage_resistance_%", 4, 7]], [[9, 0]]], "ChaosResist2": [4, 6, [["base_chaos_damage_resistance_%", 8, 11]], [[9, 0]]], "ChaosResist3": [3, 6, [["base_chaos_damage_resistance_%", 12, 15]], [[9, 0]]], "ChaosResist4": [2, 6, [["base_chaos_damage_resistance_%", 16, 19]], [[9, 0]]], "ChaosResist5": [1, 6, [["base_chaos_damage_resistance_%", 20, 23]], [[9, 0]]], "ChaosResist6": [0, 6, [["base_chaos_damage_resistance_%", 24, 27]], [[9, 0]]], "IncreasedLife1": [12, 13, [["base_maximum_life", 10, 19]], [[10, 0]]], "IncreasedLife2": [11, 13, [["base_maximum_life", 20, 29]], [[10, 0]]], "IncreasedLife3": [10, 13, [["base_maximum_life", 30, 39]], [[10, 0]]], "IncreasedLife4": [9, 13, [["base_maximum_life", 40, 59]], [[10, 0]]], "IncreasedLife5": [8, 13, [["base_maximum_life", 60, 79]], [[10, 0]]], "IncreasedLife6": [7, 13, [["base_maximum_life", 80, 99]], [[10, 0]]], "IncreasedLife7": [6, 13, [["base_maximum_life", 100, 119]], [[10, 0]]], "IncreasedLife8": [5, 13, [["base_maximum_life", 120, 139]], [[10, 0]]], "IncreasedLife9": [4, 13, [["base_maximum_life", 140, 159]], [[10, 0]]], "IncreasedLife10": [3, 13, [["base_maximum_life", 160, 179]], [[10, 0]]], "IncreasedLife11": [2, 13, [["base_maximum_life", 180, 199]], [[10, 0]]], "IncreasedLife12": [1, 13, [["base_maximum_life", 200, 224]], [[10, 0]]], "IncreasedLife13": [0, 13, [["base_maximum_life", 225, 250]], [[10, 0]]], "MaximumLifeIncrease1": [2, 3, [["maximum_life_+%", 3, 4]], [[11, 0]]], "MaximumLifeIncrease2": [1, 3, [["maximum_life_+%", 5, 6]], [[11, 0]]], "MaximumLifeIncrease3": [0, 3, [["maximum_life_+%", 7, 8]], [[11, 0]]], "IncreasedMana1": [12, 13, [["base_maximum_mana", 10, 14]], [[12, 0]]], "IncreasedMana2": [11, 13, [["base_maximum_mana", 15, 24]], [[12, 0]]], "IncreasedMana3": [10, 13, [["base_maximum_mana", 25, 34]], [[12, 0]]], "IncreasedMana4": [9, 13, [["base_maximum_mana", 35, 54]], [[12, 0]]], "IncreasedMana5": [8, 13, [["base_maximum_mana", 55, 64]], [[12, 0]]], "IncreasedMana6": [7, 13, [["base_maximum_mana", 65, 79]], [[12, 0]]], "IncreasedMana7": [6, 13, [["base_maximum_mana", 80, 89]], [[12, 0]]], "IncreasedMana8": [5, 13, [["base_maximum_mana", 90, 104]], [[12, 0]]], "IncreasedMana9": [4, 13, [["base_maximum_mana", 105, 124]], [[12, 0]]], "IncreasedMana10": [3, 13, [["base_maximum_mana", 125, 149]], [[12, 0]]], "IncreasedMana11": [2, 13, [["base_maximum_mana", 150, 164]], [[12, 0]]], "IncreasedMana12": [1, 13, [["base_maximum_mana", 165, 179]], [[12, 0]]], "IncreasedMana13": [0, 13, [["base_maximum_mana", 180, 189]], [[12, 0]]], "IncreasedManaTwoHandWeapon1": [11, 12, [["base_maximum_mana", 20, 28]], [[12, 0]]], "IncreasedManaTwoHandWeapon2_": [10, 12, [["base_maximum_mana", 29, 48]], [[12, 0]]], "IncreasedManaTwoHandWeapon3_": [9, 12, [["base_maximum_mana", 49, 68]], [[12, 0]]], "IncreasedManaTwoHandWeapon4": [8, 12, [["base_maximum_mana", 69, 108]], [[12, 0]]], "IncreasedManaTwoHandWeapon5": [7, 12, [["base_maximum_mana", 109, 128]], [[12, 0]]], "IncreasedManaTwoHandWeapon6": [6, 12, [["base_maximum_mana", 129, 158]], [[12, 0]]], "IncreasedManaTwoHandWeapon7": [5, 12, [["base_maximum_mana", 159, 178]], [[12, 0]]], "IncreasedManaTwoHandWeapon8_": [4, 12, [["base_maximum_mana", 179, 208]], [[12, 0]]], "IncreasedManaTwoHandWeapon9": [3, 12, [["base_maximum_mana", 209, 248]], [[12, 0]]], "IncreasedManaTwoHandWeapon10": [2, 12, [["base_maximum_mana", 249, 298]], [[12, 0]]], "IncreasedManaTwoHandWeapon11": [1, 12, [["base_maximum_mana", 299, 328]], [[12, 0]]], "IncreasedManaTwoHandWeapon12": [0, 12, [["base_maximum_mana", 231, 251]], [[12, 0]]], "MaximumManaIncrease1": [2, 3, [["maximum_mana_+%", 3, 4]], [[13, 0]]], "MaximumManaIncrease2": [1, 3, [["maximum_mana_+%", 5, 6]], [[13, 0]]], "MaximumManaIncrease3": [0, 3, [["maximum_mana_+%", 7, 8]], [[13, 0]]], "IncreasedPhysicalDamageReductionRating1": [9, 10, [["base_physical_damage_reduction_rating", 12, 22]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating2": [8, 10, [["base_physical_damage_reduction_rating", 23, 51]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating3": [7, 10, [["base_physical_damage_reduction_rating", 52, 68]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating4": [6, 10, [["base_physical_damage_reduction_rating", 69, 107]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating5": [5, 10, [["base_physical_damage_reduction_rating", 108, 140]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating6": [4, 10, [["base_physical_damage_reduction_rating", 141, 186]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating7": [3, 10, [["base_physical_damage_reduction_rating", 187, 225]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating8_": [2, 10, [["base_physical_damage_reduction_rating", 226, 267]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating9": [1, 10, [["base_physical_damage_reduction_rating", 268, 311]], [[14, 0]]], "IncreasedPhysicalDamageReductionRating10": [0, 10, [["base_physical_damage_reduction_rating", 312, 351]], [[14, 0]]], "IncreasedEvasionRating1": [8, 9, [["base_evasion_rating", 8, 17]], [[15, 0]]], "IncreasedEvasionRating2": [7, 9, [["base_evasion_rating", 18, 38]], [[15, 0]]], "IncreasedEvasionRating3": [6, 9, [["base_evasion_rating", 39, 51]], [[15, 0]]], "IncreasedEvasionRating4": [5, 9, [["base_evasion_rating", 52, 79]], [[15, 0]]], "IncreasedEvasionRating5": [4, 9, [["base_evasion_rating", 80, 107]], [[15, 0]]], "IncreasedEvasionRating6": [3, 9, [["base_evasion_rating", 108, 141]], [[15, 0]]], "IncreasedEvasionRating7": [2, 9, [["base_evasion_rating", 142, 174]], [[15, 0]]], "IncreasedEvasionRating8": [1, 9, [["base_evasion_rating", 175, 202]], [[15, 0]]], "IncreasedEvasionRating9": [0, 9, [["base_evasion_rating", 203, 233]], [[15, 0]]], "IncreasedEnergyShield1": [9, 10, [["base_maximum_energy_shield", 8, 14]], [[16, 0]]], "IncreasedEnergyShield2": [8, 10, [["base_maximum_energy_shield", 15, 20]], [[16, 0]]], "IncreasedEnergyShield3": [7, 10, [["base_maximum_energy_shield", 21, 24]], [[16, 0]]], "IncreasedEnergyShield4": [6, 10, [["base_maximum_energy_shield", 25, 33]], [[16, 0]]], "IncreasedEnergyShield5": [5, 10, [["base_maximum_energy_shield", 34, 41]], [[16, 0]]], "IncreasedEnergyShield6": [4, 10, [["base_maximum_energy_shield", 42, 51]], [[16, 0]]], "IncreasedEnergyShield7": [3, 10, [["base_maximum_energy_shield", 52, 61]], [[16, 0]]], "IncreasedEnergyShield8": [2, 10, [["base_maximum_energy_shield", 62, 70]], [[16, 0]]], "IncreasedEnergyShield9": [1, 10, [["base_maximum_energy_shield", 71, 79]], [[16, 0]]], "IncreasedEnergyShield10": [0, 10, [["base_maximum_energy_shield", 80, 89]], [[16, 0]]], "IncreasedPhysicalDamageReductionRatingPercent1": [6, 7, [["physical_damage_reduction_rating_+%", 10, 14]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent2": [5, 7, [["physical_damage_reduction_rating_+%", 15, 20]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent3": [4, 7, [["physical_damage_reduction_rating_+%", 21, 26]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent4": [3, 7, [["physical_damage_reduction_rating_+%", 27, 32]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent5": [2, 7, [["physical_damage_reduction_rating_+%", 33, 38]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent6": [1, 7, [["physical_damage_reduction_rating_+%", 39, 44]], [[17, 0]]], "IncreasedPhysicalDamageReductionRatingPercent7": [0, 7, [["physical_damage_reduction_rating_+%", 45, 50]], [[17, 0]]], "IncreasedEvasionRatingPercent1": [6, 7, [["evasion_rating_+%", 10, 14]], [[18, 0]]], "IncreasedEvasionRatingPercent2": [5, 7, [["evasion_rating_+%", 15, 20]], [[18, 0]]], "IncreasedEvasionRatingPercent3": [4, 7, [["evasion_rating_+%", 21, 26]], [[18, 0]]], "IncreasedEvasionRatingPercent4": [3, 7, [["evasion_rating_+%", 27, 32]], [[18, 0]]], "IncreasedEvasionRatingPercent5": [2, 7, [["evasion_rating_+%", 33, 38]], [[18, 0]]], "IncreasedEvasionRatingPercent6": [1, 7, [["evasion_rating_+%", 39, 44]], [[18, 0]]], "IncreasedEvasionRatingPercent7": [0, 7, [["evasion_rating_+%", 45, 50]], [[18, 0]]], "IncreasedEnergyShieldPercent1": [6, 7, [["maximum_energy_shield_+%", 10, 14]], [[19, 0]]], "IncreasedEnergyShieldPercent2": [5, 7, [["maximum_energy_shield_+%", 15, 20]], [[19, 0]]], "IncreasedEnergyShieldPercent3": [4, 7, [["maximum_energy_shield_+%", 21, 26]], [[19, 0]]], "IncreasedEnergyShieldPercent4": [3, 7, [["maximum_energy_shield_+%", 27, 32]], [[19, 0]]], "IncreasedEnergyShieldPercent5": [2, 7, [["maximum_energy_shield_+%", 33, 38]], [[19, 0]]], "IncreasedEnergyShieldPercent6": [1, 7, [["maximum_energy_shield_+%", 39, 44]], [[19, 0]]], "IncreasedEnergyShieldPercent7": [0, 7, [["maximum_energy_shield_+%", 45, 50]], [[19, 0]]], "LocalIncreasedPhysicalDamageReductionRating1": [10, 11, [["local_base_physical_damage_reduction_rating", 16, 27]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating2": [9, 11, [["local_base_physical_damage_reduction_rating", 28, 56]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating3": [8, 11, [["local_base_physical_damage_reduction_rating", 57, 77]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating4": [7, 11, [["local_base_physical_damage_reduction_rating", 78, 98]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating5": [6, 11, [["local_base_physical_damage_reduction_rating", 99, 127]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating6": [5, 11, [["local_base_physical_damage_reduction_rating", 128, 159]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating7__": [4, 11, [["local_base_physical_damage_reduction_rating", 160, 190]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating8": [3, 11, [["local_base_physical_damage_reduction_rating", 191, 221]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating9_": [2, 11, [["local_base_physical_damage_reduction_rating", 222, 248]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating10": [1, 11, [["local_base_physical_damage_reduction_rating", 249, 277]], [[14, 0]]], "LocalIncreasedPhysicalDamageReductionRating11": [0, 11, [["local_base_physical_damage_reduction_rating", 278, 310]], [[14, 0]]], "LocalIncreasedEvasionRating1": [10, 11, [["local_base_evasion_rating", 11, 18]], [[15, 0]]], "LocalIncreasedEvasionRating2": [9, 11, [["local_base_evasion_rating", 19, 46]], [[15, 0]]], "LocalIncreasedEvasionRating3": [8, 11, [["local_base_evasion_rating", 47, 66]], [[15, 0]]], "LocalIncreasedEvasionRating4": [7, 11, [["local_base_evasion_rating", 67, 87]], [[15, 0]]], "LocalIncreasedEvasionRating5": [6, 11, [["local_base_evasion_rating", 88, 116]], [[15, 0]]], "LocalIncreasedEvasionRating6": [5, 11, [["local_base_evasion_rating", 117, 146]], [[15, 0]]], "LocalIncreasedEvasionRating7_": [4, 11, [["local_base_evasion_rating", 147, 176]], [[15, 0]]], "LocalIncreasedEvasionRating8": [3, 11, [["local_base_evasion_rating", 177, 207]], [[15, 0]]], "LocalIncreasedEvasionRating9___": [2, 11, [["local_base_evasion_rating", 208, 234]], [[15, 0]]], "LocalIncreasedEvasionRating10": [1, 11, [["local_base_evasion_rating", 235, 261]], [[15, 0]]], "LocalIncreasedEvasionRating11": [0, 11, [["local_base_evasion_rating", 262, 300]], [[15, 0]]], "LocalIncreasedEnergyShield1": [10, 11, [["local_energy_shield", 10, 17]], [[16, 0]]], "LocalIncreasedEnergyShield2": [9, 11, [["local_energy_shield", 18, 24]], [[16, 0]]], "LocalIncreasedEnergyShield3": [8, 11, [["local_energy_shield", 25, 30]], [[16, 0]]], "LocalIncreasedEnergyShield4": [7, 11, [["local_energy_shield", 31, 35]], [[16, 0]]], "LocalIncreasedEnergyShield5": [6, 11, [["local_energy_shield", 36, 41]], [[16, 0]]], "LocalIncreasedEnergyShield6": [5, 11, [["local_energy_shield", 42, 47]], [[16, 0]]], "LocalIncreasedEnergyShield7": [4, 11, [["local_energy_shield", 48, 60]], [[16, 0]]], "LocalIncreasedEnergyShield8": [3, 11, [["local_energy_shield", 61, 73]], [[16, 0]]], "LocalIncreasedEnergyShield9": [2, 11, [["local_energy_shield", 74, 80]], [[16, 0]]], "LocalIncreasedEnergyShield10": [1, 11, [["local_energy_shield", 81, 90]], [[16, 0]]], "LocalIncreasedEnergyShield11": [0, 11, [["local_energy_shield", 91, 96]], [[16, 0]]], "LocalBaseArmourAndEvasionRating1": [7, 8, [["local_base_physical_damage_reduction_rating", 9, 16], ["local_base_evasion_rating", 6, 10]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating2": [6, 8, [["local_base_physical_damage_reduction_rating", 17, 46], ["local_base_evasion_rating", 11, 41]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating3": [5, 8, [["local_base_physical_damage_reduction_rating", 47, 71], ["local_base_evasion_rating", 42, 64]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating4": [4, 8, [["local_base_physical_damage_reduction_rating", 72, 85], ["local_base_evasion_rating", 65, 78]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating5": [3, 8, [["local_base_physical_damage_reduction_rating", 86, 102], ["local_base_evasion_rating", 79, 94]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating6_": [2, 8, [["local_base_physical_damage_reduction_rating", 103, 127], ["local_base_evasion_rating", 95, 119]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating7": [1, 8, [["local_base_physical_damage_reduction_rating", 128, 149], ["local_base_evasion_rating", 120, 141]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEvasionRating8": [0, 8, [["local_base_physical_damage_reduction_rating", 150, 170], ["local_base_evasion_rating", 142, 161]], [[14, 0], [15, 1]]], "LocalBaseArmourAndEnergyShield1": [7, 8, [["local_base_physical_damage_reduction_rating", 9, 16], ["local_energy_shield", 5, 8]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield2_": [6, 8, [["local_base_physical_damage_reduction_rating", 17, 46], ["local_energy_shield", 9, 15]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield3": [5, 8, [["local_base_physical_damage_reduction_rating", 47, 71], ["local_energy_shield", 16, 21]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield4": [4, 8, [["local_base_physical_damage_reduction_rating", 72, 85], ["local_energy_shield", 22, 25]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield5": [3, 8, [["local_base_physical_damage_reduction_rating", 86, 102], ["local_energy_shield", 26, 29]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield6": [2, 8, [["local_base_physical_damage_reduction_rating", 103, 127], ["local_energy_shield", 30, 36]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield7": [1, 8, [["local_base_physical_damage_reduction_rating", 128, 149], ["local_energy_shield", 37, 42]], [[14, 0], [16, 1]]], "LocalBaseArmourAndEnergyShield8": [0, 8, [["local_base_physical_damage_reduction_rating", 150, 170], ["local_energy_shield", 43, 48]], [[14, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield1": [7, 8, [["local_base_evasion_rating", 6, 10], ["local_energy_shield", 5, 8]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield2": [6, 8, [["local_base_evasion_rating", 11, 41], ["local_energy_shield", 9, 15]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield3": [5, 8, [["local_base_evasion_rating", 42, 64], ["local_energy_shield", 16, 21]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield4": [4, 8, [["local_base_evasion_rating", 65, 78], ["local_energy_shield", 22, 25]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield5_": [3, 8, [["local_base_evasion_rating", 79, 94], ["local_energy_shield", 26, 29]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield6": [2, 8, [["local_base_evasion_rating", 95, 119], ["local_energy_shield", 30, 36]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield7___": [1, 8, [["local_base_evasion_rating", 120, 141], ["local_energy_shield", 37, 42]], [[15, 0], [16, 1]]], "LocalBaseEvasionRatingAndEnergyShield8___": [0, 8, [["local_base_evasion_rating", 142, 161], ["local_energy_shield", 43, 48]], [[15, 0], [16, 1]]], "LocalIncreasedPhysicalDamageReductionRatingPercent1": [7, 8, [["local_physical_damage_reduction_rating_+%", 15, 26]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent2": [6, 8, [["local_physical_damage_reduction_rating_+%", 27, 42]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent3": [5, 8, [["local_physical_damage_reduction_rating_+%", 43, 55]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent4": [4, 8, [["local_physical_damage_reduction_rating_+%", 56, 67]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent5": [3, 8, [["local_physical_damage_reduction_rating_+%", 68, 79]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent6": [2, 8, [["local_physical_damage_reduction_rating_+%", 80, 91]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent7": [1, 8, [["local_physical_damage_reduction_rating_+%", 92, 100]], [[17, 0]]], "LocalIncreasedPhysicalDamageReductionRatingPercent8_": [0, 8, [["local_physical_damage_reduction_rating_+%", 101, 110]], [[17, 0]]], "LocalIncreasedEvasionRatingPercent1": [7, 8, [["local_evasion_rating_+%", 15, 26]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent2": [6, 8, [["local_evasion_rating_+%", 27, 42]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent3": [5, 8, [["local_evasion_rating_+%", 43, 55]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent4": [4, 8, [["local_evasion_rating_+%", 56, 67]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent5": [3, 8, [["local_evasion_rating_+%", 68, 79]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent6": [2, 8, [["local_evasion_rating_+%", 80, 91]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent7": [1, 8, [["local_evasion_rating_+%", 92, 100]], [[18, 0]]], "LocalIncreasedEvasionRatingPercent8": [0, 8, [["local_evasion_rating_+%", 101, 110]], [[18, 0]]], "LocalIncreasedEnergyShieldPercent1": [7, 8, [["local_energy_shield_+%", 15, 26]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent2": [6, 8, [["local_energy_shield_+%", 27, 42]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent3": [5, 8, [["local_energy_shield_+%", 43, 55]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent4": [4, 8, [["local_energy_shield_+%", 56, 67]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent5": [3, 8, [["local_energy_shield_+%", 68, 79]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent6": [2, 8, [["local_energy_shield_+%", 80, 91]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent7_": [1, 8, [["local_energy_shield_+%", 92, 100]], [[20, 0]]], "LocalIncreasedEnergyShieldPercent8": [0, 8, [["local_energy_shield_+%", 101, 110]], [[20, 0]]], "LocalIncreasedArmourAndEvasion1": [7, 8, [["local_armour_and_evasion_+%", 15, 26]], [[21, 0]]], "LocalIncreasedArmourAndEvasion2": [6, 8, [["local_armour_and_evasion_+%", 27, 42]], [[21, 0]]], "LocalIncreasedArmourAndEvasion3": [5, 8, [["local_armour_and_evasion_+%", 43, 55]], [[21, 0]]], "LocalIncreasedArmourAndEvasion4": [4, 8, [["local_armour_and_evasion_+%", 56, 67]], [[21, 0]]], "LocalIncreasedArmourAndEvasion5": [3, 8, [["local_armour_and_evasion_+%", 68, 79]], [[21, 0]]], "LocalIncreasedArmourAndEvasion6": [2, 8, [["local_armour_and_evasion_+%", 80, 91]], [[21, 0]]], "LocalIncreasedArmourAndEvasion7": [1, 8, [["local_armour_and_evasion_+%", 92, 100]], [[21, 0]]], "LocalIncreasedArmourAndEvasion8": [0, 8, [["local_armour_and_evasion_+%", 101, 110]], [[21, 0]]], "LocalIncreasedArmourAndEnergyShield1": [7, 8, [["local_armour_and_energy_shield_+%", 15, 26]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield2": [6, 8, [["local_armour_and_energy_shield_+%", 27, 42]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield3": [5, 8, [["local_armour_and_energy_shield_+%", 43, 55]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield4": [4, 8, [["local_armour_and_energy_shield_+%", 56, 67]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield5": [3, 8, [["local_armour_and_energy_shield_+%", 68, 79]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield6": [2, 8, [["local_armour_and_energy_shield_+%", 80, 91]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield7": [1, 8, [["local_armour_and_energy_shield_+%", 92, 100]], [[22, 0]]], "LocalIncreasedArmourAndEnergyShield8": [0, 8, [["local_armour_and_energy_shield_+%", 101, 110]], [[22, 0]]], "LocalIncreasedEvasionAndEnergyShield1": [7, 8, [["local_evasion_and_energy_shield_+%", 15, 26]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield2": [6, 8, [["local_evasion_and_energy_shield_+%", 27, 42]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield3": [5, 8, [["local_evasion_and_energy_shield_+%", 43, 55]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield4": [4, 8, [["local_evasion_and_energy_shield_+%", 56, 67]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield5_": [3, 8, [["local_evasion_and_energy_shield_+%", 68, 79]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield6": [2, 8, [["local_evasion_and_energy_shield_+%", 80, 91]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield7": [1, 8, [["local_evasion_and_energy_shield_+%", 92, 100]], [[23, 0]]], "LocalIncreasedEvasionAndEnergyShield8": [0, 8, [["local_evasion_and_energy_shield_+%", 101, 110]], [[23, 0]]], "LocalArmourAndStunThreshold1": [5, 6, [["local_physical_damage_reduction_rating_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[17, 0], [24, 1]]], "LocalArmourAndStunThreshold2": [4, 6, [["local_physical_damage_reduction_rating_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[17, 0], [24, 1]]], "LocalArmourAndStunThreshold3": [3, 6, [["local_physical_damage_reduction_rating_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[17, 0], [24, 1]]], "LocalArmourAndStunThreshold4": [2, 6, [["local_physical_damage_reduction_rating_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[17, 0], [24, 1]]], "LocalArmourAndStunThreshold5": [1, 6, [["local_physical_damage_reduction_rating_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[17, 0], [24, 1]]], "LocalArmourAndStunThreshold6": [0, 6, [["local_physical_damage_reduction_rating_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[17, 0], [24, 1]]], "LocalEvasionAndStunThreshold1": [5, 6, [["local_evasion_rating_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[18, 0], [24, 1]]], "LocalEvasionAndStunThreshold2": [4, 6, [["local_evasion_rating_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[18, 0], [24, 1]]], "LocalEvasionAndStunThreshold3": [3, 6, [["local_evasion_rating_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[18, 0], [24, 1]]], "LocalEvasionAndStunThreshold4": [2, 6, [["local_evasion_rating_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[18, 0], [24, 1]]], "LocalEvasionAndStunThreshold5": [1, 6, [["local_evasion_rating_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[18, 0], [24, 1]]], "LocalEvasionAndStunThreshold6": [0, 6, [["local_evasion_rating_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[18, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold1": [5, 6, [["local_energy_shield_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[20, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold2": [4, 6, [["local_energy_shield_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[20, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold3": [3, 6, [["local_energy_shield_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[20, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold4": [2, 6, [["local_energy_shield_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[20, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold5": [1, 6, [["local_energy_shield_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[20, 0], [24, 1]]], "LocalEnergyShieldAndStunThreshold6": [0, 6, [["local_energy_shield_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[20, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold1": [5, 6, [["local_armour_and_evasion_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[21, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold2": [4, 6, [["local_armour_and_evasion_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[21, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold3": [3, 6, [["local_armour_and_evasion_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[21, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold4": [2, 6, [["local_armour_and_evasion_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[21, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold5": [1, 6, [["local_armour_and_evasion_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[21, 0], [24, 1]]], "LocalArmourAndEvasionAndStunThreshold6": [0, 6, [["local_armour_and_evasion_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[21, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold1": [5, 6, [["local_armour_and_energy_shield_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[22, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold2": [4, 6, [["local_armour_and_energy_shield_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[22, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold3": [3, 6, [["local_armour_and_energy_shield_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[22, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold4": [2, 6, [["local_armour_and_energy_shield_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[22, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold5": [1, 6, [["local_armour_and_energy_shield_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[22, 0], [24, 1]]], "LocalArmourAndEnergyShieldAndStunThreshold6": [0, 6, [["local_armour_and_energy_shield_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[22, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold1": [5, 6, [["local_evasion_and_energy_shield_+%", 6, 13], ["stun_threshold_+", 8, 13]], [[23, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold2": [4, 6, [["local_evasion_and_energy_shield_+%", 14, 20], ["stun_threshold_+", 14, 24]], [[23, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold3": [3, 6, [["local_evasion_and_energy_shield_+%", 21, 26], ["stun_threshold_+", 25, 40]], [[23, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold4": [2, 6, [["local_evasion_and_energy_shield_+%", 27, 32], ["stun_threshold_+", 41, 63]], [[23, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold5": [1, 6, [["local_evasion_and_energy_shield_+%", 33, 38], ["stun_threshold_+", 64, 94]], [[23, 0], [24, 1]]], "LocalEvasionAndEnergyShieldAndStunThreshold6": [0, 6, [["local_evasion_and_energy_shield_+%", 39, 42], ["stun_threshold_+", 95, 136]], [[23, 0], [24, 1]]], "LocalIncreasedArmourAndLife1": [5, 6, [["local_physical_damage_reduction_rating_+%", 6, 13], ["base_maximum_life", 7, 10]], [[17, 0], [10, 1]]], "LocalIncreasedArmourAndLife2": [4, 6, [["local_physical_damage_reduction_rating_+%", 14, 20], ["base_maximum_life", 11, 19]], [[17, 0], [10, 1]]], "LocalIncreasedArmourAndLife3": [3, 6, [["local_physical_damage_reduction_rating_+%", 21, 26], ["base_maximum_life", 20, 25]], [[17, 0], [10, 1]]], "LocalIncreasedArmourAndLife4": [2, 6, [["local_physical_damage_reduction_rating_+%", 27, 32], ["base_maximum_life", 26, 32]], [[17, 0], [10, 1]]], "LocalIncreasedArmourAndLife5": [1, 6, [["local_physical_damage_reduction_rating_+%", 33, 38], ["base_maximum_life", 33, 41]], [[17, 0], [10, 1]]], "LocalIncreasedArmourAndLife6": [0, 6, [["local_physical_damage_reduction_rating_+%", 39, 42], ["base_maximum_life", 42, 49]], [[17, 0], [10, 1]]], "LocalIncreasedEvasionAndLife1": [5, 6, [["local_evasion_rating_+%", 6, 13], ["base_maximum_life", 7, 10]], [[18, 0], [10, 1]]], "LocalIncreasedEvasionAndLife2": [4, 6, [["local_evasion_rating_+%", 14, 20], ["base_maximum_life", 11, 19]], [[18, 0], [10, 1]]], "LocalIncreasedEvasionAndLife3": [3, 6, [["local_evasion_rating_+%", 21, 26], ["base_maximum_life", 20, 25]], [[18, 0], [10, 1]]], "LocalIncreasedEvasionAndLife4": [2, 6, [["local_evasion_rating_+%", 27, 32], ["base_maximum_life", 26, 32]], [[18, 0], [10, 1]]], "LocalIncreasedEvasionAndLife5": [1, 6, [["local_evasion_rating_+%", 33, 38], ["base_maximum_life", 33, 41]], [[18, 0], [10, 1]]], "LocalIncreasedEvasionAndLife6": [0, 6, [["local_evasion_rating_+%", 39, 42], ["base_maximum_life", 42, 49]], [[18, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife1": [5, 6, [["local_energy_shield_+%", 6, 13], ["base_maximum_life", 7, 10]], [[20, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife2": [4, 6, [["local_energy_shield_+%", 14, 20], ["base_maximum_life", 11, 19]], [[20, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife3": [3, 6, [["local_energy_shield_+%", 21, 26], ["base_maximum_life", 20, 25]], [[20, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife4": [2, 6, [["local_energy_shield_+%", 27, 32], ["base_maximum_life", 26, 32]], [[20, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife5": [1, 6, [["local_energy_shield_+%", 33, 38], ["base_maximum_life", 33, 41]], [[20, 0], [10, 1]]], "LocalIncreasedEnergyShieldAndLife6": [0, 6, [["local_energy_shield_+%", 39, 42], ["base_maximum_life", 42, 49]], [[20, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife1": [5, 6, [["local_armour_and_evasion_+%", 6, 13], ["base_maximum_life", 7, 10]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife2": [4, 6, [["local_armour_and_evasion_+%", 14, 20], ["base_maximum_life", 11, 19]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife3": [3, 6, [["local_armour_and_evasion_+%", 21, 26], ["base_maximum_life", 20, 25]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife4": [2, 6, [["local_armour_and_evasion_+%", 27, 32], ["base_maximum_life", 26, 32]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife5": [1, 6, [["local_armour_and_evasion_+%", 33, 38], ["base_maximum_life", 33, 41]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEvasionAndLife6": [0, 6, [["local_armour_and_evasion_+%", 39, 42], ["base_maximum_life", 42, 49]], [[21, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife1": [5, 6, [["local_armour_and_energy_shield_+%", 6, 13], ["base_maximum_life", 7, 10]], [[22, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife2": [4, 6, [["local_armour_and_energy_shield_+%", 14, 20], ["base_maximum_life", 11, 19]], [[22, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife3": [3, 6, [["local_armour_and_energy_shield_+%", 21, 26], ["base_maximum_life", 20, 25]], [[22, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife4": [2, 6, [["local_armour_and_energy_shield_+%", 27, 32], ["base_maximum_life", 26, 32]], [[22, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife5": [1, 6, [["local_armour_and_energy_shield_+%", 33, 38], ["base_maximum_life", 33, 41]], [[22, 0], [10, 1]]], "LocalIncreasedArmourAndEnergyShieldAndLife6": [0, 6, [["local_armour_and_energy_shield_+%", 39, 42], ["base_maximum_life", 42, 49]], [[22, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife1": [5, 6, [["local_evasion_and_energy_shield_+%", 6, 13], ["base_maximum_life", 7, 10]], [[23, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife2": [4, 6, [["local_evasion_and_energy_shield_+%", 14, 20], ["base_maximum_life", 11, 19]], [[23, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife3": [3, 6, [["local_evasion_and_energy_shield_+%", 21, 26], ["base_maximum_life", 20, 25]], [[23, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife4": [2, 6, [["local_evasion_and_energy_shield_+%", 27, 32], ["base_maximum_life", 26, 32]], [[23, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife5": [1, 6, [["local_evasion_and_energy_shield_+%", 33, 38], ["base_maximum_life", 33, 41]], [[23, 0], [10, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndLife6": [0, 6, [["local_evasion_and_energy_shield_+%", 39, 42], ["base_maximum_life", 42, 49]], [[23, 0], [10, 1]]], "LocalIncreasedArmourAndMana1": [5, 6, [["local_physical_damage_reduction_rating_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[17, 0], [12, 1]]], "LocalIncreasedArmourAndMana2": [4, 6, [["local_physical_damage_reduction_rating_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[17, 0], [12, 1]]], "LocalIncreasedArmourAndMana3": [3, 6, [["local_physical_damage_reduction_rating_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[17, 0], [12, 1]]], "LocalIncreasedArmourAndMana4": [2, 6, [["local_physical_damage_reduction_rating_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[17, 0], [12, 1]]], "LocalIncreasedArmourAndMana5": [1, 6, [["local_physical_damage_reduction_rating_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[17, 0], [12, 1]]], "LocalIncreasedArmourAndMana6": [0, 6, [["local_physical_damage_reduction_rating_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[17, 0], [12, 1]]], "LocalIncreasedEvasionAndMana1": [5, 6, [["local_evasion_rating_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[18, 0], [12, 1]]], "LocalIncreasedEvasionAndMana2": [4, 6, [["local_evasion_rating_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[18, 0], [12, 1]]], "LocalIncreasedEvasionAndMana3": [3, 6, [["local_evasion_rating_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[18, 0], [12, 1]]], "LocalIncreasedEvasionAndMana4": [2, 6, [["local_evasion_rating_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[18, 0], [12, 1]]], "LocalIncreasedEvasionAndMana5": [1, 6, [["local_evasion_rating_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[18, 0], [12, 1]]], "LocalIncreasedEvasionAndMana6": [0, 6, [["local_evasion_rating_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[18, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana1": [5, 6, [["local_energy_shield_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[20, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana2": [4, 6, [["local_energy_shield_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[20, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana3": [3, 6, [["local_energy_shield_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[20, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana4": [2, 6, [["local_energy_shield_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[20, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana5": [1, 6, [["local_energy_shield_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[20, 0], [12, 1]]], "LocalIncreasedEnergyShieldAndMana6": [0, 6, [["local_energy_shield_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[20, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana1": [5, 6, [["local_armour_and_evasion_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana2": [4, 6, [["local_armour_and_evasion_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana3": [3, 6, [["local_armour_and_evasion_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana4": [2, 6, [["local_armour_and_evasion_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana5": [1, 6, [["local_armour_and_evasion_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEvasionAndMana6": [0, 6, [["local_armour_and_evasion_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[21, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana1": [5, 6, [["local_armour_and_energy_shield_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[22, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana2": [4, 6, [["local_armour_and_energy_shield_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[22, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana3": [3, 6, [["local_armour_and_energy_shield_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[22, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana4": [2, 6, [["local_armour_and_energy_shield_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[22, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana5": [1, 6, [["local_armour_and_energy_shield_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[22, 0], [12, 1]]], "LocalIncreasedArmourAndEnergyShieldAndMana6": [0, 6, [["local_armour_and_energy_shield_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[22, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana1": [5, 6, [["local_evasion_and_energy_shield_+%", 6, 13], ["base_maximum_mana", 6, 8]], [[23, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana2": [4, 6, [["local_evasion_and_energy_shield_+%", 14, 20], ["base_maximum_mana", 9, 16]], [[23, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana3": [3, 6, [["local_evasion_and_energy_shield_+%", 21, 26], ["base_maximum_mana", 17, 20]], [[23, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana4": [2, 6, [["local_evasion_and_energy_shield_+%", 27, 32], ["base_maximum_mana", 21, 26]], [[23, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana5": [1, 6, [["local_evasion_and_energy_shield_+%", 33, 38], ["base_maximum_mana", 27, 32]], [[23, 0], [12, 1]]], "LocalIncreasedEvasionAndEnergyShieldAndMana6": [0, 6, [["local_evasion_and_energy_shield_+%", 39, 42], ["base_maximum_mana", 33, 39]], [[23, 0], [12, 1]]], "LocalIncreasedArmourAndBase1": [5, 6, [["local_physical_damage_reduction_rating_+%", 6, 13], ["local_base_physical_damage_reduction_rating", 5, 9]], [[17, 0], [14, 1]]], "LocalIncreasedArmourAndBase2": [4, 6, [["local_physical_damage_reduction_rating_+%", 14, 20], ["local_base_physical_damage_reduction_rating", 10, 29]], [[17, 0], [14, 1]]], "LocalIncreasedArmourAndBase3": [3, 6, [["local_physical_damage_reduction_rating_+%", 21, 26], ["local_base_physical_damage_reduction_rating", 30, 41]], [[17, 0], [14, 1]]], "LocalIncreasedArmourAndBase4": [2, 6, [["local_physical_damage_reduction_rating_+%", 27, 32], ["local_base_physical_damage_reduction_rating", 42, 57]], [[17, 0], [14, 1]]], "LocalIncreasedArmourAndBase5": [1, 6, [["local_physical_damage_reduction_rating_+%", 33, 38], ["local_base_physical_damage_reduction_rating", 58, 75]], [[17, 0], [14, 1]]], "LocalIncreasedArmourAndBase6": [0, 6, [["local_physical_damage_reduction_rating_+%", 39, 42], ["local_base_physical_damage_reduction_rating", 76, 95]], [[17, 0], [14, 1]]], "LocalIncreasedEvasionAndBase1": [5, 6, [["local_evasion_rating_+%", 6, 13], ["local_base_evasion_rating", 4, 6]], [[18, 0], [15, 1]]], "LocalIncreasedEvasionAndBase2": [4, 6, [["local_evasion_rating_+%", 14, 20], ["local_base_evasion_rating", 7, 26]], [[18, 0], [15, 1]]], "LocalIncreasedEvasionAndBase3": [3, 6, [["local_evasion_rating_+%", 21, 26], ["local_base_evasion_rating", 27, 38]], [[18, 0], [15, 1]]], "LocalIncreasedEvasionAndBase4": [2, 6, [["local_evasion_rating_+%", 27, 32], ["local_base_evasion_rating", 39, 53]], [[18, 0], [15, 1]]], "LocalIncreasedEvasionAndBase5": [1, 6, [["local_evasion_rating_+%", 33, 38], ["local_base_evasion_rating", 54, 70]], [[18, 0], [15, 1]]], "LocalIncreasedEvasionAndBase6": [0, 6, [["local_evasion_rating_+%", 39, 42], ["local_base_evasion_rating", 71, 90]], [[18, 0], [15, 1]]], "LocalIncreasedEnergyShieldAndBase1": [5, 6, [["local_energy_shield_+%", 6, 13], ["local_energy_shield", 4, 7]], [[20, 0], [16, 1]]], "LocalIncreasedEnergyShieldAndBase2": [4, 6, [["local_energy_shield_+%", 14, 20], ["local_energy_shield", 8, 13]], [[20, 0], [16, 1]]], "LocalIncreasedEnergyShieldAndBase3": [3, 6, [["local_energy_shield_+%", 21, 26], ["local_energy_shield", 14, 16]], [[20, 0], [16, 1]]], "LocalIncreasedEnergyShieldAndBase4": [2, 6, [["local_energy_shield_+%", 27, 32], ["local_energy_shield", 17, 20]], [[20, 0], [16, 1]]], "LocalIncreasedEnergyShieldAndBase5": [1, 6, [["local_energy_shield_+%", 33, 38], ["local_energy_shield", 21, 25]], [[20, 0], [16, 1]]], "LocalIncreasedEnergyShieldAndBase6": [0, 6, [["local_energy_shield_+%", 39, 42], ["local_energy_shield", 26, 30]], [[20, 0], [16, 1]]], "LocalIncreasedArmourAndEvasionAndBase1": [5, 6, [["local_armour_and_evasion_+%", 6, 13], ["local_base_physical_damage_reduction_rating", 3, 5], ["local_base_evasion_rating", 2, 3]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEvasionAndBase2": [4, 6, [["local_armour_and_evasion_+%", 14, 20], ["local_base_physical_damage_reduction_rating", 6, 16], ["local_base_evasion_rating", 4, 14]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEvasionAndBase3": [3, 6, [["local_armour_and_evasion_+%", 21, 26], ["local_base_physical_damage_reduction_rating", 17, 23], ["local_base_evasion_rating", 15, 21]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEvasionAndBase4": [2, 6, [["local_armour_and_evasion_+%", 27, 32], ["local_base_physical_damage_reduction_rating", 24, 32], ["local_base_evasion_rating", 22, 29]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEvasionAndBase5": [1, 6, [["local_armour_and_evasion_+%", 33, 38], ["local_base_physical_damage_reduction_rating", 33, 41], ["local_base_evasion_rating", 30, 39]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEvasionAndBase6": [0, 6, [["local_armour_and_evasion_+%", 39, 42], ["local_base_physical_damage_reduction_rating", 42, 52], ["local_base_evasion_rating", 40, 50]], [[21, 0], [14, 1], [15, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase1": [5, 6, [["local_armour_and_energy_shield_+%", 6, 13], ["local_base_physical_damage_reduction_rating", 3, 5], ["local_energy_shield", 2, 4]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase2": [4, 6, [["local_armour_and_energy_shield_+%", 14, 20], ["local_base_physical_damage_reduction_rating", 6, 16], ["local_energy_shield", 5, 6]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase3": [3, 6, [["local_armour_and_energy_shield_+%", 21, 26], ["local_base_physical_damage_reduction_rating", 17, 23], ["local_energy_shield", 7, 8]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase4": [2, 6, [["local_armour_and_energy_shield_+%", 27, 32], ["local_base_physical_damage_reduction_rating", 24, 32], ["local_energy_shield", 9, 10]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase5": [1, 6, [["local_armour_and_energy_shield_+%", 33, 38], ["local_base_physical_damage_reduction_rating", 33, 41], ["local_energy_shield", 11, 12]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedArmourAndEnergyShieldAndBase6": [0, 6, [["local_armour_and_energy_shield_+%", 39, 42], ["local_base_physical_damage_reduction_rating", 42, 52], ["local_energy_shield", 13, 15]], [[22, 0], [14, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase1": [5, 6, [["local_evasion_and_energy_shield_+%", 6, 13], ["local_base_evasion_rating", 2, 3], ["local_energy_shield", 2, 4]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase2": [4, 6, [["local_evasion_and_energy_shield_+%", 14, 20], ["local_base_evasion_rating", 4, 14], ["local_energy_shield", 5, 6]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase3": [3, 6, [["local_evasion_and_energy_shield_+%", 21, 26], ["local_base_evasion_rating", 15, 21], ["local_energy_shield", 7, 8]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase4": [2, 6, [["local_evasion_and_energy_shield_+%", 27, 32], ["local_base_evasion_rating", 22, 29], ["local_energy_shield", 9, 10]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase5": [1, 6, [["local_evasion_and_energy_shield_+%", 33, 38], ["local_base_evasion_rating", 30, 39], ["local_energy_shield", 11, 12]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedEvasionAndEnergyShieldAndBase6": [0, 6, [["local_evasion_and_energy_shield_+%", 39, 42], ["local_base_evasion_rating", 40, 50], ["local_energy_shield", 13, 15]], [[23, 0], [15, 1], [16, 2]]], "LocalIncreasedArmourAndEvasionAndEnergyShield1": [7, 8, [["local_armour_and_evasion_and_energy_shield_+%", 15, 26]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield2": [6, 8, [["local_armour_and_evasion_and_energy_shield_+%", 27, 42]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield3": [5, 8, [["local_armour_and_evasion_and_energy_shield_+%", 43, 55]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield4": [4, 8, [["local_armour_and_evasion_and_energy_shield_+%", 56, 67]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield5": [3, 8, [["local_armour_and_evasion_and_energy_shield_+%", 68, 79]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield6": [2, 8, [["local_armour_and_evasion_and_energy_shield_+%", 80, 91]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield7": [1, 8, [["local_armour_and_evasion_and_energy_shield_+%", 92, 100]], [[25, 0]]], "LocalIncreasedArmourAndEvasionAndEnergyShield8": [0, 8, [["local_armour_and_evasion_and_energy_shield_+%", 101, 110]], [[25, 0]]], "ReducedLocalAttributeRequirements1": [4, 5, [["local_attribute_requirements_+%", -15, -15]], [[26, 0]]], "ReducedLocalAttributeRequirements2": [3, 5, [["local_attribute_requirements_+%", -20, -20]], [[26, 0]]], "ReducedLocalAttributeRequirements3": [2, 5, [["local_attribute_requirements_+%", -25, -25]], [[26, 0]]], "ReducedLocalAttributeRequirements4": [1, 5, [["local_attribute_requirements_+%", -30, -30]], [[26, 0]]], "ReducedLocalAttributeRequirements5": [0, 5, [["local_attribute_requirements_+%", -35, -35]], [[26, 0]]], "StunThreshold1": [10, 11, [["stun_threshold_+", 6, 11]], [[24, 0]]], "StunThreshold2": [9, 11, [["stun_threshold_+", 12, 29]], [[24, 0]]], "StunThreshold3": [8, 11, [["stun_threshold_+", 30, 49]], [[24, 0]]], "StunThreshold4": [7, 11, [["stun_threshold_+", 50, 72]], [[24, 0]]], "StunThreshold5": [6, 11, [["stun_threshold_+", 73, 97]], [[24, 0]]], "StunThreshold6": [5, 11, [["stun_threshold_+", 98, 124]], [[24, 0]]], "StunThreshold7": [4, 11, [["stun_threshold_+", 125, 163]], [[24, 0]]], "StunThreshold8": [3, 11, [["stun_threshold_+", 164, 206]], [[24, 0]]], "StunThreshold9": [2, 11, [["stun_threshold_+", 207, 253]], [[24, 0]]], "StunThreshold10": [1, 11, [["stun_threshold_+", 254, 304]], [[24, 0]]], "StunThreshold11": [0, 11, [["stun_threshold_+", 305, 352]], [[24, 0]]], "MovementVelocity1": [5, 6, [["base_movement_velocity_+%", 10, 10]], [[27, 0]]], "MovementVelocity2": [4, 6, [["base_movement_velocity_+%", 15, 15]], [[27, 0]]], "MovementVelocity3": [3, 6, [["base_movement_velocity_+%", 20, 20]], [[27, 0]]], "MovementVelocity4": [2, 6, [["base_movement_velocity_+%", 25, 25]], [[27, 0]]], "MovementVelocity5": [1, 6, [["base_movement_velocity_+%", 30, 30]], [[27, 0]]], "MovementVelocity6": [0, 6, [["base_movement_velocity_+%", 35, 35]], [[27, 0]]], "AttackerTakesDamage1": [6, 7, [["thorns_minimum_base_physical_damage", 1, 2], ["thorns_maximum_base_physical_damage", 3, 4]], [[28, 0, 1]]], "AttackerTakesDamage2": [5, 7, [["thorns_minimum_base_physical_damage", 5, 7], ["thorns_maximum_base_physical_damage", 7, 10]], [[28, 0, 1]]], "AttackerTakesDamage3": [4, 7, [["thorns_minimum_base_physical_damage", 11, 16], ["thorns_maximum_base_physical_damage", 17, 23]], [[28, 0, 1]]], "AttackerTakesDamage4": [3, 7, [["thorns_minimum_base_physical_damage", 24, 35], ["thorns_maximum_base_physical_damage", 36, 53]], [[28, 0, 1]]], "AttackerTakesDamage5": [2, 7, [["thorns_minimum_base_physical_damage", 40, 60], ["thorns_maximum_base_physical_damage", 61, 92]], [[28, 0, 1]]], "AttackerTakesDamage6": [1, 7, [["thorns_minimum_base_physical_damage", 64, 97], ["thorns_maximum_base_physical_damage", 98, 145]], [[28, 0, 1]]], "AttackerTakesDamage7": [0, 7, [["thorns_minimum_base_physical_damage", 101, 151], ["thorns_maximum_base_physical_damage", 152, 220]], [[28, 0, 1]]], "AddedPhysicalDamage1": [8, 9, [["attack_minimum_added_physical_damage", 1, 2], ["attack_maximum_added_physical_damage", 3, 3]], [[29, 0, 1]]], "AddedPhysicalDamage2": [7, 9, [["attack_minimum_added_physical_damage", 2, 3], ["attack_maximum_added_physical_damage", 4, 6]], [[29, 0, 1]]], "AddedPhysicalDamage3": [6, 9, [["attack_minimum_added_physical_damage", 2, 4], ["attack_maximum_added_physical_damage", 5, 8]], [[29, 0, 1]]], "AddedPhysicalDamage4": [5, 9, [["attack_minimum_added_physical_damage", 4, 6], ["attack_maximum_added_physical_damage", 8, 11]], [[29, 0, 1]]], "AddedPhysicalDamage5": [4, 9, [["attack_minimum_added_physical_damage", 5, 7], ["attack_maximum_added_physical_damage", 9, 13]], [[29, 0, 1]]], "AddedPhysicalDamage6": [3, 9, [["attack_minimum_added_physical_damage", 6, 10], ["attack_maximum_added_physical_damage", 12, 17]], [[29, 0, 1]]], "AddedPhysicalDamage7": [2, 9, [["attack_minimum_added_physical_damage", 7, 11], ["attack_maximum_added_physical_damage", 14, 20]], [[29, 0, 1]]], "AddedPhysicalDamage8": [1, 9, [["attack_minimum_added_physical_damage", 10, 15], ["attack_maximum_added_physical_damage", 18, 26]], [[29, 0, 1]]], "AddedPhysicalDamage9": [0, 9, [["attack_minimum_added_physical_damage", 12, 19], ["attack_maximum_added_physical_damage", 22, 32]], [[29, 0, 1]]], "AddedFireDamage1": [8, 9, [["attack_minimum_added_fire_damage", 1, 2], ["attack_maximum_added_fire_damage", 3, 3]], [[30, 0, 1]]], "AddedFireDamage2": [7, 9, [["attack_minimum_added_fire_damage", 3, 5], ["attack_maximum_added_fire_damage", 6, 9]], [[30, 0, 1]]], "AddedFireDamage3": [6, 9, [["attack_minimum_added_fire_damage", 6, 8], ["attack_maximum_added_fire_damage", 10, 13]], [[30, 0, 1]]], "AddedFireDamage4": [5, 9, [["attack_minimum_added_fire_damage", 9, 11], ["attack_maximum_added_fire_damage", 14, 17]], [[30, 0, 1]]], "AddedFireDamage5": [4, 9, [["attack_minimum_added_fire_damage", 12, 13], ["attack_maximum_added_fire_damage", 18, 20]], [[30, 0, 1]]], "AddedFireDamage6": [3, 9, [["attack_minimum_added_fire_damage", 11, 16], ["attack_maximum_added_fire_damage", 21, 26]], [[30, 0, 1]]], "AddedFireDamage7": [2, 9, [["attack_minimum_added_fire_damage", 13, 19], ["attack_maximum_added_fire_damage", 27, 32]], [[30, 0, 1]]], "AddedFireDamage8": [1, 9, [["attack_minimum_added_fire_damage", 20, 24], ["attack_maximum_added_fire_damage", 33, 36]], [[30, 0, 1]]], "AddedFireDamage9": [0, 9, [["attack_minimum_added_fire_damage", 25, 29], ["attack_maximum_added_fire_damage", 37, 45]], [[30, 0, 1]]], "AddedColdDamage1": [8, 9, [["attack_minimum_added_cold_damage", 1, 1], ["attack_maximum_added_cold_damage", 2, 3]], [[31, 0, 1]]], "AddedColdDamage2": [7, 9, [["attack_minimum_added_cold_damage", 3, 4], ["attack_maximum_added_cold_damage", 5, 8]], [[31, 0, 1]]], "AddedColdDamage3": [6, 9, [["attack_minimum_added_cold_damage", 5, 6], ["attack_maximum_added_cold_damage", 9, 11]], [[31, 0, 1]]], "AddedColdDamage4": [5, 9, [["attack_minimum_added_cold_damage", 7, 8], ["attack_maximum_added_cold_damage", 12, 14]], [[31, 0, 1]]], "AddedColdDamage5": [4, 9, [["attack_minimum_added_cold_damage", 9, 10], ["attack_maximum_added_cold_damage", 15, 17]], [[31, 0, 1]]], "AddedColdDamage6": [3, 9, [["attack_minimum_added_cold_damage", 11, 13], ["attack_maximum_added_cold_damage", 18, 21]], [[31, 0, 1]]], "AddedColdDamage7": [2, 9, [["attack_minimum_added_cold_damage", 14, 15], ["attack_maximum_added_cold_damage", 22, 24]], [[31, 0, 1]]], "AddedColdDamage8": [1, 9, [["attack_minimum_added_cold_damage", 16, 20], ["attack_maximum_added_cold_damage", 25, 31]], [[31, 0, 1]]], "AddedColdDamage9": [0, 9, [["attack_minimum_added_cold_damage", 21, 24], ["attack_maximum_added_cold_damage", 32, 37]], [[31, 0, 1]]], "AddedLightningDamage1": [8, 9, [["attack_minimum_added_lightning_damage", 1, 1], ["attack_maximum_added_lightning_damage", 4, 6]], [[32, 0, 1]]], "AddedLightningDamage2": [7, 9, [["attack_minimum_added_lightning_damage", 1, 1], ["attack_maximum_added_lightning_damage", 10, 15]], [[32, 0, 1]]], "AddedLightningDamage3": [6, 9, [["attack_minimum_added_lightning_damage", 1, 1], ["attack_maximum_added_lightning_damage", 16, 22]], [[32, 0, 1]]], "AddedLightningDamage4": [5, 9, [["attack_minimum_added_lightning_damage", 1, 1], ["attack_maximum_added_lightning_damage", 23, 27]], [[32, 0, 1]]], "AddedLightningDamage5": [4, 9, [["attack_minimum_added_lightning_damage", 1, 1], ["attack_maximum_added_lightning_damage", 28, 32]], [[32, 0, 1]]], "AddedLightningDamage6": [3, 9, [["attack_minimum_added_lightning_damage", 1, 2], ["attack_maximum_added_lightning_damage", 33, 40]], [[32, 0, 1]]], "AddedLightningDamage7": [2, 9, [["attack_minimum_added_lightning_damage", 1, 2], ["attack_maximum_added_lightning_damage", 41, 47]], [[32, 0, 1]]], "AddedLightningDamage8": [1, 9, [["attack_minimum_added_lightning_damage", 1, 3], ["attack_maximum_added_lightning_damage", 48, 59]], [[32, 0, 1]]], "AddedLightningDamage9": [0, 9, [["attack_minimum_added_lightning_damage", 1, 4], ["attack_maximum_added_lightning_damage", 60, 71]], [[32, 0, 1]]], "LocalAddedPhysicalDamage1": [8, 9, [["local_minimum_added_physical_damage", 1, 2], ["local_maximum_added_physical_damage", 4, 5]], [[33, 0, 1]]], "LocalAddedPhysicalDamage2": [7, 9, [["local_minimum_added_physical_damage", 4, 6], ["local_maximum_added_physical_damage", 7, 11]], [[33, 0, 1]]], "LocalAddedPhysicalDamage3": [6, 9, [["local_minimum_added_physical_damage", 6, 9], ["local_maximum_added_physical_damage", 11, 16]], [[33, 0, 1]]], "LocalAddedPhysicalDamage4": [5, 9, [["local_minimum_added_physical_damage", 8, 12], ["local_maximum_added_physical_damage", 14, 21]], [[33, 0, 1]]], "LocalAddedPhysicalDamage5": [4, 9, [["local_minimum_added_physical_damage", 10, 15], ["local_maximum_added_physical_damage", 18, 26]], [[33, 0, 1]]], "LocalAddedPhysicalDamage6": [3, 9, [["local_minimum_added_physical_damage", 13, 20], ["local_maximum_added_physical_damage", 23, 35]], [[33, 0, 1]]], "LocalAddedPhysicalDamage7": [2, 9, [["local_minimum_added_physical_damage", 16, 24], ["local_maximum_added_physical_damage", 28, 42]], [[33, 0, 1]]], "LocalAddedPhysicalDamage8": [1, 9, [["local_minimum_added_physical_damage", 21, 31], ["local_maximum_added_physical_damage", 36, 53]], [[33, 0, 1]]], "LocalAddedPhysicalDamage9": [0, 9, [["local_minimum_added_physical_damage", 26, 39], ["local_maximum_added_physical_damage", 44, 66]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand1": [8, 9, [["local_minimum_added_physical_damage", 2, 3], ["local_maximum_added_physical_damage", 5, 7]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand2": [7, 9, [["local_minimum_added_physical_damage", 5, 8], ["local_maximum_added_physical_damage", 9, 14]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand3": [6, 9, [["local_minimum_added_physical_damage", 7, 11], ["local_maximum_added_physical_damage", 14, 21]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand4": [5, 9, [["local_minimum_added_physical_damage", 10, 16], ["local_maximum_added_physical_damage", 18, 28]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand5": [4, 9, [["local_minimum_added_physical_damage", 13, 20], ["local_maximum_added_physical_damage", 23, 34]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand6": [3, 9, [["local_minimum_added_physical_damage", 17, 27], ["local_maximum_added_physical_damage", 30, 45]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand7": [2, 9, [["local_minimum_added_physical_damage", 21, 32], ["local_maximum_added_physical_damage", 36, 54]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand8": [1, 9, [["local_minimum_added_physical_damage", 27, 41], ["local_maximum_added_physical_damage", 46, 69]], [[33, 0, 1]]], "LocalAddedPhysicalDamageTwoHand9": [0, 9, [["local_minimum_added_physical_damage", 34, 51], ["local_maximum_added_physical_damage", 58, 86]], [[33, 0, 1]]], "LocalAddedFireDamage1": [9, 10, [["local_minimum_added_fire_damage", 1, 2], ["local_maximum_added_fire_damage", 3, 5]], [[34, 0, 1]]], "LocalAddedFireDamage2": [8, 10, [["local_minimum_added_fire_damage", 4, 6], ["local_maximum_added_fire_damage", 7, 10]], [[34, 0, 1]]], "LocalAddedFireDamage3": [7, 10, [["local_minimum_added_fire_damage", 7, 11], ["local_maximum_added_fire_damage", 13, 19]], [[34, 0, 1]]], "LocalAddedFireDamage4": [6, 10, [["local_minimum_added_fire_damage", 13, 19], ["local_maximum_added_fire_damage", 21, 29]], [[34, 0, 1]]], "LocalAddedFireDamage5": [5, 10, [["local_minimum_added_fire_damage", 20, 24], ["local_maximum_added_fire_damage", 32, 37]], [[34, 0, 1]]], "LocalAddedFireDamage6": [4, 10, [["local_minimum_added_fire_damage", 25, 33], ["local_maximum_added_fire_damage", 38, 54]], [[34, 0, 1]]], "LocalAddedFireDamage7": [3, 10, [["local_minimum_added_fire_damage", 35, 44], ["local_maximum_added_fire_damage", 56, 71]], [[34, 0, 1]]], "LocalAddedFireDamage8": [2, 10, [["local_minimum_added_fire_damage", 47, 59], ["local_maximum_added_fire_damage", 74, 97]], [[34, 0, 1]]], "LocalAddedFireDamage9": [1, 10, [["local_minimum_added_fire_damage", 62, 85], ["local_maximum_added_fire_damage", 101, 129]], [[34, 0, 1]]], "LocalAddedFireDamage10_": [0, 10, [["local_minimum_added_fire_damage", 88, 101], ["local_maximum_added_fire_damage", 133, 154]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand1": [9, 10, [["local_minimum_added_fire_damage", 2, 4], ["local_maximum_added_fire_damage", 5, 7]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand2": [8, 10, [["local_minimum_added_fire_damage", 5, 9], ["local_maximum_added_fire_damage", 9, 15]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand3": [7, 10, [["local_minimum_added_fire_damage", 10, 16], ["local_maximum_added_fire_damage", 17, 26]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand4": [6, 10, [["local_minimum_added_fire_damage", 17, 25], ["local_maximum_added_fire_damage", 27, 39]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand5": [5, 10, [["local_minimum_added_fire_damage", 27, 34], ["local_maximum_added_fire_damage", 41, 52]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand6": [4, 10, [["local_minimum_added_fire_damage", 36, 49], ["local_maximum_added_fire_damage", 54, 74]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand7": [3, 10, [["local_minimum_added_fire_damage", 51, 64], ["local_maximum_added_fire_damage", 77, 98]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand8_": [2, 10, [["local_minimum_added_fire_damage", 67, 89], ["local_maximum_added_fire_damage", 102, 137]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand9": [1, 10, [["local_minimum_added_fire_damage", 93, 119], ["local_maximum_added_fire_damage", 142, 182]], [[34, 0, 1]]], "LocalAddedFireDamageTwoHand10": [0, 10, [["local_minimum_added_fire_damage", 123, 143], ["local_maximum_added_fire_damage", 187, 216]], [[34, 0, 1]]], "LocalAddedColdDamage1": [9, 10, [["local_minimum_added_cold_damage", 1, 2], ["local_maximum_added_cold_damage", 3, 4]], [[35, 0, 1]]], "LocalAddedColdDamage2": [8, 10, [["local_minimum_added_cold_damage", 3, 5], ["local_maximum_added_cold_damage", 6, 9]], [[35, 0, 1]]], "LocalAddedColdDamage3": [7, 10, [["local_minimum_added_cold_damage", 6, 9], ["local_maximum_added_cold_damage", 10, 16]], [[35, 0, 1]]], "LocalAddedColdDamage4": [6, 10, [["local_minimum_added_cold_damage", 11, 15], ["local_maximum_added_cold_damage", 17, 24]], [[35, 0, 1]]], "LocalAddedColdDamage5": [5, 10, [["local_minimum_added_cold_damage", 17, 20], ["local_maximum_added_cold_damage", 26, 32]], [[35, 0, 1]]], "LocalAddedColdDamage6": [4, 10, [["local_minimum_added_cold_damage", 22, 29], ["local_maximum_added_cold_damage", 34, 44]], [[35, 0, 1]]], "LocalAddedColdDamage7": [3, 10, [["local_minimum_added_cold_damage", 31, 38], ["local_maximum_added_cold_damage", 47, 59]], [[35, 0, 1]]], "LocalAddedColdDamage8": [2, 10, [["local_minimum_added_cold_damage", 40, 53], ["local_maximum_added_cold_damage", 62, 80]], [[35, 0, 1]]], "LocalAddedColdDamage9": [1, 10, [["local_minimum_added_cold_damage", 55, 69], ["local_maximum_added_cold_damage", 83, 106]], [[35, 0, 1]]], "LocalAddedColdDamage10__": [0, 10, [["local_minimum_added_cold_damage", 72, 81], ["local_maximum_added_cold_damage", 110, 123]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand1": [9, 10, [["local_minimum_added_cold_damage", 2, 3], ["local_maximum_added_cold_damage", 4, 6]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand2": [8, 10, [["local_minimum_added_cold_damage", 5, 8], ["local_maximum_added_cold_damage", 8, 13]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand3": [7, 10, [["local_minimum_added_cold_damage", 9, 13], ["local_maximum_added_cold_damage", 14, 22]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand4": [6, 10, [["local_minimum_added_cold_damage", 15, 22], ["local_maximum_added_cold_damage", 23, 32]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand5": [5, 10, [["local_minimum_added_cold_damage", 23, 28], ["local_maximum_added_cold_damage", 35, 43]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand6": [4, 10, [["local_minimum_added_cold_damage", 29, 40], ["local_maximum_added_cold_damage", 45, 61]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand7": [3, 10, [["local_minimum_added_cold_damage", 42, 53], ["local_maximum_added_cold_damage", 64, 81]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand8": [2, 10, [["local_minimum_added_cold_damage", 55, 74], ["local_maximum_added_cold_damage", 84, 111]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand9": [1, 10, [["local_minimum_added_cold_damage", 77, 98], ["local_maximum_added_cold_damage", 115, 148]], [[35, 0, 1]]], "LocalAddedColdDamageTwoHand10": [0, 10, [["local_minimum_added_cold_damage", 102, 114], ["local_maximum_added_cold_damage", 154, 173]], [[35, 0, 1]]], "LocalAddedLightningDamage1": [9, 10, [["local_minimum_added_lightning_damage", 1, 1], ["local_maximum_added_lightning_damage", 4, 6]], [[36, 0, 1]]], "LocalAddedLightningDamage2": [8, 10, [["local_minimum_added_lightning_damage", 1, 1], ["local_maximum_added_lightning_damage", 13, 19]], [[36, 0, 1]]], "LocalAddedLightningDamage3": [7, 10, [["local_minimum_added_lightning_damage", 1, 2], ["local_maximum_added_lightning_damage", 20, 30]], [[36, 0, 1]]], "LocalAddedLightningDamage4": [6, 10, [["local_minimum_added_lightning_damage", 1, 2], ["local_maximum_added_lightning_damage", 36, 52]], [[36, 0, 1]]], "LocalAddedLightningDamage5": [5, 10, [["local_minimum_added_lightning_damage", 1, 3], ["local_maximum_added_lightning_damage", 55, 60]], [[36, 0, 1]]], "LocalAddedLightningDamage6": [4, 10, [["local_minimum_added_lightning_damage", 1, 4], ["local_maximum_added_lightning_damage", 63, 82]], [[36, 0, 1]]], "LocalAddedLightningDamage7": [3, 10, [["local_minimum_added_lightning_damage", 1, 6], ["local_maximum_added_lightning_damage", 85, 107]], [[36, 0, 1]]], "LocalAddedLightningDamage8": [2, 10, [["local_minimum_added_lightning_damage", 1, 8], ["local_maximum_added_lightning_damage", 111, 152]], [[36, 0, 1]]], "LocalAddedLightningDamage9": [1, 10, [["local_minimum_added_lightning_damage", 1, 10], ["local_maximum_added_lightning_damage", 157, 196]], [[36, 0, 1]]], "LocalAddedLightningDamage10": [0, 10, [["local_minimum_added_lightning_damage", 1, 12], ["local_maximum_added_lightning_damage", 202, 234]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand1_": [9, 10, [["local_minimum_added_lightning_damage", 1, 1], ["local_maximum_added_lightning_damage", 6, 10]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand2": [8, 10, [["local_minimum_added_lightning_damage", 1, 2], ["local_maximum_added_lightning_damage", 17, 25]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand3": [7, 10, [["local_minimum_added_lightning_damage", 1, 3], ["local_maximum_added_lightning_damage", 28, 40]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand4": [6, 10, [["local_minimum_added_lightning_damage", 1, 4], ["local_maximum_added_lightning_damage", 48, 70]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand5": [5, 10, [["local_minimum_added_lightning_damage", 1, 4], ["local_maximum_added_lightning_damage", 73, 81]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand6": [4, 10, [["local_minimum_added_lightning_damage", 1, 6], ["local_maximum_added_lightning_damage", 85, 112]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand7": [3, 10, [["local_minimum_added_lightning_damage", 1, 8], ["local_maximum_added_lightning_damage", 117, 149]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand8": [2, 10, [["local_minimum_added_lightning_damage", 1, 12], ["local_maximum_added_lightning_damage", 154, 212]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand9": [1, 10, [["local_minimum_added_lightning_damage", 1, 15], ["local_maximum_added_lightning_damage", 219, 275]], [[36, 0, 1]]], "LocalAddedLightningDamageTwoHand10": [0, 10, [["local_minimum_added_lightning_damage", 1, 18], ["local_maximum_added_lightning_damage", 283, 328]], [[36, 0, 1]]], "NearbyAlliesAddedPhysicalDamage1": [8, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 1, 2], ["allies_in_presence_attack_maximum_added_physical_damage", 3, 4]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage2": [7, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 2, 3], ["allies_in_presence_attack_maximum_added_physical_damage", 4, 6]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage3": [6, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 2, 4], ["allies_in_presence_attack_maximum_added_physical_damage", 5, 8]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage4": [5, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 4, 6], ["allies_in_presence_attack_maximum_added_physical_damage", 8, 11]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage5": [4, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 5, 7], ["allies_in_presence_attack_maximum_added_physical_damage", 9, 13]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage6": [3, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 6, 10], ["allies_in_presence_attack_maximum_added_physical_damage", 12, 17]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage7": [2, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 7, 11], ["allies_in_presence_attack_maximum_added_physical_damage", 14, 20]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage8": [1, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 10, 15], ["allies_in_presence_attack_maximum_added_physical_damage", 18, 26]], [[37, 0, 1]]], "NearbyAlliesAddedPhysicalDamage9": [0, 9, [["allies_in_presence_attack_minimum_added_physical_damage", 12, 19], ["allies_in_presence_attack_maximum_added_physical_damage", 22, 32]], [[37, 0, 1]]], "NearbyAlliesAddedFireDamage1": [8, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 1, 2], ["allies_in_presence_attack_maximum_added_fire_damage", 3, 4]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage2": [7, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 3, 5], ["allies_in_presence_attack_maximum_added_fire_damage", 6, 9]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage3": [6, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 6, 8], ["allies_in_presence_attack_maximum_added_fire_damage", 10, 13]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage4": [5, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 9, 11], ["allies_in_presence_attack_maximum_added_fire_damage", 14, 17]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage5": [4, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 12, 13], ["allies_in_presence_attack_maximum_added_fire_damage", 18, 20]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage6": [3, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 14, 16], ["allies_in_presence_attack_maximum_added_fire_damage", 21, 26]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage7": [2, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 17, 19], ["allies_in_presence_attack_maximum_added_fire_damage", 27, 30]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage8": [1, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 20, 24], ["allies_in_presence_attack_maximum_added_fire_damage", 31, 38]], [[38, 0, 1]]], "NearbyAlliesAddedFireDamage9": [0, 9, [["allies_in_presence_attack_minimum_added_fire_damage", 25, 29], ["allies_in_presence_attack_maximum_added_fire_damage", 39, 45]], [[38, 0, 1]]], "NearbyAlliesAddedColdDamage1": [8, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 1, 2], ["allies_in_presence_attack_maximum_added_cold_damage", 3, 4]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage2": [7, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 3, 4], ["allies_in_presence_attack_maximum_added_cold_damage", 5, 8]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage3": [6, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 5, 6], ["allies_in_presence_attack_maximum_added_cold_damage", 9, 11]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage4": [5, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 7, 8], ["allies_in_presence_attack_maximum_added_cold_damage", 12, 14]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage5": [4, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 9, 10], ["allies_in_presence_attack_maximum_added_cold_damage", 15, 17]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage6": [3, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 11, 13], ["allies_in_presence_attack_maximum_added_cold_damage", 18, 21]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage7": [2, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 14, 15], ["allies_in_presence_attack_maximum_added_cold_damage", 22, 24]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage8": [1, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 16, 20], ["allies_in_presence_attack_maximum_added_cold_damage", 25, 31]], [[39, 0, 1]]], "NearbyAlliesAddedColdDamage9": [0, 9, [["allies_in_presence_attack_minimum_added_cold_damage", 21, 24], ["allies_in_presence_attack_maximum_added_cold_damage", 32, 37]], [[39, 0, 1]]], "NearbyAlliesAddedLightningDamage1": [8, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 1], ["allies_in_presence_attack_maximum_added_lightning_damage", 5, 7]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage2": [7, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 1], ["allies_in_presence_attack_maximum_added_lightning_damage", 10, 15]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage3": [6, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 1], ["allies_in_presence_attack_maximum_added_lightning_damage", 16, 22]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage4": [5, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 1], ["allies_in_presence_attack_maximum_added_lightning_damage", 23, 27]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage5": [4, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 1], ["allies_in_presence_attack_maximum_added_lightning_damage", 28, 32]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage6": [3, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 2], ["allies_in_presence_attack_maximum_added_lightning_damage", 33, 40]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage7": [2, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 2], ["allies_in_presence_attack_maximum_added_lightning_damage", 41, 47]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage8": [1, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 3], ["allies_in_presence_attack_maximum_added_lightning_damage", 48, 59]], [[40, 0, 1]]], "NearbyAlliesAddedLightningDamage9": [0, 9, [["allies_in_presence_attack_minimum_added_lightning_damage", 1, 4], ["allies_in_presence_attack_maximum_added_lightning_damage", 60, 71]], [[40, 0, 1]]], "LocalIncreasedPhysicalDamagePercent1": [7, 8, [["local_physical_damage_+%", 40, 49]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent2": [6, 8, [["local_physical_damage_+%", 50, 64]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent3": [5, 8, [["local_physical_damage_+%", 65, 84]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent4": [4, 8, [["local_physical_damage_+%", 85, 109]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent5": [3, 8, [["local_physical_damage_+%", 110, 134]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent6": [2, 8, [["local_physical_damage_+%", 135, 154]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent7": [1, 8, [["local_physical_damage_+%", 155, 169]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercent8": [0, 8, [["local_physical_damage_+%", 170, 179]], [[41, 0]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating1": [7, 8, [["local_physical_damage_+%", 15, 19], ["local_accuracy_rating", 16, 20]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating2": [6, 8, [["local_physical_damage_+%", 20, 24], ["local_accuracy_rating", 21, 46]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating3": [5, 8, [["local_physical_damage_+%", 25, 34], ["local_accuracy_rating", 47, 72]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating4": [4, 8, [["local_physical_damage_+%", 35, 44], ["local_accuracy_rating", 73, 97]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating5": [3, 8, [["local_physical_damage_+%", 45, 54], ["local_accuracy_rating", 98, 123]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating6": [2, 8, [["local_physical_damage_+%", 55, 64], ["local_accuracy_rating", 124, 149]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating7": [1, 8, [["local_physical_damage_+%", 65, 74], ["local_accuracy_rating", 150, 174]], [[41, 0], [42, 1]]], "LocalIncreasedPhysicalDamagePercentAndAccuracyRating8": [0, 8, [["local_physical_damage_+%", 75, 79], ["local_accuracy_rating", 175, 200]], [[41, 0], [42, 1]]], "NearbyAlliesAllDamage1": [7, 8, [["allies_in_presence_damage_+%", 25, 34]], [[43, 0]]], "NearbyAlliesAllDamage2": [6, 8, [["allies_in_presence_damage_+%", 35, 44]], [[43, 0]]], "NearbyAlliesAllDamage3": [5, 8, [["allies_in_presence_damage_+%", 45, 54]], [[43, 0]]], "NearbyAlliesAllDamage4": [4, 8, [["allies_in_presence_damage_+%", 55, 64]], [[43, 0]]], "NearbyAlliesAllDamage5": [3, 8, [["allies_in_presence_damage_+%", 65, 74]], [[43, 0]]], "NearbyAlliesAllDamage6": [2, 8, [["allies_in_presence_damage_+%", 75, 89]], [[43, 0]]], "NearbyAlliesAllDamage7": [1, 8, [["allies_in_presence_damage_+%", 90, 104]], [[43, 0]]], "NearbyAlliesAllDamage8": [0, 8, [["allies_in_presence_damage_+%", 105, 119]], [[43, 0]]], "SpellDamageOnWeapon1": [7, 8, [["spell_damage_+%", 25, 34]], [[44, 0]]], "SpellDamageOnWeapon2": [6, 8, [["spell_damage_+%", 35, 44]], [[44, 0]]], "SpellDamageOnWeapon3": [5, 8, [["spell_damage_+%", 45, 54]], [[44, 0]]], "SpellDamageOnWeapon4": [4, 8, [["spell_damage_+%", 55, 64]], [[44, 0]]], "SpellDamageOnWeapon5": [3, 8, [["spell_damage_+%", 65, 74]], [[44, 0]]], "SpellDamageOnWeapon6": [2, 8, [["spell_damage_+%", 75, 89]], [[44, 0]]], "SpellDamageOnWeapon7": [1, 8, [["spell_damage_+%", 90, 104]], [[44, 0]]], "SpellDamageOnWeapon8_": [0, 8, [["spell_damage_+%", 105, 119]], [[44, 0]]], "SpellDamageOnTwoHandWeapon1": [7, 8, [["spell_damage_+%", 50, 68]], [[44, 0]]], "SpellDamageOnTwoHandWeapon2": [6, 8, [["spell_damage_+%", 69, 88]], [[44, 0]]], "SpellDamageOnTwoHandWeapon3": [5, 8, [["spell_damage_+%", 89, 108]], [[44, 0]]], "SpellDamageOnTwoHandWeapon4": [4, 8, [["spell_damage_+%", 109, 128]], [[44, 0]]], "SpellDamageOnTwoHandWeapon5": [3, 8, [["spell_damage_+%", 129, 148]], [[44, 0]]], "SpellDamageOnTwoHandWeapon6": [2, 8, [["spell_damage_+%", 149, 188]], [[44, 0]]], "SpellDamageOnTwoHandWeapon7": [1, 8, [["spell_damage_+%", 189, 208]], [[44, 0]]], "SpellDamageOnTwoHandWeapon8": [0, 8, [["spell_damage_+%", 209, 238]], [[44, 0]]], "SpellDamageAndManaOnWeapon1": [6, 7, [["spell_damage_+%", 15, 19], ["base_maximum_mana", 17, 20]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon2": [5, 7, [["spell_damage_+%", 20, 24], ["base_maximum_mana", 21, 24]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon3": [4, 7, [["spell_damage_+%", 25, 29], ["base_maximum_mana", 25, 28]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon4": [3, 7, [["spell_damage_+%", 30, 34], ["base_maximum_mana", 29, 33]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon5": [2, 7, [["spell_damage_+%", 35, 39], ["base_maximum_mana", 34, 37]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon6": [1, 7, [["spell_damage_+%", 40, 44], ["base_maximum_mana", 38, 41]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnWeapon7": [0, 7, [["spell_damage_+%", 45, 49], ["base_maximum_mana", 42, 45]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon1": [6, 7, [["spell_damage_+%", 30, 38], ["base_maximum_mana", 34, 40]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon2": [5, 7, [["spell_damage_+%", 39, 48], ["base_maximum_mana", 41, 48]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon3": [4, 7, [["spell_damage_+%", 49, 58], ["base_maximum_mana", 49, 56]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon4": [3, 7, [["spell_damage_+%", 59, 68], ["base_maximum_mana", 57, 66]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon5": [2, 7, [["spell_damage_+%", 69, 78], ["base_maximum_mana", 67, 74]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon6": [1, 7, [["spell_damage_+%", 79, 88], ["base_maximum_mana", 75, 82]], [[44, 0], [12, 1]]], "SpellDamageAndManaOnTwoHandWeapon7": [0, 7, [["spell_damage_+%", 89, 98], ["base_maximum_mana", 83, 90]], [[44, 0], [12, 1]]], "FireDamagePrefixOnWeapon1": [7, 8, [["fire_damage_+%", 25, 34]], [[45, 0]]], "FireDamagePrefixOnWeapon2": [6, 8, [["fire_damage_+%", 35, 44]], [[45, 0]]], "FireDamagePrefixOnWeapon3": [5, 8, [["fire_damage_+%", 45, 54]], [[45, 0]]], "FireDamagePrefixOnWeapon4": [4, 8, [["fire_damage_+%", 55, 64]], [[45, 0]]], "FireDamagePrefixOnWeapon5_": [3, 8, [["fire_damage_+%", 65, 74]], [[45, 0]]], "FireDamagePrefixOnWeapon6": [2, 8, [["fire_damage_+%", 75, 89]], [[45, 0]]], "FireDamagePrefixOnWeapon7_": [1, 8, [["fire_damage_+%", 90, 104]], [[45, 0]]], "FireDamagePrefixOnWeapon8_": [0, 8, [["fire_damage_+%", 105, 119]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon1": [7, 8, [["fire_damage_+%", 50, 68]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon2___": [6, 8, [["fire_damage_+%", 69, 88]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon3": [5, 8, [["fire_damage_+%", 89, 108]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon4": [4, 8, [["fire_damage_+%", 109, 128]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon5": [3, 8, [["fire_damage_+%", 129, 148]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon6": [2, 8, [["fire_damage_+%", 149, 188]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon7": [1, 8, [["fire_damage_+%", 189, 208]], [[45, 0]]], "FireDamagePrefixOnTwoHandWeapon8_": [0, 8, [["fire_damage_+%", 209, 238]], [[45, 0]]], "ColdDamagePrefixOnWeapon1": [7, 8, [["cold_damage_+%", 25, 34]], [[46, 0]]], "ColdDamagePrefixOnWeapon2": [6, 8, [["cold_damage_+%", 35, 44]], [[46, 0]]], "ColdDamagePrefixOnWeapon3_": [5, 8, [["cold_damage_+%", 45, 54]], [[46, 0]]], "ColdDamagePrefixOnWeapon4": [4, 8, [["cold_damage_+%", 55, 64]], [[46, 0]]], "ColdDamagePrefixOnWeapon5_": [3, 8, [["cold_damage_+%", 65, 74]], [[46, 0]]], "ColdDamagePrefixOnWeapon6": [2, 8, [["cold_damage_+%", 75, 89]], [[46, 0]]], "ColdDamagePrefixOnWeapon7": [1, 8, [["cold_damage_+%", 90, 104]], [[46, 0]]], "ColdDamagePrefixOnWeapon8": [0, 8, [["cold_damage_+%", 105, 119]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon1": [7, 8, [["cold_damage_+%", 50, 68]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon2": [6, 8, [["cold_damage_+%", 69, 88]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon3": [5, 8, [["cold_damage_+%", 89, 108]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon4_": [4, 8, [["cold_damage_+%", 109, 128]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon5_": [3, 8, [["cold_damage_+%", 129, 148]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon6": [2, 8, [["cold_damage_+%", 149, 188]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon7": [1, 8, [["cold_damage_+%", 189, 208]], [[46, 0]]], "ColdDamagePrefixOnTwoHandWeapon8": [0, 8, [["cold_damage_+%", 209, 238]], [[46, 0]]], "LightningDamagePrefixOnWeapon1_": [7, 8, [["lightning_damage_+%", 25, 34]], [[47, 0]]], "LightningDamagePrefixOnWeapon2": [6, 8, [["lightning_damage_+%", 35, 44]], [[47, 0]]], "LightningDamagePrefixOnWeapon3": [5, 8, [["lightning_damage_+%", 45, 54]], [[47, 0]]], "LightningDamagePrefixOnWeapon4": [4, 8, [["lightning_damage_+%", 55, 64]], [[47, 0]]], "LightningDamagePrefixOnWeapon5": [3, 8, [["lightning_damage_+%", 65, 74]], [[47, 0]]], "LightningDamagePrefixOnWeapon6": [2, 8, [["lightning_damage_+%", 75, 89]], [[47, 0]]], "LightningDamagePrefixOnWeapon7": [1, 8, [["lightning_damage_+%", 90, 104]], [[47, 0]]], "LightningDamagePrefixOnWeapon8": [0, 8, [["lightning_damage_+%", 105, 119]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon1": [7, 8, [["lightning_damage_+%", 50, 68]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon2": [6, 8, [["lightning_damage_+%", 69, 88]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon3": [5, 8, [["lightning_damage_+%", 89, 108]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon4": [4, 8, [["lightning_damage_+%", 109, 128]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon5": [3, 8, [["lightning_damage_+%", 129, 148]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon6": [2, 8, [["lightning_damage_+%", 149, 188]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon7": [1, 8, [["lightning_damage_+%", 189, 208]], [[47, 0]]], "LightningDamagePrefixOnTwoHandWeapon8": [0, 8, [["lightning_damage_+%", 209, 238]], [[47, 0]]], "ChaosDamagePrefixOnWeapon1": [7, 8, [["chaos_damage_+%", 25, 34]], [[48, 0]]], "ChaosDamagePrefixOnWeapon2": [6, 8, [["chaos_damage_+%", 35, 44]], [[48, 0]]], "ChaosDamagePrefixOnWeapon3": [5, 8, [["chaos_damage_+%", 45, 54]], [[48, 0]]], "ChaosDamagePrefixOnWeapon4": [4, 8, [["chaos_damage_+%", 55, 64]], [[48, 0]]], "ChaosDamagePrefixOnWeapon5": [3, 8, [["chaos_damage_+%", 65, 74]], [[48, 0]]], "ChaosDamagePrefixOnWeapon6": [2, 8, [["chaos_damage_+%", 75, 89]], [[48, 0]]], "ChaosDamagePrefixOnWeapon7": [1, 8, [["chaos_damage_+%", 90, 104]], [[48, 0]]], "ChaosDamagePrefixOnWeapon8": [0, 8, [["chaos_damage_+%", 105, 119]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon1": [7, 8, [["chaos_damage_+%", 50, 68]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon2": [6, 8, [["chaos_damage_+%", 69, 88]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon3": [5, 8, [["chaos_damage_+%", 89, 108]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon4": [4, 8, [["chaos_damage_+%", 109, 128]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon5": [3, 8, [["chaos_damage_+%", 129, 148]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon6": [2, 8, [["chaos_damage_+%", 149, 188]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon7": [1, 8, [["chaos_damage_+%", 189, 208]], [[48, 0]]], "ChaosDamagePrefixOnTwoHandWeapon8": [0, 8, [["chaos_damage_+%", 209, 238]], [[48, 0]]], "PhysicalDamagePrefixOnWeapon1": [7, 8, [["spell_physical_damage_+%", 25, 34]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon2": [6, 8, [["spell_physical_damage_+%", 35, 44]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon3": [5, 8, [["spell_physical_damage_+%", 45, 54]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon4": [4, 8, [["spell_physical_damage_+%", 55, 64]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon5": [3, 8, [["spell_physical_damage_+%", 65, 74]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon6": [2, 8, [["spell_physical_damage_+%", 75, 89]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon7": [1, 8, [["spell_physical_damage_+%", 90, 104]], [[49, 0]]], "PhysicalDamagePrefixOnWeapon8": [0, 8, [["spell_physical_damage_+%", 105, 119]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon1": [7, 8, [["spell_physical_damage_+%", 50, 68]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon2": [6, 8, [["spell_physical_damage_+%", 69, 88]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon3": [5, 8, [["spell_physical_damage_+%", 89, 108]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon4": [4, 8, [["spell_physical_damage_+%", 109, 128]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon5": [3, 8, [["spell_physical_damage_+%", 129, 148]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon6": [2, 8, [["spell_physical_damage_+%", 149, 188]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon7": [1, 8, [["spell_physical_damage_+%", 189, 208]], [[49, 0]]], "PhysicalDamagePrefixOnTwoHandWeapon8": [0, 8, [["spell_physical_damage_+%", 209, 238]], [[49, 0]]], "MoreSpellDamageOnWeapon1": [7, 8, [["wand_mod_all_spell_damage_+%_final", 20, 23]], [[50, 0]]], "MoreSpellDamageOnWeapon2": [6, 8, [["wand_mod_all_spell_damage_+%_final", 24, 26]], [[50, 0]]], "MoreSpellDamageOnWeapon3": [5, 8, [["wand_mod_all_spell_damage_+%_final", 27, 31]], [[50, 0]]], "MoreSpellDamageOnWeapon4": [4, 8, [["wand_mod_all_spell_damage_+%_final", 32, 36]], [[50, 0]]], "MoreSpellDamageOnWeapon5": [3, 8, [["wand_mod_all_spell_damage_+%_final", 37, 41]], [[50, 0]]], "MoreSpellDamageOnWeapon6": [2, 8, [["wand_mod_all_spell_damage_+%_final", 42, 46]], [[50, 0]]], "MoreSpellDamageOnWeapon7": [1, 8, [["wand_mod_all_spell_damage_+%_final", 47, 51]], [[50, 0]]], "MoreSpellDamageOnWeapon8": [0, 8, [["wand_mod_all_spell_damage_+%_final", 52, 57]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon1": [7, 8, [["staff_mod_all_spell_damage_+%_final", 32, 37]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon2": [6, 8, [["staff_mod_all_spell_damage_+%_final", 38, 43]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon3": [5, 8, [["staff_mod_all_spell_damage_+%_final", 44, 50]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon4": [4, 8, [["staff_mod_all_spell_damage_+%_final", 51, 57]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon5": [3, 8, [["staff_mod_all_spell_damage_+%_final", 58, 66]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon6": [2, 8, [["staff_mod_all_spell_damage_+%_final", 67, 76]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon7": [1, 8, [["staff_mod_all_spell_damage_+%_final", 77, 87]], [[50, 0]]], "MoreSpellDamageOnTwoHandWeapon8": [0, 8, [["staff_mod_all_spell_damage_+%_final", 88, 99]], [[50, 0]]], "MoreSpellDamageAndManaOnWeapon1": [6, 7, [["wand_mod_all_spell_damage_+%_final", 9, 10], ["base_maximum_mana", 17, 20]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon2": [5, 7, [["wand_mod_all_spell_damage_+%_final", 11, 12], ["base_maximum_mana", 21, 24]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon3": [4, 7, [["wand_mod_all_spell_damage_+%_final", 13, 15], ["base_maximum_mana", 25, 28]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon4": [3, 7, [["wand_mod_all_spell_damage_+%_final", 16, 18], ["base_maximum_mana", 29, 33]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon5": [2, 7, [["wand_mod_all_spell_damage_+%_final", 19, 21], ["base_maximum_mana", 34, 37]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon6": [1, 7, [["wand_mod_all_spell_damage_+%_final", 22, 24], ["base_maximum_mana", 38, 41]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnWeapon7": [0, 7, [["wand_mod_all_spell_damage_+%_final", 25, 28], ["base_maximum_mana", 42, 45]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon1": [6, 7, [["staff_mod_all_spell_damage_+%_final", 11, 14], ["base_maximum_mana", 34, 40]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon2": [5, 7, [["staff_mod_all_spell_damage_+%_final", 15, 18], ["base_maximum_mana", 41, 48]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon3": [4, 7, [["staff_mod_all_spell_damage_+%_final", 19, 21], ["base_maximum_mana", 49, 56]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon4": [3, 7, [["staff_mod_all_spell_damage_+%_final", 22, 25], ["base_maximum_mana", 57, 66]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon5": [2, 7, [["staff_mod_all_spell_damage_+%_final", 26, 30], ["base_maximum_mana", 67, 74]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon6": [1, 7, [["staff_mod_all_spell_damage_+%_final", 31, 34], ["base_maximum_mana", 75, 82]], [[50, 0], [12, 1]]], "MoreSpellDamageAndManaOnTwoHandWeapon7": [0, 7, [["staff_mod_all_spell_damage_+%_final", 35, 40], ["base_maximum_mana", 83, 90]], [[50, 0], [12, 1]]], "MoreSpellDamageOnFocus1": [4, 5, [["foci_mod_all_spell_damage_+%_final", 10, 12]], [[50, 0]]], "MoreSpellDamageOnFocus2": [3, 5, [["foci_mod_all_spell_damage_+%_final", 13, 15]], [[50, 0]]], "MoreSpellDamageOnFocus3": [2, 5, [["foci_mod_all_spell_damage_+%_final", 16, 17]], [[50, 0]]], "MoreSpellDamageOnFocus4": [1, 5, [["foci_mod_all_spell_damage_+%_final", 18, 19]], [[50, 0]]], "MoreSpellDamageOnFocus5": [0, 5, [["foci_mod_all_spell_damage_+%_final", 20, 21]], [[50, 0]]], "TrapCooldownRecoveryWeapon1": [2, 3, [["placing_traps_cooldown_recovery_+%", 15, 23]], [[51, 0]]], "TrapCooldownRecoveryWeapon2": [1, 3, [["placing_traps_cooldown_recovery_+%", 24, 31]], [[51, 0]]], "TrapCooldownRecoveryWeapon3": [0, 3, [["placing_traps_cooldown_recovery_+%", 32, 38]], [[51, 0]]], "GlobalSpellGemsLevel1": [2, 3, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "GlobalSpellGemsLevel2": [1, 3, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "GlobalSpellGemsLevel3": [0, 3, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "GlobalSpellGemsLevelWeapon1": [3, 4, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "GlobalSpellGemsLevelWeapon2": [2, 4, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "GlobalSpellGemsLevelWeapon3": [1, 4, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "GlobalSpellGemsLevelWeapon4": [0, 4, [["spell_skill_gem_level_+", 4, 4]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeapon1": [3, 4, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeapon2": [2, 4, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeapon3": [1, 4, [["spell_skill_gem_level_+", 4, 4]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeapon4": [0, 4, [["spell_skill_gem_level_+", 5, 6]], [[52, 0]]], "GlobalFireSpellGemsLevel1_": [2, 3, [["fire_spell_skill_gem_level_+", 1, 1]], [[53, 0]]], "GlobalFireSpellGemsLevel2": [1, 3, [["fire_spell_skill_gem_level_+", 2, 2]], [[53, 0]]], "GlobalFireSpellGemsLevel3": [0, 3, [["fire_spell_skill_gem_level_+", 3, 3]], [[53, 0]]], "GlobalFireSpellGemsLevelWeapon1": [4, 5, [["fire_spell_skill_gem_level_+", 1, 1]], [[53, 0]]], "GlobalFireSpellGemsLevelWeapon2": [3, 5, [["fire_spell_skill_gem_level_+", 2, 2]], [[53, 0]]], "GlobalFireSpellGemsLevelWeapon3": [2, 5, [["fire_spell_skill_gem_level_+", 3, 3]], [[53, 0]]], "GlobalFireSpellGemsLevelWeapon4": [1, 5, [["fire_spell_skill_gem_level_+", 4, 4]], [[53, 0]]], "GlobalFireSpellGemsLevelWeapon5": [0, 5, [["fire_spell_skill_gem_level_+", 5, 5]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeapon1": [4, 5, [["fire_spell_skill_gem_level_+", 1, 1]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeapon2": [3, 5, [["fire_spell_skill_gem_level_+", 2, 2]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeapon3": [2, 5, [["fire_spell_skill_gem_level_+", 3, 4]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeapon4": [1, 5, [["fire_spell_skill_gem_level_+", 5, 6]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeapon5": [0, 5, [["fire_spell_skill_gem_level_+", 7, 7]], [[53, 0]]], "GlobalColdSpellGemsLevel1_": [2, 3, [["cold_spell_skill_gem_level_+", 1, 1]], [[54, 0]]], "GlobalColdSpellGemsLevel2": [1, 3, [["cold_spell_skill_gem_level_+", 2, 2]], [[54, 0]]], "GlobalColdSpellGemsLevel3": [0, 3, [["cold_spell_skill_gem_level_+", 3, 3]], [[54, 0]]], "GlobalColdSpellGemsLevelWeapon1": [4, 5, [["cold_spell_skill_gem_level_+", 1, 1]], [[54, 0]]], "GlobalColdSpellGemsLevelWeapon2": [3, 5, [["cold_spell_skill_gem_level_+", 2, 2]], [[54, 0]]], "GlobalColdSpellGemsLevelWeapon3": [2, 5, [["cold_spell_skill_gem_level_+", 3, 3]], [[54, 0]]], "GlobalColdSpellGemsLevelWeapon4": [1, 5, [["cold_spell_skill_gem_level_+", 4, 4]], [[54, 0]]], "GlobalColdSpellGemsLevelWeapon5": [0, 5, [["cold_spell_skill_gem_level_+", 5, 5]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeapon1": [4, 5, [["cold_spell_skill_gem_level_+", 1, 1]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeapon2": [3, 5, [["cold_spell_skill_gem_level_+", 2, 2]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeapon3": [2, 5, [["cold_spell_skill_gem_level_+", 3, 4]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeapon4": [1, 5, [["cold_spell_skill_gem_level_+", 5, 6]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeapon5": [0, 5, [["cold_spell_skill_gem_level_+", 7, 7]], [[54, 0]]], "GlobalLightningSpellGemsLevel1": [2, 3, [["lightning_spell_skill_gem_level_+", 1, 1]], [[55, 0]]], "GlobalLightningSpellGemsLevel2": [1, 3, [["lightning_spell_skill_gem_level_+", 2, 2]], [[55, 0]]], "GlobalLightningSpellGemsLevel3": [0, 3, [["lightning_spell_skill_gem_level_+", 3, 3]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeapon1": [4, 5, [["lightning_spell_skill_gem_level_+", 1, 1]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeapon2": [3, 5, [["lightning_spell_skill_gem_level_+", 2, 2]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeapon3": [2, 5, [["lightning_spell_skill_gem_level_+", 3, 3]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeapon4": [1, 5, [["lightning_spell_skill_gem_level_+", 4, 4]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeapon5": [0, 5, [["lightning_spell_skill_gem_level_+", 5, 5]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeapon1": [4, 5, [["lightning_spell_skill_gem_level_+", 1, 1]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeapon2": [3, 5, [["lightning_spell_skill_gem_level_+", 2, 2]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeapon3": [2, 5, [["lightning_spell_skill_gem_level_+", 3, 4]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeapon4": [1, 5, [["lightning_spell_skill_gem_level_+", 5, 6]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeapon5": [0, 5, [["lightning_spell_skill_gem_level_+", 7, 7]], [[55, 0]]], "GlobalChaosSpellGemsLevel1": [2, 3, [["chaos_spell_skill_gem_level_+", 1, 1]], [[56, 0]]], "GlobalChaosSpellGemsLevel2": [1, 3, [["chaos_spell_skill_gem_level_+", 2, 2]], [[56, 0]]], "GlobalChaosSpellGemsLevel3": [0, 3, [["chaos_spell_skill_gem_level_+", 3, 3]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeapon1": [4, 5, [["chaos_spell_skill_gem_level_+", 1, 1]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeapon2": [3, 5, [["chaos_spell_skill_gem_level_+", 2, 2]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeapon3": [2, 5, [["chaos_spell_skill_gem_level_+", 3, 3]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeapon4": [1, 5, [["chaos_spell_skill_gem_level_+", 4, 4]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeapon5": [0, 5, [["chaos_spell_skill_gem_level_+", 5, 5]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeapon1": [4, 5, [["chaos_spell_skill_gem_level_+", 1, 1]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeapon2": [3, 5, [["chaos_spell_skill_gem_level_+", 2, 2]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeapon3": [2, 5, [["chaos_spell_skill_gem_level_+", 3, 4]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeapon4": [1, 5, [["chaos_spell_skill_gem_level_+", 5, 6]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeapon5": [0, 5, [["chaos_spell_skill_gem_level_+", 7, 7]], [[56, 0]]], "GlobalPhysicalSpellGemsLevel1": [2, 3, [["physical_spell_skill_gem_level_+", 1, 1]], [[57, 0]]], "GlobalPhysicalSpellGemsLevel2": [1, 3, [["physical_spell_skill_gem_level_+", 2, 2]], [[57, 0]]], "GlobalPhysicalSpellGemsLevel3": [0, 3, [["physical_spell_skill_gem_level_+", 3, 3]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeapon1": [4, 5, [["physical_spell_skill_gem_level_+", 1, 1]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeapon2": [3, 5, [["physical_spell_skill_gem_level_+", 2, 2]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeapon3": [2, 5, [["physical_spell_skill_gem_level_+", 3, 3]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeapon4": [1, 5, [["physical_spell_skill_gem_level_+", 4, 4]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeapon5": [0, 5, [["physical_spell_skill_gem_level_+", 5, 5]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeapon1": [4, 5, [["physical_spell_skill_gem_level_+", 1, 1]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeapon2": [3, 5, [["physical_spell_skill_gem_level_+", 2, 2]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeapon3": [2, 5, [["physical_spell_skill_gem_level_+", 3, 4]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeapon4": [1, 5, [["physical_spell_skill_gem_level_+", 5, 6]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeapon5": [0, 5, [["physical_spell_skill_gem_level_+", 7, 7]], [[57, 0]]], "GlobalSpellGemsLevelFociPrefix1": [0, 1, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "GlobalSpellGemsLevelWeaponPrefix1": [2, 3, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "GlobalSpellGemsLevelWeaponPrefix2": [1, 3, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "GlobalSpellGemsLevelWeaponPrefix3": [0, 3, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeaponPrefix1": [3, 4, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeaponPrefix2": [2, 4, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeaponPrefix3": [1, 4, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "GlobalSpellGemsLevelTwoHandWeaponPrefix4": [0, 4, [["spell_skill_gem_level_+", 4, 4]], [[52, 0]]], "GlobalFireSpellGemsLevelWeaponPrefix1": [3, 4, [["fire_spell_skill_gem_level_+", 1, 1]], [[53, 0]]], "GlobalFireSpellGemsLevelWeaponPrefix2": [2, 4, [["fire_spell_skill_gem_level_+", 2, 2]], [[53, 0]]], "GlobalFireSpellGemsLevelWeaponPrefix3": [1, 4, [["fire_spell_skill_gem_level_+", 3, 3]], [[53, 0]]], "GlobalFireSpellGemsLevelWeaponPrefix4": [0, 4, [["fire_spell_skill_gem_level_+", 4, 4]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeaponPrefix1": [4, 5, [["fire_spell_skill_gem_level_+", 1, 1]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeaponPrefix2": [3, 5, [["fire_spell_skill_gem_level_+", 2, 2]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeaponPrefix3": [2, 5, [["fire_spell_skill_gem_level_+", 3, 3]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeaponPrefix4": [1, 5, [["fire_spell_skill_gem_level_+", 4, 4]], [[53, 0]]], "GlobalFireSpellGemsLevelTwoHandWeaponPrefix5": [0, 5, [["fire_spell_skill_gem_level_+", 5, 5]], [[53, 0]]], "GlobalColdSpellGemsLevelWeaponPrefix1": [3, 4, [["cold_spell_skill_gem_level_+", 1, 1]], [[54, 0]]], "GlobalColdSpellGemsLevelWeaponPrefix2": [2, 4, [["cold_spell_skill_gem_level_+", 2, 2]], [[54, 0]]], "GlobalColdSpellGemsLevelWeaponPrefix3": [1, 4, [["cold_spell_skill_gem_level_+", 3, 3]], [[54, 0]]], "GlobalColdSpellGemsLevelWeaponPrefix4": [0, 4, [["cold_spell_skill_gem_level_+", 4, 4]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeaponPrefix1": [4, 5, [["cold_spell_skill_gem_level_+", 1, 1]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeaponPrefix2": [3, 5, [["cold_spell_skill_gem_level_+", 2, 2]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeaponPrefix3": [2, 5, [["cold_spell_skill_gem_level_+", 3, 3]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeaponPrefix4": [1, 5, [["cold_spell_skill_gem_level_+", 4, 4]], [[54, 0]]], "GlobalColdSpellGemsLevelTwoHandWeaponPrefix5": [0, 5, [["cold_spell_skill_gem_level_+", 5, 5]], [[54, 0]]], "GlobalLightningSpellGemsLevelWeaponPrefix1": [3, 4, [["lightning_spell_skill_gem_level_+", 1, 1]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeaponPrefix2": [2, 4, [["lightning_spell_skill_gem_level_+", 2, 2]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeaponPrefix3": [1, 4, [["lightning_spell_skill_gem_level_+", 3, 3]], [[55, 0]]], "GlobalLightningSpellGemsLevelWeaponPrefix4": [0, 4, [["lightning_spell_skill_gem_level_+", 4, 4]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeaponPrefix1": [4, 5, [["lightning_spell_skill_gem_level_+", 1, 1]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeaponPrefix2": [3, 5, [["lightning_spell_skill_gem_level_+", 2, 2]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeaponPrefix3": [2, 5, [["lightning_spell_skill_gem_level_+", 3, 3]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeaponPrefix4": [1, 5, [["lightning_spell_skill_gem_level_+", 4, 4]], [[55, 0]]], "GlobalLightningSpellGemsLevelTwoHandWeaponPrefix5": [0, 5, [["lightning_spell_skill_gem_level_+", 5, 5]], [[55, 0]]], "GlobalChaosSpellGemsLevelWeaponPrefix1": [3, 4, [["chaos_spell_skill_gem_level_+", 1, 1]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeaponPrefix2": [2, 4, [["chaos_spell_skill_gem_level_+", 2, 2]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeaponPrefix3": [1, 4, [["chaos_spell_skill_gem_level_+", 3, 3]], [[56, 0]]], "GlobalChaosSpellGemsLevelWeaponPrefix4": [0, 4, [["chaos_spell_skill_gem_level_+", 4, 4]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeaponPrefix1": [4, 5, [["chaos_spell_skill_gem_level_+", 1, 1]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeaponPrefix2": [3, 5, [["chaos_spell_skill_gem_level_+", 2, 2]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeaponPrefix3": [2, 5, [["chaos_spell_skill_gem_level_+", 3, 3]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeaponPrefix4": [1, 5, [["chaos_spell_skill_gem_level_+", 4, 4]], [[56, 0]]], "GlobalChaosSpellGemsLevelTwoHandWeaponPrefix5": [0, 5, [["chaos_spell_skill_gem_level_+", 5, 5]], [[56, 0]]], "GlobalPhysicalSpellGemsLevelWeaponPrefix1": [3, 4, [["physical_spell_skill_gem_level_+", 1, 1]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeaponPrefix2": [2, 4, [["physical_spell_skill_gem_level_+", 2, 2]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeaponPrefix3": [1, 4, [["physical_spell_skill_gem_level_+", 3, 3]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelWeaponPrefix4": [0, 4, [["physical_spell_skill_gem_level_+", 4, 4]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeaponPrefix1": [4, 5, [["physical_spell_skill_gem_level_+", 1, 1]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeaponPrefix2": [3, 5, [["physical_spell_skill_gem_level_+", 2, 2]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeaponPrefix3": [2, 5, [["physical_spell_skill_gem_level_+", 3, 3]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeaponPrefix4": [1, 5, [["physical_spell_skill_gem_level_+", 4, 4]], [[57, 0]]], "GlobalPhysicalSpellGemsLevelTwoHandWeaponPrefix5": [0, 5, [["physical_spell_skill_gem_level_+", 5, 5]], [[57, 0]]], "GlobalMinionSpellSkillGemLevelWeaponPrefix1": [3, 4, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeaponPrefix2": [2, 4, [["minion_skill_gem_level_+", 2, 2]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeaponPrefix3": [1, 4, [["minion_skill_gem_level_+", 3, 3]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeaponPrefix4": [0, 4, [["minion_skill_gem_level_+", 4, 4]], [[58, 0]]], "GlobalMinionSpellSkillGemLevel1": [2, 3, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "GlobalMinionSpellSkillGemLevel2": [1, 3, [["minion_skill_gem_level_+", 2, 2]], [[58, 0]]], "GlobalMinionSpellSkillGemLevel3": [0, 3, [["minion_skill_gem_level_+", 3, 3]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeapon1": [4, 5, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeapon2": [3, 5, [["minion_skill_gem_level_+", 2, 2]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeapon3": [2, 5, [["minion_skill_gem_level_+", 3, 3]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeapon4": [1, 5, [["minion_skill_gem_level_+", 4, 4]], [[58, 0]]], "GlobalMinionSpellSkillGemLevelWeapon5": [0, 5, [["minion_skill_gem_level_+", 5, 5]], [[58, 0]]], "GlobalTrapSkillGemLevel1": [2, 3, [["trap_skill_gem_level_+", 1, 1]], [[59, 0]]], "GlobalTrapSkillGemLevel2": [1, 3, [["trap_skill_gem_level_+", 2, 2]], [[59, 0]]], "GlobalTrapSkillGemLevel3": [0, 3, [["trap_skill_gem_level_+", 3, 3]], [[59, 0]]], "GlobalTrapSkillGemLevelWeapon1": [4, 5, [["trap_skill_gem_level_+", 1, 1]], [[59, 0]]], "GlobalTrapSkillGemLevelWeapon2": [3, 5, [["trap_skill_gem_level_+", 2, 2]], [[59, 0]]], "GlobalTrapSkillGemLevelWeapon3": [2, 5, [["trap_skill_gem_level_+", 3, 3]], [[59, 0]]], "GlobalTrapSkillGemLevelWeapon4": [1, 5, [["trap_skill_gem_level_+", 4, 4]], [[59, 0]]], "GlobalTrapSkillGemLevelWeapon5": [0, 5, [["trap_skill_gem_level_+", 5, 5]], [[59, 0]]], "GlobalMeleeSkillGemLevel1": [2, 3, [["melee_skill_gem_level_+", 1, 1]], [[60, 0]]], "GlobalMeleeSkillGemLevel2": [1, 3, [["melee_skill_gem_level_+", 2, 2]], [[60, 0]]], "GlobalMeleeSkillGemLevel3": [0, 3, [["melee_skill_gem_level_+", 3, 3]], [[60, 0]]], "GlobalMeleeSkillGemLevelWeapon1": [4, 5, [["melee_skill_gem_level_+", 1, 1]], [[60, 0]]], "GlobalMeleeSkillGemLevelWeapon2": [3, 5, [["melee_skill_gem_level_+", 1, 1]], [[60, 0]]], "GlobalMeleeSkillGemLevelWeapon3": [2, 5, [["melee_skill_gem_level_+", 2, 2]], [[60, 0]]], "GlobalMeleeSkillGemLevelWeapon4": [1, 5, [["melee_skill_gem_level_+", 3, 3]], [[60, 0]]], "GlobalMeleeSkillGemLevelWeapon5": [0, 5, [["melee_skill_gem_level_+", 4, 4]], [[60, 0]]], "GlobalMeleeSkillGemLevelTwoHandWeapon1": [4, 5, [["melee_skill_gem_level_+", 2, 2]], [[60, 0]]], "GlobalMeleeSkillGemLevelTwoHandWeapon2": [3, 5, [["melee_skill_gem_level_+", 2, 2]], [[60, 0]]], "GlobalMeleeSkillGemLevelTwoHandWeapon3": [2, 5, [["melee_skill_gem_level_+", 3, 3]], [[60, 0]]], "GlobalMeleeSkillGemLevelTwoHandWeapon4": [1, 5, [["melee_skill_gem_level_+", 4, 4]], [[60, 0]]], "GlobalMeleeSkillGemLevelTwoHandWeapon5": [0, 5, [["melee_skill_gem_level_+", 5, 5]], [[60, 0]]], "GlobalProjectileSkillGemLevel1": [2, 3, [["projectile_skill_gem_level_+", 1, 1]], [[61, 0]]], "GlobalProjectileSkillGemLevel2": [1, 3, [["projectile_skill_gem_level_+", 2, 2]], [[61, 0]]], "GlobalProjectileSkillGemLevel3": [0, 3, [["projectile_skill_gem_level_+", 3, 3]], [[61, 0]]], "GlobalProjectileSkillGemLevelWeapon1": [4, 5, [["projectile_skill_gem_level_+", 1, 1]], [[61, 0]]], "GlobalProjectileSkillGemLevelWeapon2": [3, 5, [["projectile_skill_gem_level_+", 1, 1]], [[61, 0]]], "GlobalProjectileSkillGemLevelWeapon3": [2, 5, [["projectile_skill_gem_level_+", 2, 2]], [[61, 0]]], "GlobalProjectileSkillGemLevelWeapon4": [1, 5, [["projectile_skill_gem_level_+", 3, 3]], [[61, 0]]], "GlobalProjectileSkillGemLevelWeapon5": [0, 5, [["projectile_skill_gem_level_+", 4, 4]], [[61, 0]]], "GlobalProjectileSkillGemLevelTwoHandWeapon1": [4, 5, [["projectile_skill_gem_level_+", 2, 2]], [[61, 0]]], "GlobalProjectileSkillGemLevelTwoHandWeapon2": [3, 5, [["projectile_skill_gem_level_+", 2, 2]], [[61, 0]]], "GlobalProjectileSkillGemLevelTwoHandWeapon3": [2, 5, [["projectile_skill_gem_level_+", 3, 3]], [[61, 0]]], "GlobalProjectileSkillGemLevelTwoHandWeapon4": [1, 5, [["projectile_skill_gem_level_+", 4, 4]], [[61, 0]]], "GlobalProjectileSkillGemLevelTwoHandWeapon5": [0, 5, [["projectile_skill_gem_level_+", 5, 5]], [[61, 0]]], "LifeRegeneration1": [10, 11, [["base_life_regeneration_rate_per_minute", 60, 120]], [[62]]], "LifeRegeneration2": [9, 11, [["base_life_regeneration_rate_per_minute", 126, 180]], [[62]]], "LifeRegeneration3": [8, 11, [["base_life_regeneration_rate_per_minute", 186, 240]], [[62]]], "LifeRegeneration4": [7, 11, [["base_life_regeneration_rate_per_minute", 246, 360]], [[62]]], "LifeRegeneration5": [6, 11, [["base_life_regeneration_rate_per_minute", 366, 540]], [[62]]], "LifeRegeneration6": [5, 11, [["base_life_regeneration_rate_per_minute", 546, 780]], [[62]]], "LifeRegeneration7": [4, 11, [["base_life_regeneration_rate_per_minute", 786, 1080]], [[62]]], "LifeRegeneration8_": [3, 11, [["base_life_regeneration_rate_per_minute", 1086, 1380]], [[62]]], "LifeRegeneration9": [2, 11, [["base_life_regeneration_rate_per_minute", 1386, 1740]], [[62]]], "LifeRegeneration10__": [1, 11, [["base_life_regeneration_rate_per_minute", 1746, 1980]], [[62]]], "LifeRegeneration11____": [0, 11, [["base_life_regeneration_rate_per_minute", 1986, 2160]], [[62]]], "NearbyAlliesLifeRegeneration1": [9, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 60, 120]], [[63]]], "NearbyAlliesLifeRegeneration2": [8, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 126, 180]], [[63]]], "NearbyAlliesLifeRegeneration3": [7, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 186, 240]], [[63]]], "NearbyAlliesLifeRegeneration4": [6, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 246, 360]], [[63]]], "NearbyAlliesLifeRegeneration5": [5, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 366, 540]], [[63]]], "NearbyAlliesLifeRegeneration6": [4, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 546, 780]], [[63]]], "NearbyAlliesLifeRegeneration7": [3, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 786, 1080]], [[63]]], "NearbyAlliesLifeRegeneration8": [2, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 1086, 1380]], [[63]]], "NearbyAlliesLifeRegeneration9": [1, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 1386, 1740]], [[63]]], "NearbyAlliesLifeRegeneration10": [0, 10, [["allies_in_presence_life_regeneration_rate_per_minute", 1746, 1980]], [[63]]], "ManaRegeneration1": [5, 6, [["mana_regeneration_rate_+%", 10, 19]], [[64, 0]]], "ManaRegeneration2": [4, 6, [["mana_regeneration_rate_+%", 20, 29]], [[64, 0]]], "ManaRegeneration3": [3, 6, [["mana_regeneration_rate_+%", 30, 39]], [[64, 0]]], "ManaRegeneration4": [2, 6, [["mana_regeneration_rate_+%", 40, 49]], [[64, 0]]], "ManaRegeneration5": [1, 6, [["mana_regeneration_rate_+%", 50, 59]], [[64, 0]]], "ManaRegeneration6": [0, 6, [["mana_regeneration_rate_+%", 60, 69]], [[64, 0]]], "ManaRegenerationTwoHand1": [5, 6, [["mana_regeneration_rate_+%", 15, 29]], [[64, 0]]], "ManaRegenerationTwoHand2": [4, 6, [["mana_regeneration_rate_+%", 30, 44]], [[64, 0]]], "ManaRegenerationTwoHand3": [3, 6, [["mana_regeneration_rate_+%", 45, 59]], [[64, 0]]], "ManaRegenerationTwoHand4": [2, 6, [["mana_regeneration_rate_+%", 60, 74]], [[64, 0]]], "ManaRegenerationTwoHand5": [1, 6, [["mana_regeneration_rate_+%", 75, 89]], [[64, 0]]], "ManaRegenerationTwoHand6": [0, 6, [["mana_regeneration_rate_+%", 90, 104]], [[64, 0]]], "LifeLeech1": [4, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 500, 590]], [[65]]], "LifeLeech2": [3, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 600, 690]], [[65]]], "LifeLeech3": [2, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 700, 790]], [[65]]], "LifeLeech4": [1, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 800, 890]], [[65]]], "LifeLeech5": [0, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 900, 990]], [[65]]], "LifeLeechLocal1": [4, 5, [["local_life_leech_from_physical_damage_permyriad", 500, 590]], [[66]]], "LifeLeechLocal2": [3, 5, [["local_life_leech_from_physical_damage_permyriad", 600, 690]], [[66]]], "LifeLeechLocal3": [2, 5, [["local_life_leech_from_physical_damage_permyriad", 700, 790]], [[66]]], "LifeLeechLocal4": [1, 5, [["local_life_leech_from_physical_damage_permyriad", 800, 890]], [[66]]], "LifeLeechLocal5": [0, 5, [["local_life_leech_from_physical_damage_permyriad", 900, 990]], [[66]]], "ManaLeech1": [4, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 400, 490]], [[67]]], "ManaLeech2": [3, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 500, 590]], [[67]]], "ManaLeech3": [2, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 600, 690]], [[67]]], "ManaLeech4": [1, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 700, 790]], [[67]]], "ManaLeech5": [0, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 800, 890]], [[67]]], "ManaLeechLocal1": [4, 5, [["local_mana_leech_from_physical_damage_permyriad", 400, 490]], [[68]]], "ManaLeechLocal2": [3, 5, [["local_mana_leech_from_physical_damage_permyriad", 500, 590]], [[68]]], "ManaLeechLocal3": [2, 5, [["local_mana_leech_from_physical_damage_permyriad", 600, 690]], [[68]]], "ManaLeechLocal4": [1, 5, [["local_mana_leech_from_physical_damage_permyriad", 700, 790]], [[68]]], "ManaLeechLocal5": [0, 5, [["local_mana_leech_from_physical_damage_permyriad", 800, 890]], [[68]]], "LifeGainedFromEnemyDeath1": [7, 8, [["base_life_gained_on_enemy_death", 4, 6]], [[69, 0]]], "LifeGainedFromEnemyDeath2": [6, 8, [["base_life_gained_on_enemy_death", 7, 9]], [[69, 0]]], "LifeGainedFromEnemyDeath3": [5, 8, [["base_life_gained_on_enemy_death", 10, 18]], [[69, 0]]], "LifeGainedFromEnemyDeath4": [4, 8, [["base_life_gained_on_enemy_death", 19, 28]], [[69, 0]]], "LifeGainedFromEnemyDeath5": [3, 8, [["base_life_gained_on_enemy_death", 29, 40]], [[69, 0]]], "LifeGainedFromEnemyDeath6": [2, 8, [["base_life_gained_on_enemy_death", 41, 53]], [[69, 0]]], "LifeGainedFromEnemyDeath7": [1, 8, [["base_life_gained_on_enemy_death", 54, 68]], [[69, 0]]], "LifeGainedFromEnemyDeath8": [0, 8, [["base_life_gained_on_enemy_death", 69, 84]], [[69, 0]]], "ManaGainedFromEnemyDeath1": [7, 8, [["base_mana_gained_on_enemy_death", 2, 3]], [[70, 0]]], "ManaGainedFromEnemyDeath2": [6, 8, [["base_mana_gained_on_enemy_death", 4, 5]], [[70, 0]]], "ManaGainedFromEnemyDeath3": [5, 8, [["base_mana_gained_on_enemy_death", 6, 9]], [[70, 0]]], "ManaGainedFromEnemyDeath4": [4, 8, [["base_mana_gained_on_enemy_death", 10, 14]], [[70, 0]]], "ManaGainedFromEnemyDeath5": [3, 8, [["base_mana_gained_on_enemy_death", 15, 20]], [[70, 0]]], "ManaGainedFromEnemyDeath6": [2, 8, [["base_mana_gained_on_enemy_death", 21, 27]], [[70, 0]]], "ManaGainedFromEnemyDeath7": [1, 8, [["base_mana_gained_on_enemy_death", 28, 35]], [[70, 0]]], "ManaGainedFromEnemyDeath8": [0, 8, [["base_mana_gained_on_enemy_death", 36, 45]], [[70, 0]]], "LifeGainPerTarget1": [3, 4, [["base_life_gain_per_target", 2, 2]], [[71, 0]]], "LifeGainPerTarget2": [2, 4, [["base_life_gain_per_target", 3, 3]], [[71, 0]]], "LifeGainPerTarget3": [1, 4, [["base_life_gain_per_target", 4, 4]], [[71, 0]]], "LifeGainPerTarget4": [0, 4, [["base_life_gain_per_target", 5, 5]], [[71, 0]]], "LifeGainPerTargetLocal1": [3, 4, [["local_life_gain_per_target", 2, 2]], [[72, 0]]], "LifeGainPerTargetLocal2": [2, 4, [["local_life_gain_per_target", 3, 3]], [[72, 0]]], "LifeGainPerTargetLocal3": [1, 4, [["local_life_gain_per_target", 4, 4]], [[72, 0]]], "LifeGainPerTargetLocal4": [0, 4, [["local_life_gain_per_target", 5, 5]], [[72, 0]]], "IncreasedAttackSpeed1": [3, 4, [["attack_speed_+%", 5, 7]], [[73, 0]]], "IncreasedAttackSpeed2": [2, 4, [["attack_speed_+%", 8, 10]], [[73, 0]]], "IncreasedAttackSpeed3": [1, 4, [["attack_speed_+%", 11, 13]], [[73, 0]]], "IncreasedAttackSpeed4": [0, 4, [["attack_speed_+%", 14, 16]], [[73, 0]]], "LocalIncreasedAttackSpeed1": [7, 8, [["local_attack_speed_+%", 5, 7]], [[73, 0]]], "LocalIncreasedAttackSpeed2": [6, 8, [["local_attack_speed_+%", 8, 10]], [[73, 0]]], "LocalIncreasedAttackSpeed3": [5, 8, [["local_attack_speed_+%", 11, 13]], [[73, 0]]], "LocalIncreasedAttackSpeed4": [4, 8, [["local_attack_speed_+%", 14, 16]], [[73, 0]]], "LocalIncreasedAttackSpeed5": [3, 8, [["local_attack_speed_+%", 17, 19]], [[73, 0]]], "LocalIncreasedAttackSpeed6": [2, 8, [["local_attack_speed_+%", 20, 22]], [[73, 0]]], "LocalIncreasedAttackSpeed7": [1, 8, [["local_attack_speed_+%", 23, 25]], [[73, 0]]], "LocalIncreasedAttackSpeed8": [0, 8, [["local_attack_speed_+%", 26, 28]], [[73, 0]]], "NearbyAlliesIncreasedAttackSpeed1": [3, 4, [["allies_in_presence_attack_speed_+%", 5, 7]], [[74, 0]]], "NearbyAlliesIncreasedAttackSpeed2": [2, 4, [["allies_in_presence_attack_speed_+%", 8, 10]], [[74, 0]]], "NearbyAlliesIncreasedAttackSpeed3": [1, 4, [["allies_in_presence_attack_speed_+%", 11, 13]], [[74, 0]]], "NearbyAlliesIncreasedAttackSpeed4": [0, 4, [["allies_in_presence_attack_speed_+%", 14, 16]], [[74, 0]]], "IncreasedCastSpeed1": [6, 7, [["base_cast_speed_+%", 9, 12]], [[75, 0]]], "IncreasedCastSpeed2": [5, 7, [["base_cast_speed_+%", 13, 15]], [[75, 0]]], "IncreasedCastSpeed3": [4, 7, [["base_cast_speed_+%", 16, 18]], [[75, 0]]], "IncreasedCastSpeed4": [3, 7, [["base_cast_speed_+%", 19, 21]], [[75, 0]]], "IncreasedCastSpeed5": [2, 7, [["base_cast_speed_+%", 22, 24]], [[75, 0]]], "IncreasedCastSpeed6": [1, 7, [["base_cast_speed_+%", 25, 27]], [[75, 0]]], "IncreasedCastSpeed7": [0, 7, [["base_cast_speed_+%", 28, 30]], [[75, 0]]], "IncreasedCastSpeedTwoHand1_": [6, 7, [["base_cast_speed_+%", 14, 18]], [[75, 0]]], "IncreasedCastSpeedTwoHand2": [5, 7, [["base_cast_speed_+%", 19, 23]], [[75, 0]]], "IncreasedCastSpeedTwoHand3": [4, 7, [["base_cast_speed_+%", 24, 28]], [[75, 0]]], "IncreasedCastSpeedTwoHand4": [3, 7, [["base_cast_speed_+%", 29, 33]], [[75, 0]]], "IncreasedCastSpeedTwoHand5": [2, 7, [["base_cast_speed_+%", 34, 37]], [[75, 0]]], "IncreasedCastSpeedTwoHand6": [1, 7, [["base_cast_speed_+%", 38, 42]], [[75, 0]]], "IncreasedCastSpeedTwoHand7": [0, 7, [["base_cast_speed_+%", 43, 48]], [[75, 0]]], "NearbyAlliesIncreasedCastSpeed1": [3, 4, [["allies_in_presence_cast_speed_+%", 5, 8]], [[76, 0]]], "NearbyAlliesIncreasedCastSpeed2": [2, 4, [["allies_in_presence_cast_speed_+%", 9, 12]], [[76, 0]]], "NearbyAlliesIncreasedCastSpeed3": [1, 4, [["allies_in_presence_cast_speed_+%", 13, 16]], [[76, 0]]], "NearbyAlliesIncreasedCastSpeed4": [0, 4, [["allies_in_presence_cast_speed_+%", 17, 20]], [[76, 0]]], "IncreasedAccuracy1": [8, 9, [["accuracy_rating", 11, 32]], [[42, 0]]], "IncreasedAccuracy2": [7, 9, [["accuracy_rating", 33, 60]], [[42, 0]]], "IncreasedAccuracy3": [6, 9, [["accuracy_rating", 61, 84]], [[42, 0]]], "IncreasedAccuracy4": [5, 9, [["accuracy_rating", 85, 123]], [[42, 0]]], "IncreasedAccuracy5": [4, 9, [["accuracy_rating", 124, 167]], [[42, 0]]], "IncreasedAccuracy6": [3, 9, [["accuracy_rating", 168, 236]], [[42, 0]]], "IncreasedAccuracy7": [2, 9, [["accuracy_rating", 237, 346]], [[42, 0]]], "IncreasedAccuracy8": [1, 9, [["accuracy_rating", 347, 450]], [[42, 0]]], "IncreasedAccuracy9": [0, 9, [["accuracy_rating", 451, 550]], [[42, 0]]], "LocalIncreasedAccuracy1": [9, 10, [["local_accuracy_rating", 11, 32]], [[42, 0]]], "LocalIncreasedAccuracy2": [8, 10, [["local_accuracy_rating", 33, 60]], [[42, 0]]], "LocalIncreasedAccuracy3": [7, 10, [["local_accuracy_rating", 61, 84]], [[42, 0]]], "LocalIncreasedAccuracy4": [6, 10, [["local_accuracy_rating", 85, 123]], [[42, 0]]], "LocalIncreasedAccuracy5": [5, 10, [["local_accuracy_rating", 124, 167]], [[42, 0]]], "LocalIncreasedAccuracy6": [4, 10, [["local_accuracy_rating", 168, 236]], [[42, 0]]], "LocalIncreasedAccuracy7": [3, 10, [["local_accuracy_rating", 237, 346]], [[42, 0]]], "LocalIncreasedAccuracy8": [2, 10, [["local_accuracy_rating", 347, 450]], [[42, 0]]], "LocalIncreasedAccuracy9_": [1, 10, [["local_accuracy_rating", 451, 550]], [[42, 0]]], "LocalIncreasedAccuracy10": [0, 10, [["local_accuracy_rating", 551, 650]], [[42, 0]]], "NearbyAlliesIncreasedAccuracy1": [7, 8, [["allies_in_presence_accuracy_rating", 11, 32]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy2": [6, 8, [["allies_in_presence_accuracy_rating", 33, 60]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy3": [5, 8, [["allies_in_presence_accuracy_rating", 61, 84]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy4": [4, 8, [["allies_in_presence_accuracy_rating", 85, 123]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy5": [3, 8, [["allies_in_presence_accuracy_rating", 124, 167]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy6": [2, 8, [["allies_in_presence_accuracy_rating", 168, 236]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy7": [1, 8, [["allies_in_presence_accuracy_rating", 237, 346]], [[77, 0]]], "NearbyAlliesIncreasedAccuracy8": [0, 8, [["allies_in_presence_accuracy_rating", 347, 450]], [[77, 0]]], "CriticalStrikeChance1": [5, 6, [["critical_strike_chance_+%", 10, 14]], [[78, 0]]], "CriticalStrikeChance2": [4, 6, [["critical_strike_chance_+%", 15, 19]], [[78, 0]]], "CriticalStrikeChance3": [3, 6, [["critical_strike_chance_+%", 20, 24]], [[78, 0]]], "CriticalStrikeChance4": [2, 6, [["critical_strike_chance_+%", 25, 29]], [[78, 0]]], "CriticalStrikeChance5": [1, 6, [["critical_strike_chance_+%", 30, 34]], [[78, 0]]], "CriticalStrikeChance6": [0, 6, [["critical_strike_chance_+%", 35, 40]], [[78, 0]]], "LocalCriticalStrikeChance1": [5, 6, [["local_critical_strike_chance", 101, 150]], [[79]]], "LocalCriticalStrikeChance2": [4, 6, [["local_critical_strike_chance", 151, 210]], [[79]]], "LocalCriticalStrikeChance3": [3, 6, [["local_critical_strike_chance", 211, 270]], [[79]]], "LocalCriticalStrikeChance4": [2, 6, [["local_critical_strike_chance", 311, 380]], [[79]]], "LocalCriticalStrikeChance5": [1, 6, [["local_critical_strike_chance", 381, 440]], [[79]]], "LocalCriticalStrikeChance6": [0, 6, [["local_critical_strike_chance", 441, 500]], [[79]]], "LocalIncreasedCriticalStrikeChance1": [5, 6, [["local_critical_strike_chance_+%", 10, 16]], [[78, 0]]], "LocalIncreasedCriticalStrikeChance2": [4, 6, [["local_critical_strike_chance_+%", 17, 26]], [[78, 0]]], "LocalIncreasedCriticalStrikeChance3": [3, 6, [["local_critical_strike_chance_+%", 27, 36]], [[78, 0]]], "LocalIncreasedCriticalStrikeChance4": [2, 6, [["local_critical_strike_chance_+%", 37, 46]], [[78, 0]]], "LocalIncreasedCriticalStrikeChance5": [1, 6, [["local_critical_strike_chance_+%", 47, 56]], [[78, 0]]], "LocalIncreasedCriticalStrikeChance6": [0, 6, [["local_critical_strike_chance_+%", 57, 66]], [[78, 0]]], "SpellCriticalStrikeChance1": [5, 6, [["spell_critical_strike_chance_+%", 27, 33]], [[80, 0]]], "SpellCriticalStrikeChance2": [4, 6, [["spell_critical_strike_chance_+%", 34, 39]], [[80, 0]]], "SpellCriticalStrikeChance3": [3, 6, [["spell_critical_strike_chance_+%", 40, 46]], [[80, 0]]], "SpellCriticalStrikeChance4": [2, 6, [["spell_critical_strike_chance_+%", 47, 53]], [[80, 0]]], "SpellCriticalStrikeChance5": [1, 6, [["spell_critical_strike_chance_+%", 54, 59]], [[80, 0]]], "SpellCriticalStrikeChance6_": [0, 6, [["spell_critical_strike_chance_+%", 60, 73]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand1": [5, 6, [["spell_critical_strike_chance_+%", 40, 49]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand2": [4, 6, [["spell_critical_strike_chance_+%", 50, 59]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand3": [3, 6, [["spell_critical_strike_chance_+%", 60, 69]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand4": [2, 6, [["spell_critical_strike_chance_+%", 70, 79]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand5": [1, 6, [["spell_critical_strike_chance_+%", 80, 89]], [[80, 0]]], "SpellCriticalStrikeChanceTwoHand6": [0, 6, [["spell_critical_strike_chance_+%", 90, 109]], [[80, 0]]], "AttackCriticalStrikeChance1": [5, 6, [["attack_critical_strike_chance_+%", 10, 14]], [[81, 0]]], "AttackCriticalStrikeChance2": [4, 6, [["attack_critical_strike_chance_+%", 15, 19]], [[81, 0]]], "AttackCriticalStrikeChance3": [3, 6, [["attack_critical_strike_chance_+%", 20, 24]], [[81, 0]]], "AttackCriticalStrikeChance4": [2, 6, [["attack_critical_strike_chance_+%", 25, 29]], [[81, 0]]], "AttackCriticalStrikeChance5": [1, 6, [["attack_critical_strike_chance_+%", 30, 34]], [[81, 0]]], "AttackCriticalStrikeChance6": [0, 6, [["attack_critical_strike_chance_+%", 35, 38]], [[81, 0]]], "NearbyAlliesCriticalStrikeChance1": [5, 6, [["allies_in_presence_critical_strike_chance_+%", 10, 14]], [[82, 0]]], "NearbyAlliesCriticalStrikeChance2": [4, 6, [["allies_in_presence_critical_strike_chance_+%", 15, 19]], [[82, 0]]], "NearbyAlliesCriticalStrikeChance3": [3, 6, [["allies_in_presence_critical_strike_chance_+%", 20, 24]], [[82, 0]]], "NearbyAlliesCriticalStrikeChance4": [2, 6, [["allies_in_presence_critical_strike_chance_+%", 25, 29]], [[82, 0]]], "NearbyAlliesCriticalStrikeChance5": [1, 6, [["allies_in_presence_critical_strike_chance_+%", 30, 34]], [[82, 0]]], "NearbyAlliesCriticalStrikeChance6": [0, 6, [["allies_in_presence_critical_strike_chance_+%", 35, 38]], [[82, 0]]], "CriticalMultiplier1": [5, 6, [["base_critical_strike_multiplier_+", 10, 14]], [[83, 0]]], "CriticalMultiplier2": [4, 6, [["base_critical_strike_multiplier_+", 15, 19]], [[83, 0]]], "CriticalMultiplier3": [3, 6, [["base_critical_strike_multiplier_+", 20, 24]], [[83, 0]]], "CriticalMultiplier4": [2, 6, [["base_critical_strike_multiplier_+", 25, 29]], [[83, 0]]], "CriticalMultiplier5": [1, 6, [["base_critical_strike_multiplier_+", 30, 34]], [[83, 0]]], "CriticalMultiplier6": [0, 6, [["base_critical_strike_multiplier_+", 35, 39]], [[83, 0]]], "LocalCriticalMultiplier1": [5, 6, [["local_critical_strike_multiplier_+", 10, 11]], [[84, 0]]], "LocalCriticalMultiplier2": [4, 6, [["local_critical_strike_multiplier_+", 12, 13]], [[84, 0]]], "LocalCriticalMultiplier3": [3, 6, [["local_critical_strike_multiplier_+", 14, 16]], [[84, 0]]], "LocalCriticalMultiplier4": [2, 6, [["local_critical_strike_multiplier_+", 17, 19]], [[84, 0]]], "LocalCriticalMultiplier5": [1, 6, [["local_critical_strike_multiplier_+", 20, 22]], [[84, 0]]], "LocalCriticalMultiplier6": [0, 6, [["local_critical_strike_multiplier_+", 23, 25]], [[84, 0]]], "SpellCriticalStrikeMultiplier1": [5, 6, [["base_spell_critical_strike_multiplier_+", 10, 14]], [[85, 0]]], "SpellCriticalStrikeMultiplier2": [4, 6, [["base_spell_critical_strike_multiplier_+", 15, 19]], [[85, 0]]], "SpellCriticalStrikeMultiplier3": [3, 6, [["base_spell_critical_strike_multiplier_+", 20, 24]], [[85, 0]]], "SpellCriticalStrikeMultiplier4": [2, 6, [["base_spell_critical_strike_multiplier_+", 25, 29]], [[85, 0]]], "SpellCriticalStrikeMultiplier5": [1, 6, [["base_spell_critical_strike_multiplier_+", 30, 34]], [[85, 0]]], "SpellCriticalStrikeMultiplier6": [0, 6, [["base_spell_critical_strike_multiplier_+", 35, 39]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand1": [5, 6, [["base_spell_critical_strike_multiplier_+", 15, 21]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand2": [4, 6, [["base_spell_critical_strike_multiplier_+", 23, 29]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand3": [3, 6, [["base_spell_critical_strike_multiplier_+", 30, 36]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand4": [2, 6, [["base_spell_critical_strike_multiplier_+", 38, 44]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand5": [1, 6, [["base_spell_critical_strike_multiplier_+", 45, 51]], [[85, 0]]], "SpellCriticalStrikeMultiplierTwoHand6": [0, 6, [["base_spell_critical_strike_multiplier_+", 53, 59]], [[85, 0]]], "AttackCriticalStrikeMultiplier1": [5, 6, [["attack_critical_strike_multiplier_+", 10, 14]], [[86, 0]]], "AttackCriticalStrikeMultiplier2": [4, 6, [["attack_critical_strike_multiplier_+", 15, 19]], [[86, 0]]], "AttackCriticalStrikeMultiplier3": [3, 6, [["attack_critical_strike_multiplier_+", 20, 24]], [[86, 0]]], "AttackCriticalStrikeMultiplier4": [2, 6, [["attack_critical_strike_multiplier_+", 25, 29]], [[86, 0]]], "AttackCriticalStrikeMultiplier5": [1, 6, [["attack_critical_strike_multiplier_+", 30, 34]], [[86, 0]]], "AttackCriticalStrikeMultiplier6": [0, 6, [["attack_critical_strike_multiplier_+", 35, 39]], [[86, 0]]], "NearbyAlliesCriticalMultiplier1": [5, 6, [["allies_in_presence_critical_strike_multiplier_+", 10, 14]], [[87, 0]]], "NearbyAlliesCriticalMultiplier2": [4, 6, [["allies_in_presence_critical_strike_multiplier_+", 15, 19]], [[87, 0]]], "NearbyAlliesCriticalMultiplier3": [3, 6, [["allies_in_presence_critical_strike_multiplier_+", 20, 24]], [[87, 0]]], "NearbyAlliesCriticalMultiplier4": [2, 6, [["allies_in_presence_critical_strike_multiplier_+", 25, 29]], [[87, 0]]], "NearbyAlliesCriticalMultiplier5": [1, 6, [["allies_in_presence_critical_strike_multiplier_+", 30, 34]], [[87, 0]]], "NearbyAlliesCriticalMultiplier6": [0, 6, [["allies_in_presence_critical_strike_multiplier_+", 35, 39]], [[87, 0]]], "ItemFoundRarityIncrease1": [4, 5, [["base_item_found_rarity_+%", 6, 10]], [[88, 0]]], "ItemFoundRarityIncrease2": [3, 5, [["base_item_found_rarity_+%", 11, 14]], [[88, 0]]], "ItemFoundRarityIncrease3": [2, 5, [["base_item_found_rarity_+%", 15, 18]], [[88, 0]]], "ItemFoundRarityIncrease4": [1, 5, [["base_item_found_rarity_+%", 19, 21]], [[88, 0]]], "ItemFoundRarityIncrease5": [0, 5, [["base_item_found_rarity_+%", 22, 25]], [[88, 0]]], "ItemFoundRarityIncreasePrefix1": [4, 5, [["base_item_found_rarity_+%", 8, 11]], [[88, 0]]], "ItemFoundRarityIncreasePrefix2": [3, 5, [["base_item_found_rarity_+%", 12, 15]], [[88, 0]]], "ItemFoundRarityIncreasePrefix3": [2, 5, [["base_item_found_rarity_+%", 16, 19]], [[88, 0]]], "ItemFoundRarityIncreasePrefix4_": [1, 5, [["base_item_found_rarity_+%", 20, 22]], [[88, 0]]], "ItemFoundRarityIncreasePrefix5": [0, 5, [["base_item_found_rarity_+%", 23, 25]], [[88, 0]]], "LightRadiusAndAccuracy1": [2, 3, [["light_radius_+%", 5, 5], ["accuracy_rating", 10, 20]], [[89, 0], [42, 1]]], "LightRadiusAndAccuracy2": [1, 3, [["light_radius_+%", 10, 10], ["accuracy_rating", 21, 40]], [[89, 0], [42, 1]]], "LightRadiusAndAccuracy3": [0, 3, [["light_radius_+%", 15, 15], ["accuracy_rating", 41, 60]], [[89, 0], [42, 1]]], "LocalLightRadiusAndAccuracy1": [2, 3, [["light_radius_+%", 5, 5], ["local_accuracy_rating", 10, 20]], [[89, 0], [42, 1]]], "LocalLightRadiusAndAccuracy2": [1, 3, [["light_radius_+%", 10, 10], ["local_accuracy_rating", 21, 40]], [[89, 0], [42, 1]]], "LocalLightRadiusAndAccuracy3": [0, 3, [["light_radius_+%", 15, 15], ["local_accuracy_rating", 41, 60]], [[89, 0], [42, 1]]], "LightRadiusAndManaRegeneration1": [2, 3, [["light_radius_+%", 5, 5], ["mana_regeneration_rate_+%", 8, 12]], [[89, 0], [64, 1]]], "LightRadiusAndManaRegeneration2": [1, 3, [["light_radius_+%", 10, 10], ["mana_regeneration_rate_+%", 13, 17]], [[89, 0], [64, 1]]], "LightRadiusAndManaRegeneration3": [0, 3, [["light_radius_+%", 15, 15], ["mana_regeneration_rate_+%", 18, 22]], [[89, 0], [64, 1]]], "LocalBlockChance1": [6, 7, [["local_block_chance_+%", 15, 19]], [[90, 0]]], "LocalBlockChance2": [5, 7, [["local_block_chance_+%", 20, 24]], [[90, 0]]], "LocalBlockChance3": [4, 7, [["local_block_chance_+%", 25, 30]], [[90, 0]]], "LocalBlockChance4_": [3, 7, [["local_block_chance_+%", 58, 63]], [[90, 0]]], "LocalBlockChance5": [2, 7, [["local_block_chance_+%", 64, 69]], [[90, 0]]], "LocalBlockChance6": [1, 7, [["local_block_chance_+%", 70, 75]], [[90, 0]]], "LocalBlockChance7": [0, 7, [["local_block_chance_+%", 76, 81]], [[90, 0]]], "IncreasedSpirit1": [7, 8, [["base_spirit_from_equipment", 30, 33]], [[91, 0]]], "IncreasedSpirit2": [6, 8, [["base_spirit_from_equipment", 34, 37]], [[91, 0]]], "IncreasedSpirit3": [5, 8, [["base_spirit_from_equipment", 38, 42]], [[91, 0]]], "IncreasedSpirit4": [4, 8, [["base_spirit_from_equipment", 43, 46]], [[91, 0]]], "IncreasedSpirit5": [3, 8, [["base_spirit_from_equipment", 47, 50]], [[91, 0]]], "IncreasedSpirit6": [2, 8, [["base_spirit_from_equipment", 51, 53]], [[91, 0]]], "IncreasedSpirit7": [1, 8, [["base_spirit_from_equipment", 54, 56]], [[91, 0]]], "IncreasedSpirit8": [0, 8, [["base_spirit_from_equipment", 57, 61]], [[91, 0]]], "LocalIncreasedSpiritPercent1": [7, 8, [["local_spirit_+%", 20, 26]], [[92, 0]]], "LocalIncreasedSpiritPercent2": [6, 8, [["local_spirit_+%", 27, 32]], [[92, 0]]], "LocalIncreasedSpiritPercent3": [5, 8, [["local_spirit_+%", 33, 38]], [[92, 0]]], "LocalIncreasedSpiritPercent4": [4, 8, [["local_spirit_+%", 39, 44]], [[92, 0]]], "LocalIncreasedSpiritPercent5": [3, 8, [["local_spirit_+%", 45, 50]], [[92, 0]]], "LocalIncreasedSpiritPercent6": [2, 8, [["local_spirit_+%", 51, 55]], [[92, 0]]], "LocalIncreasedSpiritPercent7": [1, 8, [["local_spirit_+%", 56, 60]], [[92, 0]]], "LocalIncreasedSpiritPercent8": [0, 8, [["local_spirit_+%", 61, 65]], [[92, 0]]], "LocalIncreasedSpiritAndMana1": [6, 7, [["local_spirit_+%", 10, 14], ["base_maximum_mana", 17, 20]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana2": [5, 7, [["local_spirit_+%", 15, 18], ["base_maximum_mana", 21, 24]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana3": [4, 7, [["local_spirit_+%", 19, 22], ["base_maximum_mana", 25, 28]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana4": [3, 7, [["local_spirit_+%", 23, 26], ["base_maximum_mana", 29, 33]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana5": [2, 7, [["local_spirit_+%", 27, 30], ["base_maximum_mana", 34, 37]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana6": [1, 7, [["local_spirit_+%", 31, 34], ["base_maximum_mana", 38, 41]], [[92, 0], [12, 1]]], "LocalIncreasedSpiritAndMana7": [0, 7, [["local_spirit_+%", 35, 38], ["base_maximum_mana", 42, 45]], [[92, 0], [12, 1]]], "ReducedBleedDuration1": [4, 5, [["self_bleed_duration_+%", -40, -36]], [[93, 0]]], "ReducedBleedDuration2": [3, 5, [["self_bleed_duration_+%", -45, -41]], [[93, 0]]], "ReducedBleedDuration3": [2, 5, [["self_bleed_duration_+%", -50, -46]], [[93, 0]]], "ReducedBleedDuration4": [1, 5, [["self_bleed_duration_+%", -55, -51]], [[93, 0]]], "ReducedBleedDuration5": [0, 5, [["self_bleed_duration_+%", -60, -56]], [[93, 0]]], "ReducedPoisonDuration1": [4, 5, [["self_poison_duration_+%", -40, -36]], [[94, 0]]], "ReducedPoisonDuration2": [3, 5, [["self_poison_duration_+%", -45, -41]], [[94, 0]]], "ReducedPoisonDuration3": [2, 5, [["self_poison_duration_+%", -50, -46]], [[94, 0]]], "ReducedPoisonDuration4": [1, 5, [["self_poison_duration_+%", -55, -51]], [[94, 0]]], "ReducedPoisonDuration5": [0, 5, [["self_poison_duration_+%", -60, -56]], [[94, 0]]], "ReducedBurnDuration1": [4, 5, [["base_self_ignite_duration_-%", 36, 40]], [[95, 0]]], "ReducedBurnDuration2": [3, 5, [["base_self_ignite_duration_-%", 41, 45]], [[95, 0]]], "ReducedBurnDuration3": [2, 5, [["base_self_ignite_duration_-%", 46, 50]], [[95, 0]]], "ReducedBurnDuration4": [1, 5, [["base_self_ignite_duration_-%", 51, 55]], [[95, 0]]], "ReducedBurnDuration5": [0, 5, [["base_self_ignite_duration_-%", 56, 60]], [[95, 0]]], "ReducedShockDuration1": [4, 5, [["base_self_shock_duration_-%", 36, 40]], [[96, 0]]], "ReducedShockDuration2": [3, 5, [["base_self_shock_duration_-%", 41, 45]], [[96, 0]]], "ReducedShockDuration3": [2, 5, [["base_self_shock_duration_-%", 46, 50]], [[96, 0]]], "ReducedShockDuration4": [1, 5, [["base_self_shock_duration_-%", 51, 55]], [[96, 0]]], "ReducedShockDuration5": [0, 5, [["base_self_shock_duration_-%", 56, 60]], [[96, 0]]], "ReducedChillDuration1": [4, 5, [["base_self_chill_duration_-%", 36, 40]], [[97, 0]]], "ReducedChillDuration2": [3, 5, [["base_self_chill_duration_-%", 41, 45]], [[97, 0]]], "ReducedChillDuration3": [2, 5, [["base_self_chill_duration_-%", 46, 50]], [[97, 0]]], "ReducedChillDuration4": [1, 5, [["base_self_chill_duration_-%", 51, 55]], [[97, 0]]], "ReducedChillDuration5": [0, 5, [["base_self_chill_duration_-%", 56, 60]], [[97, 0]]], "ReducedFreezeDuration1": [4, 5, [["base_self_freeze_duration_-%", 36, 40]], [[98, 0]]], "ReducedFreezeDuration2": [3, 5, [["base_self_freeze_duration_-%", 41, 45]], [[98, 0]]], "ReducedFreezeDuration3": [2, 5, [["base_self_freeze_duration_-%", 46, 50]], [[98, 0]]], "ReducedFreezeDuration4": [1, 5, [["base_self_freeze_duration_-%", 51, 55]], [[98, 0]]], "ReducedFreezeDuration5": [0, 5, [["base_self_freeze_duration_-%", 56, 60]], [[98, 0]]], "ReducedExtraDamageFromCrits1___": [4, 5, [["base_self_critical_strike_multiplier_-%", 21, 27]], [[99, 0]]], "ReducedExtraDamageFromCrits2__": [3, 5, [["base_self_critical_strike_multiplier_-%", 28, 34]], [[99, 0]]], "ReducedExtraDamageFromCrits3": [2, 5, [["base_self_critical_strike_multiplier_-%", 35, 41]], [[99, 0]]], "ReducedExtraDamageFromCrits4__": [1, 5, [["base_self_critical_strike_multiplier_-%", 42, 47]], [[99, 0]]], "ReducedExtraDamageFromCrits5": [0, 5, [["base_self_critical_strike_multiplier_-%", 48, 54]], [[99, 0]]], "AdditionalPhysicalDamageReduction1": [4, 5, [["base_additional_physical_damage_reduction_%", 4, 4]], [[100, 0]]], "AdditionalPhysicalDamageReduction2": [3, 5, [["base_additional_physical_damage_reduction_%", 5, 5]], [[100, 0]]], "AdditionalPhysicalDamageReduction3": [2, 5, [["base_additional_physical_damage_reduction_%", 6, 6]], [[100, 0]]], "AdditionalPhysicalDamageReduction4": [1, 5, [["base_additional_physical_damage_reduction_%", 7, 7]], [[100, 0]]], "AdditionalPhysicalDamageReduction5_": [0, 5, [["base_additional_physical_damage_reduction_%", 8, 8]], [[100, 0]]], "MaximumFireResist1": [2, 3, [["base_maximum_fire_damage_resistance_%", 1, 1]], [[101, 0]]], "MaximumFireResist2_": [1, 3, [["base_maximum_fire_damage_resistance_%", 2, 2]], [[101, 0]]], "MaximumFireResist3": [0, 3, [["base_maximum_fire_damage_resistance_%", 3, 3]], [[101, 0]]], "MaximumColdResist1": [2, 3, [["base_maximum_cold_damage_resistance_%", 1, 1]], [[102, 0]]], "MaximumColdResist2": [1, 3, [["base_maximum_cold_damage_resistance_%", 2, 2]], [[102, 0]]], "MaximumColdResist3": [0, 3, [["base_maximum_cold_damage_resistance_%", 3, 3]], [[102, 0]]], "MaximumLightningResist1": [2, 3, [["base_maximum_lightning_damage_resistance_%", 1, 1]], [[103, 0]]], "MaximumLightningResist2___": [1, 3, [["base_maximum_lightning_damage_resistance_%", 2, 2]], [[103, 0]]], "MaximumLightningResist3": [0, 3, [["base_maximum_lightning_damage_resistance_%", 3, 3]], [[103, 0]]], "MaximumChaosResist1": [2, 3, [["base_maximum_chaos_damage_resistance_%", 1, 1]], [[104, 0]]], "MaximumChaosResist2_": [1, 3, [["base_maximum_chaos_damage_resistance_%", 2, 2]], [[104, 0]]], "MaximumChaosResist3": [0, 3, [["base_maximum_chaos_damage_resistance_%", 3, 3]], [[104, 0]]], "MaximumElementalResistance1": [1, 2, [["additional_maximum_all_elemental_resistances_%", 1, 1]], [[105, 0]]], "MaximumElementalResistance2": [0, 2, [["additional_maximum_all_elemental_resistances_%", 2, 2]], [[105, 0]]], "EnergyShieldRechargeRate1": [5, 6, [["energy_shield_recharge_rate_+%", 5, 8]], [[106, 0]]], "EnergyShieldRechargeRate2": [4, 6, [["energy_shield_recharge_rate_+%", 9, 11]], [[106, 0]]], "EnergyShieldRechargeRate3": [3, 6, [["energy_shield_recharge_rate_+%", 12, 15]], [[106, 0]]], "EnergyShieldRechargeRate4": [2, 6, [["energy_shield_recharge_rate_+%", 16, 19]], [[106, 0]]], "EnergyShieldRechargeRate5______": [1, 6, [["energy_shield_recharge_rate_+%", 20, 23]], [[106, 0]]], "EnergyShieldRechargeRate6": [0, 6, [["energy_shield_recharge_rate_+%", 24, 27]], [[106, 0]]], "FasterStartOfEnergyShieldRecharge1": [5, 6, [["energy_shield_delay_-%", 26, 30]], [[107, 0]]], "FasterStartOfEnergyShieldRecharge2": [4, 6, [["energy_shield_delay_-%", 31, 35]], [[107, 0]]], "FasterStartOfEnergyShieldRecharge3": [3, 6, [["energy_shield_delay_-%", 36, 40]], [[107, 0]]], "FasterStartOfEnergyShieldRecharge4": [2, 6, [["energy_shield_delay_-%", 41, 45]], [[107, 0]]], "FasterStartOfEnergyShieldRecharge5": [1, 6, [["energy_shield_delay_-%", 46, 50]], [[107, 0]]], "FasterStartOfEnergyShieldRecharge6": [0, 6, [["energy_shield_delay_-%", 51, 55]], [[107, 0]]], "ArmourAppliesToElementalDamage1": [5, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 14, 19]], [[108, 0]]], "ArmourAppliesToElementalDamage2": [4, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 20, 25]], [[108, 0]]], "ArmourAppliesToElementalDamage3": [3, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 26, 31]], [[108, 0]]], "ArmourAppliesToElementalDamage4": [2, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 32, 37]], [[108, 0]]], "ArmourAppliesToElementalDamage5": [1, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 38, 43]], [[108, 0]]], "ArmourAppliesToElementalDamage6": [0, 6, [["armour_%_applies_to_fire_cold_lightning_damage", 44, 50]], [[108, 0]]], "EvasionGrantsDeflection1": [5, 6, [["base_deflection_rating_%_of_evasion_rating", 8, 11]], [[109, 0]]], "EvasionGrantsDeflection2": [4, 6, [["base_deflection_rating_%_of_evasion_rating", 12, 14]], [[109, 0]]], "EvasionGrantsDeflection3": [3, 6, [["base_deflection_rating_%_of_evasion_rating", 15, 17]], [[109, 0]]], "EvasionGrantsDeflection4": [2, 6, [["base_deflection_rating_%_of_evasion_rating", 18, 20]], [[109, 0]]], "EvasionGrantsDeflection5": [1, 6, [["base_deflection_rating_%_of_evasion_rating", 21, 23]], [[109, 0]]], "EvasionGrantsDeflection6": [0, 6, [["base_deflection_rating_%_of_evasion_rating", 24, 26]], [[109, 0]]], "ArrowPierceChance1": [4, 5, [["base_chance_to_pierce_%", 12, 14]], [[110, 0]]], "ArrowPierceChance2": [3, 5, [["base_chance_to_pierce_%", 15, 17]], [[110, 0]]], "ArrowPierceChance3": [2, 5, [["base_chance_to_pierce_%", 18, 20]], [[110, 0]]], "ArrowPierceChance4": [1, 5, [["base_chance_to_pierce_%", 21, 23]], [[110, 0]]], "ArrowPierceChance5": [0, 5, [["base_chance_to_pierce_%", 24, 26]], [[110, 0]]], "AdditionalArrow1": [1, 2, [["number_of_additional_arrows", 1, 1]], [[111]]], "AdditionalArrow2": [0, 2, [["number_of_additional_arrows", 2, 2]], [[112, 0]]], "AdditionalArrowChance1": [3, 4, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 25, 50]], [[113, 0]]], "AdditionalArrowChance2": [2, 4, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 75, 100]], [[113, 0]]], "AdditionalArrowChance3": [1, 4, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 125, 150]], [[113, 0]]], "AdditionalArrowChance4": [0, 4, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 175, 200]], [[113, 0]]], "AdditionalArrowChanceQuiver1": [1, 2, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 25, 40]], [[113, 0]]], "AdditionalArrowChanceQuiver2": [0, 2, [["chance_to_fire_1_additional_projectile_%_with_rollover_with_bow_attacks", 41, 60]], [[113, 0]]], "AdditionalAmmo1": [1, 2, [["base_number_of_crossbow_bolts", 1, 1]], [[114]]], "AdditionalAmmo2": [0, 2, [["base_number_of_crossbow_bolts", 2, 2]], [[115, 0]]], "BeltFlaskLifeRecoveryRate1": [5, 6, [["flask_life_recovery_rate_+%", 5, 10]], [[116, 0]]], "BeltFlaskLifeRecoveryRate2": [4, 6, [["flask_life_recovery_rate_+%", 11, 16]], [[116, 0]]], "BeltFlaskLifeRecoveryRate3_": [3, 6, [["flask_life_recovery_rate_+%", 17, 22]], [[116, 0]]], "BeltFlaskLifeRecoveryRate4": [2, 6, [["flask_life_recovery_rate_+%", 23, 28]], [[116, 0]]], "BeltFlaskLifeRecoveryRate5": [1, 6, [["flask_life_recovery_rate_+%", 29, 34]], [[116, 0]]], "BeltFlaskLifeRecoveryRate6": [0, 6, [["flask_life_recovery_rate_+%", 35, 40]], [[116, 0]]], "BeltFlaskManaRecoveryRate1_": [5, 6, [["flask_mana_recovery_rate_+%", 5, 10]], [[117, 0]]], "BeltFlaskManaRecoveryRate2": [4, 6, [["flask_mana_recovery_rate_+%", 11, 16]], [[117, 0]]], "BeltFlaskManaRecoveryRate3_": [3, 6, [["flask_mana_recovery_rate_+%", 17, 22]], [[117, 0]]], "BeltFlaskManaRecoveryRate4__": [2, 6, [["flask_mana_recovery_rate_+%", 23, 28]], [[117, 0]]], "BeltFlaskManaRecoveryRate5": [1, 6, [["flask_mana_recovery_rate_+%", 29, 34]], [[117, 0]]], "BeltFlaskManaRecoveryRate6": [0, 6, [["flask_mana_recovery_rate_+%", 35, 40]], [[117, 0]]], "BeltIncreasedCharmDuration1": [4, 5, [["charm_duration_+%", 4, 9]], [[118, 0]]], "BeltIncreasedCharmDuration2": [3, 5, [["charm_duration_+%", 10, 15]], [[118, 0]]], "BeltIncreasedCharmDuration3": [2, 5, [["charm_duration_+%", 16, 21]], [[118, 0]]], "BeltIncreasedCharmDuration4": [1, 5, [["charm_duration_+%", 22, 27]], [[118, 0]]], "BeltIncreasedCharmDuration5": [0, 5, [["charm_duration_+%", 28, 33]], [[118, 0]]], "BeltFlaskChargeGeneration1": [4, 5, [["generate_x_charges_for_any_flask_per_minute", 18, 21]], [[119]]], "BeltFlaskChargeGeneration2": [3, 5, [["generate_x_charges_for_any_flask_per_minute", 22, 25]], [[119]]], "BeltFlaskChargeGeneration3": [2, 5, [["generate_x_charges_for_any_flask_per_minute", 26, 29]], [[119]]], "BeltFlaskChargeGeneration4": [1, 5, [["generate_x_charges_for_any_flask_per_minute", 30, 33]], [[119]]], "BeltFlaskChargeGeneration5": [0, 5, [["generate_x_charges_for_any_flask_per_minute", 34, 37]], [[119]]], "BeltIncreasedFlaskChargesGained1": [5, 6, [["flask_charges_gained_+%", 5, 10]], [[120, 0]]], "BeltIncreasedFlaskChargesGained2": [4, 6, [["flask_charges_gained_+%", 11, 16]], [[120, 0]]], "BeltIncreasedFlaskChargesGained3_____": [3, 6, [["flask_charges_gained_+%", 17, 22]], [[120, 0]]], "BeltIncreasedFlaskChargesGained4": [2, 6, [["flask_charges_gained_+%", 23, 28]], [[120, 0]]], "BeltIncreasedFlaskChargesGained5_": [1, 6, [["flask_charges_gained_+%", 29, 34]], [[120, 0]]], "BeltIncreasedFlaskChargesGained6": [0, 6, [["flask_charges_gained_+%", 35, 40]], [[120, 0]]], "BeltReducedFlaskChargesUsed1": [5, 6, [["flask_charges_used_+%", -10, -8]], [[121, 0]]], "BeltReducedFlaskChargesUsed2": [4, 6, [["flask_charges_used_+%", -13, -11]], [[121, 0]]], "BeltReducedFlaskChargesUsed3": [3, 6, [["flask_charges_used_+%", -16, -14]], [[121, 0]]], "BeltReducedFlaskChargesUsed4": [2, 6, [["flask_charges_used_+%", -19, -17]], [[121, 0]]], "BeltReducedFlaskChargesUsed5": [1, 6, [["flask_charges_used_+%", -22, -20]], [[121, 0]]], "BeltReducedFlaskChargesUsed6": [0, 6, [["flask_charges_used_+%", -25, -23]], [[121, 0]]], "BeltIncreasedCharmChargesGained1": [5, 6, [["charm_charges_gained_+%", 5, 10]], [[122, 0]]], "BeltIncreasedCharmChargesGained2": [4, 6, [["charm_charges_gained_+%", 11, 16]], [[122, 0]]], "BeltIncreasedCharmChargesGained3": [3, 6, [["charm_charges_gained_+%", 17, 22]], [[122, 0]]], "BeltIncreasedCharmChargesGained4": [2, 6, [["charm_charges_gained_+%", 23, 28]], [[122, 0]]], "BeltIncreasedCharmChargesGained5": [1, 6, [["charm_charges_gained_+%", 29, 34]], [[122, 0]]], "BeltIncreasedCharmChargesGained6": [0, 6, [["charm_charges_gained_+%", 35, 40]], [[122, 0]]], "BeltReducedCharmChargesUsed1": [5, 6, [["charm_charges_used_+%", -10, -8]], [[123, 0]]], "BeltReducedCharmChargesUsed2": [4, 6, [["charm_charges_used_+%", -13, -11]], [[123, 0]]], "BeltReducedCharmChargesUsed3": [3, 6, [["charm_charges_used_+%", -16, -14]], [[123, 0]]], "BeltReducedCharmChargesUsed4": [2, 6, [["charm_charges_used_+%", -19, -17]], [[123, 0]]], "BeltReducedCharmChargesUsed5": [1, 6, [["charm_charges_used_+%", -22, -20]], [[123, 0]]], "BeltReducedCharmChargesUsed6": [0, 6, [["charm_charges_used_+%", -25, -23]], [[123, 0]]], "AdditionalCharm1": [1, 2, [["local_additional_charm_slots", 1, 1]], [[124, 0]]], "AdditionalCharm2": [0, 2, [["local_additional_charm_slots", 2, 2]], [[125, 0]]], "IgniteChanceIncrease1": [4, 5, [["ignite_chance_+%", 51, 60]], [[126, 0]]], "IgniteChanceIncrease2": [3, 5, [["ignite_chance_+%", 61, 70]], [[126, 0]]], "IgniteChanceIncrease3": [2, 5, [["ignite_chance_+%", 71, 80]], [[126, 0]]], "IgniteChanceIncrease4": [1, 5, [["ignite_chance_+%", 81, 90]], [[126, 0]]], "IgniteChanceIncrease5": [0, 5, [["ignite_chance_+%", 91, 100]], [[126, 0]]], "FreezeDamageIncrease1": [4, 5, [["hit_damage_freeze_multiplier_+%", 31, 40]], [[127, 0]]], "FreezeDamageIncrease2": [3, 5, [["hit_damage_freeze_multiplier_+%", 41, 50]], [[127, 0]]], "FreezeDamageIncrease3": [2, 5, [["hit_damage_freeze_multiplier_+%", 51, 60]], [[127, 0]]], "FreezeDamageIncrease4": [1, 5, [["hit_damage_freeze_multiplier_+%", 61, 70]], [[127, 0]]], "FreezeDamageIncrease5": [0, 5, [["hit_damage_freeze_multiplier_+%", 71, 80]], [[127, 0]]], "ShockChanceIncrease1": [4, 5, [["shock_chance_+%", 51, 60]], [[128, 0]]], "ShockChanceIncrease2": [3, 5, [["shock_chance_+%", 61, 70]], [[128, 0]]], "ShockChanceIncrease3": [2, 5, [["shock_chance_+%", 71, 80]], [[128, 0]]], "ShockChanceIncrease4": [1, 5, [["shock_chance_+%", 81, 90]], [[128, 0]]], "ShockChanceIncrease5": [0, 5, [["shock_chance_+%", 91, 100]], [[128, 0]]], "ProjectileSpeed1": [4, 5, [["base_projectile_speed_+%", 10, 17]], [[129, 0]]], "ProjectileSpeed2": [3, 5, [["base_projectile_speed_+%", 18, 25]], [[129, 0]]], "ProjectileSpeed3": [2, 5, [["base_projectile_speed_+%", 26, 30]], [[129, 0]]], "ProjectileSpeed4": [1, 5, [["base_projectile_speed_+%", 31, 35]], [[129, 0]]], "ProjectileSpeed5": [0, 5, [["base_projectile_speed_+%", 36, 40]], [[129, 0]]], "DamageTakenGainedAsLife1___": [4, 5, [["damage_taken_goes_to_life_over_4_seconds_%", 10, 12]], [[130, 0]]], "DamageTakenGainedAsLife2": [3, 5, [["damage_taken_goes_to_life_over_4_seconds_%", 13, 15]], [[130, 0]]], "DamageTakenGainedAsLife3": [2, 5, [["damage_taken_goes_to_life_over_4_seconds_%", 16, 18]], [[130, 0]]], "DamageTakenGainedAsLife4_": [1, 5, [["damage_taken_goes_to_life_over_4_seconds_%", 19, 21]], [[130, 0]]], "DamageTakenGainedAsLife5": [0, 5, [["damage_taken_goes_to_life_over_4_seconds_%", 22, 24]], [[130, 0]]], "DamageTakenGainedAsMana1": [4, 5, [["damage_taken_goes_to_mana_%", 10, 12]], [[131, 0]]], "DamageTakenGainedAsMana2": [3, 5, [["damage_taken_goes_to_mana_%", 13, 15]], [[131, 0]]], "DamageTakenGainedAsMana3": [2, 5, [["damage_taken_goes_to_mana_%", 16, 18]], [[131, 0]]], "DamageTakenGainedAsMana4": [1, 5, [["damage_taken_goes_to_mana_%", 19, 21]], [[131, 0]]], "DamageTakenGainedAsMana5": [0, 5, [["damage_taken_goes_to_mana_%", 22, 24]], [[131, 0]]], "StunDuration1": [5, 6, [["local_base_stun_duration_+%", 11, 13]], [[132, 0]]], "StunDuration2": [4, 6, [["local_base_stun_duration_+%", 14, 16]], [[132, 0]]], "StunDuration3": [3, 6, [["local_base_stun_duration_+%", 17, 19]], [[132, 0]]], "StunDuration4": [2, 6, [["local_base_stun_duration_+%", 20, 22]], [[132, 0]]], "StunDuration5": [1, 6, [["local_base_stun_duration_+%", 23, 26]], [[132, 0]]], "StunDuration6": [0, 6, [["local_base_stun_duration_+%", 27, 30]], [[132, 0]]], "StunDamageIncrease1": [5, 6, [["local_hit_damage_stun_multiplier_+%", 21, 30]], [[133, 0]]], "StunDamageIncrease2": [4, 6, [["local_hit_damage_stun_multiplier_+%", 31, 40]], [[133, 0]]], "StunDamageIncrease3": [3, 6, [["local_hit_damage_stun_multiplier_+%", 41, 50]], [[133, 0]]], "StunDamageIncrease4": [2, 6, [["local_hit_damage_stun_multiplier_+%", 51, 60]], [[133, 0]]], "StunDamageIncrease5": [1, 6, [["local_hit_damage_stun_multiplier_+%", 61, 70]], [[133, 0]]], "StunDamageIncrease6": [0, 6, [["local_hit_damage_stun_multiplier_+%", 71, 80]], [[133, 0]]], "SpellDamage1": [5, 6, [["spell_damage_+%", 14, 18]], [[44, 0]]], "SpellDamage2": [4, 6, [["spell_damage_+%", 19, 23]], [[44, 0]]], "SpellDamage3": [3, 6, [["spell_damage_+%", 24, 28]], [[44, 0]]], "SpellDamage4": [2, 6, [["spell_damage_+%", 29, 34]], [[44, 0]]], "SpellDamage5": [1, 6, [["spell_damage_+%", 35, 41]], [[44, 0]]], "SpellDamage6": [0, 6, [["spell_damage_+%", 42, 48]], [[44, 0]]], "FireDamagePercent1": [5, 6, [["fire_damage_+%", 12, 14]], [[45, 0]]], "FireDamagePercent2": [4, 6, [["fire_damage_+%", 15, 18]], [[45, 0]]], "FireDamagePercent3": [3, 6, [["fire_damage_+%", 19, 23]], [[45, 0]]], "FireDamagePercent4": [2, 6, [["fire_damage_+%", 24, 28]], [[45, 0]]], "FireDamagePercent5": [1, 6, [["fire_damage_+%", 29, 34]], [[45, 0]]], "FireDamagePercent6": [0, 6, [["fire_damage_+%", 35, 40]], [[45, 0]]], "ColdDamagePercent1": [5, 6, [["cold_damage_+%", 12, 14]], [[46, 0]]], "ColdDamagePercent2": [4, 6, [["cold_damage_+%", 15, 18]], [[46, 0]]], "ColdDamagePercent3": [3, 6, [["cold_damage_+%", 19, 23]], [[46, 0]]], "ColdDamagePercent4": [2, 6, [["cold_damage_+%", 24, 28]], [[46, 0]]], "ColdDamagePercent5": [1, 6, [["cold_damage_+%", 29, 34]], [[46, 0]]], "ColdDamagePercent6": [0, 6, [["cold_damage_+%", 35, 40]], [[46, 0]]], "LightningDamagePercent1": [5, 6, [["lightning_damage_+%", 12, 14]], [[47, 0]]], "LightningDamagePercent2": [4, 6, [["lightning_damage_+%", 15, 18]], [[47, 0]]], "LightningDamagePercent3": [3, 6, [["lightning_damage_+%", 19, 23]], [[47, 0]]], "LightningDamagePercent4": [2, 6, [["lightning_damage_+%", 24, 28]], [[47, 0]]], "LightningDamagePercent5": [1, 6, [["lightning_damage_+%", 29, 34]], [[47, 0]]], "LightningDamagePercent6": [0, 6, [["lightning_damage_+%", 35, 40]], [[47, 0]]], "ChaosDamagePercent1": [5, 6, [["chaos_damage_+%", 12, 14]], [[48, 0]]], "ChaosDamagePercent2": [4, 6, [["chaos_damage_+%", 15, 18]], [[48, 0]]], "ChaosDamagePercent3": [3, 6, [["chaos_damage_+%", 19, 23]], [[48, 0]]], "ChaosDamagePercent4": [2, 6, [["chaos_damage_+%", 24, 28]], [[48, 0]]], "ChaosDamagePercent5": [1, 6, [["chaos_damage_+%", 29, 34]], [[48, 0]]], "ChaosDamagePercent6": [0, 6, [["chaos_damage_+%", 35, 40]], [[48, 0]]], "WeaponElementalDamage1": [5, 6, [["elemental_damage_with_attack_skills_+%", 19, 35]], [[134, 0]]], "WeaponElementalDamage2": [4, 6, [["elemental_damage_with_attack_skills_+%", 36, 52]], [[134, 0]]], "WeaponElementalDamage3": [3, 6, [["elemental_damage_with_attack_skills_+%", 53, 62]], [[134, 0]]], "WeaponElementalDamage4": [2, 6, [["elemental_damage_with_attack_skills_+%", 63, 72]], [[134, 0]]], "WeaponElementalDamage5": [1, 6, [["elemental_damage_with_attack_skills_+%", 73, 86]], [[134, 0]]], "WeaponElementalDamage6_": [0, 6, [["elemental_damage_with_attack_skills_+%", 87, 100]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon1": [5, 6, [["elemental_damage_with_attack_skills_+%", 34, 47]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon2____": [4, 6, [["elemental_damage_with_attack_skills_+%", 48, 71]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon3": [3, 6, [["elemental_damage_with_attack_skills_+%", 72, 85]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon4": [2, 6, [["elemental_damage_with_attack_skills_+%", 86, 99]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon5": [1, 6, [["elemental_damage_with_attack_skills_+%", 100, 119]], [[134, 0]]], "WeaponElementalDamageOnTwohandWeapon6": [0, 6, [["elemental_damage_with_attack_skills_+%", 120, 139]], [[134, 0]]], "SpellDamageGainedAsFire1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 13, 15]], [[135, 0]]], "SpellDamageGainedAsFire2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 16, 18]], [[135, 0]]], "SpellDamageGainedAsFire3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 19, 21]], [[135, 0]]], "SpellDamageGainedAsFire4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 22, 24]], [[135, 0]]], "SpellDamageGainedAsFire5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 25, 27]], [[135, 0]]], "SpellDamageGainedAsFire6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 28, 30]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 26, 30]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 31, 36]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 37, 42]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 43, 48]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 49, 54]], [[135, 0]]], "SpellDamageGainedAsFireTwoHand6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_fire", 55, 60]], [[135, 0]]], "SpellDamageGainedAsCold1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 13, 15]], [[136, 0]]], "SpellDamageGainedAsCold2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 16, 18]], [[136, 0]]], "SpellDamageGainedAsCold3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 19, 21]], [[136, 0]]], "SpellDamageGainedAsCold4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 22, 24]], [[136, 0]]], "SpellDamageGainedAsCold5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 25, 27]], [[136, 0]]], "SpellDamageGainedAsCold6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 28, 30]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 26, 30]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 31, 36]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 37, 42]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 43, 48]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 49, 54]], [[136, 0]]], "SpellDamageGainedAsColdTwoHand6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_cold", 55, 60]], [[136, 0]]], "SpellDamageGainedAsLightning1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 13, 15]], [[137, 0]]], "SpellDamageGainedAsLightning2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 16, 18]], [[137, 0]]], "SpellDamageGainedAsLightning3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 19, 21]], [[137, 0]]], "SpellDamageGainedAsLightning4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 22, 24]], [[137, 0]]], "SpellDamageGainedAsLightning5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 25, 27]], [[137, 0]]], "SpellDamageGainedAsLightning6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 28, 30]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 26, 30]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 31, 36]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 37, 42]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 43, 48]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 49, 54]], [[137, 0]]], "SpellDamageGainedAsLightningTwoHand6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_lightning", 55, 60]], [[137, 0]]], "DamageWithBows1": [5, 6, [["damage_+%_with_bow_skills", 11, 20]], [[138, 0]]], "DamageWithBows2": [4, 6, [["damage_+%_with_bow_skills", 21, 25]], [[138, 0]]], "DamageWithBows3": [3, 6, [["damage_+%_with_bow_skills", 26, 30]], [[138, 0]]], "DamageWithBows4": [2, 6, [["damage_+%_with_bow_skills", 31, 35]], [[138, 0]]], "DamageWithBows5": [1, 6, [["damage_+%_with_bow_skills", 36, 40]], [[138, 0]]], "DamageWithBows6": [0, 6, [["damage_+%_with_bow_skills", 41, 45]], [[138, 0]]], "PresenceRadius1": [3, 4, [["presence_area_+%", 36, 45]], [[139, 0]]], "PresenceRadius2": [2, 4, [["presence_area_+%", 46, 55]], [[139, 0]]], "PresenceRadius3": [1, 4, [["presence_area_+%", 56, 65]], [[139, 0]]], "PresenceRadius4": [0, 4, [["presence_area_+%", 66, 80]], [[139, 0]]], "MinionLife1": [5, 6, [["minion_maximum_life_+%", 21, 25]], [[140, 0]]], "MinionLife2": [4, 6, [["minion_maximum_life_+%", 26, 30]], [[140, 0]]], "MinionLife3": [3, 6, [["minion_maximum_life_+%", 31, 35]], [[140, 0]]], "MinionLife4": [2, 6, [["minion_maximum_life_+%", 36, 40]], [[140, 0]]], "MinionLife5": [1, 6, [["minion_maximum_life_+%", 41, 45]], [[140, 0]]], "MinionLife6": [0, 6, [["minion_maximum_life_+%", 46, 50]], [[140, 0]]], "TrapGlobalLimit1": [1, 2, [["base_number_of_traps_allowed", 1, 1]], [[141, 0]]], "TrapGlobalLimit2": [0, 2, [["base_number_of_traps_allowed", 2, 2]], [[141, 0]]], "MaximumRage1": [1, 2, [["maximum_rage", 5, 8]], [[142, 0]]], "MaximumRage2": [0, 2, [["maximum_rage", 9, 12]], [[142, 0]]], "MaximumRageTwoHand1": [1, 2, [["maximum_rage", 8, 12]], [[142, 0]]], "MaximumRageTwoHand2": [0, 2, [["maximum_rage", 13, 18]], [[142, 0]]], "GloryOnKill1": [1, 2, [["gain_X_glory_when_an_enemy_is_killed", 1, 1]], [[143, 0]]], "GloryOnKill2": [0, 2, [["gain_X_glory_when_an_enemy_is_killed", 2, 2]], [[143, 0]]], "AdditionalFissure1": [0, 1, [["skill_additional_fissure_chance_%", 40, 60]], [[144, 0]]], "AftershockChance1": [1, 2, [["your_slam_aftershock_chance_%", 11, 20]], [[145, 0]]], "AftershockChance2": [0, 2, [["your_slam_aftershock_chance_%", 21, 30]], [[145, 0]]], "WarcryEmpowerments1": [0, 1, [["warcry_empowers_next_x_melee_attacks", 1, 1]], [[146]]], "ArmourBreak1": [1, 2, [["armour_break_amount_+%", 50, 75]], [[147, 0]]], "ArmourBreak2": [0, 2, [["armour_break_amount_+%", 76, 100]], [[147, 0]]], "ChanceForAdditionalEndurance1": [0, 1, [["chance_to_gain_1_more_endurance_charge_%", 30, 50]], [[148, 0]]], "ChanceForAdditionalFrenzy1": [0, 1, [["chance_to_gain_1_more_frenzy_charge_%", 30, 50]], [[149, 0]]], "ChanceForAdditionalPower1": [0, 1, [["chance_to_gain_1_more_power_charge_%", 30, 50]], [[150, 0]]], "DruidShapeshiftEffect1": [1, 2, [["shapeshift_form_stats_effect_+%", 10, 19]], [[151, 0]]], "DruidShapeshiftEffect2": [0, 2, [["shapeshift_form_stats_effect_+%", 20, 30]], [[151, 0]]], "ReducedMovementSpeedPenalty1": [0, 1, [["movement_speed_penalty_+%_while_performing_action", -20, -10]], [[152, 0]]], "DamagingAilmentMagnitude1": [1, 2, [["base_damaging_ailment_effect_+%", 20, 30]], [[153, 0]]], "DamagingAilmentMagnitude2": [0, 2, [["base_damaging_ailment_effect_+%", 31, 45]], [[153, 0]]], "MaximumShades1": [0, 1, [["base_number_of_shades_limit_+", 1, 1]], [[154, 0]]], "MaximumDarkness1": [1, 2, [["maximum_darkness", 3, 6]], [[155, 0]]], "MaximumDarkness2": [0, 2, [["maximum_darkness", 7, 10]], [[155, 0]]], "CurseMagnitude1": [1, 2, [["curse_effect_+%", 13, 18]], [[156, 0]]], "CurseMagnitude2": [0, 2, [["curse_effect_+%", 19, 25]], [[156, 0]]], "WitherEffect1": [1, 2, [["withered_magnitude_+%", 19, 29]], [[157, 0]]], "WitherEffect2": [0, 2, [["withered_magnitude_+%", 31, 37]], [[157, 0]]], "DecayGain1": [1, 2, [["decay_inflicted_+%", 31, 37]], [[158, 0]]], "DecayGain2": [0, 2, [["decay_inflicted_+%", 41, 57]], [[158, 0]]], "ExposureEffect1": [1, 2, [["exposure_effect_+%", 25, 40]], [[159, 0]]], "ExposureEffect2": [0, 2, [["exposure_effect_+%", 41, 55]], [[159, 0]]], "MaximumInfusions1": [1, 2, [["additional_maximum_infusion_stacks", 1, 1]], [[160, 0]]], "MaximumInfusions2": [0, 2, [["additional_maximum_infusion_stacks", 2, 2]], [[160, 0]]], "SpellChanceForTwoAdditionalProjectiles1": [1, 2, [["spell_skills_fire_2_additional_projectiles_final_chance_%", 10, 15]], [[161, 0]]], "SpellChanceForTwoAdditionalProjectiles2": [0, 2, [["spell_skills_fire_2_additional_projectiles_final_chance_%", 16, 20]], [[161, 0]]], "PuppetMasterChance1": [1, 2, [["surpassing_chance_%_to_gain_1_puppeteer_stack_on_using_command_skill", 20, 35]], [[162, 0]]], "PuppetMasterChance2": [0, 2, [["surpassing_chance_%_to_gain_1_puppeteer_stack_on_using_command_skill", 36, 50]], [[162, 0]]], "GrenadeSkillAdditionalCooldownUse1": [2, 3, [["grenade_skill_cooldown_count_+", 1, 1]], [[163, 0]]], "GrenadeSkillAdditionalCooldownUse2": [1, 3, [["grenade_skill_cooldown_count_+", 2, 2]], [[164, 0]]], "GrenadeSkillAdditionalCooldownUse3": [0, 3, [["grenade_skill_cooldown_count_+", 3, 3]], [[164, 0]]], "GrenadeSkillAdditionalProjectile1": [1, 2, [["grenade_skill_number_of_additional_projectiles", 1, 1]], [[165]]], "GrenadeSkillAdditionalProjectile2": [0, 2, [["grenade_skill_number_of_additional_projectiles", 2, 2]], [[166, 0]]], "GrenadeSkillCooldownRecovery1": [5, 6, [["grenade_skill_cooldown_speed_+%", 4, 8]], [[167, 0]]], "GrenadeSkillCooldownRecovery2": [4, 6, [["grenade_skill_cooldown_speed_+%", 9, 14]], [[167, 0]]], "GrenadeSkillCooldownRecovery3": [3, 6, [["grenade_skill_cooldown_speed_+%", 15, 21]], [[167, 0]]], "GrenadeSkillCooldownRecovery4": [2, 6, [["grenade_skill_cooldown_speed_+%", 22, 26]], [[167, 0]]], "GrenadeSkillCooldownRecovery5": [1, 6, [["grenade_skill_cooldown_speed_+%", 27, 32]], [[167, 0]]], "GrenadeSkillCooldownRecovery6": [0, 6, [["grenade_skill_cooldown_speed_+%", 33, 40]], [[167, 0]]], "JewelAccuracy": [0, 1, [["accuracy_rating_+%", 6, 9]], [[168, 0]]], "JewelAilmentChance": [0, 1, [["ailment_chance_+%", 8, 12]], [[169, 0]]], "JewelAilmentEffect": [0, 1, [["ailment_effect_+%", 8, 12]], [[170, 0]]], "JewelAilmentThreshold": [0, 1, [["ailment_threshold_+%", 12, 18]], [[171, 0]]], "JewelAreaofEffect": [0, 1, [["base_skill_area_of_effect_+%", 4, 6]], [[172, 0]]], "JewelArmour": [0, 1, [["physical_damage_reduction_rating_+%", 12, 18]], [[17, 0]]], "JewelArmourBreak": [0, 1, [["armour_break_amount_+%", 8, 12]], [[147, 0]]], "JewelArmourBreakDuration": [0, 1, [["armour_break_and_sundered_armour_duration_+%", 12, 18]], [[173, 0]]], "JewelAttackCriticalChance": [0, 1, [["attack_critical_strike_chance_+%", 9, 12]], [[81, 0]]], "JewelAttackCriticalDamage": [0, 1, [["attack_critical_strike_multiplier_+", 12, 18]], [[86, 0]]], "JewelAttackDamage": [0, 1, [["attack_damage_+%", 8, 12]], [[174, 0]]], "JewelAttackSpeed": [0, 1, [["attack_speed_+%", 2, 4]], [[73, 0]]], "JewelAuraEffect": [0, 1, [["aura_effect_+%", 4, 6]], [[175, 0]]], "JewelAxeDamage": [0, 1, [["axe_damage_+%", 8, 12]], [[176, 0]]], "JewelAxeSpeed": [0, 1, [["axe_attack_speed_+%", 2, 4]], [[177, 0]]], "JewelBleedingChance": [0, 1, [["base_chance_to_inflict_bleeding_%", 4, 6]], [[178, 0]]], "JewelBleedingDuration": [0, 1, [["base_bleed_duration_+%", 6, 9]], [[179, 0]]], "JewelBlindEffect": [0, 1, [["blind_effect_+%", 6, 9]], [[180, 0]]], "JewelBlindonHit": [0, 1, [["attacks_chance_to_blind_on_hit_%", 4, 6]], [[181, 0]]], "JewelBlock": [0, 1, [["block_chance_+%", 4, 6]], [[90, 0]]], "JewelDamageVsRareOrUnique": [0, 1, [["damage_+%_to_rare_and_unique_enemies", 12, 18]], [[182, 0]]], "JewelBowAccuracyRating": [0, 1, [["bow_accuracy_rating_+%", 8, 12]], [[183, 0]]], "JewelBowDamage": [0, 1, [["bow_damage_+%", 9, 12]], [[184, 0]]], "JewelBowSpeed": [0, 1, [["bow_attack_speed_+%", 2, 4]], [[185, 0]]], "JewelCastSpeed": [0, 1, [["base_cast_speed_+%", 2, 4]], [[75, 0]]], "JewelChainFromTerrain": [0, 1, [["projectile_chance_to_chain_1_extra_time_from_terrain_%", 3, 5]], [[186, 0]]], "JewelCharmDuration": [0, 1, [["charm_duration_+%", 8, 12]], [[118, 0]]], "JewelCharmChargesGained": [0, 1, [["charm_charges_gained_+%", 8, 12]], [[122, 0]]], "JewelCharmDamageWhileUsing": [0, 1, [["damage_+%_while_using_charm", 12, 18]], [[187, 0]]], "JewelChaosDamage": [0, 1, [["chaos_damage_+%", 8, 12]], [[48, 0]]], "JewelChillDuration": [0, 1, [["chill_duration_+%", 16, 24]], [[188, 0]]], "JewelColdDamage": [0, 1, [["cold_damage_+%", 8, 12]], [[46, 0]]], "JewelColdPenetration": [0, 1, [["base_reduce_enemy_cold_resistance_%", 6, 9]], [[189, 0]]], "JewelCooldownSpeed": [0, 1, [["base_cooldown_speed_+%", 3, 5]], [[190, 0]]], "JewelCorpses": [0, 1, [["damage_+%_if_you_have_consumed_a_corpse_recently", 12, 18]], [[191, 0]]], "JewelCriticalAilmentEffect": [0, 1, [["critical_hit_damaging_ailment_effect_+%", 12, 18]], [[192, 0]]], "JewelCriticalChance": [0, 1, [["critical_strike_chance_+%", 8, 12]], [[78, 0]]], "JewelCriticalDamage": [0, 1, [["base_critical_strike_multiplier_+", 12, 18]], [[83, 0]]], "JewelSpellCriticalDamage": [0, 1, [["base_spell_critical_strike_multiplier_+", 12, 18]], [[85, 0]]], "JewelCrossbowDamage": [0, 1, [["crossbow_damage_+%", 9, 12]], [[193, 0]]], "JewelCrossbowReloadSpeed": [0, 1, [["reload_speed_+%", 10, 15]], [[194, 0]]], "JewelCrossbowSpeed": [0, 1, [["crossbow_attack_speed_+%", 2, 4]], [[195, 0]]], "JewelCurseArea": [0, 1, [["curse_area_of_effect_+%", 8, 12]], [[196, 0]]], "JewelCurseDelay": [0, 1, [["curse_delay_+%", -8, -8]], [[197, 0]]], "JewelCurseDuration": [0, 1, [["base_curse_duration_+%", 16, 24]], [[198, 0]]], "JewelCurseEffect": [0, 1, [["curse_effect_+%", 2, 4]], [[156, 0]]], "JewelDaggerCriticalChance": [0, 1, [["dagger_critical_strike_chance_+%", 9, 12]], [[199, 0]]], "JewelDaggerDamage": [0, 1, [["dagger_damage_+%", 9, 12]], [[200, 0]]], "JewelDaggerSpeed": [0, 1, [["dagger_attack_speed_+%", 6, 6]], [[201, 0]]], "JewelDamagefromMana": [0, 1, [["base_damage_removed_from_mana_before_life_%", 6, 6]], [[202, 0]]], "JewelDamagevsArmourBrokenEnemies": [0, 1, [["damage_+%_against_enemies_with_fully_broken_armour", 16, 24]], [[203, 0]]], "JewelDamagingAilmentDuration": [0, 1, [["damaging_ailment_duration_+%", 6, 9]], [[204, 0]]], "JewelDazeBuildup": [0, 1, [["base_chance_to_daze_%", 6, 9]], [[205, 0]]], "JewelDebuffExpiry": [0, 1, [["debuff_time_passed_+%", 6, 9]], [[206, 0]]], "JewelElementalAilmentDuration": [0, 1, [["ignite_shock_chill_duration_+%", 6, 9]], [[207, 0]]], "JewelElementalDamage": [0, 1, [["elemental_damage_+%", 8, 12]], [[208, 0]]], "JewelEmpoweredAttackDamage": [0, 1, [["empowered_attack_damage_+%", 12, 18]], [[209, 0]]], "JewelEnergy": [0, 1, [["energy_generated_+%", 4, 8]], [[210, 0]]], "JewelEnergyShield": [0, 1, [["maximum_energy_shield_+%", 12, 18]], [[19, 0]]], "JewelEnergyShieldDelay": [0, 1, [["energy_shield_delay_-%", 10, 15]], [[107, 0]]], "JewelEnergyShieldRecharge": [0, 1, [["energy_shield_recharge_rate_+%", 12, 18]], [[106, 0]]], "JewelEvasion": [0, 1, [["evasion_rating_+%", 12, 18]], [[18, 0]]], "JewelFasterAilments": [0, 1, [["damaging_ailments_deal_damage_+%_faster", 4, 6]], [[211, 0]]], "JewelFireDamage": [0, 1, [["fire_damage_+%", 8, 12]], [[45, 0]]], "JewelFirePenetration": [0, 1, [["base_reduce_enemy_fire_resistance_%", 6, 9]], [[212, 0]]], "JewelFlailCriticalChance": [0, 1, [["flail_critical_strike_chance_+%", 9, 12]], [[213, 0]]], "JewelFlailDamage": [0, 1, [["flail_damage_+%", 9, 12]], [[214, 0]]], "JewelFlaskChargesGained": [0, 1, [["flask_charges_gained_+%", 6, 9]], [[120, 0]]], "JewelFlaskDuration": [0, 1, [["flask_duration_+%", 6, 9]], [[215, 0]]], "JewelFocusEnergyShield": [0, 1, [["energy_shield_from_focus_+%", 32, 48]], [[216, 0]]], "JewelForkingProjectiles": [0, 1, [["chance_to_fork_extra_projectile_%", 10, 15]], [[217, 0]]], "JewelFreezeAmount": [0, 1, [["hit_damage_freeze_multiplier_+%", 12, 18]], [[127, 0]]], "JewelFreezeThreshold": [0, 1, [["freeze_threshold_+%", 20, 30]], [[218, 0]]], "JewelHeraldDamage": [0, 1, [["damage_+%_with_herald_skills", 16, 24]], [[219, 0]]], "JewelIgniteChance": [0, 1, [["ignite_chance_+%", 12, 18]], [[126, 0]]], "JewelIgniteEffect": [0, 1, [["base_ignite_effect_+%", 8, 12]], [[220, 0]]], "JewelIncreasedDuration": [0, 1, [["skill_effect_duration_+%", 6, 9]], [[221, 0]]], "JewelKnockback": [0, 1, [["knockback_distance_+%", 8, 12]], [[222, 0]]], "JewelLifeCost": [0, 1, [["base_skill_cost_life_instead_of_mana_%", 4, 6]], [[223, 0]]], "JewelLifeFlaskRecovery": [0, 1, [["flask_life_to_recover_+%", 8, 12]], [[224, 0]]], "JewelLifeFlaskChargeGen": [0, 1, [["life_flask_charges_gained_+%", 12, 18]], [[225, 0]]], "JewelLifeLeech": [0, 1, [["base_life_leech_amount_+%", 8, 12]], [[226, 0]]], "JewelLifeonKill": [0, 1, [["recover_%_maximum_life_on_kill", 1, 2]], [[227, 0]]], "JewelLifeRecoup": [0, 1, [["damage_taken_goes_to_life_over_4_seconds_%", 2, 3]], [[130, 0]]], "JewelLifeRegeneration": [0, 1, [["life_regeneration_rate_+%", 6, 9]], [[228, 0]]], "JewelLightningDamage": [0, 1, [["lightning_damage_+%", 8, 12]], [[47, 0]]], "JewelLightningPenetration": [0, 1, [["base_reduce_enemy_lightning_resistance_%", 6, 9]], [[229, 0]]], "JewelMaceDamage": [0, 1, [["mace_damage_+%", 9, 12]], [[230, 0]]], "JewelMaceStun": [0, 1, [["mace_hit_damage_stun_multiplier_+%", 16, 24]], [[231, 0]]], "JewelManaFlaskRecovery": [0, 1, [["flask_mana_to_recover_+%", 8, 12]], [[232, 0]]], "JewelManaFlaskChargeGen": [0, 1, [["mana_flask_charges_gained_+%", 12, 18]], [[233, 0]]], "JewelManaLeech": [0, 1, [["base_mana_leech_amount_+%", 8, 12]], [[234, 0]]], "JewelManaonKill": [0, 1, [["maximum_mana_%_gained_on_kill", 1, 2]], [[235, 0]]], "JewelManaRegeneration": [0, 1, [["mana_regeneration_rate_+%", 8, 12]], [[64, 0]]], "JewelMarkCastSpeed": [0, 1, [["mark_use_speed_+%", 8, 12]], [[236, 0]]], "JewelMarkDuration": [0, 1, [["mark_skill_duration_+%", 20, 30]], [[237, 0]]], "JewelMarkEffect": [0, 1, [["mark_effect_+%", 4, 8]], [[238, 0]]], "JewelMaximumColdResistance": [0, 1, [["base_maximum_cold_damage_resistance_%", 1, 1]], [[102, 0]]], "JewelMaximumFireResistance": [0, 1, [["base_maximum_fire_damage_resistance_%", 1, 1]], [[101, 0]]], "JewelMaximumLightningResistance": [0, 1, [["base_maximum_lightning_damage_resistance_%", 1, 1]], [[103, 0]]], "JewelMaximumRage": [0, 1, [["maximum_rage", 1, 2]], [[142, 0]]], "JewelMeleeDamage": [0, 1, [["melee_damage_+%", 8, 12]], [[239, 0]]], "JewelMinionAccuracy": [0, 1, [["minion_accuracy_rating_+%", 12, 18]], [[240, 0]]], "JewelMinionArea": [0, 1, [["minion_skill_area_of_effect_+%", 5, 8]], [[241, 0]]], "JewelMinionAttackandCastSpeed": [0, 1, [["minion_attack_and_cast_speed_+%", 2, 4]], [[242, 0]]], "JewelMinionChaosResistance": [0, 1, [["minion_chaos_resistance_%", 8, 12]], [[243, 0]]], "JewelMinionCriticalChance": [0, 1, [["minion_critical_strike_chance_+%", 12, 18]], [[244, 0]]], "JewelMinionCriticalMultiplier": [0, 1, [["minion_critical_strike_multiplier_+", 16, 24]], [[245, 0]]], "JewelMinionDamage": [0, 1, [["minion_damage_+%", 8, 12]], [[246, 0]]], "JewelMinionLife": [0, 1, [["minion_maximum_life_+%", 8, 12]], [[140, 0]]], "JewelMinionPhysicalDamageReduction": [0, 1, [["minion_additional_physical_damage_reduction_%", 9, 12]], [[247, 0]]], "JewelMinionResistances": [0, 1, [["minion_elemental_resistance_%", 6, 9]], [[248, 0]]], "JewelMinionReviveSpeed": [0, 1, [["minion_resummon_speed_+%", 8, 12]], [[249, 0]]], "JewelMovementSpeed": [0, 1, [["base_movement_velocity_+%", 1, 2]], [[27, 0]]], "JewelOfferingDuration": [0, 1, [["offering_duration_+%", 16, 24]], [[250, 0]]], "JewelOfferingLife": [0, 1, [["offering_life_+%", 16, 24]], [[251, 0]]], "JewelPhysicalDamage": [0, 1, [["physical_damage_+%", 8, 12]], [[252, 0]]], "JewelPiercingProjectiles": [0, 1, [["base_chance_to_pierce_%", 12, 18]], [[110, 0]]], "JewelPinBuildup": [0, 1, [["hit_damage_pin_multiplier_+%", 12, 18]], [[253, 0]]], "JewelPoisonChance": [0, 1, [["base_chance_to_poison_on_hit_%", 6, 9]], [[254, 0]]], "JewelPoisonDamage": [0, 1, [["base_poison_effect_+%", 8, 12]], [[255, 0]]], "JewelPoisonDuration": [0, 1, [["base_poison_duration_+%", 6, 9]], [[256, 0]]], "JewelProjectileDamage": [0, 1, [["projectile_damage_+%", 8, 12]], [[257, 0]]], "JewelProjectileSpeed": [0, 1, [["base_projectile_speed_+%", 4, 8]], [[129, 0]]], "JewelQuarterstaffDamage": [0, 1, [["quarterstaff_damage_+%", 9, 12]], [[258, 0]]], "JewelQuarterstaffFreezeBuildup": [0, 1, [["quarterstaff_hit_damage_freeze_multiplier_+%", 12, 18]], [[259, 0]]], "JewelQuarterstaffSpeed": [0, 1, [["quarterstaff_attack_speed_+%", 2, 4]], [[260, 0]]], "JewelQuiverEffect": [0, 1, [["quiver_mod_effect_+%", 4, 6]], [[261, 0]]], "JewelRageonHit": [0, 1, [["gain_x_rage_on_melee_hit", 1, 1]], [[262, 0]]], "JewelRagewhenHit": [0, 1, [["gain_x_rage_when_hit", 1, 3]], [[263, 0]]], "JewelShieldDefences": [0, 1, [["shield_armour_evasion_energy_shield_+%", 20, 30]], [[264, 0]]], "JewelShockChance": [0, 1, [["shock_chance_+%", 12, 18]], [[128, 0]]], "JewelShockDuration": [0, 1, [["shock_duration_+%", 16, 24]], [[265, 0]]], "JewelShockEffect": [0, 1, [["shock_effect_+%", 10, 15]], [[266, 0]]], "JewelSlowEffectOnSelf": [0, 1, [["base_slow_potency_+%", -6, -6]], [[267, 0]]], "JewelSpearAttackSpeed": [0, 1, [["spear_attack_speed_+%", 2, 4]], [[268, 0]]], "JewelSpearCriticalDamage": [0, 1, [["spear_critical_strike_multiplier_+", 12, 18]], [[269, 0]]], "JewelSpearDamage": [0, 1, [["spear_damage_+%", 9, 12]], [[270, 0]]], "JewelSpellCriticalChance": [0, 1, [["spell_critical_strike_chance_+%", 8, 12]], [[80, 0]]], "JewelSpellDamage": [0, 1, [["spell_damage_+%", 8, 12]], [[44, 0]]], "JewelStunBuildup": [0, 1, [["hit_damage_stun_multiplier_+%", 12, 18]], [[271, 0]]], "JewelStunThreshold": [0, 1, [["stun_threshold_+%", 9, 12]], [[272, 0]]], "JewelStunThresholdfromEnergyShield": [0, 1, [["add_%_maximum_energy_shield_to_stun_threshold", 8, 12]], [[273, 0]]], "JewelAilmentThresholdfromEnergyShield": [0, 1, [["add_%_maximum_energy_shield_to_ailment_threshold", 8, 12]], [[274, 0]]], "JewelStunThresholdIfNotStunnedRecently": [0, 1, [["stun_threshold_+%_when_not_stunned_recently", 16, 24]], [[275, 0]]], "JewelBleedingEffect": [0, 1, [["base_bleeding_effect_+%", 8, 12]], [[276, 0]]], "JewelSwordDamage": [0, 1, [["sword_damage_+%", 9, 12]], [[277, 0]]], "JewelSwordSpeed": [0, 1, [["sword_attack_speed_+%", 2, 4]], [[278, 0]]], "JewelThorns": [0, 1, [["thorns_damage_+%", 12, 18]], [[279, 0]]], "JewelTotemDamage": [0, 1, [["totem_damage_+%", 12, 16]], [[280, 0]]], "JewelTotemLife": [0, 1, [["totem_life_+%", 12, 18]], [[281, 0]]], "JewelTotemPlacementSpeed": [0, 1, [["summon_totem_cast_speed_+%", 12, 18]], [[282, 0]]], "JewelTrapDamage": [0, 1, [["trap_damage_+%", 9, 12]], [[283, 0]]], "JewelTriggeredSpellDamage": [0, 1, [["triggered_spell_spell_damage_+%", 12, 16]], [[284, 0]]], "JewelUnarmedDamage": [0, 1, [["unarmed_damage_+%", 9, 12]], [[285, 0]]], "JewelWarcryBuffEffect": [0, 1, [["warcry_buff_effect_+%", 8, 12]], [[286, 0]]], "JewelWarcryCooldown": [0, 1, [["warcry_cooldown_speed_+%", 8, 12]], [[287, 0]]], "JewelWarcryDamage": [0, 1, [["warcry_damage_+%", 12, 18]], [[288, 0]]], "JewelWarcrySpeed": [0, 1, [["warcry_speed_+%", 12, 18]], [[289, 0]]], "JewelWeaponSwapSpeed": [0, 1, [["weapon_swap_speed_+%", 15, 25]], [[290, 0]]], "JewelWitheredEffect": [0, 1, [["withered_magnitude_+%", 6, 9]], [[157, 0]]], "JewelUnarmedAttackSpeed": [0, 1, [["unarmed_attack_speed_+%", 2, 4]], [[291, 0]]], "JewelProjectileDamageIfMeleeHitRecently": [0, 1, [["projectile_damage_+%_if_youve_dealt_melee_hit_recently", 12, 18]], [[292, 0]]], "JewelMeleeDamageIfProjectileHitRecently": [0, 1, [["melee_damage_+%_if_youve_dealt_projectile_attack_hit_recently", 12, 18]], [[293, 0]]], "JewelParryDamage": [0, 1, [["parry_damage_+%", 16, 24]], [[294, 0]]], "JewelParriedDebuffDuration": [0, 1, [["parry_skill_effect_duration_+%", 10, 15]], [[295, 0]]], "JewelStunThresholdDuringParry": [0, 1, [["parry_stun_threshold_+%_during_parry", 16, 24]], [[296, 0]]], "JewelVolatilityOnKillChance": [0, 1, [["volatility_on_kill_%_chance", 2, 3]], [[297, 0]]], "JewelCompanionDamage": [0, 1, [["companion_damage_+%", 12, 18]], [[298, 0]]], "JewelCompanionLife": [0, 1, [["companion_maximum_life_+%", 12, 18]], [[299, 0]]], "JewelHazardDamage": [0, 1, [["hazard_damage_+%", 12, 18]], [[300, 0]]], "JewelIncisionChance": [0, 1, [["chance_to_inflict_incision_on_attack_hit_%", 16, 24]], [[301, 0]]], "JewelBannerValourGained": [0, 1, [["glory_generation_+%_for_banners", 14, 21]], [[302, 0]]], "JewelBannerArea": [0, 1, [["banner_area_of_effect_+%", 9, 12]], [[303, 0]]], "JewelBannerDuration": [0, 1, [["banner_duration_+%", 16, 24]], [[304, 0]]], "JewelPresenceRadius": [0, 1, [["presence_area_+%", 16, 24]], [[139, 0]]], "JewelAmbushDamage": [0, 1, [["ambushing_skill_damage_+%", 10, 15]], [[305, 0]]], "JewelTrapCooldownRecovery": [0, 1, [["placing_traps_cooldown_recovery_+%", 6, 10]], [[51, 0]]], "JewelImpaleMagnitude": [0, 1, [["impale_magnitude_+%", 8, 12]], [[306, 0]]], "JewelImpaleSurpassingExtract": [0, 1, [["surpassing_chance_%_to_extract_up_to_an_additional_impale_stack", 6, 10]], [[307, 0]]], "JewelAdditionalMaximumImpale": [0, 1, [["number_of_additional_maximum_impale_stacks", 1, 2]], [[308, 0]]], "JewelShadeLife": [0, 1, [["shade_maximum_life_+%", 10, 15]], [[309, 0]]], "JewelShadeDuration": [0, 1, [["shade_duration_+%", 10, 15]], [[310, 0]]], "JewelHazardRearmChance": [0, 1, [["hazard_rearm_surpassing_%_chance", 4, 6]], [[311, 0]]], "JewelFragmentDamage": [0, 1, [["fragment_skill_damage_+%", 10, 15]], [[312, 0]]], "JewelSanddiskArea": [0, 1, [["sand_disk_area_of_effect_+%", 4, 6]], [[313, 0]]], "JewelSanddiskTravelDistance": [0, 1, [["sand_disk_movement_speed_+%", 4, 6]], [[314, 0]]], "JewelSurpassingFissure": [0, 1, [["surpassing_chance_%_to_create_an_additional_fissure", 6, 10]], [[315, 0]]], "JewelRadiusMediumSize": [0, 1, [["local_jewel_effect_base_radius", 150, 150], ["local_jewel_display_radius_change", 1, 1]], [[316]]], "JewelRadiusLargeSize": [0, 1, [["local_jewel_effect_base_radius", 300, 300], ["local_jewel_display_radius_change", 2, 2], ["local_jewel_small_passive_in_radius_effect_+%", -25, -25]], [[317], [318, 2]]], "JewelRadiusSmallNodeEffect": [0, 1, [["local_jewel_small_passive_in_radius_effect_+%", 16, 24]], [[319, 0]]], "JewelRadiusNotableEffect": [0, 1, [["local_jewel_small_passive_in_radius_effect_+%", 16, 24]], [[319, 0]]], "JewelRadiusNotableEffectNew": [0, 1, [["local_jewel_notable_passive_in_radius_effect_+%", 16, 24]], [[320, 0]]], "JewelRadiusAccuracy": [0, 1, [["accuracy_rating_+%", 1, 2]], [[168, 0]]], "JewelRadiusAilmentChance": [0, 1, [["ailment_chance_+%", 4, 6]], [[169, 0]]], "JewelRadiusAilmentEffect": [0, 1, [["ailment_effect_+%", 4, 6]], [[170, 0]]], "JewelRadiusAilmentThreshold": [0, 1, [["ailment_threshold_+%", 2, 3]], [[171, 0]]], "JewelRadiusAreaofEffect": [0, 1, [["base_skill_area_of_effect_+%", 2, 3]], [[172, 0]]], "JewelRadiusArmour": [0, 1, [["physical_damage_reduction_rating_+%", 2, 3]], [[17, 0]]], "JewelRadiusArmourBreak": [0, 1, [["armour_break_amount_+%", 1, 2]], [[147, 0]]], "JewelRadiusArmourBreakDuration": [0, 1, [["armour_break_and_sundered_armour_duration_+%", 6, 9]], [[173, 0]]], "JewelRadiusAttackCriticalChance": [0, 1, [["attack_critical_strike_chance_+%", 4, 6]], [[81, 0]]], "JewelRadiusAttackCriticalDamage": [0, 1, [["attack_critical_strike_multiplier_+", 6, 9]], [[86, 0]]], "JewelRadiusAttackDamage": [0, 1, [["attack_damage_+%", 1, 2]], [[174, 0]]], "JewelRadiusAttackSpeed": [0, 1, [["attack_speed_+%", 1, 2]], [[73, 0]]], "JewelRadiusAuraEffect": [0, 1, [["aura_effect_+%", 1, 3]], [[175, 0]]], "JewelRadiusAxeDamage": [0, 1, [["axe_damage_+%", 1, 2]], [[176, 0]]], "JewelRadiusAxeSpeed": [0, 1, [["axe_attack_speed_+%", 1, 2]], [[177, 0]]], "JewelRadiusBleedingChance": [0, 1, [["base_chance_to_inflict_bleeding_%", 1, 1]], [[178, 0]]], "JewelRadiusBleedingDuration": [0, 1, [["base_bleed_duration_+%", 4, 6]], [[179, 0]]], "JewelRadiusBlindEffect": [0, 1, [["blind_effect_+%", 3, 5]], [[180, 0]]], "JewelRadiusBlindonHit": [0, 1, [["attacks_chance_to_blind_on_hit_%", 1, 1]], [[181, 0]]], "JewelRadiusBlock": [0, 1, [["block_chance_+%", 1, 3]], [[90, 0]]], "JewelRadiusDamageVsRareOrUnique": [0, 1, [["damage_+%_to_rare_and_unique_enemies", 2, 3]], [[182, 0]]], "JewelRadiusBowAccuracyRating": [0, 1, [["bow_accuracy_rating_+%", 1, 2]], [[183, 0]]], "JewelRadiusBowDamage": [0, 1, [["bow_damage_+%", 1, 2]], [[184, 0]]], "JewelRadiusBowSpeed": [0, 1, [["bow_attack_speed_+%", 1, 2]], [[185, 0]]], "JewelRadiusCastSpeed": [0, 1, [["base_cast_speed_+%", 1, 2]], [[75, 0]]], "JewelRadiusChainFromTerrain": [0, 1, [["projectile_chance_to_chain_1_extra_time_from_terrain_%", 1, 2]], [[186, 0]]], "JewelRadiusCharmDuration": [0, 1, [["charm_duration_+%", 1, 2]], [[118, 0]]], "JewelRadiusCharmChargesGained": [0, 1, [["charm_charges_gained_+%", 4, 6]], [[122, 0]]], "JewelRadiusCharmDamageWhileUsing": [0, 1, [["damage_+%_while_using_charm", 2, 3]], [[187, 0]]], "JewelRadiusChaosDamage": [0, 1, [["chaos_damage_+%", 1, 2]], [[48, 0]]], "JewelRadiusChillDuration": [0, 1, [["chill_duration_+%", 8, 12]], [[188, 0]]], "JewelRadiusColdDamage": [0, 1, [["cold_damage_+%", 1, 2]], [[46, 0]]], "JewelRadiusColdPenetration": [0, 1, [["base_reduce_enemy_cold_resistance_%", 1, 2]], [[189, 0]]], "JewelRadiusCooldownSpeed": [0, 1, [["base_cooldown_speed_+%", 1, 3]], [[190, 0]]], "JewelRadiusCorpses": [0, 1, [["damage_+%_if_you_have_consumed_a_corpse_recently", 2, 3]], [[191, 0]]], "JewelRadiusCriticalAilmentEffect": [0, 1, [["critical_hit_damaging_ailment_effect_+%", 6, 9]], [[192, 0]]], "JewelRadiusCriticalChance": [0, 1, [["critical_strike_chance_+%", 4, 6]], [[78, 0]]], "JewelRadiusCriticalDamage": [0, 1, [["base_critical_strike_multiplier_+", 6, 9]], [[83, 0]]], "JewelRadiusSpellCriticalDamage": [0, 1, [["base_spell_critical_strike_multiplier_+", 6, 9]], [[85, 0]]], "JewelRadiusCrossbowDamage": [0, 1, [["crossbow_damage_+%", 1, 2]], [[193, 0]]], "JewelRadiusCrossbowReloadSpeed": [0, 1, [["reload_speed_+%", 5, 7]], [[194, 0]]], "JewelRadiusCrossbowSpeed": [0, 1, [["crossbow_attack_speed_+%", 1, 2]], [[195, 0]]], "JewelRadiusCurseArea": [0, 1, [["curse_area_of_effect_+%", 4, 6]], [[196, 0]]], "JewelRadiusCurseDuration": [0, 1, [["base_curse_duration_+%", 2, 4]], [[198, 0]]], "JewelRadiusCurseEffect": [0, 1, [["curse_effect_+%", 1, 1]], [[156, 0]]], "JewelRadiusDaggerCriticalChance": [0, 1, [["dagger_critical_strike_chance_+%", 4, 6]], [[199, 0]]], "JewelRadiusDaggerDamage": [0, 1, [["dagger_damage_+%", 1, 2]], [[200, 0]]], "JewelRadiusDaggerSpeed": [0, 1, [["dagger_attack_speed_+%", 1, 2]], [[201, 0]]], "JewelRadiusDamagefromMana": [0, 1, [["base_damage_removed_from_mana_before_life_%", 1, 1]], [[202, 0]]], "JewelRadiusDamagevsArmourBrokenEnemies": [0, 1, [["damage_+%_against_enemies_with_fully_broken_armour", 3, 4]], [[203, 0]]], "JewelRadiusDamagingAilmentDuration": [0, 1, [["damaging_ailment_duration_+%", 4, 5]], [[204, 0]]], "JewelRadiusDazeBuildup": [0, 1, [["base_chance_to_daze_%", 1, 1]], [[205, 0]]], "JewelRadiusDebuffExpiry": [0, 1, [["debuff_time_passed_+%", 3, 5]], [[206, 0]]], "JewelRadiusElementalAilmentDuration": [0, 1, [["ignite_shock_chill_duration_+%", 3, 5]], [[207, 0]]], "JewelRadiusElementalDamage": [0, 1, [["elemental_damage_+%", 1, 2]], [[208, 0]]], "JewelRadiusEmpoweredAttackDamage": [0, 1, [["empowered_attack_damage_+%", 2, 3]], [[209, 0]]], "JewelRadiusEnergy": [0, 1, [["energy_generated_+%", 2, 4]], [[210, 0]]], "JewelRadiusEnergyShield": [0, 1, [["maximum_energy_shield_+%", 2, 3]], [[19, 0]]], "JewelRadiusEnergyShieldDelay": [0, 1, [["energy_shield_delay_-%", 5, 7]], [[107, 0]]], "JewelRadiusEnergyShieldRecharge": [0, 1, [["energy_shield_recharge_rate_+%", 2, 3]], [[106, 0]]], "JewelRadiusEvasion": [0, 1, [["evasion_rating_+%", 2, 3]], [[18, 0]]], "JewelRadiusFasterAilments": [0, 1, [["damaging_ailments_deal_damage_+%_faster", 2, 3]], [[211, 0]]], "JewelRadiusFireDamage": [0, 1, [["fire_damage_+%", 1, 2]], [[45, 0]]], "JewelRadiusFirePenetration": [0, 1, [["base_reduce_enemy_fire_resistance_%", 1, 2]], [[212, 0]]], "JewelRadiusFlailCriticalChance": [0, 1, [["flail_critical_strike_chance_+%", 4, 6]], [[213, 0]]], "JewelRadiusFlailDamage": [0, 1, [["flail_damage_+%", 1, 2]], [[214, 0]]], "JewelRadiusFlaskChargesGained": [0, 1, [["flask_charges_gained_+%", 3, 5]], [[120, 0]]], "JewelRadiusFlaskDuration": [0, 1, [["flask_duration_+%", 1, 2]], [[215, 0]]], "JewelRadiusFocusEnergyShield": [0, 1, [["energy_shield_from_focus_+%", 16, 24]], [[216, 0]]], "JewelRadiusForkingProjectiles": [0, 1, [["chance_to_fork_extra_projectile_%", 5, 7]], [[217, 0]]], "JewelRadiusFreezeAmount": [0, 1, [["hit_damage_freeze_multiplier_+%", 6, 9]], [[127, 0]]], "JewelRadiusFreezeThreshold": [0, 1, [["freeze_threshold_+%", 2, 4]], [[218, 0]]], "JewelRadiusHeraldDamage": [0, 1, [["damage_+%_with_herald_skills", 2, 4]], [[219, 0]]], "JewelRadiusIgniteChance": [0, 1, [["ignite_chance_+%", 2, 3]], [[126, 0]]], "JewelRadiusIgniteEffect": [0, 1, [["base_ignite_effect_+%", 4, 6]], [[220, 0]]], "JewelRadiusIncreasedDuration": [0, 1, [["skill_effect_duration_+%", 3, 5]], [[221, 0]]], "JewelRadiusKnockback": [0, 1, [["knockback_distance_+%", 4, 6]], [[222, 0]]], "JewelRadiusLifeCost": [0, 1, [["base_skill_cost_life_instead_of_mana_%", 2, 3]], [[223, 0]]], "JewelRadiusLifeFlaskRecovery": [0, 1, [["flask_life_to_recover_+%", 2, 3]], [[224, 0]]], "JewelRadiusLifeFlaskChargeGen": [0, 1, [["life_flask_charges_gained_+%", 6, 9]], [[225, 0]]], "JewelRadiusLifeLeech": [0, 1, [["base_life_leech_amount_+%", 2, 3]], [[226, 0]]], "JewelRadiusLifeonKill": [0, 1, [["recover_%_maximum_life_on_kill", 1, 1]], [[227, 0]]], "JewelRadiusLifeRecoup": [0, 1, [["damage_taken_goes_to_life_over_4_seconds_%", 1, 1]], [[130, 0]]], "JewelRadiusLifeRegeneration": [0, 1, [["life_regeneration_rate_+%", 3, 5]], [[228, 0]]], "JewelRadiusLightningDamage": [0, 1, [["lightning_damage_+%", 1, 2]], [[47, 0]]], "JewelRadiusLightningPenetration": [0, 1, [["base_reduce_enemy_lightning_resistance_%", 1, 2]], [[229, 0]]], "JewelRadiusMaceDamage": [0, 1, [["mace_damage_+%", 1, 2]], [[230, 0]]], "JewelRadiusMaceStun": [0, 1, [["mace_hit_damage_stun_multiplier_+%", 8, 12]], [[231, 0]]], "JewelRadiusManaFlaskRecovery": [0, 1, [["flask_mana_to_recover_+%", 1, 2]], [[232, 0]]], "JewelRadiusManaFlaskChargeGen": [0, 1, [["mana_flask_charges_gained_+%", 6, 9]], [[233, 0]]], "JewelRadiusManaLeech": [0, 1, [["base_mana_leech_amount_+%", 1, 2]], [[234, 0]]], "JewelRadiusManaonKill": [0, 1, [["maximum_mana_%_gained_on_kill", 1, 1]], [[235, 0]]], "JewelRadiusManaRegeneration": [0, 1, [["mana_regeneration_rate_+%", 1, 2]], [[64, 0]]], "JewelRadiusMarkCastSpeed": [0, 1, [["mark_use_speed_+%", 2, 3]], [[236, 0]]], "JewelRadiusMarkDuration": [0, 1, [["mark_skill_duration_+%", 3, 4]], [[237, 0]]], "JewelRadiusMarkEffect": [0, 1, [["mark_effect_+%", 2, 3]], [[238, 0]]], "JewelRadiusMaximumRage": [0, 1, [["maximum_rage", 1, 1]], [[142, 0]]], "JewelRadiusMeleeDamage": [0, 1, [["melee_damage_+%", 1, 2]], [[239, 0]]], "JewelRadiusMinionAccuracy": [0, 1, [["minion_accuracy_rating_+%", 2, 3]], [[240, 0]]], "JewelRadiusMinionArea": [0, 1, [["minion_skill_area_of_effect_+%", 3, 5]], [[241, 0]]], "JewelRadiusMinionAttackandCastSpeed": [0, 1, [["minion_attack_and_cast_speed_+%", 1, 2]], [[242, 0]]], "JewelRadiusMinionChaosResistance": [0, 1, [["minion_chaos_resistance_%", 1, 2]], [[243, 0]]], "JewelRadiusMinionCriticalChance": [0, 1, [["minion_critical_strike_chance_+%", 6, 9]], [[244, 0]]], "JewelRadiusMinionCriticalMultiplier": [0, 1, [["minion_critical_strike_multiplier_+", 8, 12]], [[245, 0]]], "JewelRadiusMinionDamage": [0, 1, [["minion_damage_+%", 1, 2]], [[246, 0]]], "JewelRadiusMinionLife": [0, 1, [["minion_maximum_life_+%", 1, 2]], [[140, 0]]], "JewelRadiusMinionPhysicalDamageReduction": [0, 1, [["minion_additional_physical_damage_reduction_%", 1, 2]], [[247, 0]]], "JewelRadiusMinionResistances": [0, 1, [["minion_elemental_resistance_%", 1, 2]], [[248, 0]]], "JewelRadiusMinionReviveSpeed": [0, 1, [["minion_resummon_speed_+%", 4, 6]], [[249, 0]]], "JewelRadiusMovementSpeed": [0, 1, [["base_movement_velocity_+%", 1, 1]], [[27, 0]]], "JewelRadiusOfferingDuration": [0, 1, [["offering_duration_+%", 8, 12]], [[250, 0]]], "JewelRadiusOfferingLife": [0, 1, [["offering_life_+%", 2, 3]], [[251, 0]]], "JewelRadiusPhysicalDamage": [0, 1, [["physical_damage_+%", 1, 2]], [[252, 0]]], "JewelRadiusPiercingProjectiles": [0, 1, [["base_chance_to_pierce_%", 6, 9]], [[110, 0]]], "JewelRadiusPinBuildup": [0, 1, [["hit_damage_pin_multiplier_+%", 6, 9]], [[253, 0]]], "JewelRadiusPoisonChance": [0, 1, [["base_chance_to_poison_on_hit_%", 1, 1]], [[254, 0]]], "JewelRadiusPoisonDamage": [0, 1, [["base_poison_effect_+%", 4, 6]], [[255, 0]]], "JewelRadiusPoisonDuration": [0, 1, [["base_poison_duration_+%", 4, 6]], [[256, 0]]], "JewelRadiusProjectileDamage": [0, 1, [["projectile_damage_+%", 1, 2]], [[257, 0]]], "JewelRadiusProjectileSpeed": [0, 1, [["base_projectile_speed_+%", 2, 3]], [[129, 0]]], "JewelRadiusQuarterstaffDamage": [0, 1, [["quarterstaff_damage_+%", 1, 2]], [[258, 0]]], "JewelRadiusQuarterstaffFreezeBuildup": [0, 1, [["quarterstaff_hit_damage_freeze_multiplier_+%", 6, 9]], [[259, 0]]], "JewelRadiusQuarterstaffSpeed": [0, 1, [["quarterstaff_attack_speed_+%", 1, 2]], [[260, 0]]], "JewelRadiusQuiverEffect": [0, 1, [["quiver_mod_effect_+%", 2, 3]], [[261, 0]]], "JewelRadiusRageonHit": [0, 1, [["gain_x_rage_on_melee_hit", 1, 1]], [[262, 0]]], "JewelRadiusRagewhenHit": [0, 1, [["gain_x_rage_when_hit", 1, 2]], [[263, 0]]], "JewelRadiusShieldDefences": [0, 1, [["shield_armour_evasion_energy_shield_+%", 9, 14]], [[264, 0]]], "JewelRadiusShockChance": [0, 1, [["shock_chance_+%", 2, 3]], [[128, 0]]], "JewelRadiusShockDuration": [0, 1, [["shock_duration_+%", 2, 3]], [[265, 0]]], "JewelRadiusShockEffect": [0, 1, [["shock_effect_+%", 5, 7]], [[266, 0]]], "JewelRadiusSlowEffectOnSelf": [0, 1, [["base_slow_potency_+%", -5, -2]], [[267, 0]]], "JewelRadiusSpearAttackSpeed": [0, 1, [["spear_attack_speed_+%", 1, 2]], [[268, 0]]], "JewelRadiusSpearCriticalDamage": [0, 1, [["spear_critical_strike_multiplier_+", 6, 9]], [[269, 0]]], "JewelRadiusSpearDamage": [0, 1, [["spear_damage_+%", 1, 2]], [[270, 0]]], "JewelRadiusSpellCriticalChance": [0, 1, [["spell_critical_strike_chance_+%", 4, 6]], [[80, 0]]], "JewelRadiusSpellDamage": [0, 1, [["spell_damage_+%", 1, 2]], [[44, 0]]], "JewelRadiusStunBuildup": [0, 1, [["hit_damage_stun_multiplier_+%", 6, 9]], [[271, 0]]], "JewelRadiusStunThreshold": [0, 1, [["stun_threshold_+%", 1, 2]], [[272, 0]]], "JewelRadiusStunThresholdfromEnergyShield": [0, 1, [["add_%_maximum_energy_shield_to_stun_threshold", 1, 2]], [[273, 0]]], "JewelRadiusAilmentThresholdfromEnergyShield": [0, 1, [["add_%_maximum_energy_shield_to_ailment_threshold", 1, 2]], [[274, 0]]], "JewelRadiusStunThresholdIfNotStunnedRecently": [0, 1, [["stun_threshold_+%_when_not_stunned_recently", 2, 3]], [[275, 0]]], "JewelRadiusBleedingEffect": [0, 1, [["base_bleeding_effect_+%", 4, 6]], [[276, 0]]], "JewelRadiusSwordDamage": [0, 1, [["sword_damage_+%", 1, 2]], [[277, 0]]], "JewelRadiusSwordSpeed": [0, 1, [["sword_attack_speed_+%", 1, 2]], [[278, 0]]], "JewelRadiusThorns": [0, 1, [["thorns_damage_+%", 2, 3]], [[279, 0]]], "JewelRadiusTotemDamage": [0, 1, [["totem_damage_+%", 2, 3]], [[280, 0]]], "JewelRadiusTotemLife": [0, 1, [["totem_life_+%", 2, 3]], [[281, 0]]], "JewelRadiusTotemPlacementSpeed": [0, 1, [["summon_totem_cast_speed_+%", 2, 3]], [[282, 0]]], "JewelRadiusTrapDamage": [0, 1, [["trap_damage_+%", 1, 2]], [[283, 0]]], "JewelRadiusTriggeredSpellDamage": [0, 1, [["triggered_spell_spell_damage_+%", 2, 3]], [[284, 0]]], "JewelRadiusUnarmedDamage": [0, 1, [["unarmed_damage_+%", 1, 2]], [[285, 0]]], "JewelRadiusWarcryBuffEffect": [0, 1, [["warcry_buff_effect_+%", 4, 6]], [[286, 0]]], "JewelRadiusWarcryCooldown": [0, 1, [["warcry_cooldown_speed_+%", 4, 6]], [[287, 0]]], "JewelRadiusWarcryDamage": [0, 1, [["warcry_damage_+%", 2, 3]], [[288, 0]]], "JewelRadiusWarcrySpeed": [0, 1, [["warcry_speed_+%", 2, 3]], [[289, 0]]], "JewelRadiusWeaponSwapSpeed": [0, 1, [["weapon_swap_speed_+%", 2, 4]], [[290, 0]]], "JewelRadiusWitheredEffect": [0, 1, [["withered_magnitude_+%", 3, 5]], [[157, 0]]], "JewelRadiusUnarmedAttackSpeed": [0, 1, [["unarmed_attack_speed_+%", 1, 2]], [[291, 0]]], "JewelRadiusProjectileDamageIfMeleeHitRecently": [0, 1, [["projectile_damage_+%_if_youve_dealt_melee_hit_recently", 2, 3]], [[292, 0]]], "JewelRadiusMeleeDamageIfProjectileHitRecently": [0, 1, [["melee_damage_+%_if_youve_dealt_projectile_attack_hit_recently", 2, 3]], [[293, 0]]], "JewelRadiusParryDamage": [0, 1, [["parry_damage_+%", 2, 3]], [[294, 0]]], "JewelRadiusParriedDebuffDuration": [0, 1, [["parry_skill_effect_duration_+%", 6, 9]], [[295, 0]]], "JewelRadiusStunThresholdDuringParry": [0, 1, [["parry_stun_threshold_+%_during_parry", 8, 12]], [[296, 0]]], "JewelRadiusVolatilityOnKillChance": [0, 1, [["volatility_on_kill_%_chance", 1, 1]], [[297, 0]]], "JewelRadiusCompanionDamage": [0, 1, [["companion_damage_+%", 2, 3]], [[298, 0]]], "JewelRadiusCompanionLife": [0, 1, [["companion_maximum_life_+%", 2, 3]], [[299, 0]]], "JewelRadiusHazardDamage": [0, 1, [["hazard_damage_+%", 2, 3]], [[300, 0]]], "JewelRadiusIncisionChance": [0, 1, [["chance_to_inflict_incision_on_attack_hit_%", 3, 5]], [[301, 0]]], "JewelRadiusBannerValourGained": [0, 1, [["glory_generation_+%_for_banners", 8, 12]], [[302, 0]]], "JewelRadiusBannerArea": [0, 1, [["banner_area_of_effect_+%", 2, 3]], [[303, 0]]], "JewelRadiusBannerDuration": [0, 1, [["banner_duration_+%", 3, 4]], [[304, 0]]], "JewelRadiusPresenceRadius": [0, 1, [["presence_area_+%", 8, 12]], [[139, 0]]], "JewelRadiusIncLightningColdToFire": [0, 1, [["local_jewel_transform_damage_increases_from_cold_lightning_to_fire", 1, 1]], [[321], [322]]], "JewelRadiusIncLightningFireToCold": [0, 1, [["local_jewel_transform_damage_increases_from_fire_lightning_to_cold", 1, 1]], [[321], [323]]], "JewelRadiusIncColdFreToLightning": [0, 1, [["local_jewel_transform_damage_increases_from_cold_fire_to_lightning", 1, 1]], [[321], [324]]], "JewelRadiusAmbushDamage": [0, 1, [["ambushing_skill_damage_+%", 2, 3]], [[305, 0]]], "JewelRadiusTrapCooldownRecovery": [0, 1, [["placing_traps_cooldown_recovery_+%", 3, 4]], [[51, 0]]], "JewelRadiusImpaleMagnitude": [0, 1, [["impale_magnitude_+%", 2, 3]], [[306, 0]]], "JewelRadiusImpaleSurpassingExtract": [0, 1, [["surpassing_chance_%_to_extract_up_to_an_additional_impale_stack", 3, 4]], [[307, 0]]], "JewelRadiusShadeLife": [0, 1, [["shade_maximum_life_+%", 2, 3]], [[309, 0]]], "JewelRadiusShadeDuration": [0, 1, [["shade_duration_+%", 2, 3]], [[310, 0]]], "JewelRadiusHazardRearmChance": [0, 1, [["hazard_rearm_surpassing_%_chance", 3, 5]], [[311, 0]]], "JewelRadiusFragmentDamage": [0, 1, [["fragment_skill_damage_+%", 2, 3]], [[312, 0]]], "JewelRadiusSanddiskArea": [0, 1, [["sand_disk_area_of_effect_+%", 3, 4]], [[313, 0]]], "JewelRadiusSanddiskTravelDistance": [0, 1, [["sand_disk_movement_speed_+%", 3, 4]], [[314, 0]]], "JewelRadiusSurpassingFissure": [0, 1, [["surpassing_chance_%_to_create_an_additional_fissure", 3, 4]], [[315, 0]]], "CraftedJewelPrefixEffect": [0, 1, [["local_non_unique_item_explicit_prefix_mod_magnitudes_+%", 40, 60]], [[325, 0]]], "CraftedJewelSuffixEffect": [0, 1, [["local_non_unique_item_explicit_suffix_mod_magnitudes_+%", 40, 60]], [[326, 0]]], "CraftedJewelRadiusExtraLargeSize": [0, 1, [["local_jewel_effect_base_radius", 300, 300], ["local_jewel_display_radius_change", 3, 3]], [[327]]], "CraftedJewelRadiusFireResistance": [0, 1, [["base_fire_damage_resistance_%", 5, 7]], [[4, 0]]], "CraftedJewelRadiusColdResistance": [0, 1, [["base_cold_damage_resistance_%", 5, 7]], [[5, 0]]], "CraftedJewelRadiusLightningResistance": [0, 1, [["base_lightning_damage_resistance_%", 5, 7]], [[6, 0]]], "CraftedJewelRadiusChaosResistance": [0, 1, [["base_chaos_damage_resistance_%", 4, 5]], [[9, 0]]], "CraftedJewelMaximumChaosResistance": [0, 1, [["base_maximum_chaos_damage_resistance_%", 1, 1]], [[104, 0]]], "CraftedJewelAdditionalPrefixAllowed": [0, 1, [["local_maximum_prefixes_allowed_+", 1, 1], ["local_maximum_suffixes_allowed_+", 0, 0]], [[328, 0]]], "CraftedJewelAdditionalSuffixAllowed": [0, 1, [["local_maximum_prefixes_allowed_+", 0, 0], ["local_maximum_suffixes_allowed_+", 1, 1]], [[329, 1]]], "CraftedJewelDebilitateOnHitWhileEmeraldSapphireSocketed": [0, 1, [["apply_debilitate_on_hit_while_emerald_sapphire_socketed", 1, 1]], [[330]]], "CraftedJewelBlindOnHitWhileRubySapphireSocketed": [0, 1, [["apply_blind_on_hit_while_ruby_sapphire_socketed", 1, 1]], [[331]]], "CraftedJewelExposureOnHitWhileRubyEmeraldSocketed": [0, 1, [["apply_exposure_on_hit_while_ruby_emerald_socketed", 1, 1]], [[332]]], "EssenceLocalRuneAndSoulCoreEffect1": [0, 1, [["local_socketed_items_effect_+%", 60, 60]], [[333, 0]]], "EssenceCorruptForTwoEnchantments1": [0, 1, [["local_force_corruption_outcome_two_enchants", 1, 1]], [[334]]], "EssenceAbyssPrefix": [0, 1, [["essence_abyss_guaranteed_pick", 1, 1]], [[335]]], "EssenceAbyssSuffix": [0, 1, [["essence_abyss_guaranteed_pick", 1, 1]], [[335]]], "EssenceBreach": [0, 1, [["local_maximum_quality_+", 20, 20]], [[336, 0]]], "EssenceVampireCorruptedBloodWithEmpoweredSpells1": [0, 1, [["empowered_spells_inflict_%_of_damage_as_corrupted_blood_on_hit", 20, 30]], [[337], [338, 0]]], "EssenceVampireCorruptedBloodWithCriticalHits1": [0, 1, [["local_apply_%_damage_as_corrupted_blood_on_crit", 21, 27]], [[339], [338, 0]]], "MapAbyssalOverrun": [0, 1, [["map_abyss_overrun_extra_pits", 14, 18], ["map_abyss_overrun_no_monsters", 1, 1], ["map_abyss_num_additional_rare_monsters", 3, 3], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_pack_size_+%_final_from_map", 10, 10], ["map_abyss_tower_augment_quantity_+%_final_from_overrun_unique_tablet", 0, 0]], [[340, 0], [341], [342, 2]]], "MapAbyssalAdditionalPits": [0, 1, [["map_abyss_overrun_extra_pits", 2, 3], ["map_map_item_drop_chance_+%_final_from_map", 20, 20], ["map_item_drop_rarity_+%_final_from_map", 25, 25]], [[340, 0]]], "MapAbyssalIncreasedAbyssMonsters": [0, 1, [["map_abyss_monster_spawn_amount_+%", 50, 100], ["map_map_item_drop_chance_+%_final_from_map", 20, 20], ["map_pack_size_+%_final_from_map", 12, 12]], [[343, 0]]], "MapAbyssalAbyssMonsterExperience": [0, 1, [["map_abyss_monster_experience_+%", 50, 100], ["map_map_item_drop_chance_+%_final_from_map", 20, 20], ["map_pack_size_+%_final_from_map", 16, 16]], [[344, 0]]], "MapAbyssCracksAlwaysLeadToDepths": [0, 1, [["map_contains_abyss_depths_with_no_boss", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 20, 20], ["map_item_drop_rarity_+%_final_from_map", 25, 25]], [[345]]], "MapAbyssAlwaysContainsBoss": [0, 1, [["map_contains_abyss_boss", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 10, 10], ["map_item_drop_rarity_+%_final_from_map", 25, 25]], [[346]]], "MapAbyssCracksAllMagicMonsterChance": [0, 1, [["map_abyss_%_chance_path_spawns_at_least_magic_monsters", 40, 60], ["map_abyss_%_chance_chasm_spawns_at_least_magic_monsters", 50, 80], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_number_of_magic_packs_+%", 40, 40]], [[347, 0], [348, 1]]], "MapAbyssDifficultyRewardIncreasePerPit": [0, 1, [["map_abyss_monsters_enhanced_per_chasm_closed", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 20, 20], ["map_pack_size_+%_final_from_map", 12, 12]], [[349]]], "MapAbyssContainsHarvester": [0, 1, [["map_monster_additional_abyssal_monolithic_slug_packs", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_pack_size_+%_final_from_map", 12, 12]], [[350]]], "MapAbyssModManaSiphonGround": [0, 1, [["map_ground_mana_siphoning_mana_degeneration_per_minute", 1200, 1200], ["map_ground_mana_siphoning_base_lightning_damage_to_deal_per_minute", 7200, 7200], ["map_ground_effect_radius", 16, 16], ["map_ground_effect_patches_per_100_tiles", 10, 10], ["map_ground_mana_siphoning", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 35, 35], ["map_pack_size_+%_final_from_map", 18, 18]], [[351]]], "MapAbyssRareMonstersAbyssalModifier": [0, 1, [["map_natural_rare_monsters_have_x_additional_abyssal_modifiers", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_number_of_rare_packs_+%", 30, 30]], [[352, 0]]], "MapAbyssRareMonstersSoulEater": [0, 1, [["map_natural_rare_monsters_have_soul_eater", 1, 1], ["map_player_soul_eater_souls_stolen_on_rare_kill", 1, 1], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_pack_size_+%_final_from_map", 18, 18]], [[353], [354]]], "MapAbyssGuaranteeRewards": [0, 1, [["map_abyss_no_reward_chance_+%", -100, -100], ["map_map_item_drop_chance_+%_final_from_map", 25, 25], ["map_number_of_magic_packs_+%", 40, 40], ["map_number_of_rare_packs_+%", 30, 30]], [[355]]], "MapAbyssVines": [0, 1, [["map_monster_add_x_grasping_vines_on_hit", 1, 1], ["map_pack_size_+%_final_from_map", 22, 22], ["map_map_item_drop_chance_+%_final_from_map", 30, 30]], [[356, 0]]], "MapAbyssActionSpeed": [0, 1, [["map_player_speed_+%_final_per_recent_skill_use", -3, -3], ["map_item_drop_rarity_+%_final_from_map", 45, 45], ["map_map_item_drop_chance_+%_final_from_map", 25, 25]], [[357, 0]]], "MapAbyssDamageRotation": [0, 1, [["map_uber_map_player_damage_cycle", 1, 1], ["map_number_of_rare_packs_+%", 50, 50], ["map_map_item_drop_chance_+%_final_from_map", 40, 40]], [[358]]], "MapAbyssMarkedForDeath": [0, 1, [["map_player_death_mark_on_rare_unique_kill_ms", 1e4, 1e4], ["map_pack_size_+%_final_from_map", 10, 10], ["map_item_drop_rarity_+%_final_from_map", 40, 40], ["map_item_drop_quantity_+%", 0, 0], ["map_map_item_drop_chance_+%_final_from_map", 25, 25]], [[359, 1], [360]]], "BeltFlaskLifeRecoveryRateEssence1": [6, 7, [["flask_life_recovery_rate_+%", 8, 11]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence2": [5, 7, [["flask_life_recovery_rate_+%", 12, 15]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence3": [4, 7, [["flask_life_recovery_rate_+%", 16, 19]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence4": [3, 7, [["flask_life_recovery_rate_+%", 20, 23]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence5": [2, 7, [["flask_life_recovery_rate_+%", 24, 27]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence6": [1, 7, [["flask_life_recovery_rate_+%", 28, 31]], [[116, 0]]], "BeltFlaskLifeRecoveryRateEssence7": [0, 7, [["flask_life_recovery_rate_+%", 32, 35]], [[116, 0]]], "BeltFlaskManaRecoveryRateEssence1": [2, 3, [["flask_mana_recovery_rate_+%", 11, 15]], [[117, 0]]], "BeltFlaskManaRecoveryRateEssence2": [1, 3, [["flask_mana_recovery_rate_+%", 16, 20]], [[117, 0]]], "BeltFlaskManaRecoveryRateEssence3": [0, 3, [["flask_mana_recovery_rate_+%", 21, 25]], [[117, 0]]], "ChanceToAvoidShockEssence2_": [5, 6, [["base_avoid_shock_%", 35, 38]], [[361, 0]]], "ChanceToAvoidShockEssence3": [4, 6, [["base_avoid_shock_%", 39, 42]], [[361, 0]]], "ChanceToAvoidShockEssence4": [3, 6, [["base_avoid_shock_%", 43, 46]], [[361, 0]]], "ChanceToAvoidShockEssence5": [2, 6, [["base_avoid_shock_%", 47, 50]], [[361, 0]]], "ChanceToAvoidShockEssence6": [1, 6, [["base_avoid_shock_%", 51, 55]], [[361, 0]]], "ChanceToAvoidShockEssence7": [0, 6, [["base_avoid_shock_%", 56, 60]], [[361, 0]]], "AttackerTakesDamageEssence5": [2, 3, [["physical_damage_to_return_to_melee_attacker", 51, 100]], [[362, 0]]], "AttackerTakesDamageEssence6": [1, 3, [["physical_damage_to_return_to_melee_attacker", 101, 150]], [[362, 0]]], "AttackerTakesDamageEssence7": [0, 3, [["physical_damage_to_return_to_melee_attacker", 151, 200]], [[362, 0]]], "ChanceToAvoidFreezeEssence3": [4, 5, [["base_avoid_chill_%", 0, 0], ["base_avoid_freeze_%", 39, 42]], [[363, 1]]], "ChanceToAvoidFreezeEssence4": [3, 5, [["base_avoid_chill_%", 0, 0], ["base_avoid_freeze_%", 43, 46]], [[363, 1]]], "ChanceToAvoidFreezeEssence5": [2, 5, [["base_avoid_chill_%", 0, 0], ["base_avoid_freeze_%", 47, 50]], [[363, 1]]], "ChanceToAvoidFreezeEssence6": [1, 5, [["base_avoid_chill_%", 0, 0], ["base_avoid_freeze_%", 51, 55]], [[363, 1]]], "ChanceToAvoidFreezeEssence7": [0, 5, [["base_avoid_chill_%", 0, 0], ["base_avoid_freeze_%", 56, 60]], [[363, 1]]], "AdditionalShieldBlockChance1": [3, 4, [["local_additional_block_chance_%", 1, 2]], [[364, 0]]], "AdditionalShieldBlockChance2": [2, 4, [["local_additional_block_chance_%", 3, 4]], [[364, 0]]], "AdditionalShieldBlockChance3": [1, 4, [["local_additional_block_chance_%", 5, 6]], [[364, 0]]], "AdditionalShieldBlockChance4": [0, 4, [["local_additional_block_chance_%", 7, 8]], [[364, 0]]], "PhysicalDamageTakenAsFirePercentWarbands": [0, 1, [["physical_damage_taken_%_as_fire", 10, 10]], [[365, 0]]], "ChanceToAvoidIgniteEssence4": [3, 4, [["base_avoid_ignite_%", 43, 46]], [[366, 0]]], "ChanceToAvoidIgniteEssence5": [2, 4, [["base_avoid_ignite_%", 47, 50]], [[366, 0]]], "ChanceToAvoidIgniteEssence6": [1, 4, [["base_avoid_ignite_%", 51, 55]], [[366, 0]]], "ChanceToAvoidIgniteEssence7_": [0, 4, [["base_avoid_ignite_%", 56, 60]], [[366, 0]]], "ChanceToBlockProjectileAttacks1_": [5, 6, [["additional_block_chance_against_projectiles_%", 1, 2]], [[367, 0]]], "ChanceToBlockProjectileAttacks2": [4, 6, [["additional_block_chance_against_projectiles_%", 3, 4]], [[367, 0]]], "ChanceToBlockProjectileAttacks3": [3, 6, [["additional_block_chance_against_projectiles_%", 5, 6]], [[367, 0]]], "ChanceToBlockProjectileAttacks4": [2, 6, [["additional_block_chance_against_projectiles_%", 7, 8]], [[367, 0]]], "ChanceToBlockProjectileAttacks5_": [1, 6, [["additional_block_chance_against_projectiles_%", 9, 10]], [[367, 0]]], "ChanceToBlockProjectileAttacks6": [0, 6, [["additional_block_chance_against_projectiles_%", 11, 12]], [[367, 0]]], "AllDamageMasterVendorItem": [0, 1, [["damage_+%", 5, 15]], [[368, 0]]], "ReducedManaReservationCostEssence4": [3, 4, [["mana_reservation_efficiency_-2%_per_1", -2, -2]], [[369]]], "ReducedManaReservationCostEssence5": [2, 4, [["mana_reservation_efficiency_-2%_per_1", -3, -3]], [[369]]], "ReducedManaReservationCostEssence6": [1, 4, [["mana_reservation_efficiency_-2%_per_1", -4, -4]], [[369]]], "ReducedManaReservationCostEssence7": [0, 4, [["mana_reservation_efficiency_-2%_per_1", -5, -5]], [[369]]], "ManaReservationEfficiencyEssence4": [3, 4, [["base_mana_reservation_efficiency_+%", 3, 4]], [[369, 0]]], "ManaReservationEfficiencyEssence5__": [2, 4, [["base_mana_reservation_efficiency_+%", 5, 6]], [[369, 0]]], "ManaReservationEfficiencyEssence6_": [1, 4, [["base_mana_reservation_efficiency_+%", 7, 8]], [[369, 0]]], "ManaReservationEfficiencyEssence7": [0, 4, [["base_mana_reservation_efficiency_+%", 9, 10]], [[369, 0]]], "LocalIncreasedMeleeWeaponRangeEssence5": [2, 3, [["local_weapon_range_+", 1, 1]], [[370, 0]]], "LocalIncreasedMeleeWeaponRangeEssence6": [1, 3, [["local_weapon_range_+", 2, 2]], [[370, 0]]], "LocalIncreasedMeleeWeaponRangeEssence7": [0, 3, [["local_weapon_range_+", 3, 3]], [[370, 0]]], "GainLifeOnBlock1": [5, 6, [["life_gained_on_block", 5, 15]], [[371, 0]]], "GainLifeOnBlock2_": [4, 6, [["life_gained_on_block", 16, 25]], [[371, 0]]], "GainLifeOnBlock3": [3, 6, [["life_gained_on_block", 26, 40]], [[371, 0]]], "GainLifeOnBlock4": [2, 6, [["life_gained_on_block", 41, 60]], [[371, 0]]], "GainLifeOnBlock5": [1, 6, [["life_gained_on_block", 61, 85]], [[371, 0]]], "GainLifeOnBlock6_": [0, 6, [["life_gained_on_block", 86, 100]], [[371, 0]]], "GainManaOnBlock1": [3, 4, [["mana_gained_on_block", 4, 12]], [[372, 0]]], "GainManaOnBlock2": [2, 4, [["mana_gained_on_block", 13, 21]], [[372, 0]]], "GainManaOnBlock3": [1, 4, [["mana_gained_on_block", 22, 30]], [[372, 0]]], "GainManaOnBlock4": [0, 4, [["mana_gained_on_block", 31, 39]], [[372, 0]]], "FishingLineStrength": [0, 1, [["fishing_line_strength_+%", 20, 40]], [[373, 0]]], "FishingPoolConsumption": [0, 1, [["fishing_pool_consumption_+%", -30, -15]], [[374, 0]]], "FishingLureType": [0, 1, [["fishing_lure_type", 1, 3]], [[375]]], "FishingHookType": [0, 1, [["fishing_hook_type", 1, 4]], [[376]]], "FishingCastDistance": [0, 1, [["fishing_range_+%", 30, 50]], [[377, 0]]], "FishingQuantity": [0, 1, [["fish_quantity_+%", 15, 20]], [[378, 0]]], "FishingRarity": [0, 1, [["fish_rarity_+%", 25, 40]], [[379, 0]]], "ChaosResistanceWhileUsingFlaskEssence1": [0, 1, [["chaos_resistance_+_while_using_flask", 50, 50]], [[380, 0]]], "LocalIncreaseSocketedSupportGemLevelIntMasterVendorItem": [0, 1, [["local_socketed_support_gem_level_+", 1, 1]], [[381, 0]]], "IncreasedChaosDamageEssence5": [2, 3, [["chaos_damage_+%", 23, 26]], [[48, 0]]], "IncreasedChaosDamageEssence6": [1, 3, [["chaos_damage_+%", 27, 30]], [[48, 0]]], "IncreasedChaosDamageEssence7": [0, 3, [["chaos_damage_+%", 31, 34]], [[48, 0]]], "IncreasedLifeLeechRateEssence1": [0, 1, [["base_life_leech_rate_+%", 150, 150]], [[382, 0]]], "BleedOnHitGainedDexMasterVendorItem": [0, 1, [["local_chance_to_bleed_on_hit_25%", 1, 1]], [[383]]], "BleedOnHitGainedDexMasterVendorItemUpdated_": [0, 1, [["local_chance_to_bleed_on_hit_%", 25, 25]], [[383, 0]]], "AlwaysHitsStrDexMasterVendorItem": [0, 1, [["local_always_hit", 1, 1]], [[384]]], "MapInvasionBossMasterVendorItem": [0, 1, [["map_num_extra_invasion_bosses", 1, 1], ["dummy_stat_display_nothing", 0, 0], ["map_item_drop_quantity_+%", 0, 0], ["map_extra_content_weighting", 1, 1]], [[385]]], "LightningPenetrationWarbands": [0, 1, [["base_reduce_enemy_lightning_resistance_%", 6, 10]], [[229, 0]]], "LightningResistancePenetrationEssence1_": [3, 4, [["base_reduce_enemy_lightning_resistance_%", 5, 5]], [[229, 0]]], "LightningResistancePenetrationEssence2": [2, 4, [["base_reduce_enemy_lightning_resistance_%", 6, 6]], [[229, 0]]], "LightningResistancePenetrationEssence3": [1, 4, [["base_reduce_enemy_lightning_resistance_%", 7, 7]], [[229, 0]]], "LightningResistancePenetrationEssence4": [0, 4, [["base_reduce_enemy_lightning_resistance_%", 8, 8]], [[229, 0]]], "LightningResistancePenetrationTwoHandEssence1_": [3, 4, [["base_reduce_enemy_lightning_resistance_%", 9, 10]], [[229, 0]]], "LightningResistancePenetrationTwoHandEssence2": [2, 4, [["base_reduce_enemy_lightning_resistance_%", 11, 12]], [[229, 0]]], "LightningResistancePenetrationTwoHandEssence3_": [1, 4, [["base_reduce_enemy_lightning_resistance_%", 13, 14]], [[229, 0]]], "LightningResistancePenetrationTwoHandEssence4": [0, 4, [["base_reduce_enemy_lightning_resistance_%", 15, 16]], [[229, 0]]], "FireResistancePenetrationWarbands": [0, 1, [["base_reduce_enemy_fire_resistance_%", 6, 10]], [[212, 0]]], "FireResistancePenetrationEssence1": [4, 5, [["base_reduce_enemy_fire_resistance_%", 4, 4]], [[212, 0]]], "FireResistancePenetrationEssence2": [3, 5, [["base_reduce_enemy_fire_resistance_%", 5, 5]], [[212, 0]]], "FireResistancePenetrationEssence3": [2, 5, [["base_reduce_enemy_fire_resistance_%", 6, 6]], [[212, 0]]], "FireResistancePenetrationEssence4___": [1, 5, [["base_reduce_enemy_fire_resistance_%", 7, 7]], [[212, 0]]], "FireResistancePenetrationEssence5": [0, 5, [["base_reduce_enemy_fire_resistance_%", 8, 8]], [[212, 0]]], "FireResistancePenetrationTwoHandEssence1": [4, 5, [["base_reduce_enemy_fire_resistance_%", 7, 8]], [[212, 0]]], "FireResistancePenetrationTwoHandEssence2_": [3, 5, [["base_reduce_enemy_fire_resistance_%", 9, 10]], [[212, 0]]], "FireResistancePenetrationTwoHandEssence3": [2, 5, [["base_reduce_enemy_fire_resistance_%", 11, 12]], [[212, 0]]], "FireResistancePenetrationTwoHandEssence4": [1, 5, [["base_reduce_enemy_fire_resistance_%", 13, 14]], [[212, 0]]], "FireResistancePenetrationTwoHandEssence5": [0, 5, [["base_reduce_enemy_fire_resistance_%", 15, 16]], [[212, 0]]], "ColdResistancePenetrationWarbands": [0, 1, [["base_reduce_enemy_cold_resistance_%", 6, 10]], [[189, 0]]], "ColdResistancePenetrationEssence1": [5, 6, [["base_reduce_enemy_cold_resistance_%", 3, 3]], [[189, 0]]], "ColdResistancePenetrationEssence2": [4, 6, [["base_reduce_enemy_cold_resistance_%", 4, 4]], [[189, 0]]], "ColdResistancePenetrationEssence3": [3, 6, [["base_reduce_enemy_cold_resistance_%", 5, 5]], [[189, 0]]], "ColdResistancePenetrationEssence4_": [2, 6, [["base_reduce_enemy_cold_resistance_%", 6, 6]], [[189, 0]]], "ColdResistancePenetrationEssence5": [1, 6, [["base_reduce_enemy_cold_resistance_%", 7, 7]], [[189, 0]]], "ColdResistancePenetrationEssence6_": [0, 6, [["base_reduce_enemy_cold_resistance_%", 8, 8]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence1": [5, 6, [["base_reduce_enemy_cold_resistance_%", 5, 6]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence2": [4, 6, [["base_reduce_enemy_cold_resistance_%", 7, 8]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence3": [3, 6, [["base_reduce_enemy_cold_resistance_%", 9, 10]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence4": [2, 6, [["base_reduce_enemy_cold_resistance_%", 11, 12]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence5": [1, 6, [["base_reduce_enemy_cold_resistance_%", 13, 14]], [[189, 0]]], "ColdResistancePenetrationTwoHandEssence6__": [0, 6, [["base_reduce_enemy_cold_resistance_%", 15, 16]], [[189, 0]]], "ChanceToAvoidElementalStatusAilments1": [3, 4, [["avoid_all_elemental_status_%", 16, 20]], [[386, 0]]], "ChanceToAvoidElementalStatusAilments2": [2, 4, [["avoid_all_elemental_status_%", 21, 25]], [[386, 0]]], "ChanceToAvoidElementalStatusAilments3__": [1, 4, [["avoid_all_elemental_status_%", 26, 30]], [[386, 0]]], "ChanceToAvoidElementalStatusAilments4": [0, 4, [["avoid_all_elemental_status_%", 31, 35]], [[386, 0]]], "ChanceToAvoidElementalStatusAilmentsEssence1": [3, 4, [["avoid_all_elemental_status_%", 16, 20]], [[386, 0]]], "ChanceToAvoidElementalStatusAilmentsEssence2": [2, 4, [["avoid_all_elemental_status_%", 21, 25]], [[386, 0]]], "ChanceToAvoidElementalStatusAilmentsEssence3": [1, 4, [["avoid_all_elemental_status_%", 26, 30]], [[386, 0]]], "ChanceToAvoidElementalStatusAilmentsEssence4": [0, 4, [["avoid_all_elemental_status_%", 31, 35]], [[386, 0]]], "AttackAndCastSpeed1": [2, 3, [["attack_and_cast_speed_+%", 3, 4]], [[387, 0]]], "AttackAndCastSpeed2": [1, 3, [["attack_and_cast_speed_+%", 5, 6]], [[387, 0]]], "AttackAndCastSpeed3": [0, 3, [["attack_and_cast_speed_+%", 7, 8]], [[387, 0]]], "LifeLeechPermyriadLocalEssence1": [6, 7, [["local_life_leech_from_physical_damage_permyriad", 50, 70]], [[66]]], "LifeLeechPermyriadLocalEssence2": [5, 7, [["local_life_leech_from_physical_damage_permyriad", 60, 80]], [[66]]], "LifeLeechPermyriadLocalEssence3": [4, 7, [["local_life_leech_from_physical_damage_permyriad", 70, 90]], [[66]]], "LifeLeechPermyriadLocalEssence4": [3, 7, [["local_life_leech_from_physical_damage_permyriad", 80, 100]], [[66]]], "LifeLeechPermyriadLocalEssence5": [2, 7, [["local_life_leech_from_physical_damage_permyriad", 90, 110]], [[66]]], "LifeLeechPermyriadLocalEssence6": [1, 7, [["local_life_leech_from_physical_damage_permyriad", 100, 120]], [[66]]], "LifeLeechPermyriadLocalEssence7": [0, 7, [["local_life_leech_from_physical_damage_permyriad", 110, 130]], [[66]]], "AttackDamagePercent1": [4, 5, [["attack_damage_+%", 4, 8]], [[174, 0]]], "AttackDamagePercent2": [3, 5, [["attack_damage_+%", 9, 16]], [[174, 0]]], "AttackDamagePercent3": [2, 5, [["attack_damage_+%", 17, 24]], [[174, 0]]], "AttackDamagePercent4": [1, 5, [["attack_damage_+%", 25, 29]], [[174, 0]]], "AttackDamagePercent5": [0, 5, [["attack_damage_+%", 30, 34]], [[174, 0]]], "SummonTotemCastSpeedEssence1": [3, 4, [["summon_totem_cast_speed_+%", 21, 25]], [[282, 0]]], "SummonTotemCastSpeedEssence2": [2, 4, [["summon_totem_cast_speed_+%", 26, 30]], [[282, 0]]], "SummonTotemCastSpeedEssence3": [1, 4, [["summon_totem_cast_speed_+%", 31, 35]], [[282, 0]]], "SummonTotemCastSpeedEssence4": [0, 4, [["summon_totem_cast_speed_+%", 36, 45]], [[282, 0]]], "StunAvoidance1": [3, 4, [["base_avoid_stun_%", 11, 13]], [[388, 0]]], "StunAvoidance2": [2, 4, [["base_avoid_stun_%", 14, 16]], [[388, 0]]], "StunAvoidance3": [1, 4, [["base_avoid_stun_%", 17, 19]], [[388, 0]]], "StunAvoidance4": [0, 4, [["base_avoid_stun_%", 20, 22]], [[388, 0]]], "StunAvoidanceEssence5": [2, 3, [["base_avoid_stun_%", 23, 26]], [[388, 0]]], "StunAvoidanceEssence6": [1, 3, [["base_avoid_stun_%", 27, 30]], [[388, 0]]], "StunAvoidanceEssence7": [0, 3, [["base_avoid_stun_%", 31, 44]], [[388, 0]]], "IncreasedStunThresholdEssence5": [2, 3, [["stun_threshold_+%", 31, 39]], [[272, 0]]], "IncreasedStunThresholdEssence6": [1, 3, [["stun_threshold_+%", 40, 45]], [[272, 0]]], "IncreasedStunThresholdEssence7": [0, 3, [["stun_threshold_+%", 46, 60]], [[272, 0]]], "SpellAddedFireDamage1": [8, 9, [["spell_minimum_added_fire_damage", 1, 2], ["spell_maximum_added_fire_damage", 3, 4]], [[389, 0, 1]]], "SpellAddedFireDamage2_": [7, 9, [["spell_minimum_added_fire_damage", 6, 8], ["spell_maximum_added_fire_damage", 12, 14]], [[389, 0, 1]]], "SpellAddedFireDamage3": [6, 9, [["spell_minimum_added_fire_damage", 10, 12], ["spell_maximum_added_fire_damage", 19, 23]], [[389, 0, 1]]], "SpellAddedFireDamage4": [5, 9, [["spell_minimum_added_fire_damage", 13, 18], ["spell_maximum_added_fire_damage", 27, 31]], [[389, 0, 1]]], "SpellAddedFireDamage5": [4, 9, [["spell_minimum_added_fire_damage", 19, 25], ["spell_maximum_added_fire_damage", 37, 44]], [[389, 0, 1]]], "SpellAddedFireDamage6": [3, 9, [["spell_minimum_added_fire_damage", 26, 33], ["spell_maximum_added_fire_damage", 48, 57]], [[389, 0, 1]]], "SpellAddedFireDamage7": [2, 9, [["spell_minimum_added_fire_damage", 34, 42], ["spell_maximum_added_fire_damage", 64, 73]], [[389, 0, 1]]], "SpellAddedFireDamage8": [1, 9, [["spell_minimum_added_fire_damage", 43, 52], ["spell_maximum_added_fire_damage", 79, 91]], [[389, 0, 1]]], "SpellAddedFireDamage9": [0, 9, [["spell_minimum_added_fire_damage", 53, 66], ["spell_maximum_added_fire_damage", 98, 115]], [[389, 0, 1]]], "SpellAddedFireDamageEssence7": [0, 1, [["spell_minimum_added_fire_damage", 67, 67], ["spell_maximum_added_fire_damage", 80, 90]], [[389, 0, 1]]], "SpellAddedColdDamage1": [8, 9, [["spell_minimum_added_cold_damage", 1, 1], ["spell_maximum_added_cold_damage", 2, 3]], [[390, 0, 1]]], "SpellAddedColdDamage2": [7, 9, [["spell_minimum_added_cold_damage", 5, 7], ["spell_maximum_added_cold_damage", 10, 12]], [[390, 0, 1]]], "SpellAddedColdDamage3": [6, 9, [["spell_minimum_added_cold_damage", 8, 10], ["spell_maximum_added_cold_damage", 16, 18]], [[390, 0, 1]]], "SpellAddedColdDamage4": [5, 9, [["spell_minimum_added_cold_damage", 11, 15], ["spell_maximum_added_cold_damage", 22, 25]], [[390, 0, 1]]], "SpellAddedColdDamage5": [4, 9, [["spell_minimum_added_cold_damage", 16, 20], ["spell_maximum_added_cold_damage", 30, 36]], [[390, 0, 1]]], "SpellAddedColdDamage6_": [3, 9, [["spell_minimum_added_cold_damage", 21, 26], ["spell_maximum_added_cold_damage", 40, 46]], [[390, 0, 1]]], "SpellAddedColdDamage7": [2, 9, [["spell_minimum_added_cold_damage", 27, 35], ["spell_maximum_added_cold_damage", 51, 60]], [[390, 0, 1]]], "SpellAddedColdDamage8": [1, 9, [["spell_minimum_added_cold_damage", 36, 43], ["spell_maximum_added_cold_damage", 64, 75]], [[390, 0, 1]]], "SpellAddedColdDamage9": [0, 9, [["spell_minimum_added_cold_damage", 44, 54], ["spell_maximum_added_cold_damage", 81, 93]], [[390, 0, 1]]], "SpellAddedColdDamageEssence7": [0, 1, [["spell_minimum_added_cold_damage", 35, 45], ["spell_maximum_added_cold_damage", 66, 74]], [[390, 0, 1]]], "SpellAddedLightningDamage1": [8, 9, [["spell_minimum_added_lightning_damage", 1, 1], ["spell_maximum_added_lightning_damage", 4, 5]], [[391, 0, 1]]], "SpellAddedLightningDamage2": [7, 9, [["spell_minimum_added_lightning_damage", 1, 2], ["spell_maximum_added_lightning_damage", 21, 22]], [[391, 0, 1]]], "SpellAddedLightningDamage3": [6, 9, [["spell_minimum_added_lightning_damage", 1, 2], ["spell_maximum_added_lightning_damage", 33, 35]], [[391, 0, 1]]], "SpellAddedLightningDamage4": [5, 9, [["spell_minimum_added_lightning_damage", 1, 4], ["spell_maximum_added_lightning_damage", 46, 48]], [[391, 0, 1]]], "SpellAddedLightningDamage5": [4, 9, [["spell_minimum_added_lightning_damage", 2, 5], ["spell_maximum_added_lightning_damage", 49, 68]], [[391, 0, 1]]], "SpellAddedLightningDamage6": [3, 9, [["spell_minimum_added_lightning_damage", 2, 7], ["spell_maximum_added_lightning_damage", 69, 88]], [[391, 0, 1]]], "SpellAddedLightningDamage7": [2, 9, [["spell_minimum_added_lightning_damage", 2, 9], ["spell_maximum_added_lightning_damage", 89, 115]], [[391, 0, 1]]], "SpellAddedLightningDamage8": [1, 9, [["spell_minimum_added_lightning_damage", 4, 11], ["spell_maximum_added_lightning_damage", 116, 144]], [[391, 0, 1]]], "SpellAddedLightningDamage9": [0, 9, [["spell_minimum_added_lightning_damage", 4, 14], ["spell_maximum_added_lightning_damage", 145, 179]], [[391, 0, 1]]], "SpellAddedLightningDamageEssence7": [0, 1, [["spell_minimum_added_lightning_damage", 4, 11], ["spell_maximum_added_lightning_damage", 134, 144]], [[391, 0, 1]]], "SpellAddedFireDamageTwoHand1": [8, 9, [["spell_minimum_added_fire_damage", 1, 2], ["spell_maximum_added_fire_damage", 4, 5]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand2": [7, 9, [["spell_minimum_added_fire_damage", 8, 11], ["spell_maximum_added_fire_damage", 17, 19]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand3": [6, 9, [["spell_minimum_added_fire_damage", 13, 17], ["spell_maximum_added_fire_damage", 26, 29]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand4": [5, 9, [["spell_minimum_added_fire_damage", 18, 23], ["spell_maximum_added_fire_damage", 36, 42]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand5": [4, 9, [["spell_minimum_added_fire_damage", 25, 33], ["spell_maximum_added_fire_damage", 50, 59]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand6_": [3, 9, [["spell_minimum_added_fire_damage", 34, 44], ["spell_maximum_added_fire_damage", 65, 76]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand7": [2, 9, [["spell_minimum_added_fire_damage", 45, 56], ["spell_maximum_added_fire_damage", 85, 99]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand8": [1, 9, [["spell_minimum_added_fire_damage", 57, 70], ["spell_maximum_added_fire_damage", 107, 123]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHand9": [0, 9, [["spell_minimum_added_fire_damage", 71, 88], ["spell_maximum_added_fire_damage", 132, 155]], [[389, 0, 1]]], "SpellAddedFireDamageTwoHandEssence7_": [0, 1, [["spell_minimum_added_fire_damage", 67, 81], ["spell_maximum_added_fire_damage", 120, 135]], [[389, 0, 1]]], "SpellAddedColdDamageTwoHand1_": [8, 9, [["spell_minimum_added_cold_damage", 1, 2], ["spell_maximum_added_cold_damage", 3, 4]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand2": [7, 9, [["spell_minimum_added_cold_damage", 8, 10], ["spell_maximum_added_cold_damage", 15, 18]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand3": [6, 9, [["spell_minimum_added_cold_damage", 12, 15], ["spell_maximum_added_cold_damage", 23, 28]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand4": [5, 9, [["spell_minimum_added_cold_damage", 16, 22], ["spell_maximum_added_cold_damage", 33, 38]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand5": [4, 9, [["spell_minimum_added_cold_damage", 24, 30], ["spell_maximum_added_cold_damage", 45, 53]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand6": [3, 9, [["spell_minimum_added_cold_damage", 32, 40], ["spell_maximum_added_cold_damage", 59, 69]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand7": [2, 9, [["spell_minimum_added_cold_damage", 42, 52], ["spell_maximum_added_cold_damage", 77, 90]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand8": [1, 9, [["spell_minimum_added_cold_damage", 54, 64], ["spell_maximum_added_cold_damage", 96, 113]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHand9": [0, 9, [["spell_minimum_added_cold_damage", 66, 82], ["spell_maximum_added_cold_damage", 120, 140]], [[390, 0, 1]]], "SpellAddedColdDamageTwoHandEssence7": [0, 1, [["spell_minimum_added_cold_damage", 57, 66], ["spell_maximum_added_cold_damage", 100, 111]], [[390, 0, 1]]], "SpellAddedLightningDamageTwoHand1": [8, 9, [["spell_minimum_added_lightning_damage", 1, 1], ["spell_maximum_added_lightning_damage", 6, 7]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand2": [7, 9, [["spell_minimum_added_lightning_damage", 1, 3], ["spell_maximum_added_lightning_damage", 32, 34]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand3": [6, 9, [["spell_minimum_added_lightning_damage", 1, 4], ["spell_maximum_added_lightning_damage", 49, 52]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand4": [5, 9, [["spell_minimum_added_lightning_damage", 2, 5], ["spell_maximum_added_lightning_damage", 69, 73]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand5": [4, 9, [["spell_minimum_added_lightning_damage", 2, 8], ["spell_maximum_added_lightning_damage", 97, 102]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand6": [3, 9, [["spell_minimum_added_lightning_damage", 3, 10], ["spell_maximum_added_lightning_damage", 126, 133]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand7": [2, 9, [["spell_minimum_added_lightning_damage", 5, 12], ["spell_maximum_added_lightning_damage", 164, 173]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand8": [1, 9, [["spell_minimum_added_lightning_damage", 5, 17], ["spell_maximum_added_lightning_damage", 204, 216]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHand9_": [0, 9, [["spell_minimum_added_lightning_damage", 7, 20], ["spell_maximum_added_lightning_damage", 255, 270]], [[391, 0, 1]]], "SpellAddedLightningDamageTwoHandEssence7": [0, 1, [["spell_minimum_added_lightning_damage", 6, 16], ["spell_maximum_added_lightning_damage", 201, 216]], [[391, 0, 1]]], "LocalAddedChaosDamage1": [0, 1, [["local_minimum_added_chaos_damage", 56, 87], ["local_maximum_added_chaos_damage", 105, 160]], [[392, 0, 1]]], "LocalAddedChaosDamageEssence1_": [2, 3, [["local_minimum_added_chaos_damage", 37, 59], ["local_maximum_added_chaos_damage", 79, 103]], [[392, 0, 1]]], "LocalAddedChaosDamageEssence2__": [1, 3, [["local_minimum_added_chaos_damage", 43, 67], ["local_maximum_added_chaos_damage", 89, 113]], [[392, 0, 1]]], "LocalAddedChaosDamageEssence3": [0, 3, [["local_minimum_added_chaos_damage", 53, 79], ["local_maximum_added_chaos_damage", 101, 131]], [[392, 0, 1]]], "LocalAddedChaosDamageTwoHand1": [0, 1, [["local_minimum_added_chaos_damage", 98, 149], ["local_maximum_added_chaos_damage", 183, 280]], [[392, 0, 1]]], "LocalAddedChaosDamageTwoHandEssence1": [2, 3, [["local_minimum_added_chaos_damage", 61, 103], ["local_maximum_added_chaos_damage", 149, 193]], [[392, 0, 1]]], "LocalAddedChaosDamageTwoHandEssence2": [1, 3, [["local_minimum_added_chaos_damage", 73, 113], ["local_maximum_added_chaos_damage", 163, 205]], [[392, 0, 1]]], "LocalAddedChaosDamageTwoHandEssence3": [0, 3, [["local_minimum_added_chaos_damage", 89, 131], ["local_maximum_added_chaos_damage", 181, 229]], [[392, 0, 1]]], "CannotBePoisonedEssence1": [0, 1, [["cannot_be_poisoned", 1, 1]], [[393]]], "QuiverAddedChaosEssence1_": [2, 3, [["attack_minimum_added_chaos_damage", 11, 15], ["attack_maximum_added_chaos_damage", 27, 33]], [[394, 0, 1]]], "QuiverAddedChaosEssence2_": [1, 3, [["attack_minimum_added_chaos_damage", 17, 21], ["attack_maximum_added_chaos_damage", 37, 43]], [[394, 0, 1]]], "QuiverAddedChaosEssence3__": [0, 3, [["attack_minimum_added_chaos_damage", 23, 37], ["attack_maximum_added_chaos_damage", 49, 61]], [[394, 0, 1]]], "PoisonDuration1": [1, 2, [["base_poison_duration_+%", 8, 12]], [[256, 0]]], "PoisonDuration2": [0, 2, [["base_poison_duration_+%", 13, 18]], [[256, 0]]], "PoisonDurationEnhancedMod": [0, 1, [["base_poison_duration_+%", 13, 18], ["chaos_damage_+%", 26, 30]], [[256, 0], [48, 1]]], "SocketedGemsDealAdditionalFireDamageEssence1": [0, 1, [["local_display_socketed_gems_minimum_added_fire_damage", 175, 175], ["local_display_socketed_gems_maximum_added_fire_damage", 225, 225]], [[395, 0, 1]]], "SocketedGemsHaveMoreAttackAndCastSpeedEssence1": [0, 1, [["local_display_socketed_gems_attack_and_cast_speed_+%_final", 20, 20]], [[396, 0]]], "SocketedGemsHaveMoreAttackAndCastSpeedEssenceNew1": [0, 1, [["local_display_socketed_gems_attack_and_cast_speed_+%_final", 16, 16]], [[396, 0]]], "SocketedGemsDealMoreElementalDamageEssence1": [0, 1, [["local_display_socketed_gems_elemental_damage_+%_final", 30, 30]], [[397, 0]]], "ElementalDamageTakenWhileStationaryEssence1": [0, 1, [["essence_buff_elemental_damage_taken_+%", -5, -5], ["essence_display_elemental_damage_taken_while_not_moving_+%", -5, -5]], [[398, 0]]], "PhysicalDamageTakenAsColdEssence1": [0, 1, [["physical_damage_taken_%_as_cold", 15, 15]], [[399, 0]]], "FireDamageAsPortionOfPhysicalDamageEssence1": [1, 2, [["non_skill_base_physical_damage_%_to_gain_as_fire", 10, 10]], [[400, 0]]], "FireDamageAsPortionOfPhysicalDamageEssence2": [0, 2, [["non_skill_base_physical_damage_%_to_gain_as_fire", 15, 15]], [[400, 0]]], "ChaosDamageOverTimeTakenEssence1": [0, 1, [["chaos_damage_taken_over_time_+%", -25, -25]], [[401, 0]]], "SocketedSkillsCriticalChanceEssence1": [0, 1, [["local_display_socketed_gems_additional_critical_strike_chance_%", 350, 350]], [[402]]], "AttackAndCastSpeedDuringFlaskEffectEssence1": [0, 1, [["attack_and_cast_speed_+%_during_flask_effect", 10, 10]], [[403, 0]]], "MovementVelocityDuringFlaskEffectEssence1": [0, 1, [["movement_speed_+%_during_flask_effect", 10, 10]], [[404, 0]]], "AddedColdDamagePerFrenzyChargeEssence1": [0, 1, [["minimum_added_cold_damage_per_frenzy_charge", 4, 4], ["maximum_added_cold_damage_per_frenzy_charge", 7, 7]], [[405, 0, 1]]], "AddedColdDamagePerFrenzyChargeEssenceQuiver1": [0, 1, [["minimum_added_cold_damage_per_frenzy_charge", 8, 8], ["maximum_added_cold_damage_per_frenzy_charge", 12, 12]], [[405, 0, 1]]], "AddedFireDamageIfBlockedRecentlyEssence1": [0, 1, [["minimum_added_fire_damage_if_blocked_recently", 60, 60], ["maximum_added_fire_damage_if_blocked_recently", 100, 100]], [[406, 0, 1]]], "SocketedSkillDamageOnLowLifeEssence1__": [0, 1, [["local_display_socketed_gems_damage_+%_final_while_on_low_life", 30, 30]], [[407, 0]]], "ElementalPenetrationDuringFlaskEffectEssence1": [0, 1, [["elemental_penetration_%_during_flask_effect", 5, 5]], [[408, 0]]], "AdditionalPhysicalDamageReductionDuringFlaskEffectEssence1": [0, 1, [["additional_physical_damage_reduction_%_during_flask_effect", 5, 5]], [[409, 0]]], "ReflectDamageTakenEssence1": [0, 1, [["reflect_damage_taken_and_minion_reflect_damage_taken_+%", -40, -40]], [[410, 0]]], "PowerChargeOnBlockEssence1": [0, 1, [["power_charge_on_block_%_chance", 25, 25]], [[411, 0]]], "NearbyEnemiesChilledOnBlockEssence1": [0, 1, [["nearby_enemies_chilled_on_block", 1, 1]], [[412]]], "ChanceToRecoverManaOnSkillUseEssence1": [0, 1, [["recover_10%_of_maximum_mana_on_skill_use_%", 10, 10]], [[413, 0]]], "FortifyEffectEssence1": [0, 1, [["max_fortification_+1_per_5", 15, 15]], [[414]]], "CrushOnHitChanceEssence1": [0, 1, [["chance_to_crush_on_hit_%", 15, 25]], [[415, 0]]], "AlchemistsGeniusOnFlaskEssence1_": [0, 1, [["gain_alchemists_genius_on_flask_use_%", 100, 100]], [[416]]], "PowerFrenzyOrEnduranceChargeOnKillEssence1": [0, 1, [["power_frenzy_or_endurance_charge_on_kill_%", 16, 16]], [[417, 0]]], "SocketedGemsNonCurseAuraEffectEssence1": [0, 1, [["local_display_socketed_non_curse_aura_gems_effect_+%", 20, 20]], [[418, 0]]], "SocketedAuraGemLevelsEssence1": [0, 1, [["local_socketed_aura_gem_level_+", 2, 2]], [[419, 0]]], "FireBurstOnHitEssence1": [0, 1, [["local_display_fire_burst_on_hit_%", 100, 100]], [[420]]], "SpiritMinionEssence1": [0, 1, [["base_number_of_essence_spirits_allowed", 3, 3]], [[421], [422, 0]]], "AreaOfEffectEssence1": [0, 1, [["base_skill_area_of_effect_+%", 25, 25]], [[172, 0]]], "OnslaughtWhenHitEssence1": [0, 1, [["gain_onslaught_for_3_seconds_%_chance_when_hit", 100, 100]], [[423]]], "OnslaughtWhenHitNewEssence1": [0, 1, [["unique_gain_onslaught_when_hit_duration_ms", 6e3, 6e3]], [[424]]], "SupportDamageOverTimeEssence1": [0, 1, [["local_display_socketed_gems_damage_over_time_+%_final", 30, 30]], [[425, 0]]], "MaximumDoomEssence1__": [0, 1, [["curse_effect_+%", 5, 5]], [[156, 0]]], "MaximumDoomAmuletEssence1": [0, 1, [["curse_effect_+%", 10, 10]], [[156, 0]]], "MarkEffectEssence1": [0, 1, [["mark_effect_+%", 25, 25]], [[238, 0]]], "DecayOnHitEssence1": [0, 1, [["deal_1000_chaos_damage_per_second_for_10_seconds_on_hit", 1, 1]], [[426]]], "MovementSpeedOnBurningChilledShockedGroundEssence1": [0, 1, [["movement_speed_+%_while_on_burning_chilled_shocked_ground", 12, 12]], [[427, 0]]], "ManaRegenerationWhileShockedEssence1": [0, 1, [["mana_regeneration_rate_+%_while_shocked", 70, 70]], [[428, 0]]], "ManaGainedOnBlockEssence1": [0, 1, [["mana_%_gained_on_block", 5, 5]], [[429, 0]]], "BleedDuration1": [1, 2, [["base_bleed_duration_+%", 8, 12]], [[179, 0]]], "BleedDuration2": [0, 2, [["base_bleed_duration_+%", 13, 18]], [[179, 0]]], "GrantsCatAspectCrafted": [0, 1, [["local_display_grants_skill_cat_aspect_level", 20, 20]], [[430, 0]]], "GrantsBirdAspectCrafted": [0, 1, [["local_display_grants_skill_bird_aspect_level", 20, 20]], [[431, 0]]], "GrantsSpiderAspectCrafted": [0, 1, [["local_display_grants_skill_spider_aspect_level", 20, 20]], [[432, 0]]], "GrantsCrabAspectCrafted": [0, 1, [["local_display_grants_skill_crab_aspect_level", 20, 20]], [[433, 0]]], "ChaosNonAilmentDamageOverTimeMultiplierUber1": [1, 2, [["chaos_dot_multiplier_+", 11, 15]], [[434, 0]]], "ChaosNonAilmentDamageOverTimeMultiplierUber2": [0, 2, [["chaos_dot_multiplier_+", 16, 20]], [[434, 0]]], "ColdDamageOverTimeMultiplierUber1": [1, 2, [["cold_dot_multiplier_+", 11, 15]], [[435, 0]]], "ColdDamageOverTimeMultiplierUber2_": [0, 2, [["cold_dot_multiplier_+", 16, 20]], [[435, 0]]], "FireDamageOverTimeMultiplierUber1___": [1, 2, [["fire_dot_multiplier_+", 11, 15]], [[436, 0]]], "FireDamageOverTimeMultiplierUber2": [0, 2, [["fire_dot_multiplier_+", 16, 20]], [[436, 0]]], "PhysicalDamageOverTimeMultiplierUber1": [1, 2, [["physical_dot_multiplier_+", 11, 15]], [[437, 0]]], "PhysicalDamageOverTimeMultiplierUber2__": [0, 2, [["physical_dot_multiplier_+", 16, 20]], [[437, 0]]], "EssenceIncreasedLifePercent1": [0, 1, [["maximum_life_+%", 8, 10]], [[11, 0]]], "EssenceIncreasedManaPercent1": [0, 1, [["maximum_mana_+%", 4, 6]], [[13, 0]]], "EssenceGlobalDefences1": [0, 1, [["global_armour_evasion_energy_shield_+%", 20, 30]], [[438, 0]]], "EssenceDamageasExtraPhysical1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_physical", 15, 20]], [[439, 0]]], "EssenceDamageasExtraPhysical2H": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_physical", 25, 33]], [[439, 0]]], "EssenceDamageasExtraFire1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire", 15, 20]], [[135, 0]]], "EssenceDamageasExtraFire2H": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire", 25, 33]], [[135, 0]]], "EssenceDamageasExtraCold1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold", 15, 20]], [[136, 0]]], "EssenceDamageasExtraCold2H": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold", 25, 33]], [[136, 0]]], "EssenceDamageasExtraLightning1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning", 15, 20]], [[137, 0]]], "EssenceDamageasExtraLightning2H": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning", 25, 33]], [[137, 0]]], "EssenceFireRecoupLife1": [0, 1, [["fire_damage_taken_goes_to_life_over_4_seconds_%", 26, 30]], [[440, 0]]], "EssenceColdRecoupLife1": [0, 1, [["cold_damage_taken_goes_to_life_over_4_seconds_%", 26, 30]], [[441, 0]]], "EssenceLightningRecoupLife1": [0, 1, [["lightning_damage_taken_goes_to_life_over_4_seconds_%", 26, 30]], [[442, 0]]], "EssencePhysicalDamageTakenAsChaos1": [0, 1, [["physical_damage_taken_%_as_chaos", 10, 15]], [[443, 0]]], "EssenceAttackSkillLevel1H1": [0, 1, [["attack_skill_gem_level_+", 2, 2]], [[444, 0]]], "EssenceAttackSkillLevel2H1": [0, 1, [["attack_skill_gem_level_+", 3, 3]], [[444, 0]]], "EssenceSpellSkillLevel1H1": [0, 1, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "EssenceSpellSkillLevel2H1": [0, 1, [["spell_skill_gem_level_+", 5, 5]], [[52, 0]]], "EssenceSpellSkillLevel1HPrefix1": [0, 1, [["spell_skill_gem_level_+", 2, 2]], [[52, 0]]], "EssenceSpellSkillLevel2HPrefix1": [0, 1, [["spell_skill_gem_level_+", 3, 3]], [[52, 0]]], "EssenceOnslaughtonKill1": [0, 1, [["local_chance_to_gain_onslaught_on_killing_blow_%", 20, 25]], [[445, 0]]], "EssenceManaCostReduction": [0, 1, [["base_mana_cost_efficiency_+%", 18, 20]], [[446, 0]]], "EssenceManaCostReduction2H": [0, 1, [["base_mana_cost_efficiency_+%", 28, 32]], [[446, 0]]], "EssencePercentStrength1": [0, 1, [["strength_+%", 7, 10]], [[447, 0]]], "EssencePercentDexterity1": [0, 1, [["dexterity_+%", 7, 10]], [[448, 0]]], "EssencePercentIntelligence1": [0, 1, [["intelligence_+%", 7, 10]], [[449, 0]]], "EssenceReducedCriticalDamageAgainstYou1": [0, 1, [["base_self_critical_strike_multiplier_-%", 40, 50]], [[99, 0]]], "EssenceGoldDropped1": [0, 1, [["gold_+%_from_enemies", 10, 15]], [[450, 0]]], "EssenceAuraEffect1": [0, 1, [["aura_effect_+%", 15, 20]], [[175, 0]]], "AbyssModRadiusJewelPrefixDamageTakenRecoupLife": [0, 1, [["damage_taken_goes_to_life_over_4_seconds_%", 1, 1]], [[130, 0]]], "AbyssModRadiusJewelPrefixDamageTakenRecoupMana": [0, 1, [["damage_taken_goes_to_mana_%", 1, 1]], [[131, 0]]], "AbyssModRadiusJewelPrefixPercentMaximumMana": [0, 1, [["maximum_mana_+%", 1, 1]], [[13, 0]]], "AbyssModRadiusJewelPrefixPercentMaximumLife": [0, 1, [["maximum_life_+%", 1, 1]], [[11, 0]]], "AbyssModRadiusJewelPrefixGlobalDefences": [0, 1, [["global_armour_evasion_energy_shield_+%", 2, 3]], [[438, 0]]], "AbyssModRadiusJewelPrefixDamageTakenFromManaBeforeLife": [0, 1, [["base_damage_removed_from_mana_before_life_%", 1, 1]], [[202, 0]]], "AbyssModRadiusJewelPrefixRegeneratePercentLifePerSecond": [0, 1, [["life_regeneration_rate_per_minute_%", 6, 9]], [[451]]], "AbyssModRadiusJewelPrefixManaCostEfficiency": [0, 1, [["base_mana_cost_efficiency_+%", 2, 3]], [[446, 0]]], "AbyssModRadiusJewelPrefixReducedCriticalHitChanceAgainstYou": [0, 1, [["base_enemy_critical_strike_chance_+%_against_self", -5, -3]], [[452, 0]]], "AbyssModRadiusJewelPrefixManaFlaskChargesPerSecond": [0, 1, [["generate_x_charges_for_mana_flasks_per_minute", 6, 6]], [[453]]], "AbyssModRadiusJewelPrefixLifeFlaskChargesPerSecond": [0, 1, [["generate_x_charges_for_life_flasks_per_minute", 6, 6]], [[454]]], "AbyssModRadiusJewelPrefixCharmChargesPerSecond": [0, 1, [["generate_x_charges_for_charms_per_minute", 6, 6]], [[455]]], "AbyssModJewelPrefixSpellDamageArmour": [0, 1, [["physical_damage_reduction_rating_+%", 5, 10], ["spell_damage_+%", 4, 8]], [[17, 0], [44, 1]]], "AbyssModJewelPrefixSpellDamageEvasion": [0, 1, [["evasion_rating_+%", 5, 10], ["spell_damage_+%", 4, 8]], [[18, 0], [44, 1]]], "AbyssModJewelPrefixSpellDamageEnergyShield": [0, 1, [["maximum_energy_shield_+%", 5, 10], ["spell_damage_+%", 4, 8]], [[19, 0], [44, 1]]], "AbyssModJewelPrefixAttackDamageArmour": [0, 1, [["physical_damage_reduction_rating_+%", 5, 10], ["attack_damage_+%", 4, 8]], [[17, 0], [174, 1]]], "AbyssModJewelPrefixAttackDamageEvasion": [0, 1, [["evasion_rating_+%", 5, 10], ["attack_damage_+%", 4, 8]], [[18, 0], [174, 1]]], "AbyssModJewelPrefixAttackDamageEnergyShield": [0, 1, [["maximum_energy_shield_+%", 5, 10], ["attack_damage_+%", 4, 8]], [[19, 0], [174, 1]]], "AbyssModJewelPrefixMinionDamageArmour": [0, 1, [["physical_damage_reduction_rating_+%", 5, 10], ["minion_damage_+%", 4, 8]], [[17, 0], [246, 1]]], "AbyssModJewelPrefixMinionDamageEvasion": [0, 1, [["evasion_rating_+%", 5, 10], ["minion_damage_+%", 4, 8]], [[18, 0], [246, 1]]], "AbyssModJewelPrefixMinionDamageEnergyShield": [0, 1, [["maximum_energy_shield_+%", 5, 10], ["minion_damage_+%", 4, 8]], [[19, 0], [246, 1]]], "AbyssModJewelPrefixThornsDamageArmour": [0, 1, [["physical_damage_reduction_rating_+%", 5, 10], ["thorns_damage_+%", 4, 8]], [[17, 0], [279, 1]]], "AbyssModJewelPrefixThornsDamageEvasion": [0, 1, [["evasion_rating_+%", 5, 10], ["thorns_damage_+%", 4, 8]], [[18, 0], [279, 1]]], "AbyssModJewelPrefixThornsDamageEnergyShield": [0, 1, [["maximum_energy_shield_+%", 5, 10], ["thorns_damage_+%", 4, 8]], [[19, 0], [279, 1]]], "AbyssModJewelPrefixTotemDamageArmour": [0, 1, [["physical_damage_reduction_rating_+%", 5, 10], ["totem_damage_+%", 4, 8]], [[17, 0], [280, 1]]], "AbyssModJewelPrefixTotemDamageEvasion": [0, 1, [["evasion_rating_+%", 5, 10], ["totem_damage_+%", 4, 8]], [[18, 0], [280, 1]]], "AbyssModJewelPrefixTotemDamageEnergyShield": [0, 1, [["maximum_energy_shield_+%", 5, 10], ["totem_damage_+%", 4, 8]], [[19, 0], [280, 1]]], "AbyssModJewelPrefixFireDamageAndPen": [0, 1, [["fire_damage_+%", 4, 8], ["base_reduce_enemy_fire_resistance_%", 4, 7]], [[45, 0], [212, 1]]], "AbyssModJewelPrefixLightningDamageAndPen": [0, 1, [["lightning_damage_+%", 4, 8], ["base_reduce_enemy_lightning_resistance_%", 4, 7]], [[47, 0], [229, 1]]], "AbyssModJewelPrefixColdDamageAndPen": [0, 1, [["cold_damage_+%", 4, 8], ["base_reduce_enemy_cold_resistance_%", 4, 7]], [[46, 0], [189, 1]]], "AbyssModJewelPrefixBleedChanceAndMagnitude": [0, 1, [["bleed_chance_+%", 15, 15], ["base_bleeding_effect_+%", 5, 10]], [[456, 0], [276, 1]]], "AbyssModJewelPrefixPoisonChanceAndMagnitude": [0, 1, [["poison_chance_+%", 15, 15], ["base_poison_effect_+%", 5, 10]], [[457, 0], [255, 1]]], "AbyssModJewelPrefixWarcryBuffEffectAndDamage": [0, 1, [["warcry_buff_effect_+%", 4, 8], ["warcry_damage_+%", 5, 10]], [[286, 0], [288, 1]]], "AbyssModJewelPrefixCompanionLifeAndDamage": [0, 1, [["companion_maximum_life_+%", 5, 10], ["companion_damage_+%", 5, 10]], [[299, 0], [298, 1]]], "AbyssModJewelPrefixGlobalPhysicalDamageArmourBreak": [0, 1, [["physical_damage_+%", 4, 8], ["armour_break_amount_+%", 4, 8]], [[252, 0], [147, 1]]], "AbyssModJewelPrefixElementalDamageAilmentMagnitude": [0, 1, [["elemental_damage_+%", 4, 8], ["ailment_effect_+%", 4, 8]], [[208, 0], [170, 1]]], "AbyssModJewelPrefixChaosDamageWitherEffect": [0, 1, [["chaos_damage_+%", 4, 8], ["withered_magnitude_+%", 3, 6]], [[48, 0], [157, 1]]], "AbyssModJewelPrefixMinionAreaAndLife": [0, 1, [["minion_area_of_effect_+%", 3, 6], ["minion_maximum_life_+%", 4, 8]], [[140, 1]]], "AbyssModJewelPrefixAuraSkillEffectPresenceAreaOfEffect": [0, 1, [["aura_effect_+%", 2, 4], ["presence_area_+%", 8, 15]], [[175, 0], [139, 1]]], "AbyssModJewelPrefixElementalExposureEffect": [0, 1, [["exposure_effect_+%", 4, 8]], [[159, 0]]], "AbyssModJewelPrefixAbyssalWastingEffect": [0, 1, [["abyssal_wasting_effect_+%", 10, 20]], [[458, 0]]], "AbyssModJewelSuffixIncreasedStrength": [0, 1, [["strength_+%", 1, 2]], [[447, 0]]], "AbyssModJewelSuffixIncreasedDexterity": [0, 1, [["dexterity_+%", 1, 2]], [[448, 0]]], "AbyssModJewelSuffixIncreasedIntelligence": [0, 1, [["intelligence_+%", 1, 2]], [[449, 0]]], "AbyssModArmourJewelleryUlamanSuffixLightningChaosResistance": [0, 1, [["lightning_and_chaos_damage_resistance_%", 13, 17]], [[459, 0]]], "AbyssModArmourJewelleryUlamanSuffixStrengthAndDexterity": [0, 1, [["additional_strength_and_dexterity", 9, 15]], [[460, 0]]], "AbyssModArmourJewelleryAmanamuSuffixFireChaosResistance": [0, 1, [["fire_and_chaos_damage_resistance_%", 13, 17]], [[461, 0]]], "AbyssModArmourJewelleryAmanamuSuffixStrengthAndIntelligence": [0, 1, [["additional_strength_and_intelligence", 9, 15]], [[462, 0]]], "AbyssModArmourJewelleryKurgalSuffixColdChaosResistance": [0, 1, [["cold_and_chaos_damage_resistance_%", 13, 17]], [[463, 0]]], "AbyssModArmourJewelleryKurgalSuffixDexterityAndIntelligence": [0, 1, [["additional_dexterity_and_intelligence", 9, 15]], [[464, 0]]], "AbyssModFourCatKurgalSuffixManaCostEfficiency": [0, 1, [["base_mana_cost_efficiency_+%", 6, 10]], [[446, 0]]], "AbyssModHelmUlamanSuffixMarkedEnemyTakeIncreasedDamage": [0, 1, [["marked_enemy_damage_taken_+%", 4, 8]], [[465, 0]]], "AbyssModHelmUlamanSuffixCriticalHitDamage": [0, 1, [["base_critical_strike_multiplier_+", 13, 20]], [[83, 0]]], "AbyssModHelmUlamanSuffixLifeCostEfficiency": [0, 1, [["base_life_cost_efficiency_+%", 8, 12]], [[466, 0]]], "AbyssModHelmAmanamuSuffixSpiritReservationEfficiency": [0, 1, [["base_spirit_reservation_efficiency_+%", 4, 8]], [[467, 0]]], "AbyssModHelmAmanamuSuffixGloryGeneration": [0, 1, [["glory_generation_+%", 10, 20]], [[468, 0]]], "AbyssModHelmAmanamuSuffixPresenceAreaOfEffect": [0, 1, [["presence_area_+%", 25, 35]], [[139, 0]]], "AbyssModHelmKurgalSuffixArcaneSurgeEffect": [0, 1, [["arcane_surge_effect_on_self_+%", 20, 30]], [[469, 0]]], "AbyssModGlovesUlamanSuffixAilmentMagnitude": [0, 1, [["ailment_effect_+%", 10, 20]], [[170, 0]]], "AbyssModGlovesUlamanSuffixPoisonChance": [0, 1, [["poison_chance_+%", 20, 30]], [[457, 0]]], "AbyssModGlovesUlamanSuffixBleedChance": [0, 1, [["base_aggravate_bleeding_on_attack_hit_chance_%", 20, 30]], [[470, 0]]], "AbyssModGlovesUlamanSuffixIncisionChance": [0, 1, [["chance_to_inflict_incision_on_attack_hit_%", 15, 25]], [[301, 0]]], "AbyssModGlovesUlamanSuffixFrenzyChargeConsumedSkillSpeed": [0, 1, [["skill_speed_+%_if_consumed_frenzy_charge_recently", 8, 12]], [[471, 0]]], "AbyssModGlovesAmanamuSuffixCurseAreaOfEffect": [0, 1, [["curse_area_of_effect_+%", 12, 20]], [[196, 0]]], "AbyssModGlovesAmanamuSuffixDazeChance": [0, 1, [["base_chance_to_daze_%", 10, 20]], [[205, 0]]], "AbyssModGlovesAmanamuSuffixPercentOfLifeLeechInstant": [0, 1, [["leech_%_is_instant", 8, 15]], [[472, 0]]], "AbyssModGlovesAmanamuSuffixImmobilisationBuildUp": [0, 1, [["hit_damage_immobilisation_multiplier_+%", 10, 20]], [[473, 0]]], "AbyssModGlovesKurgalSuffixArcaneSurgeOnCriticalHit": [0, 1, [["gain_arcane_surge_on_crit_%_chance", 10, 15]], [[474, 0]]], "AbyssModGlovesKurgalSuffixCastSpeedWhileOnFullMana": [0, 1, [["cast_speed_+%_when_on_full_life", 8, 15]], [[475, 0]]], "AbyssModBootsAndBeltUlamanSuffixReducedPoisonDurationSelf": [0, 1, [["self_poison_duration_+%", -30, -20]], [[94, 0]]], "AbyssModBootsAndBeltAmanamuSuffixReducedIgniteDuration": [0, 1, [["base_self_ignite_duration_-%", 20, 30]], [[95, 0]]], "AbyssModBootsAndBeltKurgalSuffixReducedBleedDurationSelf": [0, 1, [["self_bleed_duration_+%", -30, -20]], [[93, 0]]], "AbyssModBootsUlamanSuffixCorruptedBloodImmunity": [0, 1, [["cannot_be_inflicted_by_corrupted_blood", 1, 1]], [[476]]], "AbyssModBootsUlamanSuffixReducedMovementPenaltyWhileSkilling": [0, 1, [["movement_speed_penalty_+%_while_performing_action", -10, -6]], [[152, 0]]], "AbyssModBootsAmanamuSuffixReducedPotencyOfSlows": [0, 1, [["base_slow_potency_+%", -20, -12]], [[267, 0]]], "AbyssModBootsAmanamuSuffixDodgeRollDistance": [0, 1, [["dodge_roll_base_travel_distance", 1, 2]], [[477]]], "AbyssModBootsKurgalSuffixManaCostEfficiencyDodgeRolledRecently": [0, 1, [["mana_cost_efficiency_+%_if_dodge_rolled_recently", 8, 12]], [[478, 0]]], "AbyssModBootsKurgalSuffixManaRegenerationStationary": [0, 1, [["mana_regeneration_rate_+%_while_stationary", 40, 50]], [[479, 0]]], "AbyssModBeltUlamanPrefixLifeFlasksGainChargesPerSecond": [0, 1, [["generate_x_charges_for_life_flasks_per_minute", 6, 12]], [[454]]], "AbyssModBeltUlamanPrefixChanceToNotConsumeFlaskConsumeCharges": [0, 1, [["flasks_%_chance_to_not_consume_charges", 10, 18]], [[480, 0]]], "AbyssModBeltUlamanPrefixLifeRegenRateDuringLifeFlaskEffect": [0, 1, [["life_regeneration_rate_+%_while_using_life_flask", 20, 30]], [[481, 0]]], "AbyssModBeltUlamanSuffixReducedSlowPotencySelfIfCharmedRecently": [0, 1, [["slow_potency_+%_if_you_have_used_a_charm_recently", -25, -17]], [[482, 0]]], "AbyssModBeltAmanamuPrefixCharmsGainChargesPerSecond": [0, 1, [["generate_x_charges_for_charms_per_minute", 6, 12]], [[455]]], "AbyssModBeltAmanamuPrefixGainFireThornsPer100MaximumLife": [0, 1, [["thorns_maximum_fire_damage_per_100_life", 2, 2], ["thorns_minimum_fire_damage_per_100_life", 4, 4]], [[483, 0, 1]]], "AbyssModBeltAmanamuPrefixChanceToNotConsumeCharmCharges": [0, 1, [["charms_%_chance_to_not_consume_charges", 10, 18]], [[484, 0]]], "AbyssModBeltAmanamuSuffixThornsBaseCriticalStrikeChance": [0, 1, [["base_thorns_critical_strike_chance", 200, 400]], [[485]]], "AbyssModBeltKurgalPrefixManaFlasksGainChargesPerSecond": [0, 1, [["generate_x_charges_for_mana_flasks_per_minute", 6, 12]], [[453]]], "AbyssModBeltKurgalPrefixGainArmourPercentOfMana": [0, 1, [["mana_%_to_gain_as_armour", 6, 12]], [[486, 0]]], "AbyssModBeltKurgalPrefixChanceToNotConsumeFlaskConsumeCharges": [0, 1, [["flasks_%_chance_to_not_consume_charges", 10, 15]], [[480, 0]]], "AbyssModBeltKurgalSuffixManaRegenerationRate": [0, 1, [["mana_regeneration_rate_+%", 30, 40]], [[64, 0]]], "AbyssModBodyShieldUlamanSuffixHitsAgainstYouReducedCriticalDamage": [0, 1, [["base_enemy_critical_strike_chance_+%_against_self", -25, -17]], [[452, 0]]], "AbyssModBodyShieldAmanamuSuffixLifeRecoup": [0, 1, [["damage_taken_goes_to_life_over_4_seconds_%", 10, 20]], [[130, 0]]], "AbyssModBodyShieldAmanamuSuffixReducedCursedEffectSelf": [0, 1, [["curse_effect_on_self_+%", -35, -25]], [[487, 0]]], "AbyssModBodyShieldKurgalSuffixManaRecoup": [0, 1, [["damage_taken_goes_to_mana_%", 10, 20]], [[131, 0]]], "AbyssModBodyShieldKurgalSuffixElementalEnergyShieldRecoup": [0, 1, [["recoup_%_elemental_damage_as_energy_shield", 10, 20]], [[488, 0]]], "AbyssModBodyShieldKurgalSuffixArmourAppliesToChaosDamage": [0, 1, [["base_armour_%_applies_to_chaos_damage", 23, 31]], [[489, 0]]], "AbyssModBodyArmourUlamanSuffixDeflectDamagePrevented": [0, 1, [["base_damage_%_deflected", 3, 5]], [[490, 0]]], "AbyssModBodyArmourUlamanSuffixCompanionReservationEfficiency": [0, 1, [["reservation_efficiency_+%_of_companion_skills", 12, 18]], [[491, 0]]], "AbyssModBodyArmourAmanamuSuffixSpiritReservationEfficiency": [0, 1, [["base_spirit_reservation_efficiency_+%", 6, 12]], [[467, 0]]], "AbyssModBodyArmourKurgalSuffixDamageTakenFromManaBeforeLife": [0, 1, [["base_damage_removed_from_mana_before_life_%", 10, 20]], [[202, 0]]], "AbyssModShieldUlamanSuffixMaximumBlockChance": [0, 1, [["additional_maximum_block_%", 1, 2]], [[492, 0]]], "AbyssModShieldUlamanSuffixParryDebuffMagnitude": [0, 1, [["parried_magnitude_+%", 20, 30]], [[493, 0]]], "AbyssModShieldUlamanSuffixParryDebuffDuration": [0, 1, [["parry_skill_effect_duration_+%", 25, 35]], [[295, 0]]], "AbyssModShieldUlamanSuffixLightningTakenAsPhysAndGlancingWhileActiveBlocking": [0, 1, [["physical_hit_and_dot_damage_%_taken_as_lightning_while_active_blocking", 30, 40], ["block_%_damage_taken_while_active_blocking", 8, 15]], [[494, 0], [495, 1]]], "AbyssModShieldAmanamuSuffixShieldSkillsFullyBreakArmourOnHeavyStun": [0, 1, [["fully_break_enemies_armour_on_heavy_stun_with_shield_skills", 1, 1]], [[496]]], "AbyssModShieldAmanamuSuffixHeavyStunDecaySelf": [0, 1, [["heavy_stun_poise_decay_rate_+%", 30, 40]], [[497, 0]]], "AbyssModShieldAmanamuSuffixAllMaximumResistances": [0, 1, [["additional_maximum_all_resistances_%", 1, 1]], [[498, 0]]], "AbyssModShieldKurgalSuffixFlatManaGainedOnBlock": [0, 1, [["mana_gained_on_block", 6, 12]], [[372, 0]]], "AbyssModShieldKurgalSuffixEnergyShieldRechargeRateBlockedRecently": [0, 1, [["energy_shield_recharge_rate_+%_if_blocked_recently", 40, 50]], [[499, 0]]], "AbyssModFocusUlamanPrefixMaximumSpellTotems": [0, 1, [["additional_spell_casting_totems_allowed", 1, 1]], [[500, 0]]], "AbyssModFocusUlamanPrefixSpellDamageWhileWieldingMeleeWeapon": [0, 1, [["spell_damage_+%_while_wielding_melee_weapon", 61, 79]], [[501, 0]]], "AbyssModFocusUlamanPrefixMoreSpellDamageWhileWieldingMeleeWeapon": [0, 1, [["abyss_mod_spell_damage_+%_final_while_wielding_melee_weapon", 20, 25]], [[502, 0]]], "AbyssModFocusUlamanSuffixSpellManaCostConvertedToLifeCost": [0, 1, [["spells_cost_life_instead_of_mana_%", 10, 20]], [[503, 0]]], "AbyssModFocusUlamanSuffixChanceForTwoAdditionalSpellProjectiles": [0, 1, [["spell_skills_fire_2_additional_projectiles_final_chance_%", 10, 16]], [[161, 0]]], "AbyssModFocusAmanamuPrefixCurseMagnitude": [0, 1, [["curse_effect_+%", 8, 16]], [[156, 0]]], "AbyssModFocusAmanamuPrefixOfferingBuffEffect": [0, 1, [["offering_spells_effect_+%", 12, 20]], [[504, 0]]], "AbyssModFocusAmanamuSuffixGlobalMinionSkillLevels": [0, 1, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "AbyssModFocusAmanamuPrefixGlobalMinionSkillLevels": [0, 1, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "AbyssModFocusAmanamuSuffixFasterCurseActivation": [0, 1, [["curse_delay_+%", -20, -10]], [[197, 0]]], "AbyssModFocusKurgalPrefixInvocationSpellDamage": [0, 1, [["damage_+%_with_invocated_spells", 61, 79]], [[505, 0]]], "AbyssModFocusKurgalPrefixInvocationMoreSpellDamage": [0, 1, [["abyss_mod_damage_+%_final_with_invocated_spells", 17, 25]], [[506, 0]]], "AbyssModFocusKurgalPrefixSpellAreaOfEffect": [0, 1, [["spell_area_of_effect_+%", 10, 20]], [[507, 0]]], "AbyssModFocusKurgalSuffixChanceForAdditionalInfusion": [0, 1, [["additional_infusion_gain_chance_%", 15, 25]], [[508, 0], [509]]], "AbyssModQuiverUlamanPrefixIncreasesToProjectileSpeedApplyToDamage": [0, 1, [["arrow_speed_additive_modifiers_also_apply_to_bow_damage", 1, 1]], [[510]]], "AbyssModQuiverUlamanSuffixChanceForExtraProjectilesWhileMoving": [0, 1, [["projectile_attacks_%_chance_to_fire_2_additional_projectiles_while_moving", 8, 12]], [[511, 0]]], "AbyssModQuiverUlamanSuffixAttackCostConvertedToLifeCost": [0, 1, [["base_skill_cost_life_instead_of_mana_%", 10, 14]], [[223, 0]]], "AbyssModQuiverAmanamuPrefixProjectileDamageCloseRange": [0, 1, [["projectile_damage_+%_vs_enemies_within_2m_distance", 20, 30]], [[512, 0]]], "AbyssModQuiverAmanamuSuffixProjectileCriticalHitDamageCloseRange": [0, 1, [["critical_hit_damage_bonus_+%_vs_enemies_within_2m_distance", 18, 26]], [[513, 0]]], "AbyssModQuiverKurgalPrefixProjectileDamageFar": [0, 1, [["projectile_damage_+%_vs_enemies_further_than_6m_distance", 20, 30]], [[514, 0]]], "AbyssModQuiverKurgalSuffixProjectileCriticalHitChanceFar": [0, 1, [["critical_strike_chance_+%_vs_enemies_further_than_6m_distance", 18, 26]], [[515, 0]]], "AbyssModRingAmuletUlamanPrefixAttackDamageWhileLowLife": [0, 1, [["attack_damage_+%_when_on_low_life", 15, 25]], [[516, 0]]], "AbyssModRingAmuletUlamanSuffixSkillSpeed": [0, 1, [["skill_speed_+%", 3, 6]], [[517, 0]]], "AbyssModRingAmuletUlamanSuffixRecoverPercentMaxLifeOnKill": [0, 1, [["recover_%_maximum_life_on_kill", 2, 3]], [[227, 0]]], "AbyssModRingAmuletAmanamuPrefixRemnantEffect": [0, 1, [["remnant_effect_+%", 8, 15]], [[518, 0]]], "AbyssModRingAmuletAmanamuPrefixMinionDamageIfYou'veHitRecently": [0, 1, [["minion_damage_+%_if_enemy_hit_recently", 15, 25]], [[519, 0]]], "AbyssModRingAmuletAmanamuSuffixSkillEffectDuration": [0, 1, [["skill_effect_duration_+%", 8, 12]], [[221, 0]]], "AbyssModRingAmuletAmanamuSuffixRemnantCollectionRange": [0, 1, [["remnant_pickup_range_+%", 20, 30]], [[520, 0]]], "AbyssModRingAmuletKurgalPrefixSpellDamageWhileEnergyShieldFull": [0, 1, [["spell_damage_+%_while_es_full", 15, 25]], [[521, 0]]], "AbyssModRingAmuletKurgalSuffixExposureEffect": [0, 1, [["exposure_effect_+%", 10, 15]], [[159, 0]]], "AbyssModRingAmuletKurgalSuffixCooldownRecoveryRate": [0, 1, [["base_cooldown_speed_+%", 8, 12]], [[190, 0]]], "AbyssModRingAmuletKurgalSuffixRecoverPercentMaxManaOnKill": [0, 1, [["maximum_mana_%_gained_on_kill", 2, 3]], [[235, 0]]], "AbyssModRingUlamanPrefixShockMagnitudeIfConsumedFrenzyCharge": [0, 1, [["shock_effect_+%_if_consumed_frenzy_charge_recently", 20, 30]], [[522, 0]]], "AbyssModRingAmanamuPrefixIgniteMagnitudeIfConsumedEnduranceCharge": [0, 1, [["ignite_effect_+%_if_consumed_endurance_charge_recently", 20, 30]], [[523, 0]]], "AbyssModRingAmanamuSuffixLifeLeechAmount": [0, 1, [["base_life_leech_amount_+%", 12, 20]], [[226, 0]]], "AbyssModRingKurgalPrefixFreezeBuildupIfConsumedPowerCharge": [0, 1, [["hit_damage_freeze_multiplier_+%_if_consumed_power_charge_recently", 20, 30]], [[524, 0]]], "AbyssModRingKurgalSuffixManaLeechAmount": [0, 1, [["base_mana_leech_amount_+%", 12, 20]], [[234, 0]]], "AbyssModAmuletUlamanPrefixEvasionRatingFromEquippedBody": [0, 1, [["body_armour_evasion_rating_+%", 35, 50]], [[525, 0]]], "AbyssModAmuletUlamanPrefixGlobalDeflectionRating": [0, 1, [["deflection_rating_+%", 10, 20]], [[526, 0]]], "AbyssModAmuletUlamanPrefixChanceToNotConsumeGlory": [0, 1, [["chance_to_retain_40%_of_glory_on_use_%", 20, 30]], [[527, 0]]], "AbyssModAmuletUlamanSuffixHeraldReservationEfficiency": [0, 1, [["reservation_efficiency_+%_of_herald_skills", 10, 20]], [[528, 0]]], "AbyssModAmuletUlamanSuffixGlobalLevelOfSkillGems": [0, 1, [["all_skill_gem_level_+", 1, 1]], [[529, 0]]], "AbyssModAmuletAmanamuPrefixArmourFromEquippedBody": [0, 1, [["body_armour_+%", 35, 50]], [[530, 0]]], "AbyssModAmuletAmanamuPrefixGlobalDefences": [0, 1, [["global_armour_evasion_energy_shield_+%", 15, 25]], [[438, 0]]], "AbyssModAmuletAmanamuSuffixReducedRequirementEquipmentAndSkill": [0, 1, [["global_item_attribute_requirements_+%", -15, -10]], [[531, 0]]], "AbyssModAmuletAmanamuSuffixAuraMagnitude": [0, 1, [["aura_effect_+%", 8, 16]], [[175, 0]]], "AbyssModAmuletKurgalPrefixEnergyShieldFromEquippedBody": [0, 1, [["maximum_energy_shield_from_body_armour_+%", 35, 50]], [[532, 0]]], "AbyssModAmuletKurgalPrefixChanceInvocatedSpellsConsumeHalfEnergy": [0, 1, [["invocation_spell_chance_to_cost_half_energy_%", 10, 20]], [[533, 0]]], "AbyssModAmuletKurgalSuffixCooldownRecoveryRateCommandSkills": [0, 1, [["minion_cooldown_recovery_+%", 12, 20]], [[534, 0]]], "AbyssModAmuletKurgalSuffixDamageFromManaBeforeLife": [0, 1, [["base_damage_removed_from_mana_before_life_%", 8, 16]], [[202, 0]]], "AbyssModAmuletKurgalSuffixQualityofAllSkills": [0, 1, [["all_skill_gem_quality_+", 3, 5]], [[535, 0]]], "AbyssModStaffUlamanPrefixSpellDamagePer100MaximumLife": [0, 1, [["spell_damage_+%_per_100_max_life", 4, 5]], [[536, 0]]], "AbyssModStaffUlamanPrefixMagnitudeOfDamagingAilments": [0, 1, [["base_damaging_ailment_effect_+%", 40, 64]], [[153, 0]]], "AbyssModStaffUlamanSuffixCastSpeedWhileLowLife": [0, 1, [["cast_speed_+%_when_on_low_life", 30, 40]], [[537, 0]]], "AbyssModStaffUlamanSuffixChanceForSpellsToFireTwoAdditionalProjectiles": [0, 1, [["spell_skills_fire_2_additional_projectiles_final_chance_%", 25, 35]], [[161, 0]]], "AbyssModStaffAmanamuPrefixSpellDamageWithSpellsThatCostLife": [0, 1, [["spell_damage_+%_with_spells_that_cost_life", 148, 178]], [[538, 0]]], "AbyssModStaffAmanamuPrefixMoreSpellDamageWithSpellsThatCostLife": [0, 1, [["abyss_mod_spell_damage_+%_final_with_spells_that_cost_life", 71, 81]], [[539, 0]]], "AbyssModStaffAmanamuPrefixFlatSpirit": [0, 1, [["base_spirit_from_equipment", 35, 50]], [[91, 0]]], "AbyssModStaffAmanamuPrefixDamageAsChaos": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos", 40, 50]], [[540, 0]]], "AbyssModStaffAmanamuSuffixSpellManaCostConvertedToLifeCost": [0, 1, [["spells_cost_life_instead_of_mana_%", 25, 35]], [[503, 0]]], "AbyssModStaffAmanamuSuffixArchonDuration": [0, 1, [["archon_duration_+%", 25, 35]], [[541, 0]]], "AbyssModStaffAmanamuSuffixBlockChance": [0, 1, [["additional_block_%", 20, 25]], [[542, 0]]], "AbyssModStaffKurgalPrefixSpellDamagePer100MaximumMana": [0, 1, [["spell_damage_+%_per_100_maximum_mana", 4, 5]], [[543, 0]]], "AbyssModStaffKurgalPrefixMaximumInfusions": [0, 1, [["additional_maximum_infusion_stacks", 1, 2]], [[160, 0]]], "AbyssModStaffKurgalSuffixArchonCooldownRecovery": [0, 1, [["archon_delay_expires_x%_faster", 25, 35]], [[544, 0]]], "AbyssModStaffKurgalSuffixCastSpeedWhileFullMana": [0, 1, [["cast_speed_+%_while_on_full_mana", 26, 36]], [[545, 0]]], "AbyssModStaffKurgalSuffixPuppetMasterStacks": [0, 1, [["max_puppet_master_stacks_+", 3, 4]], [[546, 0]]], "AbyssModWandUlamanPrefixDamageAsExtraPhysical": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_physical", 21, 25]], [[439, 0]]], "AbyssModWandUlamanPrefixBleedMagnitude": [0, 1, [["damage_over_time_+%", 74, 89]], [[547, 0]]], "AbyssModWandUlamanSuffixArmourBreakAmount": [0, 1, [["armour_break_amount_+%", 31, 39]], [[147, 0]]], "AbyssModWandUlamanSuffixBreakArmourSpellCrits": [0, 1, [["armour_break_equal_to_%_physical_damage_dealt_on_critical_strike_with_spells", 11, 18]], [[548, 0]]], "AbyssModWandUlamanSuffixHinderedEnemiesTakeIncreasedPhysical": [0, 1, [["hinder_enemy_physical_damage_taken_+%", 4, 7]], [[549, 0]]], "AbyssModWandAmanamuPrefixIncreasedElementalDamage": [0, 1, [["elemental_damage_+%", 74, 89]], [[208, 0]]], "AbyssModWandAmanamuPrefixHybridSpellAndMinionDamage": [0, 1, [["minion_damage_+%", 55, 64], ["spell_damage_+%", 55, 64]], [[246, 0], [44, 1]]], "AbyssModWandAmanamuPrefixHybridMoreSpellAndIncreasedMinionDamage": [0, 1, [["minion_damage_+%", 55, 64], ["wand_mod_all_spell_damage_+%_final", 33, 37]], [[246, 0], [50, 1]]], "AbyssModWandAmanamuPrefixSpellDamageWithSpellsThatCostLife": [0, 1, [["spell_damage_+%_with_spells_that_cost_life", 74, 89]], [[538, 0]]], "AbyssModWandAmanamuPrefixMoreSpellDamageWithSpellsThatCostLife": [0, 1, [["abyss_mod_spell_damage_+%_final_with_spells_that_cost_life", 43, 49]], [[539, 0]]], "AbyssModWandAmanamuSuffixSpellAreaOfEffect": [0, 1, [["spell_area_of_effect_+%", 8, 16]], [[507, 0]]], "AbyssModWandAmanamuSuffixSpellManaCostConvertedToLifeSkillEfficiency": [0, 1, [["spells_cost_life_instead_of_mana_%", 15, 25], ["base_skill_cost_efficiency_+%", 5, 10]], [[503, 0], [550, 1]]], "AbyssModWandAmanamuSuffixHinderedEnemiesTakeIncreasedElemental": [0, 1, [["hinder_enemy_elemental_damage_taken_+%", 4, 7]], [[551, 0]]], "AbyssModWandKurgalPrefixInvocatedSpellDamage": [0, 1, [["damage_+%_with_invocated_spells", 75, 89]], [[505, 0]]], "AbyssModWandKurgalPrefixInvocatedMoreSpellDamage": [0, 1, [["abyss_mod_damage_+%_final_with_invocated_spells", 45, 55]], [[506, 0]]], "AbyssModWandKurgalSuffixCastSpeedPerDifferentSpellCastRecently": [0, 1, [["cast_speed_+%_per_num_unique_spells_cast_recently", 3, 5]], [[552, 0]]], "AbyssModWandKurgalSuffixHinderedEnemiesTakeIncreasedChaos": [0, 1, [["hinder_enemy_chaos_damage_taken_+%", 4, 7]], [[553, 0]]], "AbyssModGenWeaponUlamanPrefixLightningPenetration": [0, 1, [["local_lightning_penetration_%", 15, 25]], [[554, 0]]], "AbyssModGenWeaponUlamanSuffixSkillCostConvertedToLife": [0, 1, [["base_skill_cost_life_instead_of_mana_%", 15, 20]], [[223, 0]]], "AbyssModGenWeaponAmanamuPrefixFirePenetration": [0, 1, [["local_fire_penetration_%", 15, 25]], [[555, 0]]], "AbyssModGenWeaponAmanamuSuffixSpiritReservationEfficiency": [0, 1, [["base_spirit_reservation_efficiency_+%", 5, 10]], [[467, 0]]], "AbyssModGenWeaponKurgalPrefixColdPenetration": [0, 1, [["local_cold_penetration_%", 15, 25]], [[556, 0]]], "AbyssModGenWeaponKurgalSuffixAttackCostEfficiency": [0, 1, [["base_attack_skill_cost_efficiency_+%", 8, 15]], [[557, 0]]], "AbyssModAllMacesUlamanPrefixMaximumMeleeAttackTotems": [0, 1, [["additional_melee_attacking_totems_allowed", 1, 1]], [[558, 0]]], "AbyssModAllMacesKurgalPrefixIncreasedPhysicalDamageReducedAttackSpeed": [0, 1, [["local_physical_damage_+%", 110, 154], ["local_attack_speed_+%", -15, -15]], [[41, 0], [559, 1]]], "AbyssModAllMacesKurgalSuffixCostEfficiencyOfAttackSkills": [0, 1, [["base_attack_skill_cost_efficiency_+%", 8, 15]], [[557, 0]]], "AbyssMod1HMaceUlamanPrefixDamageWhileActiveTotem": [0, 1, [["damage_+%_while_totem_active", 41, 59]], [[560, 0]]], "AbyssMod1HMaceUlamanSuffixTotemPlacementSpeed": [0, 1, [["summon_totem_cast_speed_+%", 17, 25]], [[282, 0]]], "AbyssMod1HMaceAmanamuPrefixDamageAgainstFullyArmourBrokenEnemies": [0, 1, [["damage_+%_against_enemies_with_fully_broken_armour", 41, 59]], [[203, 0]]], "AbyssMod1HMaceAmanamuSuffixBreakPercentArmourPhysicalDamage": [0, 1, [["armour_break_physical_damage_%_dealt_as_armour_break", 2, 4]], [[561, 0]]], "AbyssMod1HMaceAmanamuSuffixAdditionalFissureChance": [0, 1, [["skill_additional_fissure_chance_%", 15, 25]], [[144, 0]]], "AbyssMod1HMaceAmanamuSuffixChanceSlamSkillsCauseAftershocks": [0, 1, [["your_mace_slam_aftershock_chance_%", 14, 20]], [[562, 0]]], "AbyssMod1HMaceKurgalPrefixEmpoweredAttackDamage": [0, 1, [["empowered_attack_damage_+%", 41, 59]], [[209, 0]]], "AbyssMod1HMaceKurgalSuffixWarcryCooldownRecoveryRate": [0, 1, [["warcry_cooldown_speed_+%", 17, 25]], [[287, 0]]], "AbyssMod2HMaceUlamanPrefixDamageWhileActiveTotem": [0, 1, [["damage_+%_while_totem_active", 86, 99]], [[560, 0]]], "AbyssMod2HMaceUlamanSuffixTotemPlacementSpeed": [0, 1, [["summon_totem_cast_speed_+%", 25, 31]], [[282, 0]]], "AbyssMod2HMaceAmanamuPrefixDamageAgainstFullyArmourBrokenEnemies": [0, 1, [["damage_+%_against_enemies_with_fully_broken_armour", 86, 99]], [[203, 0]]], "AbyssMod2HMaceAmanamuSuffixBreakPercentArmourPhysicalDamage": [0, 1, [["armour_break_physical_damage_%_dealt_as_armour_break", 4, 7]], [[561, 0]]], "AbyssMod2HMaceAmanamuSuffixAdditionalFissureChance": [0, 1, [["skill_additional_fissure_chance_%", 25, 31]], [[144, 0]]], "AbyssMod2HMaceAmanamuSuffixChanceSlamSkillsCauseAftershocks": [0, 1, [["your_mace_slam_aftershock_chance_%", 20, 27]], [[562, 0]]], "AbyssMod2HMaceKurgalPrefixEmpoweredAttackDamage": [0, 1, [["empowered_attack_damage_+%", 86, 99]], [[209, 0]]], "AbyssMod2HMaceKurgalSuffixWarcryCooldownRecoveryRate": [0, 1, [["warcry_cooldown_speed_+%", 25, 31]], [[287, 0]]], "AbyssModQuarterstaffUlamanPrefixLightningDamageShockMagnitude": [0, 1, [["lightning_damage_+%", 86, 99], ["shock_effect_+%", 14, 23]], [[47, 0], [266, 1]]], "AbyssModQuarterstaffUlamanSuffixRecoverLifeWhenExpendingTenCombo": [0, 1, [["recover_%_maximum_life_when_spending_at_least_10_combo", 6, 12]], [[563, 0]]], "AbyssModQuarterstaffAmanamuPrefixFireDamageIgniteMagnitude": [0, 1, [["fire_damage_+%", 86, 99], ["base_ignite_effect_+%", 14, 23]], [[45, 0], [220, 1]]], "AbyssModQuarterstaffAmanamuSuffixChanceToGenerateAdditionalCombo": [0, 1, [["additional_combo_gain_chance_%", 25, 40]], [[564, 0]]], "AbyssModQuarterstaffKurgalPrefixColdDamageFreezeBuildup": [0, 1, [["cold_damage_+%", 86, 99], ["hit_damage_freeze_multiplier_+%", 14, 23]], [[46, 0], [127, 1]]], "AbyssModQuarterstaffKurgalSuffixRecoverManaWhenExpendingTenCombo": [0, 1, [["recover_%_maximum_mana_when_spending_at_least_10_combo", 4, 6]], [[565, 0]]], "AbyssModCrossbowUlamanPrefixMaximumRangedAttackTotems": [0, 1, [["additional_ballista_totems_allowed", 1, 1]], [[566, 0]]], "AbyssModCrossbowUlamanSuffixAttacksChainAdditionalTime": [0, 1, [["attacks_num_of_additional_chains", 1, 1]], [[567]]], "AbyssModCrossbowUlamanSuffixProjectileCriticalHitDamageCloseRange": [0, 1, [["critical_hit_damage_bonus_+%_vs_enemies_within_2m_distance", 27, 38]], [[513, 0]]], "AbyssModCrossbowAmanamuPrefixGrenadeAdditionalCooldown": [0, 1, [["grenade_skill_cooldown_count_+", 1, 1]], [[163, 0]]], "AbyssModCrossbowAmanamuPrefixGrenadeDamageAndDuration": [0, 1, [["grenade_skill_damage_+%", 101, 121], ["grenade_skill_duration_+%", 20, 30]], [[568, 0], [569, 1]]], "AbyssModCrossbowAmanamuSuffixAdditionalGrenadeTriggerChance": [0, 1, [["grenade_skill_%_chance_to_explode_twice", 15, 25]], [[570, 0]]], "AbyssModCrossbowKurgalPrefixProjectileDamageCloseRange": [0, 1, [["projectile_damage_+%_vs_enemies_within_2m_distance", 85, 109]], [[512, 0]]], "AbyssModCrossbowKurgalSuffixReloadSpeed": [0, 1, [["local_reload_speed_+%", 17, 25]], [[571, 0]]], "AbyssModCrossbowKurgalSuffixChanceForInstantReload": [0, 1, [["%_chance_for_crossbow_reload_to_be_instant", 15, 20]], [[572, 0]]], "AbyssModBowSpearUlamanPrefixProjectileDamageFar": [0, 1, [["projectile_damage_+%_vs_enemies_further_than_6m_distance", 60, 79]], [[514, 0]]], "AbyssModBowSpearUlamanSuffixChanceForExtraProjectilesWhileMoving": [0, 1, [["projectile_attacks_%_chance_to_fire_2_additional_projectiles_while_moving", 10, 18]], [[511, 0]]], "AbyssModBowSpearUlamanSuffixAttackSpeedLocalAndWithCompanion": [0, 1, [["local_attack_speed_+%", 8, 13], ["attack_speed_+%_while_in_presence_of_companion", 8, 13]], [[73, 0], [573, 1]]], "AbyssModBowSpearAmanamuPrefixCompanionDamageAndDamageWithCompanion": [0, 1, [["companion_damage_+%", 40, 59], ["damage_+%_while_in_presence_of_companion", 40, 59]], [[298, 0], [574, 1]]], "AbyssModBowSpearAmanamuPrefixAttackSkillAreaOfEffect": [0, 1, [["attack_area_of_effect_+%", 12, 23]], [[575, 0]]], "AbyssModBowSpearAmanamuSuffixCompanionAndLocalAttackSpeed": [0, 1, [["local_attack_speed_+%", 12, 18], ["companion_attack_speed_+%", 12, 18]], [[73, 0], [576, 1]]], "AbyssModBowSpearAmanamuSuffixChancePierceAdditionalTime": [0, 1, [["base_chance_to_pierce_%", 40, 60]], [[110, 0]]], "AbyssModBowSpearKurgalPrefixChanceChainFromTerrain": [0, 1, [["projectile_chance_to_chain_1_extra_time_from_terrain_%", 25, 35]], [[186, 0]]], "AbyssModBowSpearKurgalSuffixProjectileCriticalHitChanceFar": [0, 1, [["critical_strike_chance_+%_vs_enemies_further_than_6m_distance", 25, 34]], [[515, 0]]], "AbyssModBowSpearKurgalSuffixImmobilisationBuildup": [0, 1, [["hit_damage_immobilisation_multiplier_+%", 25, 34]], [[473, 0]]], "AbyssModBowKurgalPrefixIncreasedQuiverStats": [0, 1, [["quiver_mod_effect_+%", 30, 40]], [[261, 0]]], "AbyssModSpearKurgalPrefixMeleeDamageIfProjectileAttackHitEightSeconds": [0, 1, [["melee_damage_+%_if_youve_dealt_projectile_attack_hit_recently", 60, 79]], [[293, 0]]], "AbyssModTalismanUlamanSuffixGainXRageOnMeleeHit": [0, 1, [["gain_x_rage_on_melee_hit", 3, 6]], [[262, 0]]], "AbyssModTalismanAmanamuPrefixMinionsDealIncreasedDamageIfYouHitRecently": [0, 1, [["minion_damage_+%_if_enemy_hit_recently", 60, 79]], [[519, 0]]], "AbyssModTalismanKurgalPrefixWarcriesEmpowerXAdditionalAttacks": [0, 1, [["warcry_empowers_next_x_melee_attacks", 1, 2]], [[577, 0]]], "AbyssModTalismanKurgalSuffixCriticalHitChanceAgainstMarkedTargets": [0, 1, [["critical_strike_chance_+%_vs_marked_enemies", 39, 51]], [[578, 0]]], "AbyssModDaggerUlamanPrefixAmbushingSkillDamage": [0, 1, [["ambushing_skill_damage_+%", 60, 79]], [[305, 0]]], "AbyssModDaggerUlamanPrefixDaggerChanceToDoubleProjectiles": [0, 1, [["dagger_skills_%_chance_to_fire_doubled_amount_of_projectiles", 15, 25]], [[579, 0]]], "AbyssModDaggerUlamanSuffixDaggerMeleeStrikeRange": [0, 1, [["melee_range_+_with_dagger", 1, 3]], [[580]]], "AbyssModDaggerUlamanSuffixMaximumDarkness": [0, 1, [["maximum_darkness", 4, 8]], [[155, 0]]], "AbyssModDaggerAmanamuPrefixImpaleEffect": [0, 1, [["impale_magnitude_+%", 15, 25]], [[306, 0]]], "AbyssModDaggerAmanamuPrefixRemnantEffect": [0, 1, [["remnant_effect_+%", 10, 15]], [[518, 0]]], "AbyssModDaggerAmanamuSuffixMaximumImpales": [0, 1, [["number_of_additional_maximum_impale_stacks", 20, 30]], [[308, 0]]], "AbyssModDaggerAmanamuSuffixAdditionalRemnantChance": [0, 1, [["chance_%_to_create_additional_remnant", 10, 20]], [[581, 0]]], "AbyssModDaggerKurgalPrefixDamageWithShades": [0, 1, [["damage_with_shades_+%", 60, 79]], [[582, 0]]], "AbyssModDaggerKurgalPrefixShadeLife": [0, 1, [["shade_maximum_life_+%", 20, 30]], [[309, 0]]], "AbyssModDaggerKurgalSuffixShadeDuration": [0, 1, [["shade_duration_+%", 20, 30]], [[310, 0]]], "AbyssModDaggerKurgalSuffixShadeLimit": [0, 1, [["base_number_of_shades_limit_+", 1, 1]], [[154, 0]]], "AbyssModTrapUlamanPrefixTrapSurpassingRearmChance": [0, 1, [["trap_rearm_surpassing_%_chance", 15, 25]], [[583, 0]]], "AbyssModTrapUlamanPrefixDamagingAilmentMagnitude": [0, 1, [["base_damaging_ailment_effect_+%", 40, 64]], [[153, 0]]], "AbyssModTrapUlamanSuffixTrapLimit": [0, 1, [["base_number_of_traps_allowed", 1, 1]], [[141, 0]]], "AbyssModTrapUlamanSuffixAmbushingSkillCriticalHitChance": [0, 1, [["ambushing_skill_critical_strike_chance_+%", 30, 40]], [[584, 0]]], "AbyssModTrapAmanamuPrefixImpaleEffect": [0, 1, [["impale_magnitude_+%", 20, 30]], [[306, 0]]], "AbyssModTrapAmanamuPrefixAdditionalImpaleExtractionSurpassingChance": [0, 1, [["surpassing_chance_%_to_extract_up_to_an_additional_impale_stack", 30, 50]], [[307, 0]]], "AbyssModTrapAmanamuSuffixMaximumImpales": [0, 1, [["number_of_additional_maximum_impale_stacks", 3, 5]], [[308, 0]]], "AbyssModTrapAmanamuSuffixAmbushingSkillImmobilisationBuildup": [0, 1, [["ambushing_skill_immobilisation_buildup_+%", 25, 35]], [[585, 0]]], "AbyssModTrapKurgalPrefixAdditionalTrapCooldown": [0, 1, [["trap_skill_added_cooldown_count", 1, 1]], [[586, 0]]], "AbyssModTrapKurgalPrefixHazardAreaOfEffect": [0, 1, [["hazard_area_of_effect_+%", 10, 20]], [[587, 0]]], "AbyssModTrapKurgalSuffixHazardImmobilisationBuildup": [0, 1, [["hazard_hit_damage_immobilisation_multiplier_+%", 20, 30]], [[588, 0]]], "AbyssModTrapKurgalSuffixTrapCooldownRecoveryRate": [0, 1, [["placing_traps_cooldown_recovery_+%", 15, 25], ["trap_duration_+%", 0, 0]], [[51, 0]]], "AbyssMod1HSwordUlamanPrefixSkillFromReadyStanceDamage": [0, 1, [["damage_+%_if_you_have_used_a_skill_from_readied_stance_recently", 60, 79]], [[589, 0]]], "AbyssMod1HSwordUlamanPrefixDamagingAilmentMagnitude": [0, 1, [["base_damaging_ailment_effect_+%", 30, 42]], [[153, 0]]], "AbyssMod1HSwordUlamanSuffixDamagingAilmentDuration": [0, 1, [["damaging_ailment_duration_+%", 12, 22]], [[204, 0]]], "AbyssMod1HSwordUlamanSuffixReadyStanceMovementPenaltyReduction": [0, 1, [["movement_speed_penalty_+%_while_performing_ready_stance", -22, -14]], [[590, 0]]], "AbyssMod1HSwordAmanamuPrefixAttackDamageWhileSurrounded": [0, 1, [["attack_damage_+%_while_surrounded", 60, 79]], [[591, 0]]], "AbyssMod1HSwordAmanamuPrefixSkillFromReadyStanceAreaOfEffect": [0, 1, [["skill_area_of_effect_+%_if_used_from_readied", 7, 15]], [[592, 0]]], "AbyssMod1HSwordAmanamuSuffixSkillFromReadyStanceEchoChance": [0, 1, [["sword_skills_used_from_readied_stance_gain_additional_echoing_strike_chance_%", 12, 15]], [[593, 0]]], "AbyssMod1HSwordAmanamuSuffixSurroundedAreaOfEffect": [0, 1, [["surrounded_area_of_effect_+%", 10, 20]], [[594, 0]]], "AbyssMod1HSwordKurgalPrefixChannelingSkillDamage": [0, 1, [["channelled_skill_damage_+%", 60, 79]], [[595, 0]]], "AbyssMod1HSwordKurgalPrefixDamageWhile5BuriedBladesInPresence": [0, 1, [["damage_+%_while_5_blade_pillar_in_presence", 60, 79]], [[596, 0]]], "AbyssMod1HSwordKurgalSuffixChannelingSkillManaCostEfficiency": [0, 1, [["base_mana_cost_efficiency_+%_of_channelling_skills", 7, 15]], [[597, 0]]], "AbyssMod1HSwordKurgalSuffixBuriedBladeLimit": [0, 1, [["base_maximum_number_of_blade_pillars_allowed", 1, 3]], [[598, 0]]], "AbyssMod2HSwordUlamanPrefixSkillFromReadyStanceDamage": [0, 1, [["damage_+%_if_you_have_used_a_skill_from_readied_stance_recently", 86, 99]], [[589, 0]]], "AbyssMod2HSwordUlamanPrefixDamagingAilmentMagnitude": [0, 1, [["base_damaging_ailment_effect_+%", 40, 64]], [[153, 0]]], "AbyssMod2HSwordUlamanSuffixDamagingAilmentDuration": [0, 1, [["damaging_ailment_duration_+%", 20, 30]], [[204, 0]]], "AbyssMod2HSwordUlamanSuffixReadyStanceMovementPenaltyReduction": [0, 1, [["movement_speed_penalty_+%_while_performing_ready_stance", -30, -20]], [[590, 0]]], "AbyssMod2HSwordAmanamuPrefixAttackDamageWhileSurrounded": [0, 1, [["attack_damage_+%_while_surrounded", 86, 99]], [[591, 0]]], "AbyssMod2HSwordAmanamuPrefixSkillFromReadyStanceAreaOfEffect": [0, 1, [["skill_area_of_effect_+%_if_used_from_readied", 10, 20]], [[592, 0]]], "AbyssMod2HSwordAmanamuSuffixSkillFromReadyStanceEchoChance": [0, 1, [["sword_skills_used_from_readied_stance_gain_additional_echoing_strike_chance_%", 12, 20]], [[593, 0]]], "AbyssMod2HSwordAmanamuSuffixSurroundedAreaOfEffect": [0, 1, [["surrounded_area_of_effect_+%", 15, 25]], [[594, 0]]], "AbyssMod2HSwordKurgalPrefixChannelingSkillDamage": [0, 1, [["channelled_skill_damage_+%", 86, 99]], [[595, 0]]], "AbyssMod2HSwordKurgalPrefixDamageWhile5BuriedBladesInPresence": [0, 1, [["damage_+%_while_5_blade_pillar_in_presence", 86, 99]], [[596, 0]]], "AbyssMod2HSwordKurgalSuffixChannelingSkillManaCostEfficiency": [0, 1, [["base_mana_cost_efficiency_+%_of_channelling_skills", 10, 20]], [[597, 0]]], "AbyssMod2HSwordKurgalSuffixBuriedBladeLimit": [0, 1, [["base_maximum_number_of_blade_pillars_allowed", 2, 4]], [[598, 0]]], "UniqueWatcherVeiledSpiritReservationEfficiency": [0, 1, [["base_spirit_reservation_efficiency_+%", 12, 16]], [[467, 0]]], "UniqueWatcherVeiledManaCostEfficiency": [0, 1, [["base_mana_cost_efficiency_+%", 12, 16]], [[446, 0]]], "UniqueWatcherVeiledCurseAreaOfEffect": [0, 1, [["curse_area_of_effect_+%", 11, 21]], [[196, 0]]], "UniqueWatcherVeiledEffectOfCurses": [0, 1, [["curse_effect_+%", 11, 18]], [[156, 0]]], "UniqueWatcherVeiledMinionLife": [0, 1, [["minion_maximum_life_+%", 41, 50]], [[140, 0]]], "UniqueWatcherVeiledPresenceAreaOfEffect": [0, 1, [["presence_area_+%", 46, 55]], [[139, 0]]], "UniqueWatcherVeiledManaRegeneration": [0, 1, [["mana_regeneration_rate_+%", 68, 91]], [[64, 0]]], "UniqueWatcherVeiledAlliesInPresenceCastSpeed": [0, 1, [["allies_in_presence_cast_speed_+%", 8, 15]], [[76, 0]]], "UniqueWatcherVeiledAlliesInPresenceAllElementalResistance": [0, 1, [["allies_in_presence_resist_all_elements_%", 11, 18]], [[8, 0]]], "UniqueWatcherVeiledAlliesInPresenceFlatLifeRegen": [0, 1, [["allies_in_presence_life_regeneration_rate_per_minute", 1746, 1980]], [[63]]], "UniqueWatcherVeiledAlliesInPresenceCriticalHitChance": [0, 1, [["allies_in_presence_critical_strike_chance_+%", 26, 41]], [[82, 0]]], "UniqueKulemakUnholyMightAndMagnitude_1": [0, 1, [["have_unholy_might", 1, 1], ["base_unholy_might_granted_magnitude_+%", 28, 56]], [[599], [600, 1]]], "UniqueKulemakChaosDamageAndExplosion_1": [0, 1, [["chaos_damage_+%", 100, 160], ["explode_enemies_for_25%_life_as_chaos_on_kill_chance_%", 5, 10]], [[48, 0], [601, 1]]], "UniqueKulemakSpellPhysicalDamageBleedChance_1": [0, 1, [["spell_physical_damage_+%", 100, 160], ["hit_damage_pin_multiplier_+%", 40, 50]], [[49, 0], [253, 1]]], "UniqueKulemakChaosDamageCurseLowersChaosRes_1": [0, 1, [["chaos_damage_+%", 100, 160], ["enemies_chaos_resistance_%_while_cursed", -8, -5]], [[48, 0], [602, 1]]], "UniqueKulemakSpiritAndSpiritReservationEfficiency_1": [0, 1, [["base_spirit_from_equipment", 40, 60], ["base_spirit_reservation_efficiency_+%", 6, 10]], [[91, 0], [467, 1]]], "UniqueKulemakElementalDamageEleAilmentDuration_1": [0, 1, [["elemental_damage_+%", 100, 160], ["base_elemental_status_ailment_duration_+%", 10, 20]], [[208, 0], [603, 1]]], "JewelRadiusShapeshiftSpeed": [0, 1, [["skill_speed_+%_while_shapeshifted", 1, 2]], [[604, 0]]], "JewelRadiusShapeshiftDamage": [0, 1, [["damage_+%_while_shapeshifted", 1, 2]], [[605, 0]]], "JewelRadiusPlantDamage": [0, 1, [["plant_skill_damage_+%", 1, 2]], [[606, 0]]], "JewelShapeshiftSpeed": [0, 1, [["skill_speed_+%_while_shapeshifted", 2, 4]], [[604, 0]]], "JewelShapeshiftDamage": [0, 1, [["damage_+%_while_shapeshifted", 5, 15]], [[605, 0]]], "JewelPlantDamage": [0, 1, [["plant_skill_damage_+%", 5, 15]], [[606, 0]]], "AbyssModBootsUlamanSuffixLifeRegenMoving": [0, 1, [["life_regeneration_rate_+%_while_moving", 40, 50]], [[607, 0]]], "GenesisTreeAmuletColdDamageAsPortionOfDamage": [0, 1, [["non_skill_base_physical_damage_%_to_gain_as_cold", 10, 20]], [[608, 0]]], "GenesisTreeAmuletAnaemiaOnHit": [0, 1, [["apply_anaemia_magnitude_on_hit", 2, 3]], [[609, 0]]], "GenesisTreeFireSpellBaseCriticalChance": [0, 1, [["fire_spell_additional_critical_strike_chance_permyriad", 400, 500]], [[610]]], "GenesisTreeAdditionalMaximumSeals": [0, 1, [["base_maximum_seals_for_skill", 1, 1]], [[611, 0]]], "GenesisTreeBeltMinionAdditionalProjectileChance": [0, 1, [["minion_chance_to_fire_1_additional_projectile_%_with_rollover", 50, 100]], [[612, 0]]], "GenesisTreeRingMaximumElementalInfusion": [0, 1, [["additional_maximum_infusion_stacks", 1, 1]], [[160, 0]]], "GenesisTreeBeltSealGainFrequency": [0, 1, [["seal_gain_frequency_+%", 21, 35]], [[613, 0]]], "GenesisTreeRingOfferingEffect": [0, 1, [["offering_spells_effect_+%", 23, 30]], [[504, 0]]], "GenesisTreeRingTemporaryMinionLimit": [0, 1, [["temporary_minion_limit_+", 1, 1]], [[614, 0]]], "GenesisTreeRingMinionArmourBreak": [0, 1, [["minion_armour_break_physical_damage_%_dealt_as_armour_break", 2, 4]], [[615, 0]]], "GenesisTreeRingMinionAilmentMagnitude": [0, 1, [["minion_base_damaging_ailment_effect_+%", 35, 45]], [[616, 0]]], "GenesisTreeRingCommandSkillSpeed": [0, 1, [["minion_command_skill_skill_speed_+%", 20, 30]], [[617, 0]]], "GenesisTreeRingMinionCooldownRecovery": [0, 1, [["minion_cooldown_recovery_+%", 21, 29]], [[534, 0]]], "GenesisTreeRingMinionPuppetMaster": [0, 1, [["surpassing_chance_%_to_gain_1_puppeteer_stack_on_using_command_skill", 40, 50]], [[162, 0]]], "GenesisTreeRingSpellDamageAsExtraLightning": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_spells", 8, 12]], [[618, 0]]], "GenesisTreeRingSpellDamageAsExtraFire": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire_with_spells", 8, 12]], [[619, 0]]], "GenesisTreeRingSpellDamageAsExtraCold": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold_with_spells", 8, 12]], [[620, 0]]], "GenesisTreeRingSpellDamageAsExtraChaos": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos_with_spells", 8, 12]], [[621, 0]]], "GenesisTreeRingDamageTakenFromManaBeforeLife": [0, 1, [["base_damage_removed_from_mana_before_life_%", 8, 12]], [[202, 0]]], "GenesisTreeRingExposureEffect": [0, 1, [["exposure_effect_+%", 25, 35]], [[159, 0]]], "GenesisTreeRingMaximumInvocationEnergy": [0, 1, [["invocation_skill_maximum_energy_+%", 25, 35]], [[622, 0]]], "GenesisTreeRingSpellImpaleEffect": [0, 1, [["spell_impale_magnitude_+%", 20, 30]], [[623, 0]]], "GenesisTreeBeltFireDamageIfFireInfusionCollectedLast8Seconds": [0, 1, [["fire_damage_+%_if_fire_infusion_collected_last_8_seconds", 41, 59]], [[624, 0]]], "GenesisTreeBeltLightningDamageIfLightningInfusionCollectedLast8Seconds": [0, 1, [["lightning_damage_+%_if_lightning_infusion_collected_last_8_seconds", 41, 59]], [[625, 0]]], "GenesisTreeBeltColdDamageIfColdInfusionCollectedLast8Seconds": [0, 1, [["cold_damage_+%_cold_infusion_collected_last_8_seconds", 41, 59]], [[626, 0]]], "GenesisTreeBeltArchonEffect": [0, 1, [["archon_effect_on_you_+%", 20, 39]], [[627, 0]]], "GenesisTreeBeltChanceToNotConsumeInfusionIfLostArchonPast6Seconds": [0, 1, [["chance_to_not_consume_infusion_%_if_lost_archon_in_past_6_seconds", 40, 50]], [[628, 0]]], "GenesisTreeBeltSpellElementalAilmentMagnitude": [0, 1, [["spell_elemental_ailment_magnitude_+%", 30, 40]], [[629, 0]]], "GenesisTreeBeltArchonDuration": [0, 1, [["archon_duration_+%", 40, 50]], [[541, 0]]], "GenesisTreeBeltArchonUndeathOnOfferingUse": [0, 1, [["chance_%_to_gain_archon_of_undeath_when_you_create_an_offering", 35, 50]], [[630, 0]]], "GenesisTreeBeltMinionDamagePerDifferentCommandSkillUsedLast15Seconds": [0, 1, [["minion_damage_+%_per_different_command_skills_used_in_last_15_seconds", 7, 12]], [[631, 0]]], "GenesisTreeBeltMinionsGiganticRevivedRecently": [0, 1, [["minions_are_gigantic_if_have_revived_recently", 1, 1]], [[632]]], "GenesisTreeBeltDamageRemovedFromSpectres": [0, 1, [["damage_removed_from_spectres_before_life_or_es_%", 5, 5]], [[633, 0]]], "GenesisTreeBeltMinionReservationEfficiency": [0, 1, [["reservation_efficiency_+%_of_minion_skills", 7, 10]], [[634, 0]]], "GenesisTreeBeltMinionMeleeSplash": [0, 1, [["minion_melee_splash", 1, 1]], [[635]]], "GenesisTreeBeltMinionDuration": [0, 1, [["base_minion_duration_+%", 35, 49]], [[636, 0]]], "GenesisTreeAmuletColdDamageAsPortionOfDamageCrafted": [0, 1, [["non_skill_base_physical_damage_%_to_gain_as_cold", 10, 20]], [[608, 0]]], "GenesisTreeAmuletAnaemiaOnHitCrafted": [0, 1, [["apply_anaemia_magnitude_on_hit", 2, 3]], [[609, 0]]], "GenesisTreeFireSpellBaseCriticalChanceCrafted": [0, 1, [["fire_spell_additional_critical_strike_chance_permyriad", 400, 500]], [[610]]], "GenesisTreeAdditionalMaximumSealsCrafted": [0, 1, [["base_maximum_seals_for_skill", 1, 1]], [[611, 0]]], "GenesisTreeBeltMinionAdditionalProjectileChanceCrafted": [0, 1, [["minion_chance_to_fire_1_additional_projectile_%_with_rollover", 50, 100]], [[612, 0]]], "GenesisTreeRingMaximumElementalInfusionCrafted": [0, 1, [["additional_maximum_infusion_stacks", 1, 1]], [[160, 0]]], "GenesisTreeBeltSealGainFrequencyCrafted": [0, 1, [["seal_gain_frequency_+%", 21, 35]], [[613, 0]]], "GenesisTreeRingOfferingEffectCrafted": [0, 1, [["offering_spells_effect_+%", 16, 23]], [[504, 0]]], "GenesisTreeRingTemporaryMinionLimitCrafted": [0, 1, [["temporary_minion_limit_+", 1, 1]], [[614, 0]]], "GenesisTreeRingMinionArmourBreakCrafted": [0, 1, [["minion_armour_break_physical_damage_%_dealt_as_armour_break", 2, 4]], [[615, 0]]], "GenesisTreeRingMinionAilmentMagnitudeCrafted": [0, 1, [["minion_base_damaging_ailment_effect_+%", 35, 45]], [[616, 0]]], "GenesisTreeRingCommandSkillSpeedCrafted": [0, 1, [["minion_command_skill_skill_speed_+%", 20, 30]], [[617, 0]]], "GenesisTreeRingMinionCooldownRecoveryCrafted": [0, 1, [["minion_cooldown_recovery_+%", 21, 29]], [[534, 0]]], "GenesisTreeRingMinionPuppetMasterCrafted": [0, 1, [["surpassing_chance_%_to_gain_1_puppeteer_stack_on_using_command_skill", 40, 50]], [[162, 0]]], "GenesisTreeRingSpellDamageAsExtraLightningCrafted": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_spells", 8, 12]], [[618, 0]]], "GenesisTreeRingSpellDamageAsExtraFireCrafted": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire_with_spells", 8, 12]], [[619, 0]]], "GenesisTreeRingSpellDamageAsExtraColdCrafted": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold_with_spells", 8, 12]], [[620, 0]]], "GenesisTreeRingSpellDamageAsExtraChaosCrafted": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos_with_spells", 8, 12]], [[621, 0]]], "GenesisTreeRingDamageTakenFromManaBeforeLifeCrafted": [0, 1, [["base_damage_removed_from_mana_before_life_%", 8, 12]], [[202, 0]]], "GenesisTreeRingExposureEffectCrafted": [0, 1, [["exposure_effect_+%", 25, 35]], [[159, 0]]], "GenesisTreeRingMaximumInvocationEnergyCrafted": [0, 1, [["invocation_skill_maximum_energy_+%", 25, 35]], [[622, 0]]], "GenesisTreeRingSpellImpaleEffectCrafted": [0, 1, [["spell_impale_magnitude_+%", 20, 30]], [[623, 0]]], "GenesisTreeBeltFireDamageIfFireInfusionCollectedLast8SecondsCrafted": [0, 1, [["fire_damage_+%_if_fire_infusion_collected_last_8_seconds", 41, 59]], [[624, 0]]], "GenesisTreeBeltLightningDamageIfLightningInfusionCollectedLast8SecondsCrafted": [0, 1, [["lightning_damage_+%_if_lightning_infusion_collected_last_8_seconds", 41, 59]], [[625, 0]]], "GenesisTreeBeltColdDamageIfColdInfusionCollectedLast8SecondsCrafted": [0, 1, [["cold_damage_+%_cold_infusion_collected_last_8_seconds", 41, 59]], [[626, 0]]], "GenesisTreeBeltArchonEffectCrafted": [0, 1, [["archon_effect_on_you_+%", 20, 39]], [[627, 0]]], "GenesisTreeBeltChanceToNotConsumeInfusionIfLostArchonPast6SecondsCrafted": [0, 1, [["chance_to_not_consume_infusion_%_if_lost_archon_in_past_6_seconds", 40, 50]], [[628, 0]]], "GenesisTreeBeltSpellElementalAilmentMagnitudeCrafted": [0, 1, [["spell_elemental_ailment_magnitude_+%", 30, 40]], [[629, 0]]], "GenesisTreeBeltArchonDurationCrafted": [0, 1, [["archon_duration_+%", 40, 50]], [[541, 0]]], "GenesisTreeBeltArchonUndeathOnOfferingUseCrafted": [0, 1, [["chance_%_to_gain_archon_of_undeath_when_you_create_an_offering", 35, 50]], [[630, 0]]], "GenesisTreeBeltMinionDamagePerDifferentCommandSkillUsedLast15SecondsCrafted": [0, 1, [["minion_damage_+%_per_different_command_skills_used_in_last_15_seconds", 7, 12]], [[631, 0]]], "GenesisTreeBeltMinionsGiganticRevivedRecentlyCrafted": [0, 1, [["minions_are_gigantic_if_have_revived_recently", 1, 1]], [[632]]], "GenesisTreeBeltDamageRemovedFromSpectresCrafted": [0, 1, [["damage_removed_from_spectres_before_life_or_es_%", 5, 5]], [[633, 0]]], "GenesisTreeBeltMinionReservationEfficiencyCrafted": [0, 1, [["reservation_efficiency_+%_of_minion_skills", 7, 10]], [[634, 0]]], "GenesisTreeBeltMinionMeleeSplashCrafted": [0, 1, [["minion_melee_splash", 1, 1]], [[635]]], "GenesisTreeBeltMinionDurationCrafted": [0, 1, [["base_minion_duration_+%", 35, 49]], [[636, 0]]], "AlloyMaximumRunicWard1": [0, 1, [["base_maximum_ward", 37, 49]], [[637, 0]]], "AlloyRunicWardRechargeRate1": [0, 1, [["ward_regeneration_rate_+%", 15, 20]], [[638, 0]]], "AlloyMaximumRunicWardPercent1": [0, 1, [["maximum_ward_+%", 6, 10]], [[639, 0]]], "AlloyRunicWardOnBlock1": [0, 1, [["recover_X_ward_on_block", 10, 15]], [[640, 0]]], "AlloyDamageAsExtraFireWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire_while_missing_ward", 21, 26]], [[641, 0]]], "AlloyDamageAsExtraFireTwoHandWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_fire_while_missing_ward", 42, 52]], [[641, 0]]], "AlloyPuppetMasterChance1": [0, 1, [["surpassing_chance_%_to_gain_1_puppeteer_stack_on_using_command_skill", 30, 50]], [[162, 0]]], "AlloyAttackSpeedIfMissingWardRecently1": [0, 1, [["attack_speed_+%_while_missing_ward", 10, 15]], [[642, 0]]], "AlloyRecoverRunicWardOnCharmUse1": [0, 1, [["recover_X_ward_on_charm_use", 32, 45]], [[643, 0]]], "AlloyLocalWardIncreasePercent1": [1, 2, [["local_ward_+%", 24, 30]], [[644, 0]]], "AlloyLocalWardIncreasePercent2": [0, 2, [["local_ward_+%", 31, 40]], [[644, 0]]], "AlloyMaximumRunicWardWeapon1": [0, 1, [["base_maximum_ward", 51, 74]], [[637, 0]]], "AlloyRemnantPickupRange1": [0, 1, [["remnant_pickup_range_+%", 35, 50]], [[520, 0]]], "AlloyPresenceAreaOfEffect1": [0, 1, [["presence_area_+%", 35, 50]], [[139, 0]]], "AlloyManaCostEfficiency1": [0, 1, [["base_mana_cost_efficiency_+%", 18, 29]], [[446, 0]]], "AlloyTemporaryMinionSkillLimit1": [0, 1, [["temporary_minion_limit_+", 1, 2]], [[614, 0]]], "AlloyCastSpeedGloves1": [0, 1, [["base_cast_speed_+%", 9, 12]], [[75, 0]]], "AlloyAttackSpeedRing1": [0, 1, [["attack_speed_+%", 7, 9]], [[73, 0]]], "AlloyFlaskChargesPerSecond1": [0, 1, [["generate_x_charges_for_any_flask_per_minute", 45, 60]], [[119]]], "AlloyTotemPlacementSpeed1": [0, 1, [["summon_totem_cast_speed_+%", 30, 49]], [[282, 0]]], "AlloyReducedSlowPotency1": [0, 1, [["base_slow_potency_+%", -30, -15]], [[267, 0]]], "AlloySkillEffectDuration1": [0, 1, [["skill_effect_duration_+%", 15, 19]], [[221, 0]]], "AlloyDamagingAilmentDuration1": [0, 1, [["damaging_ailment_duration_+%", 20, 25]], [[204, 0]]], "AlloyArchonDuration1": [0, 1, [["archon_duration_+%", 35, 42]], [[541, 0]]], "AlloyElementalPenetration1": [0, 1, [["reduce_enemy_elemental_resistance_%", 9, 15]], [[645, 0]]], "AlloyAilmentMagnitude1": [0, 1, [["ailment_effect_+%", 20, 30]], [[170, 0]]], "AlloyExposureEffect1": [0, 1, [["exposure_effect_+%", 40, 50]], [[159, 0]]], "AlloyMinionDamagingAilmentMagnitude1": [0, 1, [["minion_base_damaging_ailment_effect_+%", 40, 49]], [[616, 0]]], "AlloySpellAreaOfEffect1": [0, 1, [["spell_area_of_effect_+%", 10, 15]], [[507, 0]]], "AlloyAttackAreaOfEffect1": [0, 1, [["attack_area_of_effect_+%", 10, 15]], [[575, 0]]], "AlloySpiritOnBoots1": [0, 1, [["base_spirit_from_equipment", 10, 15]], [[91, 0]]], "AlloyChanceToChain1": [0, 1, [["local_additional_attack_chain_chance_%", 25, 35]], [[646, 0]]], "AlloyMaximumElementalInfusions1": [0, 1, [["additional_maximum_infusion_stacks", 1, 1]], [[160, 0]]], "AlloyEffectOfSocketedAugments1": [0, 1, [["local_socketed_items_effect_+%", 20, 30]], [[333, 0]]], "AlloyEffectOfResistanceMods1": [0, 1, [["heist_enchantment_resistance_mod_effect_+%", 20, 30]], [[647, 0]]], "AlloySpellLevelManaHybrid1": [0, 1, [["base_maximum_mana", 142, 188], ["spell_skill_gem_level_+", 1, 1]], [[12, 0], [52, 1]]], "AlloyAccuracyAttackSpeedHybrid1": [0, 1, [["accuracy_rating", 327, 427], ["local_attack_speed_+%", 5, 8]], [[42, 0], [73, 1]]], "AlloyAccuracyCritChanceHybrid1": [0, 1, [["accuracy_rating", 327, 427], ["local_critical_strike_chance_+%", 5, 8]], [[42, 0], [78, 1]]], "AlloyManaNearbyAllyAttackSpeedHybrid1": [0, 1, [["base_maximum_mana", 110, 114], ["allies_in_presence_attack_speed_+%", 4, 8]], [[12, 0], [74, 1]]], "AlloyCastSpeedDamageAsExtraColdHybrid1": [0, 1, [["base_cast_speed_+%", 39, 47], ["non_skill_base_elemental_damage_%_to_gain_as_cold", 11, 16]], [[75, 0], [648, 1]]], "AlloyCastSpeedDamageAsExtraColdHybridOneHand1": [0, 1, [["base_cast_speed_+%", 26, 31], ["non_skill_base_elemental_damage_%_to_gain_as_cold", 7, 11]], [[75, 0], [648, 1]]], "AlloyAttributeIncreasedLocalPhysicalDamageHybrid1": [0, 1, [["base_all_attributes", 7, 10], ["local_physical_damage_+%", 15, 20]], [[3, 0], [41, 1]]], "AlloySpiritPresenceAreaOfEffectHybrid1": [0, 1, [["local_spirit_+%", 8, 12], ["presence_area_+%", 50, 60]], [[92, 0], [139, 1]]], "AlloyNaturesArchon1": [0, 1, [["chance_%_to_gain_archon_of_nature_on_overgrowing_plant", 25, 50]], [[649, 0]]], "AlloyElementalSkillLimit1": [0, 1, [["elemental_skill_limit_+", 1, 1]], [[650, 0]]], "AlloyRetainGlory1": [0, 1, [["chance_to_retain_40%_of_glory_on_use_%", 60, 75]], [[527, 0]]], "AlloyBellLimit1": [0, 1, [["bell_hit_limit", 4, 5]], [[651, 0]]], "AlloyPuppeteerStacks1": [0, 1, [["max_puppet_master_stacks_+", 3, 4]], [[546, 0]]], "AlloyMeleeStrikeRange1": [0, 1, [["local_weapon_range_+", 8, 10]], [[370, 0]]], "AlloyBallistaLimit1": [0, 1, [["additional_ballista_totems_allowed", 2, 2]], [[566, 0]]], "AlloyLightningDamageIgnites1": [0, 1, [["lightning_damage_can_ignite", 1, 1]], [[652]]], "AlloyMarkEffect": [0, 1, [["mark_effect_+%", 40, 50]], [[238, 0]]], "HandWrapsStrength1": [7, 8, [["attack_area_of_effect_+%", 7, 8]], [[575, 0]]], "HandWrapsStrength2": [6, 8, [["attack_area_of_effect_+%", 9, 10]], [[575, 0]]], "HandWrapsStrength3": [5, 8, [["attack_area_of_effect_+%", 11, 12]], [[575, 0]]], "HandWrapsStrength4": [4, 8, [["attack_area_of_effect_+%", 13, 14]], [[575, 0]]], "HandWrapsStrength5": [3, 8, [["attack_area_of_effect_+%", 15, 16]], [[575, 0]]], "HandWrapsStrength6": [2, 8, [["attack_area_of_effect_+%", 17, 18]], [[575, 0]]], "HandWrapsStrength7": [1, 8, [["attack_area_of_effect_+%", 19, 20]], [[575, 0]]], "HandWrapsStrength8": [0, 8, [["attack_area_of_effect_+%", 21, 22]], [[575, 0]]], "HandWrapsDexterity1": [8, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 15, 18]], [[653, 0]]], "HandWrapsDexterity2": [7, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 19, 22]], [[653, 0]]], "HandWrapsDexterity3": [6, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 23, 26]], [[653, 0]]], "HandWrapsDexterity4": [5, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 27, 30]], [[653, 0]]], "HandWrapsDexterity5": [4, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 31, 35]], [[653, 0]]], "HandWrapsDexterity6": [3, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 36, 40]], [[653, 0]]], "HandWrapsDexterity7": [2, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 41, 45]], [[653, 0]]], "HandWrapsDexterity8": [1, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 46, 50]], [[653, 0]]], "HandWrapsDexterity9": [0, 9, [["chance_to_fire_1_additional_projectile_%_with_rollover", 51, 60]], [[653, 0]]], "HandWrapsIntelligence1": [7, 8, [["base_cooldown_speed_+%", 5, 8]], [[190, 0]]], "HandWrapsIntelligence2": [6, 8, [["base_cooldown_speed_+%", 9, 12]], [[190, 0]]], "HandWrapsIntelligence3": [5, 8, [["base_cooldown_speed_+%", 13, 16]], [[190, 0]]], "HandWrapsIntelligence4": [4, 8, [["base_cooldown_speed_+%", 17, 20]], [[190, 0]]], "HandWrapsIntelligence5": [3, 8, [["base_cooldown_speed_+%", 21, 24]], [[190, 0]]], "HandWrapsIntelligence6": [2, 8, [["base_cooldown_speed_+%", 25, 28]], [[190, 0]]], "HandWrapsIntelligence7": [1, 8, [["base_cooldown_speed_+%", 29, 32]], [[190, 0]]], "HandWrapsIntelligence8": [0, 8, [["base_cooldown_speed_+%", 33, 36]], [[190, 0]]], "HandWrapsFireResist1": [7, 8, [["base_fire_damage_resistance_%", 11, 15], ["base_maximum_fire_damage_resistance_%", 1, 1]], [[4, 0], [101, 1]]], "HandWrapsFireResist2": [6, 8, [["base_fire_damage_resistance_%", 16, 20], ["base_maximum_fire_damage_resistance_%", 1, 1]], [[4, 0], [101, 1]]], "HandWrapsFireResist3": [5, 8, [["base_fire_damage_resistance_%", 21, 25], ["base_maximum_fire_damage_resistance_%", 1, 1]], [[4, 0], [101, 1]]], "HandWrapsFireResist4": [4, 8, [["base_fire_damage_resistance_%", 21, 25], ["base_maximum_fire_damage_resistance_%", 2, 2]], [[4, 0], [101, 1]]], "HandWrapsFireResist5": [3, 8, [["base_fire_damage_resistance_%", 26, 30], ["base_maximum_fire_damage_resistance_%", 2, 2]], [[4, 0], [101, 1]]], "HandWrapsFireResist6": [2, 8, [["base_fire_damage_resistance_%", 31, 35], ["base_maximum_fire_damage_resistance_%", 2, 2]], [[4, 0], [101, 1]]], "HandWrapsFireResist7": [1, 8, [["base_fire_damage_resistance_%", 36, 40], ["base_maximum_fire_damage_resistance_%", 2, 2]], [[4, 0], [101, 1]]], "HandWrapsFireResist8": [0, 8, [["base_fire_damage_resistance_%", 36, 40], ["base_maximum_fire_damage_resistance_%", 3, 3]], [[4, 0], [101, 1]]], "HandWrapsColdResist1": [7, 8, [["base_cold_damage_resistance_%", 11, 15], ["base_maximum_cold_damage_resistance_%", 1, 1]], [[5, 0], [102, 1]]], "HandWrapsColdResist2": [6, 8, [["base_cold_damage_resistance_%", 16, 20], ["base_maximum_cold_damage_resistance_%", 1, 1]], [[5, 0], [102, 1]]], "HandWrapsColdResist3": [5, 8, [["base_cold_damage_resistance_%", 21, 25], ["base_maximum_cold_damage_resistance_%", 1, 1]], [[5, 0], [102, 1]]], "HandWrapsColdResist4": [4, 8, [["base_cold_damage_resistance_%", 21, 25], ["base_maximum_cold_damage_resistance_%", 2, 2]], [[5, 0], [102, 1]]], "HandWrapsColdResist5": [3, 8, [["base_cold_damage_resistance_%", 26, 30], ["base_maximum_cold_damage_resistance_%", 2, 2]], [[5, 0], [102, 1]]], "HandWrapsColdResist6": [2, 8, [["base_cold_damage_resistance_%", 31, 35], ["base_maximum_cold_damage_resistance_%", 2, 2]], [[5, 0], [102, 1]]], "HandWrapsColdResist7": [1, 8, [["base_cold_damage_resistance_%", 36, 40], ["base_maximum_cold_damage_resistance_%", 2, 2]], [[5, 0], [102, 1]]], "HandWrapsColdResist8": [0, 8, [["base_cold_damage_resistance_%", 36, 40], ["base_maximum_cold_damage_resistance_%", 3, 3]], [[5, 0], [102, 1]]], "HandWrapsLightningResist1": [7, 8, [["base_lightning_damage_resistance_%", 11, 15], ["base_maximum_lightning_damage_resistance_%", 1, 1]], [[6, 0], [103, 1]]], "HandWrapsLightningResist2": [6, 8, [["base_lightning_damage_resistance_%", 16, 20], ["base_maximum_lightning_damage_resistance_%", 1, 1]], [[6, 0], [103, 1]]], "HandWrapsLightningResist3": [5, 8, [["base_lightning_damage_resistance_%", 21, 25], ["base_maximum_lightning_damage_resistance_%", 1, 1]], [[6, 0], [103, 1]]], "HandWrapsLightningResist4": [4, 8, [["base_lightning_damage_resistance_%", 21, 25], ["base_maximum_lightning_damage_resistance_%", 2, 2]], [[6, 0], [103, 1]]], "HandWrapsLightningResist5": [3, 8, [["base_lightning_damage_resistance_%", 26, 30], ["base_maximum_lightning_damage_resistance_%", 2, 2]], [[6, 0], [103, 1]]], "HandWrapsLightningResist6": [2, 8, [["base_lightning_damage_resistance_%", 31, 35], ["base_maximum_lightning_damage_resistance_%", 2, 2]], [[6, 0], [103, 1]]], "HandWrapsLightningResist7": [1, 8, [["base_lightning_damage_resistance_%", 36, 40], ["base_maximum_lightning_damage_resistance_%", 2, 2]], [[6, 0], [103, 1]]], "HandWrapsLightningResist8": [0, 8, [["base_lightning_damage_resistance_%", 36, 40], ["base_maximum_lightning_damage_resistance_%", 3, 3]], [[6, 0], [103, 1]]], "HandWrapsChaosResist1": [5, 6, [["base_chaos_damage_resistance_%", 6, 9], ["base_maximum_chaos_damage_resistance_%", 1, 1]], [[9, 0], [104, 1]]], "HandWrapsChaosResist2": [4, 6, [["base_chaos_damage_resistance_%", 10, 13], ["base_maximum_chaos_damage_resistance_%", 1, 1]], [[9, 0], [104, 1]]], "HandWrapsChaosResist3": [3, 6, [["base_chaos_damage_resistance_%", 14, 17], ["base_maximum_chaos_damage_resistance_%", 1, 1]], [[9, 0], [104, 1]]], "HandWrapsChaosResist4": [2, 6, [["base_chaos_damage_resistance_%", 18, 21], ["base_maximum_chaos_damage_resistance_%", 1, 1]], [[9, 0], [104, 1]]], "HandWrapsChaosResist5": [1, 6, [["base_chaos_damage_resistance_%", 22, 25], ["base_maximum_chaos_damage_resistance_%", 1, 1]], [[9, 0], [104, 1]]], "HandWrapsChaosResist6": [0, 6, [["base_chaos_damage_resistance_%", 22, 25], ["base_maximum_chaos_damage_resistance_%", 2, 2]], [[9, 0], [104, 1]]], "HandWrapsIncreasedLife1": [12, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -5, -5]], [[654, 0]]], "HandWrapsIncreasedLife2": [11, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -6, -6]], [[654, 0]]], "HandWrapsIncreasedLife3": [10, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -7, -7]], [[654, 0]]], "HandWrapsIncreasedLife4": [9, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -8, -8]], [[654, 0]]], "HandWrapsIncreasedLife5": [8, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -9, -9]], [[654, 0]]], "HandWrapsIncreasedLife6": [7, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -10, -10]], [[654, 0]]], "HandWrapsIncreasedLife7": [6, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -11, -11]], [[654, 0]]], "HandWrapsIncreasedLife8": [5, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -12, -12]], [[654, 0]]], "HandWrapsIncreasedLife9": [4, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -13, -13]], [[654, 0]]], "HandWrapsIncreasedLife10": [3, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -14, -14]], [[654, 0]]], "HandWrapsIncreasedLife11": [2, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -15, -15]], [[654, 0]]], "HandWrapsIncreasedLife12": [1, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -16, -16]], [[654, 0]]], "HandWrapsIncreasedLife13": [0, 13, [["hand_wraps_damage_taken_+%_final_on_low_life", -17, -17]], [[654, 0]]], "HandWrapsIncreasedMana1": [8, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 10, 11]], [[655, 0]]], "HandWrapsIncreasedMana2": [7, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 12, 13]], [[655, 0]]], "HandWrapsIncreasedMana3": [6, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 14, 15]], [[655, 0]]], "HandWrapsIncreasedMana4": [5, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 16, 17]], [[655, 0]]], "HandWrapsIncreasedMana5": [4, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 18, 19]], [[655, 0]]], "HandWrapsIncreasedMana6": [3, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 20, 21]], [[655, 0]]], "HandWrapsIncreasedMana7": [2, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 22, 23]], [[655, 0]]], "HandWrapsIncreasedMana8": [1, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 24, 25]], [[655, 0]]], "HandWrapsIncreasedMana9": [0, 9, [["hand_wraps_attack_damage_+%_final_on_low_mana", 26, 27]], [[655, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating1": [6, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating2": [5, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating3": [4, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating4": [3, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating5": [2, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating6": [1, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRating7": [0, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating1": [6, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating2": [5, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating3": [4, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating4": [3, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating5": [2, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating6": [1, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEvasionRating7": [0, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield1": [6, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield2": [5, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield3": [4, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield4": [3, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield5": [2, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield6": [1, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedEnergyShield7": [0, 7, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEvasionRating1": [3, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEvasionRating2": [2, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEvasionRating3": [1, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEvasionRating4": [0, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEnergyShield1": [3, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEnergyShield2": [2, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEnergyShield3": [1, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseArmourAndEnergyShield4": [0, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseEvasionRatingAndEnergyShield1": [3, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 1, 1], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseEvasionRatingAndEnergyShield2": [2, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 2, 2], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseEvasionRatingAndEnergyShield3": [1, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 3, 3], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalBaseEvasionRatingAndEnergyShield4": [0, 4, [["local_hand_wraps_evasion_rating_per_2_levels", 4, 4], ["local_hand_wraps_energy_shield_per_2_levels", 1, 1]], [[656, 0], [657, 1]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedPhysicalDamageReductionRatingPercent7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionRatingPercent7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedEnergyShieldPercent7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasion7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShield7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield1": [6, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield2": [5, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield3": [4, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield4": [3, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield5": [2, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield6": [1, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShield7": [0, 7, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedEnergyShieldAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEnergyShieldAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife1": [5, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 3, 3]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife2": [4, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 4, 4]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife3": [3, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 5, 5]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife4": [2, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 6, 6]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife5": [1, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 7, 7]], [[659, 0]]], "HandWrapsLocalIncreasedEvasionAndEnergyShieldAndLife6": [0, 6, [["damage_taken_goes_to_life_mana_es_over_4_seconds_%", 8, 8]], [[659, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield1": [7, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 7, 8]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield2": [6, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 9, 10]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield3": [5, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 11, 12]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield4": [4, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 13, 14]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield5": [3, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 15, 16]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield6": [2, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 17, 18]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield7": [1, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 19, 20]], [[658, 0]]], "HandWrapsLocalIncreasedArmourAndEvasionAndEnergyShield8": [0, 8, [["hand_wraps_evasion_rating_and_energy_shield_+%_final", 21, 22]], [[658, 0]]], "HandWrapsReducedLocalAttributeRequirements1": [4, 5, [["additional_all_attributes", 5, 10]], [[3, 0]]], "HandWrapsReducedLocalAttributeRequirements2": [3, 5, [["additional_all_attributes", 11, 15]], [[3, 0]]], "HandWrapsReducedLocalAttributeRequirements3": [2, 5, [["additional_all_attributes", 16, 20]], [[3, 0]]], "HandWrapsReducedLocalAttributeRequirements4": [1, 5, [["additional_all_attributes", 21, 25]], [[3, 0]]], "HandWrapsReducedLocalAttributeRequirements5": [0, 5, [["additional_all_attributes", 26, 30]], [[3, 0]]], "HandWrapsAddedPhysicalDamage1": [8, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 10, 10]], [[660, 0]]], "HandWrapsAddedPhysicalDamage2": [7, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 11, 11]], [[660, 0]]], "HandWrapsAddedPhysicalDamage3": [6, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 12, 12]], [[660, 0]]], "HandWrapsAddedPhysicalDamage4": [5, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 13, 13]], [[660, 0]]], "HandWrapsAddedPhysicalDamage5": [4, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 14, 14]], [[660, 0]]], "HandWrapsAddedPhysicalDamage6": [3, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 15, 16]], [[660, 0]]], "HandWrapsAddedPhysicalDamage7": [2, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 17, 18]], [[660, 0]]], "HandWrapsAddedPhysicalDamage8": [1, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 19, 20]], [[660, 0]]], "HandWrapsAddedPhysicalDamage9": [0, 9, [["non_skill_base_all_damage_%_to_gain_as_physical_with_attacks", 21, 23]], [[660, 0]]], "HandWrapsAddedFireDamage1": [8, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 10, 10]], [[661, 0]]], "HandWrapsAddedFireDamage2": [7, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 11, 11]], [[661, 0]]], "HandWrapsAddedFireDamage3": [6, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 12, 12]], [[661, 0]]], "HandWrapsAddedFireDamage4": [5, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 13, 13]], [[661, 0]]], "HandWrapsAddedFireDamage5": [4, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 14, 14]], [[661, 0]]], "HandWrapsAddedFireDamage6": [3, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 15, 16]], [[661, 0]]], "HandWrapsAddedFireDamage7": [2, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 17, 18]], [[661, 0]]], "HandWrapsAddedFireDamage8": [1, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 19, 20]], [[661, 0]]], "HandWrapsAddedFireDamage9": [0, 9, [["non_skill_base_all_damage_%_to_gain_as_fire_with_attacks", 21, 23]], [[661, 0]]], "HandWrapsAddedColdDamage1": [8, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 10, 10]], [[662, 0]]], "HandWrapsAddedColdDamage2": [7, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 11, 11]], [[662, 0]]], "HandWrapsAddedColdDamage3": [6, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 12, 12]], [[662, 0]]], "HandWrapsAddedColdDamage4": [5, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 13, 13]], [[662, 0]]], "HandWrapsAddedColdDamage5": [4, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 14, 14]], [[662, 0]]], "HandWrapsAddedColdDamage6": [3, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 15, 16]], [[662, 0]]], "HandWrapsAddedColdDamage7": [2, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 17, 18]], [[662, 0]]], "HandWrapsAddedColdDamage8": [1, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 19, 20]], [[662, 0]]], "HandWrapsAddedColdDamage9": [0, 9, [["non_skill_base_all_damage_%_to_gain_as_cold_with_attacks", 21, 23]], [[662, 0]]], "HandWrapsAddedLightningDamage1": [8, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 10, 10]], [[663, 0]]], "HandWrapsAddedLightningDamage2": [7, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 11, 11]], [[663, 0]]], "HandWrapsAddedLightningDamage3": [6, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 12, 12]], [[663, 0]]], "HandWrapsAddedLightningDamage4": [5, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 13, 13]], [[663, 0]]], "HandWrapsAddedLightningDamage5": [4, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 14, 14]], [[663, 0]]], "HandWrapsAddedLightningDamage6": [3, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 15, 16]], [[663, 0]]], "HandWrapsAddedLightningDamage7": [2, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 17, 18]], [[663, 0]]], "HandWrapsAddedLightningDamage8": [1, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 19, 20]], [[663, 0]]], "HandWrapsAddedLightningDamage9": [0, 9, [["non_skill_base_all_damage_%_to_gain_as_lightning_with_attacks", 21, 23]], [[663, 0]]], "HandWrapsGlobalMeleeSkillGemLevel1": [1, 2, [["all_skill_gem_quality_+", 10, 12]], [[535, 0]]], "HandWrapsGlobalMeleeSkillGemLevel2": [0, 2, [["all_skill_gem_quality_+", 10, 12], ["melee_skill_gem_level_+", 1, 1]], [[535, 0], [60, 1]]], "HandWrapsLifeLeech1": [4, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 800, 890], ["base_life_leech_rate_+%", -25, -20]], [[65], [664, 1]]], "HandWrapsLifeLeech2": [3, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 900, 1090], ["base_life_leech_rate_+%", -25, -20]], [[65], [664, 1]]], "HandWrapsLifeLeech3": [2, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 1100, 1190], ["base_life_leech_rate_+%", -25, -20]], [[65], [664, 1]]], "HandWrapsLifeLeech4": [1, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 1200, 1390], ["base_life_leech_rate_+%", -25, -20]], [[65], [664, 1]]], "HandWrapsLifeLeech5": [0, 5, [["base_life_leech_from_physical_attack_damage_permyriad", 1400, 1500], ["base_life_leech_rate_+%", -25, -20]], [[65], [664, 1]]], "HandWrapsManaLeech1": [4, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 600, 790], ["base_mana_leech_rate_+%", -25, -20]], [[67], [665, 1]]], "HandWrapsManaLeech2": [3, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 800, 890], ["base_mana_leech_rate_+%", -25, -20]], [[67], [665, 1]]], "HandWrapsManaLeech3": [2, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 900, 1090], ["base_mana_leech_rate_+%", -25, -20]], [[67], [665, 1]]], "HandWrapsManaLeech4": [1, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 1100, 1190], ["base_mana_leech_rate_+%", -25, -20]], [[67], [665, 1]]], "HandWrapsManaLeech5": [0, 5, [["base_mana_leech_from_physical_attack_damage_permyriad", 1200, 1300], ["base_mana_leech_rate_+%", -25, -20]], [[67], [665, 1]]], "HandWrapsLifeGainedFromEnemyDeath1": [7, 8, [["recover_%_maximum_life_on_kill", 1, 1]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath2": [6, 8, [["recover_%_maximum_life_on_kill", 1, 1]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath3": [5, 8, [["recover_%_maximum_life_on_kill", 1, 1]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath4": [4, 8, [["recover_%_maximum_life_on_kill", 2, 2]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath5": [3, 8, [["recover_%_maximum_life_on_kill", 2, 2]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath6": [2, 8, [["recover_%_maximum_life_on_kill", 2, 2]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath7": [1, 8, [["recover_%_maximum_life_on_kill", 2, 2]], [[227, 0]]], "HandWrapsLifeGainedFromEnemyDeath8": [0, 8, [["recover_%_maximum_life_on_kill", 3, 3]], [[227, 0]]], "HandWrapsManaGainedFromEnemyDeath1": [7, 8, [["recover_%_maximum_mana_on_kill", 1, 1]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath2": [6, 8, [["recover_%_maximum_mana_on_kill", 1, 1]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath3": [5, 8, [["recover_%_maximum_mana_on_kill", 1, 1]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath4": [4, 8, [["recover_%_maximum_mana_on_kill", 2, 2]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath5": [3, 8, [["recover_%_maximum_mana_on_kill", 2, 2]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath6": [2, 8, [["recover_%_maximum_mana_on_kill", 2, 2]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath7": [1, 8, [["recover_%_maximum_mana_on_kill", 2, 2]], [[235, 0]]], "HandWrapsManaGainedFromEnemyDeath8": [0, 8, [["recover_%_maximum_mana_on_kill", 3, 3]], [[235, 0]]], "HandWrapsLifeGainPerTarget1": [3, 4, [["life_gained_on_attack_hit_if_crit_recently", 4, 6]], [[666, 0]]], "HandWrapsLifeGainPerTarget2": [2, 4, [["life_gained_on_attack_hit_if_crit_recently", 7, 9]], [[666, 0]]], "HandWrapsLifeGainPerTarget3": [1, 4, [["life_gained_on_attack_hit_if_crit_recently", 10, 12]], [[666, 0]]], "HandWrapsLifeGainPerTarget4": [0, 4, [["life_gained_on_attack_hit_if_crit_recently", 13, 15]], [[666, 0]]], "HandWrapsIncreasedAttackSpeed1": [3, 4, [["base_onlsaught_on_hit_%_chance", 8, 12]], [[667, 0]]], "HandWrapsIncreasedAttackSpeed2": [2, 4, [["base_onlsaught_on_hit_%_chance", 14, 18]], [[667, 0]]], "HandWrapsIncreasedAttackSpeed3": [1, 4, [["base_onlsaught_on_hit_%_chance", 20, 24]], [[667, 0]]], "HandWrapsIncreasedAttackSpeed4": [0, 4, [["base_onlsaught_on_hit_%_chance", 26, 30]], [[667, 0]]], "HandWrapsIncreasedAccuracy1": [8, 9, [["attacks_chance_to_blind_on_hit_%", 12, 14]], [[181, 0]]], "HandWrapsIncreasedAccuracy2": [7, 9, [["attacks_chance_to_blind_on_hit_%", 15, 17]], [[181, 0]]], "HandWrapsIncreasedAccuracy3": [6, 9, [["attacks_chance_to_blind_on_hit_%", 18, 20]], [[181, 0]]], "HandWrapsIncreasedAccuracy4": [5, 9, [["attacks_chance_to_blind_on_hit_%", 21, 23]], [[181, 0]]], "HandWrapsIncreasedAccuracy5": [4, 9, [["attacks_chance_to_blind_on_hit_%", 24, 26]], [[181, 0]]], "HandWrapsIncreasedAccuracy6": [3, 9, [["attacks_chance_to_blind_on_hit_%", 27, 29]], [[181, 0]]], "HandWrapsIncreasedAccuracy7": [2, 9, [["attacks_chance_to_blind_on_hit_%", 30, 32]], [[181, 0]]], "HandWrapsIncreasedAccuracy8": [1, 9, [["attacks_chance_to_blind_on_hit_%", 33, 35]], [[181, 0]]], "HandWrapsIncreasedAccuracy9": [0, 9, [["attacks_chance_to_blind_on_hit_%", 36, 38]], [[181, 0]]], "HandWrapsCriticalMultiplier1": [4, 5, [["additional_base_critical_strike_chance", 50, 80]], [[79]]], "HandWrapsCriticalMultiplier2": [3, 5, [["additional_base_critical_strike_chance", 80, 110]], [[79]]], "HandWrapsCriticalMultiplier3": [2, 5, [["additional_base_critical_strike_chance", 110, 140]], [[79]]], "HandWrapsCriticalMultiplier4": [1, 5, [["additional_base_critical_strike_chance", 140, 170]], [[79]]], "HandWrapsCriticalMultiplier5": [0, 5, [["additional_base_critical_strike_chance", 170, 200]], [[79]]], "HandWrapsItemFoundRarityIncrease1": [2, 3, [["gold_+%_from_enemies", 15, 20]], [[450, 0]]], "HandWrapsItemFoundRarityIncrease2": [1, 3, [["gold_+%_from_enemies", 21, 25]], [[450, 0]]], "HandWrapsItemFoundRarityIncrease3": [0, 3, [["gold_+%_from_enemies", 26, 30]], [[450, 0]]], "HandWrapsEnergyShieldRechargeRate1": [5, 6, [["energy_shield_delay_-%", 10, 14]], [[107, 0]]], "HandWrapsEnergyShieldRechargeRate2": [4, 6, [["energy_shield_delay_-%", 15, 18]], [[107, 0]]], "HandWrapsEnergyShieldRechargeRate3": [3, 6, [["energy_shield_delay_-%", 19, 22]], [[107, 0]]], "HandWrapsEnergyShieldRechargeRate4": [2, 6, [["energy_shield_delay_-%", 23, 26]], [[107, 0]]], "HandWrapsEnergyShieldRechargeRate5": [1, 6, [["energy_shield_delay_-%", 27, 30]], [[107, 0]]], "HandWrapsEnergyShieldRechargeRate6": [0, 6, [["energy_shield_delay_-%", 31, 33]], [[107, 0]]], "HandWrapsArmourAppliesToElementalDamage1": [4, 5, [["base_resist_all_elements_%", 10, 12]], [[7, 0]]], "HandWrapsArmourAppliesToElementalDamage2": [3, 5, [["base_resist_all_elements_%", 13, 15]], [[7, 0]]], "HandWrapsArmourAppliesToElementalDamage3": [2, 5, [["base_resist_all_elements_%", 16, 18]], [[7, 0]]], "HandWrapsArmourAppliesToElementalDamage4": [1, 5, [["base_resist_all_elements_%", 19, 21]], [[7, 0]]], "HandWrapsArmourAppliesToElementalDamage5": [0, 5, [["base_resist_all_elements_%", 22, 24]], [[7, 0]]], "HandWrapsEvasionGrantsDeflection1": [4, 5, [["base_damage_%_deflected", 3, 3]], [[490, 0]]], "HandWrapsEvasionGrantsDeflection2": [3, 5, [["base_damage_%_deflected", 4, 4]], [[490, 0]]], "HandWrapsEvasionGrantsDeflection3": [2, 5, [["base_damage_%_deflected", 5, 5]], [[490, 0]]], "HandWrapsEvasionGrantsDeflection4": [1, 5, [["base_damage_%_deflected", 6, 6]], [[490, 0]]], "HandWrapsEvasionGrantsDeflection5": [0, 5, [["base_damage_%_deflected", 7, 7]], [[490, 0]]], "HandWrapsAbyssModArmourJewelleryUlamanSuffixLightningChaosResistance": [0, 1, [["base_chaos_damage_resistance_%", 13, 17], ["base_maximum_lightning_damage_resistance_%", 2, 3]], [[9, 0], [103, 1]]], "HandWrapsAbyssModArmourJewelleryUlamanSuffixStrengthAndDexterity": [0, 1, [["strength_and_dexterity_+%", 7, 9]], [[668, 0]]], "HandWrapsAbyssModArmourJewelleryAmanamuSuffixFireChaosResistance": [0, 1, [["base_chaos_damage_resistance_%", 13, 17], ["base_maximum_fire_damage_resistance_%", 2, 3]], [[9, 0], [101, 1]]], "HandWrapsAbyssModArmourJewelleryAmanamuSuffixStrengthAndIntelligence": [0, 1, [["strength_and_intelligence_+%", 7, 9]], [[669, 0]]], "HandWrapsAbyssModArmourJewelleryKurgalSuffixColdChaosResistance": [0, 1, [["base_chaos_damage_resistance_%", 13, 17], ["base_maximum_cold_damage_resistance_%", 2, 3]], [[9, 0], [102, 1]]], "HandWrapsAbyssModArmourJewelleryKurgalSuffixDexterityAndIntelligence": [0, 1, [["dexterity_and_intelligence_+%", 7, 9]], [[670, 0]]], "HandWrapsAbyssModFourCatKurgalSuffixManaCostEfficiency": [0, 1, [["base_reservation_efficiency_+%", 6, 10]], [[671, 0]]], "HandWrapsAbyssModGlovesUlamanSuffixAilmentMagnitude": [0, 1, [["critical_hit_damaging_ailment_effect_+%", 20, 35]], [[192, 0]]], "HandWrapsAbyssModGlovesUlamanSuffixPoisonChance": [0, 1, [["base_poison_chance_is_bleed_chance_instead", 1, 1]], [[672]]], "HandWrapsAbyssModGlovesUlamanSuffixBleedChance": [0, 1, [["base_bleed_chance_is_poison_chance_instead", 1, 1]], [[673]]], "HandWrapsAbyssModGlovesUlamanSuffixIncisionChance": [0, 1, [["aggravate_bleeding_older_than_ms_on_hit", 3e3, 4e3]], [[674]]], "HandWrapsAbyssModGlovesUlamanSuffixFrenzyChargeConsumedSkillSpeed": [0, 1, [["attack_speed_+%_if_not_been_hit_recently", 13, 17]], [[675, 0]]], "HandWrapsAbyssModGlovesAmanamuSuffixCurseAreaOfEffect": [0, 1, [["mark_use_speed_+%", 15, 25]], [[236, 0]]], "HandWrapsAbyssModGlovesAmanamuSuffixDazeChance": [0, 1, [["non_skill_base_physical_damage_%_to_gain_as_cold_vs_dazed_enemies", 11, 15]], [[676, 0]]], "HandWrapsAbyssModGlovesAmanamuSuffixPercentOfLifeLeechInstant": [0, 1, [["life_leech_can_overcap_life", 1, 1]], [[677]]], "HandWrapsAbyssModGlovesAmanamuSuffixImmobilisationBuildUp": [0, 1, [["damage_+%_vs_immobilised_enemies", 26, 35]], [[678, 0]]], "HandWrapsAbyssModGlovesKurgalSuffixArcaneSurgeOnCriticalHit": [0, 1, [["add_power_charge_on_critical_strike_%", 5, 10]], [[679, 0]]], "HandWrapsAbyssModGlovesKurgalSuffixCastSpeedWhileOnFullMana": [0, 1, [["attack_speed_+%_when_on_full_life", 17, 23]], [[680, 0]]], "HandWrapsDecayInfluenceIgniteMagnitude1": [1, 2, [["enemies_explode_on_kill", 1, 1], ["explode_burning_enemies_for_10%_life_as_fire_on_kill_chance_%", 10, 15]], [[681], [682, 1], [683]]], "HandWrapsDecayInfluenceIgniteMagnitude2": [0, 2, [["enemies_explode_on_kill", 1, 1], ["explode_burning_enemies_for_10%_life_as_fire_on_kill_chance_%", 16, 20]], [[681], [682, 1], [683]]], "HandWrapsDecayInfluenceBleedMagnitude1": [1, 2, [["explode_enemies_for_10%_life_as_physical_on_kill_chance_%", 10, 15]], [[684, 0]]], "HandWrapsDecayInfluenceBleedMagnitude2": [0, 2, [["explode_enemies_for_10%_life_as_physical_on_kill_chance_%", 16, 20]], [[684, 0]]], "HandWrapsDecayInfluencePoisonMagnitude1": [1, 2, [["explode_enemies_for_25%_life_as_chaos_on_kill_chance_%", 5, 8]], [[601, 0]]], "HandWrapsDecayInfluencePoisonMagnitude2": [0, 2, [["explode_enemies_for_25%_life_as_chaos_on_kill_chance_%", 9, 12]], [[601, 0]]], "HandWrapsDecayInfluenceAilmentMagnitude1": [1, 2, [["ailment_threshold_+", 160, 250], ["ailment_threshold_+%", 16, 25]], [[685, 0], [171, 1]]], "HandWrapsDecayInfluenceAilmentMagnitude2": [0, 2, [["ailment_threshold_+", 260, 350], ["ailment_threshold_+%", 26, 35]], [[685, 0], [171, 1]]], "HandWrapsDecayInfluenceFasterDamagingAilments1": [1, 2, [["elemental_ailment_types_apply_damage_taken_+%", 5, 10]], [[686, 0], [687]]], "HandWrapsDecayInfluenceFasterDamagingAilments2": [0, 2, [["elemental_ailment_types_apply_damage_taken_+%", 11, 15]], [[686, 0], [687]]], "HandWrapsDecayInfluenceAilmentDuration1": [1, 2, [["base_all_ailment_duration_+%", 10, 22]], [[688, 0]]], "HandWrapsDecayInfluenceAilmentDuration2": [0, 2, [["base_all_ailment_duration_+%", 23, 37]], [[688, 0]]], "HandWrapsDecayInfluenceFasterLeech1": [0, 1, [["damage_+%_while_leeching", 30, 50]], [[689, 0]]], "HandWrapsDecayInfluenceSlowerLeech1": [0, 1, [["evasion_rating_+%_while_leeching", 40, 60]], [[690, 0]]], "HandWrapsDecayInfluenceLeechAmount1": [0, 1, [["base_life_leech_from_physical_attack_damage_permyriad", 1200, 1600]], [[65]]], "HandWrapsDecayInfluenceWitherMagnitude1": [1, 2, [["reduce_enemy_chaos_resistance_with_weapons_%", 9, 13]], [[691, 0]]], "HandWrapsDecayInfluenceWitherMagnitude2": [0, 2, [["reduce_enemy_chaos_resistance_with_weapons_%", 14, 19]], [[691, 0]]], "HandWrapsDecayInfluenceCurseMagnitude1": [1, 2, [["number_of_additional_curses_allowed", 1, 1]], [[692]]], "HandWrapsDecayInfluenceCurseMagnitude2": [0, 2, [["number_of_additional_curses_allowed", 1, 1], ["curse_effect_+%", 5, 15]], [[692], [156, 1]]], "HandWrapsDecayInfluenceExposureEffect1": [1, 2, [["reduce_enemy_elemental_resistance_%", 10, 13]], [[645, 0]]], "HandWrapsDecayInfluenceExposureEffect2": [0, 2, [["reduce_enemy_elemental_resistance_%", 14, 17]], [[645, 0]]], "HandWrapsDecayInfluenceIncreasedCurseDuration1": [0, 1, [["life_gained_on_attack_hit_vs_cursed_enemies", 1, 10]], [[693, 0]]], "HandWrapsDecayInfluenceFasterCurseActivation1": [0, 1, [["mana_gained_on_attack_hit_vs_cursed_enemies", 1, 10]], [[694, 0]]], "HandWrapsMarksmanInfluenceProjectileDamage1": [2, 3, [["melee_attacks_number_of_additional_projectiles", 1, 1]], [[695]]], "HandWrapsMarksmanInfluenceProjectileDamage2": [1, 3, [["melee_attacks_number_of_additional_projectiles", 2, 2]], [[696, 0]]], "HandWrapsMarksmanInfluenceProjectileDamage3": [0, 3, [["melee_attacks_number_of_additional_projectiles", 3, 3]], [[696, 0]]], "HandWrapsMarksmanInfluenceMarkEffect1": [1, 2, [["critical_strike_chance_+%_vs_marked_enemies", 30, 40]], [[578, 0]]], "HandWrapsMarksmanInfluenceMarkEffect2": [0, 2, [["critical_strike_chance_+%_vs_marked_enemies", 45, 55]], [[578, 0]]], "HandWrapsMarksmanInfluenceProjectileSpeed1": [2, 3, [["projectile_damage_+%_per_power_charge", 1, 2]], [[697, 0]]], "HandWrapsMarksmanInfluenceProjectileSpeed2": [1, 3, [["projectile_damage_+%_per_power_charge", 3, 4]], [[697, 0]]], "HandWrapsMarksmanInfluenceProjectileSpeed3": [0, 3, [["projectile_damage_+%_per_power_charge", 5, 6]], [[697, 0]]], "HandWrapsMarksmanInfluenceCriticalHitChance1": [2, 3, [["base_self_critical_strike_multiplier_-%", 30, 39]], [[99, 0]]], "HandWrapsMarksmanInfluenceCriticalHitChance2": [1, 3, [["base_self_critical_strike_multiplier_-%", 40, 49]], [[99, 0]]], "HandWrapsMarksmanInfluenceCriticalHitChance3": [0, 3, [["base_self_critical_strike_multiplier_-%", 50, 60]], [[99, 0]]], "HandWrapsMarksmanInfluenceChanceToPierce1": [0, 1, [["projectile_base_number_of_targets_to_pierce", 1, 1]], [[698]]], "HandWrapsMarksmanInfluenceChanceToPierce2": [0, 1, [["projectile_base_number_of_targets_to_pierce", 2, 2]], [[699, 0]]], "HandWrapsMarksmanInfluenceSurpassingChanceAdditionalProjectiles1": [2, 3, [["projectile_speed_additive_modifiers_also_apply_to_projectile_damage", 1, 1], ["base_projectile_speed_+%", 0, 0]], [[700]]], "HandWrapsMarksmanInfluenceSurpassingChanceAdditionalProjectiles2": [1, 3, [["projectile_speed_additive_modifiers_also_apply_to_projectile_damage", 1, 1], ["base_projectile_speed_+%", 10, 16]], [[700], [129, 1]]], "HandWrapsMarksmanInfluenceSurpassingChanceAdditionalProjectiles3": [0, 3, [["projectile_speed_additive_modifiers_also_apply_to_projectile_damage", 1, 1], ["base_projectile_speed_+%", 17, 23]], [[700], [129, 1]]], "HandWrapsMarksmanInfluenceChainToChainOffTerrain1": [1, 2, [["base_additional_chain_chance_%", 25, 45]], [[701, 0]]], "HandWrapsMarksmanInfluenceChainToChainOffTerrain2": [0, 2, [["base_additional_chain_chance_%", 46, 65]], [[701, 0]]], "HandWrapsMarksmanInfluenceChanceForAdditionalProjectileWhenForking1": [1, 2, [["projectiles_fork_chance_%_if_youve_dealt_melee_hit_recently", 30, 40]], [[702, 0]]], "HandWrapsMarksmanInfluenceChanceForAdditionalProjectileWhenForking2": [0, 2, [["projectiles_fork_chance_%_if_youve_dealt_melee_hit_recently", 45, 55]], [[702, 0]]], "HandWrapsMarksmanInfluenceIncreasedMarkDuration1": [1, 2, [["your_marks_spread_to_a_nearby_enemies_on_consume_%_chance", 10, 19]], [[703, 0]]], "HandWrapsMarksmanInfluenceIncreasedMarkDuration2": [0, 2, [["your_marks_spread_to_a_nearby_enemies_on_consume_%_chance", 20, 29]], [[703, 0]]], "HandWrapsMarksmanInfluenceMarkSkillUseSpeed1": [1, 2, [["damage_+%_against_enemies_marked_by_you", 10, 19]], [[704, 0]]], "HandWrapsMarksmanInfluenceMarkSkillUseSpeed2": [0, 2, [["damage_+%_against_enemies_marked_by_you", 20, 29]], [[704, 0]]], "HandWrapsMarksmanInfluenceMarkSkillLevels1": [1, 2, [["marked_enemy_damage_taken_+%", 1, 5]], [[465, 0]]], "HandWrapsMarksmanInfluenceMarkSkillLevels2": [0, 2, [["marked_enemy_damage_taken_+%", 6, 10]], [[465, 0]]], "HandWrapsMarksmanInfluenceProjectileSkills1": [1, 2, [["projectile_chance_to_fork_%", 21, 30]], [[705, 0]]], "HandWrapsMarksmanInfluenceProjectileSkills2": [0, 2, [["projectile_chance_to_fork_%", 31, 40]], [[705, 0]]], "HandWrapsAlloyRemnantPickupRange1": [0, 1, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 17, 23]], [[706, 0]]], "HandWrapsAlloyCastSpeedGloves1": [0, 1, [["chance_to_gain_power_charge_on_stun_%", 10, 30]], [[707, 0]]], "HandWrapsAlloyDamagingAilmentDuration1": [0, 1, [["critical_hit_damaging_ailment_effect_+%", 15, 25]], [[192, 0]]], "HandWrapsAlloyElementalPenetration1": [0, 1, [["base_resist_all_elements_%", 20, 30]], [[7, 0]]], "HandWrapsAlloyAttackAreaOfEffect1": [0, 1, [["attack_area_of_effect_+%_per_10_int", 1, 1]], [[708, 0]]], "HandWrapsEssenceLightningRecoupLife1": [0, 1, [["deflected_hit_damage_taken_%_recouped_as_life", 12, 23]], [[709, 0]]], "HandWrapsEssenceGoldDropped1": [0, 1, [["generate_x_charges_for_charms_per_minute", 8, 16]], [[455]]], "HandWrapsEssenceLocalRuneAndSoulCoreEffect1": [0, 1, [["generate_x_charges_for_life_flasks_per_minute", 8, 16], ["generate_x_charges_for_mana_flasks_per_minute", 8, 16]], [[454], [453]]], "HandWrapsUniqueMutatedVaalMaximumManaIncreasePercent": [0, 1, [["attack_damage_+%", 15, 35], ["base_maximum_mana", 36, 42]], [[174, 0], [12, 1]]], "HandWrapsUniqueMutatedVaalManaLeechPermyriad": [0, 1, [["recover_mana_%_on_enemy_death_in_presence", 2, 6]], [[710, 0]]], "HandWrapsUniqueMutatedVaalEnergyOnFullMana": [0, 1, [["damage_taken_goes_to_mana_%", 25, 45]], [[131, 0]]], "HandWrapsUniqueMutatedVaalManaCostEfficiency": [0, 1, [["attack_mana_cost_+%", -40, -15]], [[711, 0]]], "HandWrapsUniqueMutatedVaalSkillCostEfficiency": [0, 1, [["base_mana_cost_+_with_non_channelling_skills", -8, -3]], [[712, 0]]], "HandWrapsUniqueMutatedVaalSpellLifeCostPercent": [0, 1, [["attack_added_physical_damage_%_of_maximum_life", 1, 3]], [[713, 0]]], "HandWrapsUniqueMutatedVaalArcaneSurgeEffect": [0, 1, [["life_gained_on_attack_hit_if_crit_recently", 16, 24]], [[666, 0]]], "HandWrapsUniqueMutatedVaalMaximumLifeConvertedToEnergyShield": [0, 1, [["attack_damage_+%_when_on_low_life", 20, 30]], [[516, 0]]], "HandWrapsUniqueMutatedVaalGlobalChanceToBlindOnHit": [0, 1, [["base_chance_to_daze_%", 100, 100]], [[714]]], "HandWrapsUniqueMutatedVaalPoisonEffectOnNonPoisoned": [0, 1, [["self_poison_duration_+%", -60, -10]], [[94, 0]]], "HandWrapsUniqueMutatedVaalGlobalChaosGemLevel": [0, 1, [["attack_added_chaos_damage_%_of_maximum_life", 1, 3]], [[715, 0]]], "HandWrapsUniqueMutatedVaalPoisonEffect": [0, 1, [["poison_on_critical_strike", 1, 1]], [[716]]], "HandWrapsUniqueMutatedVaalIncreasedLifePercent": [0, 1, [["base_maximum_life", 205, 221]], [[10, 0]]], "HandWrapsUniqueMutatedVaalAddedMaximumEnergyShield": [0, 1, [["maximum_energy_shield_+%", 7, 16]], [[19, 0]]], "HandWrapsUniqueMutatedVaalLifeLeechAmount": [0, 1, [["base_life_leech_does_not_stop_at_full_life", 1, 1]], [[717]]], "HandWrapsUniqueMutatedVaalChanceToBleed": [0, 1, [["bleed_on_hit_with_attacks_%", 35, 80]], [[718, 0]]], "HandWrapsUniqueMutatedVaalBleedMagnitude": [0, 1, [["base_aggravate_bleeding_on_attack_hit_chance_%", 10, 20]], [[470, 0]]], "HandWrapsUniqueMutatedVaalRecoverLifeOnKillingPoisonedEnemyPerPoison": [0, 1, [["chaos_damage_resistance_%_per_poison_stack", 12, 23], ["poison_reflected_to_self", 1, 1]], [[719, 0], [720]]], "HandWrapsUniqueMutatedVaalPoisonDurationIfConsumedFrenzyChargeRecently": [0, 1, [["damage_+%_per_poison_up_to_75%", 20, 35], ["poison_reflected_to_self", 1, 1]], [[721, 0], [720]]], "HandWrapsUniqueMutatedVaalReducedPoisonDuration": [0, 1, [["movement_speed_+%_per_poison_up_to_50%", 8, 10], ["poison_reflected_to_self", 1, 1]], [[722, 0], [720]]], "HandWrapsUniqueMutatedVaalIgniteEffect1": [0, 1, [["base_avoid_ignite_%", 20, 50]], [[366, 0]]], "HandWrapsUniqueMutatedVaalChillEffect": [0, 1, [["base_avoid_chill_%", 20, 50]], [[723, 0]]], "HandWrapsUniqueMutatedVaalFreezeDuration": [0, 1, [["life_regeneration_per_minute_%_while_frozen", 300, 900]], [[724]]], "HandWrapsUniqueMutatedVaalShockEffect": [0, 1, [["base_avoid_shock_%", 20, 50]], [[361, 0]]], "HandWrapsUniqueMutatedVaalCurseEffectiveness": [0, 1, [["curse_effect_on_self_+%", -30, -20]], [[487, 0]]], "HandWrapsUniqueMutatedVaalDamagePerCurse": [0, 1, [["damage_vs_cursed_enemies_per_enemy_curse_+%", 10, 20]], [[725, 0]]], "HandWrapsUniqueMutatedVaalMaximumRagePerGlorySkillUsed": [0, 1, [["gain_x_rage_on_melee_hit", 1, 3]], [[262, 0]]], "HandWrapsUniqueMutatedVaalMaxRageFromRageOnHitChance": [0, 1, [["non_skill_physical_damage_%_to_gain_as_fire_per_rage", 1, 1]], [[726, 0]]], "HandWrapsUniqueMutatedVaalIncreasedAttackSpeed": [0, 1, [["attack_skills_have_added_lightning_damage_equal_to_%_of_maximum_mana", 1, 5]], [[727, 0]]], "HandWrapsUniqueBlockChanceIncrease2": [0, 1, [["additional_block_%", 10, 20]], [[542, 0]]], "MinionDamage1": [7, 8, [["minion_damage_+%", 7, 9]], [[246, 0]]], "MinionDamage2": [6, 8, [["minion_damage_+%", 10, 12]], [[246, 0]]], "MinionDamage3": [5, 8, [["minion_damage_+%", 13, 15]], [[246, 0]]], "MinionDamage4": [4, 8, [["minion_damage_+%", 16, 18]], [[246, 0]]], "MinionDamage5": [3, 8, [["minion_damage_+%", 19, 21]], [[246, 0]]], "MinionDamage6": [2, 8, [["minion_damage_+%", 22, 24]], [[246, 0]]], "MinionDamage7": [1, 8, [["minion_damage_+%", 25, 27]], [[246, 0]]], "MinionDamage8": [0, 8, [["minion_damage_+%", 28, 31]], [[246, 0]]], "MinionMovementSpeed1": [3, 4, [["minion_movement_speed_+%", 5, 7]], [[728, 0]]], "MinionMovementSpeed2": [2, 4, [["minion_movement_speed_+%", 8, 10]], [[728, 0]]], "MinionMovementSpeed3": [1, 4, [["minion_movement_speed_+%", 11, 13]], [[728, 0]]], "MinionMovementSpeed4": [0, 4, [["minion_movement_speed_+%", 14, 16]], [[728, 0]]], "MinionElementalResistance1": [5, 6, [["minion_elemental_resistance_%", 7, 9]], [[248, 0]]], "MinionElementalResistance2": [4, 6, [["minion_elemental_resistance_%", 10, 12]], [[248, 0]]], "MinionElementalResistance3": [3, 6, [["minion_elemental_resistance_%", 14, 16]], [[248, 0]]], "MinionElementalResistance4": [2, 6, [["minion_elemental_resistance_%", 17, 19]], [[248, 0]]], "MinionElementalResistance5": [1, 6, [["minion_elemental_resistance_%", 20, 22]], [[248, 0]]], "MinionElementalResistance6": [0, 6, [["minion_elemental_resistance_%", 23, 25]], [[248, 0]]], "MinionAttackSpeedAndCastSpeed1": [3, 4, [["minion_attack_and_cast_speed_+%", 3, 4]], [[242, 0]]], "MinionAttackSpeedAndCastSpeed2": [2, 4, [["minion_attack_and_cast_speed_+%", 5, 6]], [[242, 0]]], "MinionAttackSpeedAndCastSpeed3": [1, 4, [["minion_attack_and_cast_speed_+%", 7, 8]], [[242, 0]]], "MinionAttackSpeedAndCastSpeed4": [0, 4, [["minion_attack_and_cast_speed_+%", 9, 10]], [[242, 0]]], "MinionCriticalStrikeChanceRing1": [5, 6, [["minion_critical_strike_chance_+%", 5, 12]], [[244, 0]]], "MinionCriticalStrikeChanceRing2": [4, 6, [["minion_critical_strike_chance_+%", 13, 20]], [[244, 0]]], "MinionCriticalStrikeChanceRing3": [3, 6, [["minion_critical_strike_chance_+%", 21, 28]], [[244, 0]]], "MinionCriticalStrikeChanceRing4": [2, 6, [["minion_critical_strike_chance_+%", 29, 36]], [[244, 0]]], "MinionCriticalStrikeChanceRing5": [1, 6, [["minion_critical_strike_chance_+%", 37, 44]], [[244, 0]]], "MinionCriticalStrikeChanceRing6": [0, 6, [["minion_critical_strike_chance_+%", 45, 52]], [[244, 0]]], "MinionCriticalStrikeMultiplierRing1": [5, 6, [["minion_critical_strike_multiplier_+", 6, 10]], [[245, 0]]], "MinionCriticalStrikeMultiplierRing2": [4, 6, [["minion_critical_strike_multiplier_+", 11, 15]], [[245, 0]]], "MinionCriticalStrikeMultiplierRing3": [3, 6, [["minion_critical_strike_multiplier_+", 16, 20]], [[245, 0]]], "MinionCriticalStrikeMultiplierRing4": [2, 6, [["minion_critical_strike_multiplier_+", 21, 25]], [[245, 0]]], "MinionCriticalStrikeMultiplierRing5": [1, 6, [["minion_critical_strike_multiplier_+", 26, 30]], [[245, 0]]], "MinionCriticalStrikeMultiplierRing6": [0, 6, [["minion_critical_strike_multiplier_+", 31, 35]], [[245, 0]]], "MinionLifeRing1": [5, 6, [["minion_maximum_life_+%", 7, 10]], [[140, 0]]], "MinionLifeRing2": [4, 6, [["minion_maximum_life_+%", 11, 14]], [[140, 0]]], "MinionLifeRing3": [3, 6, [["minion_maximum_life_+%", 15, 18]], [[140, 0]]], "MinionLifeRing4": [2, 6, [["minion_maximum_life_+%", 19, 22]], [[140, 0]]], "MinionLifeRing5": [1, 6, [["minion_maximum_life_+%", 23, 26]], [[140, 0]]], "MinionLifeRing6": [0, 6, [["minion_maximum_life_+%", 27, 30]], [[140, 0]]], "MinionReviveSpeed1": [3, 4, [["minion_resummon_speed_+%", 1, 2]], [[249, 0]]], "MinionReviveSpeed2": [2, 4, [["minion_resummon_speed_+%", 3, 5]], [[249, 0]]], "MinionReviveSpeed3": [1, 4, [["minion_resummon_speed_+%", 7, 9]], [[249, 0]]], "MinionReviveSpeed4": [0, 4, [["minion_resummon_speed_+%", 10, 12]], [[249, 0]]], "MinionCommandSkillDamage1": [5, 6, [["minion_commanded_skill_damage_+%", 13, 20]], [[729, 0]]], "MinionCommandSkillDamage2": [4, 6, [["minion_commanded_skill_damage_+%", 21, 28]], [[729, 0]]], "MinionCommandSkillDamage3": [3, 6, [["minion_commanded_skill_damage_+%", 29, 36]], [[729, 0]]], "MinionCommandSkillDamage4": [2, 6, [["minion_commanded_skill_damage_+%", 37, 44]], [[729, 0]]], "MinionCommandSkillDamage5": [1, 6, [["minion_commanded_skill_damage_+%", 45, 52]], [[729, 0]]], "MinionCommandSkillDamage6": [0, 6, [["minion_commanded_skill_damage_+%", 53, 61]], [[729, 0]]], "MinionGemLevelBelt1": [1, 2, [["minion_skill_gem_level_+", 1, 1]], [[58, 0]]], "MinionGemLevelBelt2": [0, 2, [["minion_skill_gem_level_+", 2, 2]], [[58, 0]]], "MinionImmobilisationBuildup1": [5, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 20, 25]], [[730, 0]]], "MinionImmobilisationBuildup2": [4, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 26, 31]], [[730, 0]]], "MinionImmobilisationBuildup3": [3, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 32, 37]], [[730, 0]]], "MinionImmobilisationBuildup4": [2, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 38, 43]], [[730, 0]]], "MinionImmobilisationBuildup5": [1, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 44, 49]], [[730, 0]]], "MinionImmobilisationBuildup6": [0, 6, [["minion_hit_damage_immobilisation_multiplier_+%", 50, 55]], [[730, 0]]], "OfferingDuration1": [4, 5, [["offering_duration_+%", 6, 15]], [[250, 0]]], "OfferingDuration2": [3, 5, [["offering_duration_+%", 16, 25]], [[250, 0]]], "OfferingDuration3": [2, 5, [["offering_duration_+%", 26, 35]], [[250, 0]]], "OfferingDuration4": [1, 5, [["offering_duration_+%", 36, 45]], [[250, 0]]], "OfferingDuration5": [0, 5, [["offering_duration_+%", 46, 55]], [[250, 0]]], "MinionAreaOfEffect1": [4, 5, [["minion_skill_area_of_effect_+%", 5, 8]], [[241, 0]]], "MinionAreaOfEffect2": [3, 5, [["minion_skill_area_of_effect_+%", 9, 12]], [[241, 0]]], "MinionAreaOfEffect3": [2, 5, [["minion_skill_area_of_effect_+%", 13, 16]], [[241, 0]]], "MinionAreaOfEffect4": [1, 5, [["minion_skill_area_of_effect_+%", 17, 20]], [[241, 0]]], "MinionAreaOfEffect5": [0, 5, [["minion_skill_area_of_effect_+%", 21, 24]], [[241, 0]]], "SpellDamageRing1": [7, 8, [["spell_damage_+%", 6, 9]], [[44, 0]]], "SpellDamageRing2": [6, 8, [["spell_damage_+%", 10, 13]], [[44, 0]]], "SpellDamageRing3": [5, 8, [["spell_damage_+%", 14, 17]], [[44, 0]]], "SpellDamageRing4": [4, 8, [["spell_damage_+%", 18, 21]], [[44, 0]]], "SpellDamageRing5": [3, 8, [["spell_damage_+%", 22, 25]], [[44, 0]]], "SpellDamageRing6": [2, 8, [["spell_damage_+%", 26, 29]], [[44, 0]]], "SpellDamageRing7": [1, 8, [["spell_damage_+%", 30, 34]], [[44, 0]]], "SpellDamageRing8": [0, 8, [["spell_damage_+%", 35, 39]], [[44, 0]]], "SpellCostEfficiency1": [5, 6, [["base_spell_mana_cost_efficiency_+%", 7, 9]], [[731, 0]]], "SpellCostEfficiency2": [4, 6, [["base_spell_mana_cost_efficiency_+%", 10, 12]], [[731, 0]]], "SpellCostEfficiency3": [3, 6, [["base_spell_mana_cost_efficiency_+%", 13, 15]], [[731, 0]]], "SpellCostEfficiency4": [2, 6, [["base_spell_mana_cost_efficiency_+%", 16, 18]], [[731, 0]]], "SpellCostEfficiency5": [1, 6, [["base_spell_mana_cost_efficiency_+%", 19, 22]], [[731, 0]]], "SpellCostEfficiency6": [0, 6, [["base_spell_mana_cost_efficiency_+%", 23, 26]], [[731, 0]]], "ArcaneSurgeEffect1": [3, 4, [["arcane_surge_effect_on_self_+%", 12, 18]], [[469, 0]]], "ArcaneSurgeEffect2": [2, 4, [["arcane_surge_effect_on_self_+%", 19, 25]], [[469, 0]]], "ArcaneSurgeEffect3": [1, 4, [["arcane_surge_effect_on_self_+%", 26, 32]], [[469, 0]]], "ArcaneSurgeEffect4": [0, 4, [["arcane_surge_effect_on_self_+%", 33, 39]], [[469, 0]]], "SpellCriticalStrikeChanceRing1": [5, 6, [["spell_critical_strike_chance_+%", 7, 9]], [[80, 0]]], "SpellCriticalStrikeChanceRing2": [4, 6, [["spell_critical_strike_chance_+%", 10, 12]], [[80, 0]]], "SpellCriticalStrikeChanceRing3": [3, 6, [["spell_critical_strike_chance_+%", 13, 15]], [[80, 0]]], "SpellCriticalStrikeChanceRing4": [2, 6, [["spell_critical_strike_chance_+%", 16, 18]], [[80, 0]]], "SpellCriticalStrikeChanceRing5": [1, 6, [["spell_critical_strike_chance_+%", 19, 21]], [[80, 0]]], "SpellCriticalStrikeChanceRing6": [0, 6, [["spell_critical_strike_chance_+%", 22, 25]], [[80, 0]]], "SpellCriticalStrikeMultiplierRing1": [5, 6, [["base_spell_critical_strike_multiplier_+", 8, 10]], [[85, 0]]], "SpellCriticalStrikeMultiplierRing2": [4, 6, [["base_spell_critical_strike_multiplier_+", 11, 13]], [[85, 0]]], "SpellCriticalStrikeMultiplierRing3": [3, 6, [["base_spell_critical_strike_multiplier_+", 14, 17]], [[85, 0]]], "SpellCriticalStrikeMultiplierRing4": [2, 6, [["base_spell_critical_strike_multiplier_+", 18, 21]], [[85, 0]]], "SpellCriticalStrikeMultiplierRing5": [1, 6, [["base_spell_critical_strike_multiplier_+", 22, 25]], [[85, 0]]], "SpellCriticalStrikeMultiplierRing6": [0, 6, [["base_spell_critical_strike_multiplier_+", 26, 29]], [[85, 0]]], "SpellDamageDuringManaFlaskEffect1": [5, 6, [["spell_damage_+%_during_mana_flask_effect", 20, 25]], [[732, 0]]], "SpellDamageDuringManaFlaskEffect2": [4, 6, [["spell_damage_+%_during_mana_flask_effect", 26, 31]], [[732, 0]]], "SpellDamageDuringManaFlaskEffect3": [3, 6, [["spell_damage_+%_during_mana_flask_effect", 32, 37]], [[732, 0]]], "SpellDamageDuringManaFlaskEffect4": [2, 6, [["spell_damage_+%_during_mana_flask_effect", 38, 43]], [[732, 0]]], "SpellDamageDuringManaFlaskEffect5": [1, 6, [["spell_damage_+%_during_mana_flask_effect", 44, 49]], [[732, 0]]], "SpellDamageDuringManaFlaskEffect6": [0, 6, [["spell_damage_+%_during_mana_flask_effect", 50, 55]], [[732, 0]]], "DamageRemovedFromManaBeforeLife1": [3, 4, [["base_damage_removed_from_mana_before_life_%", 4, 6]], [[202, 0]]], "DamageRemovedFromManaBeforeLife2": [2, 4, [["base_damage_removed_from_mana_before_life_%", 7, 9]], [[202, 0]]], "DamageRemovedFromManaBeforeLife3": [1, 4, [["base_damage_removed_from_mana_before_life_%", 10, 12]], [[202, 0]]], "DamageRemovedFromManaBeforeLife4": [0, 4, [["base_damage_removed_from_mana_before_life_%", 13, 15]], [[202, 0]]], "RemnantGrantEffectTwiceChance1": [4, 5, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 4, 6]], [[706, 0]]], "RemnantGrantEffectTwiceChance2": [3, 5, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 7, 9]], [[706, 0]]], "RemnantGrantEffectTwiceChance3": [2, 5, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 10, 12]], [[706, 0]]], "RemnantGrantEffectTwiceChance4": [1, 5, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 13, 14]], [[706, 0]]], "RemnantGrantEffectTwiceChance5": [0, 5, [["created_remnants_have_%_chance_to_duplicate_pick_up_results", 15, 16]], [[706, 0]]], "CastSpeedDuringManaFlaskEffect1": [3, 4, [["cast_speed_+%_during_mana_flask_effect", 8, 10]], [[733, 0]]], "CastSpeedDuringManaFlaskEffect2": [2, 4, [["cast_speed_+%_during_mana_flask_effect", 11, 13]], [[733, 0]]], "CastSpeedDuringManaFlaskEffect3": [1, 4, [["cast_speed_+%_during_mana_flask_effect", 14, 16]], [[733, 0]]], "CastSpeedDuringManaFlaskEffect4": [0, 4, [["cast_speed_+%_during_mana_flask_effect", 17, 19]], [[733, 0]]], "CurseEffectiveness1": [3, 4, [["curse_effect_+%", 2, 3]], [[156, 0]]], "CurseEffectiveness2": [2, 4, [["curse_effect_+%", 4, 6]], [[156, 0]]], "CurseEffectiveness3": [1, 4, [["curse_effect_+%", 7, 9]], [[156, 0]]], "CurseEffectiveness4": [0, 4, [["curse_effect_+%", 10, 12]], [[156, 0]]], "GlobalIncreaseSpellSkillGemLevel1": [0, 1, [["spell_skill_gem_level_+", 1, 1]], [[52, 0]]], "SpellAreaOfEffectPercent1": [2, 3, [["spell_area_of_effect_+%", 6, 8]], [[507, 0]]], "SpellAreaOfEffectPercent2": [1, 3, [["spell_area_of_effect_+%", 9, 11]], [[507, 0]]], "SpellAreaOfEffectPercent3": [0, 3, [["spell_area_of_effect_+%", 12, 14]], [[507, 0]]], "RemnantPickupRadiusIncrease1": [4, 5, [["remnant_pickup_range_+%", 12, 19]], [[520, 0]]], "RemnantPickupRadiusIncrease2": [3, 5, [["remnant_pickup_range_+%", 20, 27]], [[520, 0]]], "RemnantPickupRadiusIncrease3": [2, 5, [["remnant_pickup_range_+%", 28, 35]], [[520, 0]]], "RemnantPickupRadiusIncrease4": [1, 5, [["remnant_pickup_range_+%", 36, 43]], [[520, 0]]], "RemnantPickupRadiusIncrease5": [0, 5, [["remnant_pickup_range_+%", 44, 51]], [[520, 0]]], "SpellCooldownRecovery1": [4, 5, [["base_spell_cooldown_speed_+%", 2, 4]], [[734, 0]]], "SpellCooldownRecovery2": [3, 5, [["base_spell_cooldown_speed_+%", 6, 10]], [[734, 0]]], "SpellCooldownRecovery3": [2, 5, [["base_spell_cooldown_speed_+%", 11, 15]], [[734, 0]]], "SpellCooldownRecovery4": [1, 5, [["base_spell_cooldown_speed_+%", 16, 20]], [[734, 0]]], "SpellCooldownRecovery5": [0, 5, [["base_spell_cooldown_speed_+%", 21, 25]], [[734, 0]]], "CastSpeedJewellery1": [5, 6, [["base_cast_speed_+%", 9, 12]], [[75, 0]]], "CastSpeedJewellery2": [4, 6, [["base_cast_speed_+%", 13, 14]], [[75, 0]]], "CastSpeedJewellery3": [3, 6, [["base_cast_speed_+%", 15, 16]], [[75, 0]]], "CastSpeedJewellery4": [2, 6, [["base_cast_speed_+%", 17, 18]], [[75, 0]]], "CastSpeedJewellery5": [1, 6, [["base_cast_speed_+%", 19, 20]], [[75, 0]]], "CastSpeedJewellery6": [0, 6, [["base_cast_speed_+%", 21, 24]], [[75, 0]]], "ConvertedSpellDamageGainedAsChaos1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 13, 15]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaos2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 16, 18]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaos3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 19, 21]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaos4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 22, 24]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaos5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 25, 27]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaos6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 28, 30]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand1": [5, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 26, 30]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand2": [4, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 31, 36]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand3": [3, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 37, 42]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand4": [2, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 43, 48]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand5": [1, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 49, 54]], [[540, 0]]], "ConvertedSpellDamageGainedAsChaosTwoHand6": [0, 6, [["non_skill_base_all_damage_%_to_gain_as_chaos", 55, 60]], [[540, 0]]], "ConvertedEssenceDamageasExtraChaos1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos", 15, 20]], [[540, 0]]], "ConvertedEssenceDamageasExtraChaos2H": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos", 25, 33]], [[540, 0]]], "ConvertedLocalAddedChaosDamage1": [9, 10, [["local_minimum_added_chaos_damage", 1, 3], ["local_maximum_added_chaos_damage", 3, 5]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage2": [8, 10, [["local_minimum_added_chaos_damage", 3, 5], ["local_maximum_added_chaos_damage", 7, 11]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage3": [7, 10, [["local_minimum_added_chaos_damage", 5, 11], ["local_maximum_added_chaos_damage", 13, 19]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage4": [6, 10, [["local_minimum_added_chaos_damage", 11, 19], ["local_maximum_added_chaos_damage", 23, 29]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage5": [5, 10, [["local_minimum_added_chaos_damage", 19, 23], ["local_maximum_added_chaos_damage", 31, 37]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage6": [4, 10, [["local_minimum_added_chaos_damage", 23, 31], ["local_maximum_added_chaos_damage", 41, 53]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage7": [3, 10, [["local_minimum_added_chaos_damage", 31, 43], ["local_maximum_added_chaos_damage", 59, 71]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage8": [2, 10, [["local_minimum_added_chaos_damage", 43, 59], ["local_maximum_added_chaos_damage", 73, 97]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage9": [1, 10, [["local_minimum_added_chaos_damage", 59, 83], ["local_maximum_added_chaos_damage", 101, 131]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamage10": [0, 10, [["local_minimum_added_chaos_damage", 83, 101], ["local_maximum_added_chaos_damage", 137, 157]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand1": [9, 10, [["local_minimum_added_chaos_damage", 2, 3], ["local_maximum_added_chaos_damage", 5, 7]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand2": [8, 10, [["local_minimum_added_chaos_damage", 5, 9], ["local_maximum_added_chaos_damage", 11, 17]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand3": [7, 10, [["local_minimum_added_chaos_damage", 11, 17], ["local_maximum_added_chaos_damage", 19, 29]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand4": [6, 10, [["local_minimum_added_chaos_damage", 19, 29], ["local_maximum_added_chaos_damage", 31, 41]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand5": [5, 10, [["local_minimum_added_chaos_damage", 31, 37], ["local_maximum_added_chaos_damage", 43, 53]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand6": [4, 10, [["local_minimum_added_chaos_damage", 41, 53], ["local_maximum_added_chaos_damage", 59, 79]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand7": [3, 10, [["local_minimum_added_chaos_damage", 59, 71], ["local_maximum_added_chaos_damage", 83, 107]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand8": [2, 10, [["local_minimum_added_chaos_damage", 73, 97], ["local_maximum_added_chaos_damage", 113, 149]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand9": [1, 10, [["local_minimum_added_chaos_damage", 101, 131], ["local_maximum_added_chaos_damage", 151, 197]], [[392, 0, 1]]], "ConvertedLocalAddedChaosDamageTwoHand10": [0, 10, [["local_minimum_added_chaos_damage", 137, 157], ["local_maximum_added_chaos_damage", 199, 239]], [[392, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage1": [8, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 1, 2], ["allies_in_presence_attack_maximum_added_chaos_damage", 3, 5]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage2": [7, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 3, 5], ["allies_in_presence_attack_maximum_added_chaos_damage", 6, 7]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage3": [6, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 6, 7], ["allies_in_presence_attack_maximum_added_chaos_damage", 11, 13]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage4": [5, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 8, 11], ["allies_in_presence_attack_maximum_added_chaos_damage", 14, 17]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage5": [4, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 12, 13], ["allies_in_presence_attack_maximum_added_chaos_damage", 19, 23]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage6": [3, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 14, 17], ["allies_in_presence_attack_maximum_added_chaos_damage", 21, 29]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage7": [2, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 17, 19], ["allies_in_presence_attack_maximum_added_chaos_damage", 30, 31]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage8": [1, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 20, 23], ["allies_in_presence_attack_maximum_added_chaos_damage", 32, 37]], [[735, 0, 1]]], "ConvertedNearbyAlliesAddedChaosDamage9": [0, 9, [["allies_in_presence_attack_minimum_added_chaos_damage", 24, 29], ["allies_in_presence_attack_maximum_added_chaos_damage", 38, 47]], [[735, 0, 1]]], "ConvertedAbyssModQuarterstaffChaosAndAilment1": [0, 1, [["chaos_damage_+%", 86, 99], ["ailment_effect_+%", 14, 23]], [[48, 0], [170, 1]]], "ConvertedAbyssChaosPenetration": [0, 1, [["local_chaos_penetration_%", 15, 25]], [[736, 0]]], "ConvertedSoulHybridResistance1": [0, 1, [["base_chaos_damage_resistance_%", 3, 41]], [[9, 0]]], "ConvertedAlloyDamageAsExtraColdWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold_while_missing_ward", 21, 26]], [[737, 0]]], "ConvertedAlloyDamageAsExtraColdTwoHandWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_cold_while_missing_ward", 42, 52]], [[737, 0]]], "ConvertedAlloyDamageAsExtraLightningWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning_while_missing_ward", 21, 26]], [[738, 0]]], "ConvertedAlloyDamageAsExtraLightningTwoHandWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_lightning_while_missing_ward", 42, 52]], [[738, 0]]], "ConvertedAlloyDamageAsExtraChaosWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos_while_missing_ward", 21, 26]], [[739, 0]]], "ConvertedAlloyDamageAsExtraChaosTwoHandWhileMissingRunicWard1": [0, 1, [["non_skill_base_all_damage_%_to_gain_as_chaos_while_missing_ward", 42, 52]], [[739, 0]]], "TimeInfluenceIncreasedDuration1": [2, 3, [["skill_effect_duration_+%", 15, 19]], [[221, 0]]], "TimeInfluenceIncreasedDuration2": [1, 3, [["skill_effect_duration_+%", 20, 29]], [[221, 0]]], "TimeInfluenceIncreasedDuration3": [0, 3, [["skill_effect_duration_+%", 30, 40]], [[221, 0]]], "TimeInfluenceCooldownRecovery1": [2, 3, [["base_cooldown_speed_+%", 12, 17]], [[190, 0]]], "TimeInfluenceCooldownRecovery2": [1, 3, [["base_cooldown_speed_+%", 18, 23]], [[190, 0]]], "TimeInfluenceCooldownRecovery3": [0, 3, [["base_cooldown_speed_+%", 24, 30]], [[190, 0]]], "TimeInfluenceMovementSpeed1": [2, 3, [["base_movement_velocity_+%", 24, 26], ["base_slow_potency_+%", -15, -10]], [[27, 0], [267, 1]]], "TimeInfluenceMovementSpeed2": [1, 3, [["base_movement_velocity_+%", 27, 29], ["base_slow_potency_+%", -20, -16]], [[27, 0], [267, 1]]], "TimeInfluenceMovementSpeed3": [0, 3, [["base_movement_velocity_+%", 30, 32], ["base_slow_potency_+%", -25, -21]], [[27, 0], [267, 1]]], "TimeInfluenceSprintSpeed1": [1, 2, [["sprint_movement_speed_+%", 10, 14]], [[740, 0]]], "TimeInfluenceSprintSpeed2": [0, 2, [["sprint_movement_speed_+%", 17, 23]], [[740, 0]]], "TimeInfluenceDodgeRoll1": [1, 2, [["dodge_roll_base_travel_distance", 3, 4]], [[477]]], "TimeInfluenceDodgeRoll2": [0, 2, [["dodge_roll_base_travel_distance", 4, 5]], [[477]]], "TimeInfluenceCharges1": [1, 2, [["charge_skip_consume_chance_%", 7, 10]], [[741, 0]]], "TimeInfluenceCharges2": [0, 2, [["charge_skip_consume_chance_%", 11, 15]], [[741, 0]]], "TimeInfluenceDebuffExpiry1": [1, 2, [["debuff_time_passed_+%", 50, 69]], [[206, 0]]], "TimeInfluenceDebuffExpiry2": [0, 2, [["debuff_time_passed_+%", 70, 89]], [[206, 0]]], "SoulInfluenceIncreasedLifePercent": [0, 1, [["maximum_life_+%", 1, 15]], [[11, 0]]], "SoulInfluenceIncreasedManaPercent": [0, 1, [["maximum_mana_+%", 1, 15]], [[13, 0]]], "SoulInfluenceIncreasedSpiritPercent": [0, 1, [["spirit_+%", 1, 15]], [[92, 0]]], "SoulInfluenceReducedAilmentDurationAgainstYou": [0, 1, [["base_all_ailment_duration_on_self_+%", -50, -5]], [[742, 0]]], "SoulInfluenceReducedCriticalDamageAgainstYou": [0, 1, [["base_self_critical_strike_multiplier_-%", 10, 99]], [[99, 0]]], "SoulInfluenceFireAndChaosResistance": [0, 1, [["fire_and_chaos_damage_resistance_%", 3, 31]], [[461, 0]]], "SoulInfluenceColdAndChaosResistance": [0, 1, [["cold_and_chaos_damage_resistance_%", 3, 31]], [[463, 0]]], "SoulInfluenceLightningAndChaosResistance": [0, 1, [["lightning_and_chaos_damage_resistance_%", 3, 31]], [[459, 0]]], "SoulInfluenceConvertedChaosAndChaosResistance": [0, 1, [["base_chaos_damage_resistance_%", 5, 47]], [[9, 0]]], "SoulInfluenceIncreasedLifeAndMana": [0, 1, [["base_maximum_life", 19, 189], ["base_maximum_mana", 19, 189]], [[10, 0], [12, 1]]], "SoulInfluenceSpiritDefencesHybridArmourEvasion": [0, 1, [["local_armour_and_evasion_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[21, 0], [91, 1]]], "SoulInfluenceSpiritDefencesHybridArmourEnergyShield": [0, 1, [["local_armour_and_energy_shield_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[22, 0], [91, 1]]], "SoulInfluenceSpiritDefencesHybridEvasionEnergyShield": [0, 1, [["local_evasion_and_energy_shield_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[23, 0], [91, 1]]], "SoulInfluenceSpiritDefencesHybridArmour": [0, 1, [["local_physical_damage_reduction_rating_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[17, 0], [91, 1]]], "SoulInfluenceSpiritDefencesHybridEvasion": [0, 1, [["local_evasion_rating_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[18, 0], [91, 1]]], "SoulInfluenceSpiritDefencesHybridEnergyShield": [0, 1, [["local_energy_shield_+%", 6, 52], ["base_spirit_from_equipment", 1, 24]], [[20, 0], [91, 1]]], "SoulInfluenceManaDefencesHybridArmourEvasion": [0, 1, [["local_armour_and_evasion_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[21, 0], [12, 1]]], "SoulInfluenceManaDefencesHybridArmourEnergyShield": [0, 1, [["local_armour_and_energy_shield_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[22, 0], [12, 1]]], "SoulInfluenceManaDefencesHybridEvasionEnergyShield": [0, 1, [["local_evasion_and_energy_shield_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[23, 0], [12, 1]]], "SoulInfluenceManaDefencesHybridArmour": [0, 1, [["local_physical_damage_reduction_rating_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[17, 0], [12, 1]]], "SoulInfluenceManaDefencesHybridEvasion": [0, 1, [["local_evasion_rating_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[18, 0], [12, 1]]], "SoulInfluenceManaDefencesHybridEnergyShield": [0, 1, [["local_energy_shield_+%", 6, 52], ["base_maximum_mana", 7, 57]], [[20, 0], [12, 1]]], "BerserkInfluenceMaximumRage1": [1, 2, [["maximum_rage", 4, 7]], [[142, 0]]], "BerserkInfluenceMaximumRage2": [0, 2, [["maximum_rage", 8, 12]], [[142, 0]]], "BerserkInfluenceDamageWithWarcries1": [2, 3, [["warcry_damage_+%", 20, 34]], [[288, 0]]], "BerserkInfluenceDamageWithWarcries2": [1, 3, [["warcry_damage_+%", 35, 49]], [[288, 0]]], "BerserkInfluenceDamageWithWarcries3": [0, 3, [["warcry_damage_+%", 50, 75]], [[288, 0]]], "BerserkInfluencePowerWithWarcries1": [1, 2, [["warcry_monster_power_+%", 20, 34]], [[743, 0]]], "BerserkInfluencePowerWithWarcries2": [0, 2, [["warcry_monster_power_+%", 35, 55]], [[743, 0]]], "BerserkInfluenceArmourBreakMagnitude1": [2, 3, [["broken_armour_and_sundered_armour_debuff_effect_+%", 15, 24]], [[744, 0]]], "BerserkInfluenceArmourBreakMagnitude2": [1, 3, [["broken_armour_and_sundered_armour_debuff_effect_+%", 25, 39]], [[744, 0]]], "BerserkInfluenceArmourBreakMagnitude3": [0, 3, [["broken_armour_and_sundered_armour_debuff_effect_+%", 40, 60]], [[744, 0]]], "BerserkInfluenceGloryGeneration1": [1, 2, [["glory_generation_+%", 20, 49]], [[468, 0]]], "BerserkInfluenceGloryGeneration2": [0, 2, [["glory_generation_+%", 50, 85]], [[468, 0]]], "BerserkInfluenceRageCostEfficiency1": [1, 2, [["base_rage_cost_efficiency_+%", 20, 34]], [[745, 0]]], "BerserkInfluenceRageCostEfficiency2": [0, 2, [["base_rage_cost_efficiency_+%", 35, 60]], [[745, 0]]], "BerserkInfluenceRageLossDelay1": [1, 2, [["rage_loss_delay_ms_+", 1e3, 2e3]], [[746]]], "BerserkInfluenceRageLossDelay2": [0, 2, [["rage_loss_delay_ms_+", 3e3, 5e3]], [[746]]], "BerserkInfluenceRageWhenHit1": [1, 2, [["gain_x_rage_when_hit", 4, 5]], [[263, 0]]], "BerserkInfluenceRageWhenHit2": [0, 2, [["gain_x_rage_when_hit", 6, 10]], [[263, 0]]], "BerserkInfluenceWarcrySpeed1": [1, 2, [["warcry_speed_+%", 23, 36]], [[289, 0]]], "BerserkInfluenceWarcrySpeed2": [0, 2, [["warcry_speed_+%", 37, 50]], [[289, 0]]], "BerserkInfluenceWarcryCooldown1": [1, 2, [["warcry_cooldown_speed_+%", 23, 36]], [[287, 0]]], "BerserkInfluenceWarcryCooldown2": [0, 2, [["warcry_cooldown_speed_+%", 37, 50]], [[287, 0]]], "BerserkInfluenceWarcryArea1": [1, 2, [["warcry_skill_area_of_effect_+%", 15, 29]], [[747, 0]]], "BerserkInfluenceWarcryArea2": [0, 2, [["warcry_skill_area_of_effect_+%", 30, 50]], [[747, 0]]], "BerserkInfluenceWarcryLifeRecovery1": [1, 2, [["restore_life_on_warcry_%", 2, 3]], [[748, 0]]], "BerserkInfluenceWarcryLifeRecovery2": [0, 2, [["restore_life_on_warcry_%", 4, 5]], [[748, 0]]], "BerserkInfluenceArmourBreakDuration1": [1, 2, [["armour_break_and_sundered_armour_duration_+%", 50, 99]], [[173, 0]]], "BerserkInfluenceArmourBreakDuration2": [0, 2, [["armour_break_and_sundered_armour_duration_+%", 100, 150]], [[173, 0]]], "BerserkInfluenceAdditionalCombo1": [1, 2, [["additional_combo_gain_chance_%", 20, 39]], [[564, 0]]], "BerserkInfluenceAdditionalCombo2": [0, 2, [["additional_combo_gain_chance_%", 40, 60]], [[564, 0]]], "DestructionInfluencePhysicalModifierEffect": [0, 1, [["heist_enchantment_physical_mod_effect_+%", 10, 15]], [[749, 0]]], "DestructionInfluenceFireModifierEffect": [0, 1, [["heist_enchantment_fire_mod_effect_+%", 15, 20]], [[750, 0]]], "DestructionInfluenceLightningModifierEffect": [0, 1, [["heist_enchantment_lightning_mod_effect_+%", 15, 20]], [[751, 0]]], "DestructionInfluenceColdModifierEffect": [0, 1, [["heist_enchantment_cold_mod_effect_+%", 15, 20]], [[752, 0]]], "DestructionInfluenceElementalModifierEffect": [0, 1, [["local_explicit_elemental_damage_mod_effect_+%", 15, 20]], [[753, 0]]], "DestructionInfluenceChaosModifierEffect": [0, 1, [["heist_enchantment_chaos_mod_effect_+%", 15, 20]], [[754, 0]]], "DestructionInfluenceManaModifierEffect": [0, 1, [["heist_enchantment_mana_mod_effect_+%", 25, 30]], [[755, 0]]], "DestructionInfluenceSpeedModifierEffect": [0, 1, [["heist_enchantment_speed_mod_effect_+%", 25, 30]], [[756, 0]]], "DestructionInfluenceCriticalModifierEffect": [0, 1, [["heist_enchantment_critical_mod_effect_+%", 20, 30]], [[757, 0]]], "DecayInfluenceIgniteMagnitude1": [1, 2, [["base_ignite_effect_+%", 20, 34]], [[220, 0]]], "DecayInfluenceIgniteMagnitude2": [0, 2, [["base_ignite_effect_+%", 35, 50]], [[220, 0]]], "DecayInfluenceBleedMagnitude1": [1, 2, [["base_bleeding_effect_+%", 20, 29]], [[276, 0]]], "DecayInfluenceBleedMagnitude2": [0, 2, [["base_bleeding_effect_+%", 30, 42]], [[276, 0]]], "DecayInfluencePoisonMagnitude1": [1, 2, [["base_poison_effect_+%", 20, 29]], [[255, 0]]], "DecayInfluencePoisonMagnitude2": [0, 2, [["base_poison_effect_+%", 30, 42]], [[255, 0]]], "DecayInfluenceAilmentMagnitude1": [1, 2, [["ailment_effect_+%", 20, 25]], [[170, 0]]], "DecayInfluenceAilmentMagnitude2": [0, 2, [["ailment_effect_+%", 26, 32]], [[170, 0]]], "DecayInfluenceFasterDamagingAilments1": [1, 2, [["damaging_ailments_deal_damage_+%_faster", 8, 13]], [[211, 0]]], "DecayInfluenceFasterDamagingAilments2": [0, 2, [["damaging_ailments_deal_damage_+%_faster", 14, 20]], [[211, 0]]], "DecayInfluenceAilmentDuration1": [1, 2, [["damaging_ailment_duration_+%", 10, 19]], [[204, 0]]], "DecayInfluenceAilmentDuration2": [0, 2, [["damaging_ailment_duration_+%", 20, 30]], [[204, 0]]], "DecayInfluenceFasterLeech1": [0, 1, [["base_life_leech_from_physical_attack_damage_permyriad", 800, 1200], ["base_life_leech_rate_+%", 15, 25]], [[65], [382, 1]]], "DecayInfluenceSlowerLeech1": [0, 1, [["base_life_leech_from_physical_attack_damage_permyriad", 800, 1200], ["base_life_leech_rate_+%", -25, -15]], [[65], [664, 1]]], "DecayInfluenceLeechAmount1": [0, 1, [["base_life_leech_amount_+%", 30, 40]], [[226, 0]]], "DecayInfluenceWitherMagnitude1": [1, 2, [["withered_magnitude_+%", 15, 24]], [[157, 0]]], "DecayInfluenceWitherMagnitude2": [0, 2, [["withered_magnitude_+%", 25, 35]], [[157, 0]]], "DecayInfluenceCurseMagnitude1": [1, 2, [["curse_effect_+%", 15, 21]], [[156, 0]]], "DecayInfluenceCurseMagnitude2": [0, 2, [["curse_effect_+%", 22, 29]], [[156, 0]]], "DecayInfluenceExposureEffect1": [1, 2, [["exposure_effect_+%", 20, 34]], [[159, 0]]], "DecayInfluenceExposureEffect2": [0, 2, [["exposure_effect_+%", 35, 50]], [[159, 0]]], "DecayInfluenceIncreasedCurseDuration1": [0, 1, [["base_curse_duration_+%", 50, 99]], [[198, 0]]], "DecayInfluenceFasterCurseActivation1": [0, 1, [["curse_delay_+%", -30, -20]], [[197, 0]]], "MarksmanInfluenceProjectileDamage1": [2, 3, [["projectile_damage_+%", 11, 20]], [[257, 0]]], "MarksmanInfluenceProjectileDamage2": [1, 3, [["projectile_damage_+%", 21, 30]], [[257, 0]]], "MarksmanInfluenceProjectileDamage3": [0, 3, [["projectile_damage_+%", 31, 40]], [[257, 0]]], "MarksmanInfluenceMarkEffect1": [1, 2, [["mark_effect_+%", 15, 24]], [[238, 0]]], "MarksmanInfluenceMarkEffect2": [0, 2, [["mark_effect_+%", 25, 39]], [[238, 0]]], "MarksmanInfluenceProjectileSpeed1": [2, 3, [["base_projectile_speed_+%", 11, 20]], [[129, 0]]], "MarksmanInfluenceProjectileSpeed2": [1, 3, [["base_projectile_speed_+%", 21, 30]], [[129, 0]]], "MarksmanInfluenceProjectileSpeed3": [0, 3, [["base_projectile_speed_+%", 31, 40]], [[129, 0]]], "MarksmanInfluenceCriticalHitChance1": [2, 3, [["critical_strike_chance_+%", 16, 21]], [[78, 0]]], "MarksmanInfluenceCriticalHitChance2": [1, 3, [["critical_strike_chance_+%", 22, 27]], [[78, 0]]], "MarksmanInfluenceCriticalHitChance3": [0, 3, [["critical_strike_chance_+%", 28, 34]], [[78, 0]]], "MarksmanInfluenceChanceToPierce1": [1, 2, [["base_chance_to_pierce_%", 25, 50]], [[110, 0]]], "MarksmanInfluenceChanceToPierce2": [0, 2, [["base_chance_to_pierce_%", 51, 100]], [[110, 0]]], "MarksmanInfluenceSurpassingChanceAdditionalProjectiles1": [2, 3, [["chance_to_fire_1_additional_projectile_%_with_rollover", 23, 36]], [[653, 0]]], "MarksmanInfluenceSurpassingChanceAdditionalProjectiles2": [1, 3, [["chance_to_fire_1_additional_projectile_%_with_rollover", 37, 50]], [[653, 0]]], "MarksmanInfluenceSurpassingChanceAdditionalProjectiles3": [0, 3, [["chance_to_fire_1_additional_projectile_%_with_rollover", 51, 66]], [[653, 0]]], "MarksmanInfluenceChainToChainOffTerrain1": [1, 2, [["projectile_chance_to_chain_1_extra_time_from_terrain_%", 10, 19]], [[186, 0]]], "MarksmanInfluenceChainToChainOffTerrain2": [0, 2, [["projectile_chance_to_chain_1_extra_time_from_terrain_%", 20, 32]], [[186, 0]]], "MarksmanInfluenceChanceForAdditionalProjectileWhenForking1": [1, 2, [["chance_to_fork_extra_projectile_%", 25, 50]], [[217, 0]]], "MarksmanInfluenceChanceForAdditionalProjectileWhenForking2": [0, 2, [["chance_to_fork_extra_projectile_%", 51, 100]], [[217, 0]]], "MarksmanInfluenceIncreasedMarkDuration1": [1, 2, [["mark_skill_duration_+%", 50, 74]], [[237, 0]]], "MarksmanInfluenceIncreasedMarkDuration2": [0, 2, [["mark_skill_duration_+%", 75, 100]], [[237, 0]]], "MarksmanInfluenceMarkSkillUseSpeed1": [1, 2, [["mark_use_speed_+%", 13, 23]], [[236, 0]]], "MarksmanInfluenceMarkSkillUseSpeed2": [0, 2, [["mark_use_speed_+%", 24, 39]], [[236, 0]]], "MarksmanInfluenceMarkSkillLevels1": [1, 2, [["mark_skill_gem_level_+", 1, 2]], [[758, 0]]], "MarksmanInfluenceMarkSkillLevels2": [0, 2, [["mark_skill_gem_level_+", 3, 4]], [[758, 0]]], "MarksmanInfluenceProjectileSkills1": [1, 2, [["projectile_skill_gem_level_+", 1, 1]], [[61, 0]]], "MarksmanInfluenceProjectileSkills2": [0, 2, [["projectile_skill_gem_level_+", 2, 2]], [[61, 0]]] }, "src": "https://repoe-fork.github.io/poe2/mods.min.json", "built": "2026-12-30" };

  // src/core/tiers.js
  var TIERS_SRC = { poe2: "https://repoe-fork.github.io/poe2/mods.min.json" };
  var FORMAT = 1;
  var REFRESH_MS = 3 * 24 * 3600 * 1e3;
  var RETRY_MS = 6 * 3600 * 1e3;
  var RANGE = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)/g;
  var TOKEN = /\((-?\d+(?:\.\d+)?)[-–—]+(-?\d+(?:\.\d+)?)\)|-?\d+(?:\.\d+)?/g;
  function buildTiers(mods) {
    const keys = [];
    const keyIdx = /* @__PURE__ */ new Map();
    const kid = (k) => {
      if (!keyIdx.has(k)) {
        keyIdx.set(k, keys.length);
        keys.push(k);
      }
      return keyIdx.get(k);
    };
    const series = /* @__PURE__ */ new Map();
    const out = {};
    for (const [id, m] of Object.entries(mods || {})) {
      if (!m || !["prefix", "suffix"].includes(m.generation_type) || !["item", "desecrated", "misc"].includes(m.domain)) continue;
      if (!m.text || !m.stats?.length) continue;
      const stats = m.stats.map((s) => [s.id, s.min, s.max]);
      let ptr = 0;
      const lines = [];
      for (const raw of String(m.text).split("\n")) {
        const text = stripMarkup(raw);
        const idxs = [];
        for (const t of text.matchAll(TOKEN)) {
          const a = t[1] !== void 0 ? Number(t[1]) : Number(t[0]);
          const b = t[2] !== void 0 ? Number(t[2]) : a;
          for (let j = ptr; j < stats.length; j++) {
            const mn = Math.abs(stats[j][1]);
            const mx = Math.abs(stats[j][2]);
            if (mn === Math.abs(a) && mx === Math.abs(b) || mn === Math.abs(b) && mx === Math.abs(a)) {
              idxs.push(j);
              ptr = j + 1;
              break;
            }
          }
        }
        const key = normalizeLine(text.replace(RANGE, "$1")).key;
        if (key) lines.push([kid(key), ...idxs]);
      }
      const sk = `${m.domain}|${m.generation_type}|${id.replace(/\d+_*$/, "")}`;
      if (!series.has(sk)) series.set(sk, []);
      series.get(sk).push({ id, num: Number((id.match(/(\d+)_*$/) || [])[1] || 0), lvl: m.required_level || 0 });
      out[id] = [0, 1, stats, lines];
    }
    for (const list of series.values()) {
      list.sort((a, b) => b.num - a.num || b.lvl - a.lvl);
      list.forEach((x, i) => {
        out[x.id][0] = i;
        out[x.id][1] = list.length;
      });
    }
    return { v: FORMAT, k: keys, m: out };
  }
  var TierStore = class {
    // bundled — таблица из сборки; env: { fetch, storage, now }
    constructor(game, env, bundled) {
      this.game = game;
      this.env = env;
      this.data = bundled || null;
      this.url = TIERS_SRC[game.id] || null;
      this.started = false;
      this.source = bundled ? "bundled" : "none";
    }
    // Отдаёт лучшую таблицу из тех, что есть прямо сейчас; обновление идёт в фоне и никого не задерживает.
    get() {
      if (!this.started) {
        this.started = true;
        this.refresh().catch(() => {
        });
      }
      return this.data;
    }
    async refresh() {
      if (!this.url) return;
      const key = `td:tiers:${this.game.id}`;
      const now = this.env.now();
      const st = await this.env.storage.get(key).catch(() => null);
      if (st?.data?.v === FORMAT && st.data.m) {
        this.data = st.data;
        this.source = "cached";
      }
      const age = now - (st?.ts || 0);
      const tried = now - (st?.tried || 0);
      if (st?.data && age < REFRESH_MS) return;
      if (st?.tried && tried < RETRY_MS) return;
      try {
        const res = await this.env.fetch(this.url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = buildTiers(await res.json());
        if (Object.keys(data.m).length < 500) throw new Error("table looks broken");
        this.data = data;
        this.source = "fresh";
        await this.env.storage.set(key, { ts: now, data });
      } catch {
        await this.env.storage.set(key, { ...st || {}, tried: now }).catch(() => {
        });
      }
    }
  };

  // src/core/pricer.js
  var BUNDLED_TIERS = { poe2: poe2_tiers_default };
  function hash(str) {
    let h1 = 3735928559, h2 = 1103547991;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
    h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
  }
  var MIN_LISTINGS = 3;
  var FEW_LISTINGS = 6;
  var REFINE_UNIQUE_MIN = 1;
  var dataLangIsEn = (c) => c.dataLang === "en";
  var hasCyr = (s) => /[А-Яа-яЁё]/.test(String(s || ""));
  function detectLang(d) {
    const sample = [d.typeLine, d.baseType, ...(d.explicitMods || []).slice(0, 3), ...(d.implicitMods || []).slice(0, 1)].join(" ");
    return hasCyr(sample) ? "ru" : "en";
  }
  function summarize(listings, rates) {
    const rows = [];
    for (const l of listings) {
      const p = l?.listing?.price;
      if (!p) continue;
      const v = toPrimary(p, rates);
      if (v === null) continue;
      rows.push({ amount: p.amount, currency: p.currency, value: v });
    }
    rows.sort((a, b) => a.value - b.value);
    if (!rows.length) return null;
    const mid = rows[Math.floor((rows.length - 1) / 2)].value;
    const floor = rows.find((r) => r.value >= mid * 0.2) || rows[0];
    return { value: floor.value, min: rows[0].value, median: mid, rows: rows.slice(0, 8) };
  }
  var Pricer = class {
    constructor(game, env, trade, economy, getSettings) {
      this.game = game;
      this.env = env;
      this.trade = trade;
      this.economy = economy;
      this.getSettings = getSettings;
      this.tiers = new TierStore(game, env, BUNDLED_TIERS[game.id] || null);
    }
    async context(raw, ctx) {
      const settings = this.getSettings();
      const dataLang = detectLang(raw);
      const charLeague = ctx?.league || raw.league || "Standard";
      const { league, substituted } = await this.economy.resolveLeague(charLeague, settings);
      const [dataTables, enTables] = await Promise.all([this.trade.tables(dataLang), this.trade.tables("en")]);
      const types = await this.trade.typeSet(dataLang).catch(() => null);
      const tables = { dataIndex: dataTables.index, enIndex: enTables.index, categories: dataTables.categories, types, tiers: this.tiers.get() };
      let tradeLang = settings.tradeLang;
      if (tradeLang === "auto") tradeLang = dataLang;
      return { settings, dataLang, tradeLang, league, charLeague, substituted, tables };
    }
    async enName(name, dataLang) {
      if (dataLang === "en" || !name) return name;
      try {
        const m = await this.trade.nameMap(dataLang, "en");
        return m.type.get(name) || m.name.get(name) || name;
      } catch {
        return name;
      }
    }
    cacheKey(item, c) {
      const s = c.settings;
      const sig = {
        v: 8,
        g: this.game.id,
        l: c.league,
        tl: c.tradeLang,
        st: s.status,
        p: s.minRollPct,
        ms: s.maxSteps,
        ru: s.refineUniques,
        k: item.kind,
        r: item.rarity,
        n: item.rarity === "unique" ? item.name : "",
        b: item.baseType,
        c: item.category,
        pr: [item.props.armour, item.props.evasion, item.props.es, item.props.block, Math.round(item.props.dps || 0), Math.round(item.props.pdps || 0), item.props.spirit],
        m: item.mods.map((m) => `${m.ids[0] || m.text}:${m.values.join("/")}`).sort(),
        bt: c.buildTag
      };
      return `pc:${hash(JSON.stringify(sig))}`;
    }
    // Возвращает { result } сразу или { result?, task } если нужен трейд.
    async prepare(raw, ctx) {
      const c = await this.context(raw, ctx);
      const item = parseItem(raw, this.game, c.tables);
      const build2 = buildProfile(ctx);
      c.buildTag = build2.known ? `${build2.attack ? "a" : ""}${build2.spell ? "s" : ""}${build2.minion ? "m" : ""}${Math.round(build2.phys / 25)}${Math.round(build2.ele / 25)}${Math.round(build2.chaos / 25)}` : "";
      const base = { uid: item.uid, league: c.league, substituted: c.substituted, charLeague: c.charLeague, kind: item.kind, rarity: item.rarity, title: [item.name, item.typeLine].filter(Boolean).join(" ") };
      const ex = await this.economy.exchange(c.league).catch(() => null);
      if (ex) {
        base.rates = ex.coreRates;
        base.primary = ex.primary;
      }
      if (item.kind === "currency" || item.kind === "gem" && item.lineage) {
        if (item.kind === "gem" && !c.settings.priceGems) return { result: { ...base, status: "skip" } };
        const name = await this.enName(item.baseType || item.typeLine, c.dataLang);
        const rec = ex?.find(name);
        if (!rec) return { result: { ...base, status: "none", source: "exchange", note: "no-economy" } };
        const link = this.game.ninja.economyUrl?.(c.league, rec.type, rec.detailsId) || null;
        return { result: { ...base, status: "done", source: "exchange", value: rec.value, exchangeType: rec.type, link, linkKind: link ? "ninja" : void 0 } };
      }
      if (item.kind === "gem") return { result: { ...base, status: "skip" } };
      if (item.kind === "flask" && item.rarity !== "unique" && !c.settings.priceFlasks) return { result: { ...base, status: "skip" } };
      let augments = [];
      if (c.settings.showAugments && item.augments.length && ex) {
        for (const a of item.augments) {
          const name = await this.enName(a.name, c.dataLang);
          const rec = ex.find(name);
          augments.push({ name: a.name, value: rec ? rec.value : null });
        }
      }
      base.augments = augments;
      if (ex?.loaded?.has("Runes") && item.rarity !== "unique" && item.runes?.length) {
        const names = /* @__PURE__ */ new Map();
        for (const r of item.runes) {
          const en = await this.enName(r.name, c.dataLang);
          names.set(r, c.dataLang === "en" || en !== r.name ? en : "");
        }
        const added = applyBoundRunes(item, (r) => r.hint || !!names.get(r) && !ex.knows(names.get(r)), c.tables);
        if (added) base.boundRunes = item.runes.filter((r) => r.hint || !!names.get(r) && !ex.knows(names.get(r))).map((r) => r.name);
      }
      const hasStat = (id) => c.tables.enIndex.byId.has(id);
      let ninja = null;
      if (item.rarity === "unique") {
        const u = await this.economy.uniques(c.league).catch(() => null);
        const enNameU = await this.enName(item.name, c.dataLang);
        const enBase = await this.enName(item.baseType, c.dataLang);
        ninja = u ? u.byKey.get(`${enNameU}|${enBase}`.toLowerCase()) || u.byName.get(String(enNameU).toLowerCase()) : null;
        if (ninja) {
          base.ninjaValue = ninja.value;
          base.ninjaListings = ninja.listingCount;
        }
        if (ninja?.baseType && !item.baseType) {
          item.baseType = dataLangIsEn(c) ? ninja.baseType : "";
          if (item.baseType) base.title = [item.name, item.baseType].filter(Boolean).join(" ");
        }
      }
      const makePlan = (tier2) => {
        const budget = Math.min(BUDGET.auth, this.trade.authBudget ?? BUDGET.auth);
        if (item.rarity !== "unique") {
          const hasType = c.tables.types ? (n) => c.tables.types.has(n) : null;
          const plan3 = planRare(item, build2, c.settings, hasStat, tier2, hasType, budget);
          if (tier2 === "auth" && plan3.steps.length < 2 && plan3.filters.length) return planRare(item, build2, c.settings, hasStat, "guest", hasType);
          return plan3;
        }
        const plan2 = planUnique(item, build2, c.settings, hasStat, ninja, tier2, budget);
        if (ninja) {
          plan2.steps = plan2.steps.filter((s) => !s.nameOnly);
          if (!c.settings.refineUniques || !(ninja.value >= REFINE_UNIQUE_MIN)) plan2.steps = [];
        }
        return plan2;
      };
      let tier = this.trade.tier();
      let plan = makePlan(tier);
      base.mods = [...plan.filters.map((f) => ({ text: f.tier ? `${f.text} (T${f.tier})` : f.text, weight: f.weight })), ...plan.prop ? [plan.prop] : []].sort((a, b) => b.weight - a.weight);
      const preliminary = ninja ? { ...base, status: plan.steps.length ? "pending" : "done", source: "ninja", value: ninja.value } : null;
      if (preliminary) {
        const q = { status: { option: c.settings.status }, name: item.name, ...item.baseType ? { type: item.baseType } : {}, stats: [{ type: "and", filters: [] }] };
        preliminary.link = await this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => null);
        if (plan.steps.length === 0) return { result: preliminary };
      }
      const keyOf = (t) => `${this.cacheKey(item, c)}${t === "guest" ? "g" : ""}`;
      const fresh = async (t) => {
        const hit = await this.env.storage.get(keyOf(t)).catch(() => null);
        return hit && this.env.now() - hit.ts < c.settings.cacheHours * 3600 * 1e3 ? hit.data : null;
      };
      const cached = await fresh(tier) || (tier === "auth" && this.trade.loggedIn !== true ? await fresh("guest") : null);
      if (cached) return { result: { ...base, ...cached, uid: item.uid, augments, cached: true } };
      const priority = item.rarity === "unique" ? 20 : item.kind === "flask" ? 3 : item.kind === "jewel" ? 2 : 1;
      let st = null;
      const begin = () => ({ lo: 0, hi: plan.steps.length - 1, best: null, weak: null, probes: 0, lastQuery: null, lastErr: null });
      const run = async (onProgress) => {
        if (this.trade.tier() !== tier) {
          tier = this.trade.tier();
          plan = makePlan(tier);
          st = null;
        }
        if (!st) {
          const hit = await fresh(tier);
          if (hit) return { ...base, ...hit, uid: item.uid, augments, cached: true };
          st = begin();
        }
        let res = await this.advance(item, plan, st, c, base, ninja, onProgress, tier);
        if (res.tooComplex) {
          this.trade.noteTooComplex(res.cost);
          tier = "guest";
          plan = makePlan(tier);
          st = begin();
          res = await this.advance(item, plan, st, c, base, ninja, onProgress, tier);
        }
        if (res.more) return res;
        if (res.status === "done" || res.status === "none") {
          const { uid, augments: _a, ...data } = res;
          this.env.storage.set(keyOf(tier), { ts: this.env.now(), data }).catch(() => {
          });
        }
        return res;
      };
      return { result: preliminary || { ...base, status: "queued" }, task: { key: keyOf(tier), priority, run } };
    }
    // Делает один поиск и либо отдаёт окончательный ответ, либо { more: true, partial } — то, что уже можно показать.
    // Шаги идут от строгого к мягкому, поэтому самый строгий шаг с лотами ищем делением пополам.
    async advance(item, plan, st, c, base, ninja, onProgress, tier) {
      const ex = await this.economy.exchange(c.league);
      const steps = plan.steps;
      const maxProbes = Math.max(1, Math.ceil(Math.log2(steps.length + 1)));
      const price = async (pick) => {
        if (pick.res !== void 0) return pick.res;
        const { i, s, found } = pick;
        onProgress?.({ stage: "fetch", step: Math.min(st.probes, maxProbes), of: maxProbes });
        const listings = await this.trade.fetchListings(found.result, found.id, c.tradeLang);
        const sum = summarize(listings, ex.rates);
        const sample = listings.find((l) => l?.item?.baseType)?.item;
        const known = sample ? { type: sample.baseType, name: s.query.name && sample.name ? sample.name : void 0 } : null;
        const link2 = await this.trade.pageUrl(s.query, c.league, c.dataLang, c.tradeLang, known, found.id).catch(() => null);
        pick.res = sum ? {
          ...base,
          status: "done",
          source: "trade",
          value: sum.value,
          min: sum.min,
          median: sum.median,
          rows: sum.rows,
          total: found.total,
          step: i + 1,
          steps: steps.length,
          used: s.used,
          of: s.total,
          relaxed: i > 0 || s.used < s.total,
          propsOnly: !!s.propsOnly,
          nameOnly: !!s.nameOnly,
          link: link2,
          tier,
          thin: found.total < MIN_LISTINGS
        } : null;
        return pick.res;
      };
      if (st.lo <= st.hi) {
        const i = st.lo + st.hi >> 1;
        const s = steps[i];
        st.lastQuery = s.query;
        st.probes++;
        onProgress?.({ stage: "search", step: Math.min(st.probes, maxProbes), of: maxProbes });
        let found = null;
        try {
          found = await this.trade.search(c.league, s.query, c.dataLang);
        } catch (e) {
          if (!(e instanceof TradeError) || e.kind !== "query") throw e;
          if (tier === "auth" && /too complex/i.test(e.message)) return { tooComplex: true, cost: queryCost(s.query) };
          st.lastErr = e;
        }
        const n = found && found.result?.length ? found.total : 0;
        if (n >= MIN_LISTINGS) {
          st.best = { i, s, found };
          st.hi = n <= FEW_LISTINGS ? st.lo - 1 : i - 1;
        } else {
          if (n > 0 && (!st.weak || i > st.weak.i)) st.weak = { i, s, found };
          st.lo = i + 1;
        }
        if (st.lo <= st.hi) {
          return { more: true, partial: st.best ? await price(st.best) : null };
        }
      }
      for (const pick of [st.best, st.weak]) {
        if (!pick) continue;
        const res = await price(pick);
        if (res) return res;
      }
      const link = st.lastQuery ? await this.trade.pageUrl(st.lastQuery, c.league, c.dataLang, c.tradeLang).catch(() => null) : null;
      if (ninja) {
        const q = { status: { option: c.settings.status }, name: item.name, ...item.baseType ? { type: item.baseType } : {}, stats: [{ type: "and", filters: [] }] };
        const all = await this.trade.pageUrl(q, c.league, c.dataLang, c.tradeLang).catch(() => link);
        return { ...base, status: "done", source: "ninja", value: ninja.value, link: all, note: "no-listings", noTrade: true, tier };
      }
      return { ...base, status: "none", source: "trade", link, note: st.lastErr ? `query: ${st.lastErr.message}` : "no-listings", steps: steps.length, tier };
    }
  };

  // src/core/service.js
  var PriceService = class {
    // env: { fetch, storage: { get, set, remove, keys }, now, sleep }
    // getSettings(): текущие настройки; ready: промис, после которого настройки загружены
    // extraStatus(): что добавить в сообщение о состоянии (например, сведения об обновлении)
    constructor({ env, getSettings, ready = Promise.resolve(), extraStatus = () => ({}) }) {
      this.env = env;
      this.getSettings = getSettings;
      this.ready = ready;
      this.extraStatus = extraStatus;
      this.engines = /* @__PURE__ */ new Map();
      this.ports = /* @__PURE__ */ new Set();
      this.tasks = /* @__PURE__ */ new Map();
      this.focus = /* @__PURE__ */ new Map();
      this.seq = 0;
      this.running = null;
      this.paused = false;
      this.haltedUntil = 0;
      this.haltReason = null;
    }
    engine(gameId) {
      if (this.engines.has(gameId)) return this.engines.get(gameId);
      const game = GAMES[gameId];
      if (!game || !game.enabled) return null;
      const trade = new TradeApi(game, this.env, this.getSettings);
      const economy = new Economy(game, this.env);
      const pricer = new Pricer(game, this.env, trade, economy, this.getSettings);
      const e = { game, trade, economy, pricer };
      const onWait = (kind) => (ms, reason) => this.broadcast({ type: "wait", kind, ms, reason });
      trade.limiters.search.onWait = onWait("search");
      trade.limiters.fetch.onWait = onWait("fetch");
      this.engines.set(gameId, e);
      return e;
    }
    broadcast(msg) {
      for (const p of this.ports) this.send(p, msg);
    }
    send(port, msg) {
      try {
        port.postMessage(msg);
      } catch {
      }
    }
    broadcastStatus() {
      this.broadcast(this.status());
    }
    tradeAuth() {
      const s = this.getSettings();
      const o = {};
      for (const [id, e] of this.engines) o[id] = e.trade.tier() === "auth" ? e.trade.loggedIn === true ? "yes" : "unknown" : s.useSession ? "no" : "off";
      return o;
    }
    status() {
      return { type: "status", queued: this.tasks.size + (this.running ? 1 : 0), paused: this.paused, haltedUntil: this.haltedUntil, haltReason: this.haltReason, tradeAuth: this.tradeAuth(), ...this.extraStatus() };
    }
    notify(task, patch) {
      for (const [port, uids] of task.subs) for (const uid of uids) this.send(port, { type: "update", uid, result: { ...patch, uid } });
    }
    // Очерёдность задачи: то, что не на виду (другие пресеты билда), идёт после всего видимого.
    rank(t) {
      for (const [port, uids] of t.subs) {
        const f = this.focus.get(port);
        if (!f) return t.priority;
        for (const uid of uids) if (f.has(uid)) return t.priority;
      }
      return t.priority + 100;
    }
    async pump() {
      if (this.running || this.paused) return;
      if (this.haltedUntil > this.env.now()) {
        setTimeout(() => this.pump(), Math.min(this.haltedUntil - this.env.now() + 50, 2e4));
        return;
      }
      let next = null;
      let best = Infinity;
      for (const t of this.tasks.values()) {
        if (!t.subs.size) continue;
        const pr = this.rank(t);
        if (!next || pr < best || pr === best && t.seq < next.seq) {
          next = t;
          best = pr;
        }
      }
      if (!next) {
        for (const [k, t] of this.tasks) if (!t.subs.size) this.tasks.delete(k);
        this.broadcastStatus();
        return;
      }
      this.tasks.delete(next.key);
      this.running = next;
      this.broadcastStatus();
      try {
        const res = await next.run((pr) => this.notify(next, { status: "pending", progress: pr, ...next.preliminary || {} }));
        if (res?.more) {
          if (res.partial) next.preliminary = res.partial;
          this.notify(next, next.preliminary ? { ...next.preliminary, status: "pending" } : { status: "queued" });
          if (!next.resumed) {
            next.resumed = true;
            next.priority += 10;
          }
          next.seq = this.seq++;
          if (next.subs.size) this.tasks.set(next.key, next);
        } else this.notify(next, res);
        this.haltReason = null;
      } catch (e) {
        const kind = e instanceof TradeError ? e.kind : "error";
        this.notify(next, { ...next.preliminary || {}, status: next.preliminary?.value !== void 0 ? "done" : "error", error: kind, message: String(e?.message || e) });
        if (kind === "auth" || kind === "network" || kind === "ratelimit") {
          this.haltedUntil = this.env.now() + (kind === "ratelimit" ? 12e4 : 6e4);
          this.haltReason = kind;
          next.attempts = (next.attempts || 0) + 1;
          if (next.attempts < 3) this.tasks.set(next.key, next);
        } else {
          this.haltReason = null;
        }
      } finally {
        this.running = null;
        this.broadcastStatus();
        this.pump();
      }
    }
    async handlePrice(port, msg) {
      await this.ready;
      const skip = () => this.send(port, { type: "update", uid: msg.uid, result: { uid: msg.uid, status: "skip" } });
      if (!this.getSettings().enabled) {
        skip();
        return;
      }
      const eng = this.engine(msg.game);
      if (!eng) {
        skip();
        return;
      }
      try {
        const { result, task } = await eng.pricer.prepare(msg.item, msg.ctx);
        this.send(port, { type: "update", uid: msg.uid, result: { ...result, uid: msg.uid } });
        if (!task) return;
        let t = this.tasks.get(task.key);
        if (this.running && this.running.key === task.key) t = this.running;
        if (!t) {
          t = { ...task, subs: /* @__PURE__ */ new Map(), seq: this.seq++, preliminary: result.value !== void 0 ? result : null };
          this.tasks.set(task.key, t);
        } else if (t.preliminary && t.preliminary !== result) this.send(port, { type: "update", uid: msg.uid, result: { ...t.preliminary, status: "pending", uid: msg.uid } });
        if (!t.subs.has(port)) t.subs.set(port, /* @__PURE__ */ new Set());
        t.subs.get(port).add(msg.uid);
        this.broadcastStatus();
        this.pump();
      } catch (e) {
        const kind = e instanceof TradeError ? e.kind : "error";
        this.send(port, { type: "update", uid: msg.uid, result: { uid: msg.uid, status: "error", error: kind, message: String(e?.message || e) } });
      }
    }
    dropPort(port) {
      this.ports.delete(port);
      this.focus.delete(port);
      for (const t of this.tasks.values()) t.subs.delete(port);
      if (this.running) this.running.subs.delete(port);
    }
    async removeKeys(re) {
      const keys = (await this.env.storage.keys()).filter((k) => re.test(k));
      for (const k of keys) await this.env.storage.remove(k);
      return keys.length;
    }
    clearPriceCache() {
      return this.removeKeys(/^pc:/);
    }
    async clearAllData() {
      const n = await this.removeKeys(/^(pc:|td:|eco:)/);
      this.engines.clear();
      return n;
    }
    // port: { postMessage(msg), onMessage: { addListener(fn) }, onDisconnect: { addListener(fn) } }
    connect(port) {
      this.ports.add(port);
      port.onDisconnect.addListener(() => this.dropPort(port));
      port.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "price") this.handlePrice(port, msg);
        else if (msg.type === "ping") this.send(port, { type: "pong" });
        else if (msg.type === "pause") {
          this.paused = !!msg.value;
          this.broadcastStatus();
          if (!this.paused) this.pump();
        } else if (msg.type === "focus") {
          if (Array.isArray(msg.uids)) this.focus.set(port, new Set(msg.uids));
          else this.focus.delete(port);
        } else if (msg.type === "userSearch") {
          try {
            this.engine(msg.game || "poe2").trade.limiters.search.note(1);
          } catch {
          }
        } else if (msg.type === "forget") {
          for (const t of this.tasks.values()) t.subs.get(port)?.delete(msg.uid);
        } else if (msg.type === "reset") {
          for (const t of this.tasks.values()) t.subs.delete(port);
          this.haltedUntil = 0;
          this.haltReason = null;
          for (const e of this.engines.values()) e.trade.resetAuth();
          this.clearPriceCache().then(() => this.send(port, { type: "resetDone" }));
        } else if (msg.type === "status") this.send(port, this.status());
      });
      this.ready.then(() => this.send(port, { ...this.status(), type: "hello", settings: this.getSettings() }));
    }
  };

  // src/ui/strings.js
  var S = {
    ru: {
      lead: "Ценники на предметах в билдах poe.ninja. Редкие вещи оцениваются по трейду, уники, руны и родовые камни — по экономике poe.ninja.",
      s_general: "Общее",
      enabled: "Расширение включено",
      uiLang: "Язык подписей",
      auto_site: "Как на poe.ninja",
      auto_trade: "Тот же поиск, которым нашлась цена",
      tradeLang: "Язык сайта трейда (куда ведут ссылки)",
      auto_ui: "Как язык подписей",
      displayCurrency: "В чём показывать цены",
      cur_auto: "Авто (div → chaos → ex)",
      showPanel: "Показывать панель с суммой билда",
      bgPresets: "Mobalytics: оценивать и невыбранные пресеты",
      bgPresets_h: "Выбранный пресет всегда считается первым, остальные после него. Цены уже будут на месте, когда переключишься, но поиски на трейде тратятся и на то, что ты можешь не открыть.",
      s_pricing: "Оценка",
      minRollPct: "Минимальный ролл мода:",
      minRollPct_h: "Вещь на трейде считается похожей, если её моды не ниже этой доли от модов на персонаже.",
      status: "Какие лоты учитывать",
      st_securable: "Мгновенный выкуп",
      st_available: "Выкуп и лично",
      st_online: "Лично, продавец в сети",
      st_any: "Любые",
      maxSteps: "Сколько раз ослаблять запрос",
      maxSteps_h: "Если точных аналогов нет, запрос упрощается: сначала уходят самые бесполезные для билда моды. Больше попыток — точнее цена, но дольше из-за лимитов GGG.",
      refineUniques: "Уточнять уники на трейде по роллам",
      refineUniques_h: "Сразу показывается цена poe.ninja за любой ролл, потом она уточняется по модам с разбросом значений. Уники дешевле 1 div не уточняются: на сумму билда их роллы не влияют, а поиски на трейде считаные.",
      priceFlasks: "Оценивать флаконы и чармы",
      priceGems: "Оценивать родовые (lineage) камни",
      showAugments: "Считать руны и ядра в гнёздах",
      s_league: "Лига",
      leagueMode: "Откуда брать цены",
      lg_auto: "Лига персонажа, иначе текущая",
      lg_manual: "Указать вручную",
      leagueManual: "Название лиги (как на трейде)",
      league_h: "Если лига персонажа уже закрыта, цены берутся из текущей лиги, и об этом пишется в подсказке.",
      s_limits: "Лимиты и кэш",
      limitUsage: "Какую долю лимита GGG занимать",
      lu_low: "Бережно (оставить мне место)",
      lu_mid: "Обычно",
      lu_high: "Почти весь",
      limitUsage_h: "GGG считает поиски по IP: около 30 за 5 минут вместе с твоими собственными на сайте трейда. За превышение блокируют до получаса, поэтому расширение само притормаживает.",
      useSession: "Использовать мой вход на сайте трейда",
      useSession_h: "Без входа трейд пропускает только короткие запросы: база и до пяти модов. Если ты вошёл на pathofexile2.com в этом браузере, в запрос идут все моды и оценка точнее. Запросы уходят от имени твоего аккаунта, как при обычном поиске на сайте, с теми же лимитами.",
      cacheHours: "Сколько часов помнить цены",
      clearCache: "Сбросить цены",
      clearAll: "Сбросить всё, включая справочники",
      cleared: "Готово, удалено записей:",
      s_update: "Обновления",
      autoUpdate: "Ставить новые версии автоматически",
      upd_check: "Проверить сейчас",
      upd_forget: "Отвязать папку",
      upd_installed: "Установлена версия",
      upd_latest: "последняя на GitHub",
      upd_checked: "проверено",
      upd_never: "ещё не проверялось",
      upd_folder: "Папка расширения",
      upd_nofolder: "не привязана",
      upd_act_pick: "Настроить автообновление",
      upd_act_allow: "Настроить автообновление",
      upd_act_install: "Обновить сейчас",
      upd_st_uptodate: "Стоит свежая версия.",
      upd_st_available: "Вышла новая версия. Автоустановка выключена.",
      upd_st_installing: "Качаю и ставлю новую версию…",
      upd_st_installed: "Новая версия записана, расширение перезапускается.",
      "upd_st_need-folder": "Вышла новая версия. Чтобы расширение поставило её само, один раз настрой автообновление: это два клика.",
      "upd_st_need-permission": "Вышла новая версия. Разрешения на запись в папку сейчас нет: пройди второй шаг настройки и выбери «Разрешать при каждом посещении».",
      upd_st_wrong: "В привязанной папке лежит не это расширение. Привяжи папку заново.",
      upd_e_private: "Нет доступа к выпускам: репозиторий закрыт. Войди на github.com в этом браузере под аккаунтом с доступом.",
      upd_e_network: "GitHub недоступен, попробую позже.",
      upd_e_ratelimit: "GitHub просит подождать, попробую позже.",
      upd_e_http: "GitHub ответил ошибкой.",
      upd_e_download: "Не удалось скачать архив выпуска.",
      upd_e_zip: "Архив выпуска повреждён.",
      upd_e_package: "Архив выпуска не подходит.",
      upd_e_write: "Не удалось записать файлы в папку.",
      upd_e_error: "Ошибка обновления.",
      upd_pick_bad: "Это не та папка. Нужна та, откуда загружено расширение: в ней лежит manifest.json этой же версии. Путь виден на странице расширений в поле «Источник».",
      upd_pick_ok: "Папка привязана.",
      upd_perma: "Автообновление настроено не до конца: остался второй шаг.",
      upd_denied: "Без разрешения на запись обновиться не выйдет.",
      upd_unsupported: "Этот браузер не даёт расширению доступ к папкам. Остаётся обновление через update.bat.",
      upd_h: "Расширение само раз в несколько часов смотрит выпуски на GitHub, качает архив, переписывает свои файлы и перезапускается. Настройка занимает два клика и делается один раз. Ничего, кроме файлов расширения, в папке не трогается.",
      upd_note: "Вышла версия",
      su_title: "Автообновление: два шага, один раз",
      su_lead: "После этого расширение само ставит новые версии, как обычная программа. Больше ничего настраивать не придётся.",
      su_s0: "Сначала включи в {b} доступ к папкам",
      su_s0_any: "Сначала включи в браузере доступ к папкам",
      su_s0_h: "В этом браузере расширениям запрещено выбирать папки, пока не включён один переключатель. Без него расширение не сможет переписать свои файлы.",
      su_s0_1: "Нажми кнопку ниже: откроется страница экспериментальных настроек, нужная строка File System Access API будет подсвечена.",
      su_s0_2: "В выпадающем списке справа от неё выбери Enabled.",
      su_s0_3: "Нажми Relaunch внизу страницы. После перезапуска вернись на эту вкладку.",
      su_s0_open: "Открыть настройку",
      su_s0_else: "Если кнопка не сработала, скопируй адрес рядом с ней в адресную строку. Если такой строки на странице нет, этот браузер доступ к папкам не поддерживает вообще, и остаётся update.bat.",
      su_s1: "Покажи расширению его папку",
      su_s1_h: "Ту, из которой оно загружено: в ней лежит manifest.json. На вопрос браузера, можно ли менять файлы, ответь «да».",
      su_pick: "Выбрать папку",
      su_repick: "Выбрать другую папку",
      su_where: "Где эта папка?",
      su_ok1: "Папка привязана:",
      su_s2: "Разреши запись навсегда",
      su_s2_h: "Браузер покажет окошко с тремя кнопками. Нужна средняя:",
      su_m1: "Разрешить в этот раз",
      su_m2: "Разрешать при каждом посещении",
      su_m3: "Не разрешать",
      su_allow: "Разрешить",
      su_ok2: "Запись разрешена.",
      su_done: "Готово. Вкладку можно закрыть, дальше всё само.",
      su_checking: "Проверяю, нет ли новой версии…",
      su_nudge: "Включить автообновление",
      su_state_off: "Автообновление: не настроено",
      su_state_on: "Автообновление: включено",
      p_open: "Все настройки",
      p_auth: "Вход на трейде",
      p_auth_yes: "есть, запросы подробные",
      p_auth_no: "нет, запросы урезаны",
      p_auth_unknown: "проверю при первом поиске",
      p_auth_off: "выключен в настройках",
      p_status_idle: "Очередь пуста",
      p_status_q: "В очереди:",
      p_paused: "пауза"
    },
    en: {
      lead: "Price tags on items in poe.ninja builds. Rares are priced through trade; uniques, runes and lineage gems through the poe.ninja economy.",
      s_general: "General",
      enabled: "Extension enabled",
      uiLang: "Label language",
      auto_site: "Same as poe.ninja",
      auto_trade: "The very search that found the price",
      tradeLang: "Trade site language (for links)",
      auto_ui: "Same as labels",
      displayCurrency: "Show prices in",
      cur_auto: "Auto (div → chaos → ex)",
      showPanel: "Show the build total panel",
      bgPresets: "Mobalytics: price the presets that are not selected too",
      bgPresets_h: "The selected preset always goes first, the rest follow. Prices are ready when you switch, but trade searches are also spent on presets you may never open.",
      s_pricing: "Pricing",
      minRollPct: "Minimum mod roll:",
      minRollPct_h: "A listing counts as similar when its mods are at least this share of the mods on the character.",
      status: "Which listings count",
      st_securable: "Instant buyout",
      st_available: "Buyout and in person",
      st_online: "In person, seller online",
      st_any: "Any",
      maxSteps: "How many times to relax the query",
      maxSteps_h: "When nothing matches, the query is simplified: the least useful mods for the build go first. More attempts give a better price but take longer under GGG limits.",
      refineUniques: "Refine uniques on trade by rolls",
      refineUniques_h: "The poe.ninja price for any roll shows at once, then it is refined by the mods that actually roll. Uniques under 1 div are not refined: their rolls do not move the build total and trade searches are scarce.",
      priceFlasks: "Price flasks and charms",
      priceGems: "Price lineage gems",
      showAugments: "Count socketed runes and cores",
      s_league: "League",
      leagueMode: "Price source",
      lg_auto: "Character league, else current",
      lg_manual: "Set manually",
      leagueManual: "League name (as on trade)",
      league_h: "If the character league is closed, prices come from the current league and the tooltip says so.",
      s_limits: "Limits and cache",
      limitUsage: "Share of the GGG limit to use",
      lu_low: "Gentle (leave room for me)",
      lu_mid: "Normal",
      lu_high: "Almost all",
      limitUsage_h: "GGG counts searches per IP: about 30 per 5 minutes including your own on the trade site. Going over means a lockout of up to half an hour, so the extension paces itself.",
      useSession: "Use my trade site login",
      useSession_h: "Signed out, trade only accepts short queries: base plus up to five mods. If you are logged in to pathofexile2.com in this browser, every mod goes into the query and estimates get sharper. Requests go out as your account, same as searching on the site, under the same limits.",
      cacheHours: "Hours to remember prices",
      clearCache: "Clear prices",
      clearAll: "Clear everything incl. reference data",
      cleared: "Done, entries removed:",
      s_update: "Updates",
      autoUpdate: "Install new versions automatically",
      upd_check: "Check now",
      upd_forget: "Unlink folder",
      upd_installed: "Installed version",
      upd_latest: "latest on GitHub",
      upd_checked: "checked",
      upd_never: "not checked yet",
      upd_folder: "Extension folder",
      upd_nofolder: "not linked",
      upd_act_pick: "Set up auto-update",
      upd_act_allow: "Set up auto-update",
      upd_act_install: "Update now",
      upd_st_uptodate: "You are on the latest version.",
      upd_st_available: "A new version is out. Auto-install is off.",
      upd_st_installing: "Downloading and installing…",
      upd_st_installed: "New version written, the extension is restarting.",
      "upd_st_need-folder": "A new version is out. For the extension to install it on its own, set up auto-update once: two clicks.",
      "upd_st_need-permission": 'A new version is out. There is no write permission for the folder right now: press the button and pick "Allow on every visit", then it runs on its own.',
      upd_st_wrong: "The linked folder holds a different extension. Link the folder again.",
      upd_e_private: "No access to releases: the repository is private. Log in to github.com in this browser with an account that has access.",
      upd_e_network: "GitHub is unreachable, will retry later.",
      upd_e_ratelimit: "GitHub asks to wait, will retry later.",
      upd_e_http: "GitHub returned an error.",
      upd_e_download: "Could not download the release archive.",
      upd_e_zip: "The release archive is broken.",
      upd_e_package: "The release archive does not fit.",
      upd_e_write: "Could not write files to the folder.",
      upd_e_error: "Update error.",
      upd_pick_bad: 'Wrong folder. Pick the one the extension is loaded from: it holds manifest.json of this same version. The path is shown on the extensions page as "Source".',
      upd_pick_ok: "Folder linked.",
      upd_perma: 'One step left: press the button and pick "Allow on every visit" when the browser asks. After that updates install on their own, no clicks.',
      upd_denied: "No write permission, no update.",
      upd_unsupported: "This browser does not let extensions access folders. Use update.bat instead.",
      upd_h: 'Every few hours the extension checks GitHub releases, downloads the archive, rewrites its own files and restarts. It needs to be shown the folder it is loaded from once, with writing allowed "on every visit". Nothing but the extension files is touched there.',
      upd_note: "New version",
      su_title: "Auto-update: two steps, once",
      su_lead: "After this the extension installs new versions on its own, like a regular program. Nothing else to set up.",
      su_s0: "First turn on folder access in {b}",
      su_s0_any: "First turn on folder access in the browser",
      su_s0_h: "This browser does not let extensions pick folders until one switch is on. Without it the extension cannot rewrite its own files.",
      su_s0_1: "Press the button below: the experiments page opens with the File System Access API row highlighted.",
      su_s0_2: "Pick Enabled in the dropdown next to it.",
      su_s0_3: "Press Relaunch at the bottom. After the restart come back to this tab.",
      su_s0_open: "Open the setting",
      su_s0_else: "If the button does nothing, paste the address next to it into the address bar. If the page has no such row, this browser does not support folder access at all and update.bat is what is left.",
      su_s1: "Show the extension its folder",
      su_s1_h: "The one it is loaded from: it holds manifest.json. When the browser asks whether files may be edited, say yes.",
      su_pick: "Pick the folder",
      su_repick: "Pick another folder",
      su_where: "Where is that folder?",
      su_ok1: "Folder linked:",
      su_s2: "Allow writing for good",
      su_s2_h: "The browser will show a box with three buttons. You need the middle one:",
      su_m1: "Allow this time",
      su_m2: "Allow on every visit",
      su_m3: "Don't allow",
      su_allow: "Allow",
      su_ok2: "Writing allowed.",
      su_done: "Done. You can close this tab, the rest is automatic.",
      su_checking: "Checking for a new version…",
      su_nudge: "Turn on auto-update",
      su_state_off: "Auto-update: not set up",
      su_state_on: "Auto-update: on",
      p_open: "All options",
      p_auth: "Trade login",
      p_auth_yes: "found, full queries",
      p_auth_no: "none, short queries",
      p_auth_unknown: "will check on first search",
      p_auth_off: "disabled in options",
      p_status_idle: "Queue is empty",
      p_status_q: "Queued:",
      p_paused: "paused"
    }
  };
  function lang(settings) {
    if (settings.uiLang === "ru" || settings.uiLang === "en") return settings.uiLang;
    return (navigator.language || "").toLowerCase().startsWith("ru") ? "ru" : "en";
  }

  // src/ui/options.html
  var options_default = '<!doctype html>\n<html lang="ru">\n<head>\n<meta charset="utf-8">\n<title>poe.ninja Price Tags</title>\n<link rel="stylesheet" href="ui.css">\n</head>\n<body>\n<main>\n  <header>\n    <h1>poe.ninja Price Tags</h1>\n    <p class="lead" data-i="lead"></p>\n  </header>\n\n  <section>\n    <h2 data-i="s_general"></h2>\n    <label class="row check"><input type="checkbox" id="enabled"><span data-i="enabled"></span></label>\n    <label class="row"><span data-i="uiLang"></span>\n      <select id="uiLang"><option value="auto" data-i="auto_site"></option><option value="ru">Русский</option><option value="en">English</option></select></label>\n    <label class="row"><span data-i="tradeLang"></span>\n      <select id="tradeLang"><option value="auto" data-i="auto_trade"></option><option value="ru">Русский (pathofexile2.com/ru)</option><option value="en">English</option></select></label>\n    <label class="row"><span data-i="displayCurrency"></span>\n      <select id="displayCurrency"><option value="auto" data-i="cur_auto"></option><option value="divine">Divine</option><option value="chaos">Chaos</option><option value="exalted">Exalted</option></select></label>\n    <label class="row check"><input type="checkbox" id="showPanel"><span data-i="showPanel"></span></label>\n    <label class="row check"><input type="checkbox" id="bgPresets"><span data-i="bgPresets"></span></label>\n    <p class="hint" data-i="bgPresets_h"></p>\n  </section>\n\n  <section>\n    <h2 data-i="s_pricing"></h2>\n    <label class="row"><span><span data-i="minRollPct"></span> <b id="minRollPctVal"></b></span>\n      <input type="range" id="minRollPct" min="50" max="100" step="5"></label>\n    <p class="hint" data-i="minRollPct_h"></p>\n    <label class="row"><span data-i="status"></span>\n      <select id="status"><option value="securable" data-i="st_securable"></option><option value="available" data-i="st_available"></option><option value="online" data-i="st_online"></option><option value="any" data-i="st_any"></option></select></label>\n    <label class="row"><span data-i="maxSteps"></span>\n      <select id="maxSteps"><option>2</option><option>3</option><option>4</option><option>5</option><option>6</option></select></label>\n    <p class="hint" data-i="maxSteps_h"></p>\n    <label class="row check"><input type="checkbox" id="refineUniques"><span data-i="refineUniques"></span></label>\n    <p class="hint" data-i="refineUniques_h"></p>\n    <label class="row check"><input type="checkbox" id="priceFlasks"><span data-i="priceFlasks"></span></label>\n    <label class="row check"><input type="checkbox" id="priceGems"><span data-i="priceGems"></span></label>\n    <label class="row check"><input type="checkbox" id="showAugments"><span data-i="showAugments"></span></label>\n  </section>\n\n  <section>\n    <h2 data-i="s_league"></h2>\n    <label class="row"><span data-i="leagueMode"></span>\n      <select id="leagueMode"><option value="auto" data-i="lg_auto"></option><option value="manual" data-i="lg_manual"></option></select></label>\n    <label class="row"><span data-i="leagueManual"></span><input type="text" id="leagueManual" placeholder="Standard"></label>\n    <p class="hint" data-i="league_h"></p>\n  </section>\n\n  <section>\n    <h2 data-i="s_limits"></h2>\n    <label class="row"><span data-i="limitUsage"></span>\n      <select id="limitUsage"><option value="0.4" data-i="lu_low"></option><option value="0.7" data-i="lu_mid"></option><option value="0.9" data-i="lu_high"></option></select></label>\n    <p class="hint" data-i="limitUsage_h"></p>\n    <label class="row check"><input type="checkbox" id="useSession"><span data-i="useSession"></span></label>\n    <p class="hint" data-i="useSession_h"></p>\n    <label class="row"><span data-i="cacheHours"></span>\n      <select id="cacheHours"><option value="1">1</option><option value="3">3</option><option value="6">6</option><option value="12">12</option><option value="24">24</option></select></label>\n    <div class="btns"><button id="clearCache" type="button" data-i="clearCache"></button><button id="clearAll" type="button" data-i="clearAll"></button><span id="msg"></span></div>\n  </section>\n  <section id="update">\n    <h2 data-i="s_update"></h2>\n    <p class="upd-line" id="updLine"></p>\n    <p class="upd-state" id="updState"></p>\n    <label class="row check"><input type="checkbox" id="autoUpdate"><span data-i="autoUpdate"></span></label>\n    <div class="btns"><button id="updAct" type="button"></button><button id="updCheck" type="button" data-i="upd_check"></button><button id="updForget" type="button" data-i="upd_forget"></button></div>\n    <p class="hint" data-i="upd_h"></p>\n  </section>\n</main>\n<script src="options.js" type="module"><\/script>\n<script src="update.js" type="module"><\/script>\n</body>\n</html>\n';

  // src/ui/ui.css
  var ui_default = ':root { color-scheme: dark; }\n* { box-sizing: border-box; }\nbody { margin: 0; background: #0c0f14; color: #d9dde3; font: 14px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }\nmain { max-width: 720px; margin: 0 auto; padding: 32px 24px 64px; }\nh1 { font-size: 22px; margin: 0 0 4px; color: #fff; }\nh2 { font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #9aa4b1; margin: 0 0 12px; font-weight: 600; }\n.lead { color: #9aa4b1; margin: 0 0 24px; }\nsection { border: 1px solid #1f2630; border-radius: 8px; padding: 16px 18px; margin-bottom: 16px; background: #10141b; }\n.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 7px 0; }\n.row > span { flex: 1 1 auto; }\n.row.check { justify-content: flex-start; gap: 10px; cursor: pointer; }\n.row.check > span { flex: 0 1 auto; }\nselect, input[type="text"] { background: #1a2029; color: #e6e9ee; border: 1px solid #2a313b; border-radius: 5px; padding: 6px 8px; font: inherit; min-width: 220px; max-width: 320px; }\ninput[type="range"] { width: 220px; accent-color: #f3d98b; }\ninput[type="checkbox"] { width: 16px; height: 16px; accent-color: #f3d98b; }\n.hint { color: #7d8794; font-size: 12.5px; margin: 0 0 8px; }\n.btns { display: flex; gap: 8px; align-items: center; margin-top: 12px; flex-wrap: wrap; }\nbutton { background: #1a2029; color: #e6e9ee; border: 1px solid #2a313b; border-radius: 5px; padding: 7px 12px; font: inherit; cursor: pointer; }\nbutton:hover { background: #232b36; }\n#msg { color: #8fd19e; font-size: 12.5px; }\nb { color: #f3d98b; }\n/* popup */\nbody.popup { width: 300px; }\nbody.popup main { padding: 14px 16px 16px; }\nbody.popup h1 { font-size: 15px; margin-bottom: 10px; }\nbody.popup select, body.popup input[type="range"] { min-width: 0; width: 130px; }\nbody.popup .status { color: #9aa4b1; font-size: 12.5px; margin: 8px 0 10px; }\n/* обновления */\nh1 small { font-size: 12px; color: #7d8794; font-weight: 400; margin-left: 6px; }\n.upd-line { margin: 0 0 6px; color: #c5ccd6; }\n.upd-state { margin: 0 0 6px; color: #8fd19e; min-height: 1.5em; }\n.upd-state.pnp-warn { color: #e0b65c; }\n#updAct { background: #3a2f12; border-color: #7a6226; color: #f3d98b; }\n#updAct:hover { background: #4a3c17; }\n[hidden] { display: none !important; }\n.upd-note { display: block; width: 100%; margin: 0 0 10px; background: #3a2f12; border-color: #7a6226; color: #f3d98b; font-size: 12.5px; }\n/* настройка автообновления */\nbody.setup main { max-width: 620px; padding-top: 48px; }\nbody.setup h1 { font-size: 24px; margin-bottom: 8px; }\n.step { display: flex; gap: 16px; align-items: flex-start; }\n.step-n { flex: 0 0 34px; height: 34px; border-radius: 50%; background: #3a2f12; border: 1px solid #7a6226; color: #f3d98b; font-weight: 700; font-size: 16px; display: flex; align-items: center; justify-content: center; }\n.step-b { flex: 1 1 auto; min-width: 0; }\n.step h3 { margin: 4px 0 6px; font-size: 16px; color: #fff; font-weight: 600; }\n.step.is-done .step-n { background: #16301f; border-color: #2f6b45; color: #8fd19e; }\n.step.is-off { opacity: 0.45; }\n.step-ok { color: #8fd19e; margin: 10px 0 0; min-height: 0; }\n.step-ok:empty { display: none; }\nbutton.primary { background: #3a2f12; border-color: #7a6226; color: #f3d98b; font-weight: 600; padding: 9px 18px; }\nbutton.primary:hover { background: #4a3c17; }\nbutton:disabled { opacity: 0.5; cursor: default; }\n.mock { display: inline-flex; flex-direction: column; gap: 6px; background: #f1f3f7; border-radius: 8px; padding: 10px; margin: 4px 0 2px; }\n.mock span { background: #d3e3fd; color: #1f2a44; border-radius: 16px; padding: 5px 22px; font-size: 12.5px; text-align: center; }\n.mock span.pick { outline: 3px solid #e0b65c; outline-offset: 1px; font-weight: 700; }\n.step.is-done .mock, #step2.is-done .hint { display: none; }\n.done { color: #8fd19e; font-size: 16px; margin: 20px 0 0; }\n#step0 .step-n { background: #3a1c12; border-color: #8a4a26; color: #f0a070; }\n.s0list { margin: 6px 0 10px; padding-left: 20px; color: #c5ccd6; }\n.s0list li { margin: 3px 0; }\n#flagUrl { background: #1a2029; border: 1px solid #2a313b; border-radius: 5px; padding: 6px 8px; font-size: 12.5px; user-select: all; }\n';

  // src/userscript/settingsUi.js
  var FIELDS = ["enabled", "uiLang", "tradeLang", "displayCurrency", "showPanel", "bgPresets", "minRollPct", "status", "maxSteps", "refineUniques", "priceFlasks", "priceGems", "showAugments", "leagueMode", "leagueManual", "limitUsage", "useSession", "cacheHours"];
  var EXTRA = {
    ru: { close: "Закрыть", lead: "Ценники на предметах в билдах poe.ninja. Скрипт обновляется сам через менеджер скриптов.", ver: "версия", enabled: "Скрипт включён" },
    en: { close: "Close", lead: "Price tags on items in poe.ninja builds. The script updates itself through the userscript manager.", ver: "version", enabled: "Script enabled" }
  };
  var host = null;
  function build() {
    const doc = new DOMParser().parseFromString(options_default, "text/html");
    doc.querySelector("#update")?.remove();
    doc.querySelectorAll("script").forEach((s) => s.remove());
    const css = ui_default.replace(/:root\b/g, ":host").replace(/(^|\})\s*body\b/g, "$1 .pnp-body");
    host = document.createElement("div");
    host.id = "pnp-settings-host";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `<style>${css}
    :host { all: initial; }
    .pnp-back { position: fixed; inset: 0; z-index: 2147483646; background: rgba(0, 0, 0, 0.6); display: flex; align-items: flex-start; justify-content: center; overflow: auto; padding: 32px 12px; }
    .pnp-body { position: relative; width: min(760px, 100%); border-radius: 10px; border: 1px solid #2a313b; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6); }
    .pnp-body main { padding: 24px 24px 28px; }
    .pnp-x { position: absolute; top: 14px; right: 14px; }
  </style><div class="pnp-back"><div class="pnp-body"><button type="button" class="pnp-x"></button>${doc.querySelector("main").outerHTML}</div></div>`;
    const $ = (id) => root.getElementById(id);
    let settings = { ...DEFAULTS };
    const fill = () => {
      const l = lang(settings);
      const L = S[l];
      const X = EXTRA[l];
      for (const f of FIELDS) {
        const e = $(f);
        if (!e) continue;
        if (e.type === "checkbox") e.checked = !!settings[f];
        else e.value = String(settings[f]);
      }
      $("minRollPctVal").textContent = `${settings.minRollPct}%`;
      $("leagueManual").disabled = settings.leagueMode !== "manual";
      for (const e of root.querySelectorAll("[data-i]")) {
        const v = X[e.dataset.i] ?? L[e.dataset.i];
        if (v !== void 0) e.textContent = v;
      }
      root.querySelector(".lead").textContent = `${X.lead} (${X.ver} ${chrome.runtime.getManifest().version})`;
      root.querySelector(".pnp-x").textContent = X.close;
    };
    root.addEventListener("change", async (e) => {
      const f = e.target.id;
      if (!FIELDS.includes(f)) return;
      let val;
      if (e.target.type === "checkbox") val = e.target.checked;
      else if (typeof DEFAULTS[f] === "number") val = Number(e.target.value);
      else val = e.target.value.trim();
      settings = await saveSettings({ [f]: val });
      fill();
    });
    root.addEventListener("input", (e) => {
      if (e.target.id === "minRollPct") $("minRollPctVal").textContent = `${e.target.value}%`;
    });
    for (const id of ["clearCache", "clearAll"]) {
      $(id).addEventListener("click", async () => {
        const r = await chrome.runtime.sendMessage({ type: id });
        $("msg").textContent = `${S[lang(settings)].cleared} ${r?.removed ?? 0}`;
        setTimeout(() => {
          $("msg").textContent = "";
        }, 3e3);
      });
    }
    root.querySelector(".pnp-x").addEventListener("click", closeSettings);
    root.querySelector(".pnp-back").addEventListener("mousedown", (e) => {
      if (e.target.classList.contains("pnp-back")) closeSettings();
    });
    host.refresh = async () => {
      settings = await loadSettings();
      fill();
    };
  }
  async function openSettings() {
    if (!host) build();
    await host.refresh();
    if (!host.isConnected) document.documentElement.appendChild(host);
  }
  function closeSettings() {
    host?.remove();
  }

  // src/userscript/main.js
  var pageWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
  if (!pageWindow.__pnpUserscript) {
    pageWindow.__pnpUserscript = true;
    let settings = { ...DEFAULTS };
    const ready = loadSettings().then((s) => {
      settings = s;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes.settings) settings = { ...DEFAULTS, ...changes.settings.newValue || {} };
    });
    const env = {
      fetch: platformFetch,
      storage: dataStore,
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      hidden: () => document.hidden
    };
    const service = new PriceService({ env, getSettings: () => settings, ready });
    setPortHandler((port) => service.connect(port));
    setMessageHandler((msg) => {
      if (msg?.type === "clearCache") return service.clearPriceCache().then((n) => ({ ok: true, removed: n }));
      if (msg?.type === "clearAll") return service.clearAllData().then((n) => ({ ok: true, removed: n }));
      if (msg?.type === "openOptions" || msg?.type === "openSetup") {
        openSettings();
        return { ok: true };
      }
      if (msg?.type === "openTrade") {
        const url = `${(GAMES[msg.game] || GAMES.poe2).trade.origin}/trade`;
        try {
          GM_openInTab(url, { active: true });
        } catch {
          window.open(url, "_blank", "noopener");
        }
        return { ok: true };
      }
      if (msg?.type === "getStatus") return { ...service.status(), ports: service.ports.size };
      return void 0;
    });
    try {
      GM_addStyle(content_default);
    } catch {
      const st = document.createElement("style");
      st.textContent = content_default;
      document.head.appendChild(st);
    }
    const bridge = /(^|\.)mobalytics\.gg$/.test(location.hostname) ? bridge_mobalytics_default : bridge_default;
    try {
      GM_addElement("script", { textContent: bridge });
    } catch {
      const sc = document.createElement("script");
      sc.textContent = bridge;
      (document.head || document.documentElement).appendChild(sc);
      sc.remove();
    }
    try {
      ready.then(() => GM_registerMenuCommand(S[lang(settings)].p_open, openSettings));
    } catch {
    }
  }

  // src/content/content.js
  (() => {
    if (window.__pnpContent) return;
    window.__pnpContent = true;
    const MOBA = /(^|\.)mobalytics\.gg$/.test(location.hostname);
    const GAME_RE = MOBA ? /^\/(?:([a-z]{2})(?:-[a-z]{2,4})?\/)?(poe-2)\// : /^\/(?:([a-z]{2})(?:-[a-z]{2,4})?\/)?(poe2|poe1)\//;
    const T = {
      ru: {
        title: "Цена билда",
        priced: "оценено",
        of: "из",
        queue: "в очереди",
        wait: "жду лимит трейда",
        paused: "пауза",
        pause: "Пауза",
        resume: "Продолжить",
        recalc: "Пересчитать",
        options: "Настройки",
        none: "нет лотов",
        err: "ошибка",
        src_trade: "Трейд",
        src_ninja: "Экономика poe.ninja",
        src_exchange: "Обменник (poe.ninja)",
        listings: "лотов",
        matched: "модов в запросе",
        step: "ступень",
        cheapest: "Дешёвые лоты",
        relaxed: "Точных аналогов нет, запрос ослаблен: цена — нижняя граница.",
        propsOnly: "Сравнение только по базе и свойствам (урон, защита).",
        modsHdr: "Моды по убыванию важности",
        augHdr: "В гнёздах",
        click: "Клик по ценнику откроет этот поиск на трейде.",
        clickNinja: "Этот предмет торгуется в обменнике, а не на трейде. Клик откроет его страницу в экономике poe.ninja.",
        ninjaPrice: "poe.ninja (любой ролл)",
        league: "Лига цен",
        leagueSub: "лига персонажа закрыта, цены взяты из",
        searching: "ищу",
        fetching: "читаю лоты",
        queued: "в очереди",
        e_auth: "Трейд не пустил. Войди на pathofexile2.com и включи «Использовать мою сессию» в настройках.",
        e_network: "Нет связи с трейдом.",
        e_ratelimit: "GGG притормозил запросы, жду.",
        e_query: "Трейд не понял запрос.",
        e_error: "Что-то сломалось.",
        upd: "Вышла версия",
        updGo: "обновить",
        login: "Открыть трейд и войти",
        noneShort: "нет лотов",
        noneLong: "На трейде сейчас нет ничего похожего даже после ослабления запроса. Ссылка откроет самый мягкий вариант поиска.",
        noTrade: "Лотов с такими роллами на трейде сейчас нет. Показана цена poe.ninja за любой ролл, клик откроет все лоты этого уника.",
        thin: "Лотов с такими модами всего один-два, цена ненадёжная.",
        guest: "Вход на сайте трейда не найден: трейд пропускает только короткие запросы (база и до пяти модов), оценка грубее. Сам сайт трейда тоже показывает поиск только после входа. Войди на pathofexile2.com в этом браузере и нажми «Пересчитать».",
        total_hint: "Сумма по всем найденным предметам, включая второй набор оружия.",
        others: "другие пресеты",
        noPrice: "Цены нет",
        collapse: "Свернуть",
        sockets: "руны и ядра"
      },
      en: {
        title: "Build cost",
        priced: "priced",
        of: "of",
        queue: "queued",
        wait: "waiting for trade limit",
        paused: "paused",
        pause: "Pause",
        resume: "Resume",
        recalc: "Recalculate",
        options: "Options",
        none: "no listings",
        err: "error",
        src_trade: "Trade",
        src_ninja: "poe.ninja economy",
        src_exchange: "Currency exchange (poe.ninja)",
        listings: "listings",
        matched: "mods in query",
        step: "level",
        cheapest: "Cheapest listings",
        relaxed: "No exact matches, query relaxed: the price is a lower bound.",
        propsOnly: "Compared by base and properties only (damage, defences).",
        modsHdr: "Mods by importance",
        augHdr: "Socketed",
        click: "Click the tag to open this search on trade.",
        clickNinja: "This item is traded on the currency exchange, not on trade. Click to open its poe.ninja economy page.",
        ninjaPrice: "poe.ninja (any roll)",
        league: "Price league",
        leagueSub: "character league is closed, prices from",
        searching: "searching",
        fetching: "reading listings",
        queued: "queued",
        e_auth: 'Trade refused. Log in to pathofexile2.com and enable "Use my session" in options.',
        e_network: "Cannot reach trade.",
        e_ratelimit: "GGG throttled requests, waiting.",
        e_query: "Trade rejected the query.",
        e_error: "Something broke.",
        upd: "New version",
        updGo: "update",
        login: "Open trade to log in",
        noneShort: "no listings",
        noneLong: "Nothing similar on trade right now, even after relaxing the query. The link opens the loosest search.",
        noTrade: "No listings with these rolls on trade right now. This is the poe.ninja price for any roll; click to see every listing of this unique.",
        thin: "Only one or two listings match, the price is shaky.",
        guest: "No trade site login found: trade only accepts short queries (base plus up to five mods), so estimates are rougher. The trade site itself also shows searches only after login. Log in to pathofexile2.com in this browser and hit Recalculate.",
        total_hint: "Sum of every item found, including the second weapon set.",
        others: "other presets",
        noPrice: "No price",
        collapse: "Collapse",
        sockets: "runes and cores"
      }
    };
    let settings = null;
    let port = null;
    let game = null;
    let uiLang = "en";
    const items = /* @__PURE__ */ new Map();
    let focus = null;
    let focusSig = "";
    let ctx = null;
    let href = location.href;
    let status = { queued: 0, paused: false };
    let waitInfo = null;
    let panel = null;
    let tip = null;
    let renderTimer = null;
    let collapsed = false;
    const t = (k) => (T[uiLang] || T.en)[k] || k;
    function detectUiLang() {
      if (settings && settings.uiLang !== "auto") return settings.uiLang;
      const m = GAME_RE.exec(location.pathname);
      if (m && m[1]) return m[1] === "ru" ? "ru" : "en";
      return (navigator.language || "").toLowerCase().startsWith("ru") ? "ru" : "en";
    }
    function connect() {
      try {
        port = chrome.runtime.connect({ name: "pnp" });
      } catch {
        port = null;
        return;
      }
      port.onMessage.addListener(onPortMessage);
      port.onDisconnect.addListener(() => {
        port = null;
        setTimeout(() => {
          if (!chrome.runtime?.id) return;
          connect();
          focusSig = "";
          for (const it of items.values()) if (!it.result || ["queued", "pending"].includes(it.result.status)) {
            it.sent = false;
          }
          flush();
        }, 1500);
      });
    }
    function post(msg) {
      try {
        port?.postMessage(msg);
        return !!port;
      } catch {
        return false;
      }
    }
    function onPortMessage(msg) {
      if (msg.type === "hello") {
        settings = msg.settings;
        uiLang = detectUiLang();
        status = msg;
        flush();
        scheduleRender();
      } else if (msg.type === "update") {
        const it = items.get(msg.uid);
        if (!it) return;
        it.result = { ...it.result && msg.result.status === "pending" ? it.result : {}, ...msg.result };
        scheduleRender();
      } else if (msg.type === "status") {
        status = msg;
        if (!msg.queued) waitInfo = null;
        scheduleRender();
      } else if (msg.type === "wait") {
        waitInfo = { until: Date.now() + msg.ms, kind: msg.kind, reason: msg.reason };
        scheduleRender();
      } else if (msg.type === "resetDone") {
        for (const it of items.values()) {
          it.sent = false;
          it.result = null;
        }
        focusSig = "";
        flush();
        scheduleRender();
      }
    }
    function flush() {
      if (!port || !settings || !game) return;
      if (!settings.enabled) return;
      if (focus) {
        const sig = [...focus].sort().join("|");
        if (sig !== focusSig && post({ type: "focus", uids: [...focus] })) focusSig = sig;
      }
      for (const [uid, it] of items) {
        if (it.sent) continue;
        if (focus && !focus.has(uid) && settings.bgPresets === false) continue;
        if (post({ type: "price", game, uid, item: it.raw, ctx: { ...ctx || {}, uiLang } })) it.sent = true;
      }
    }
    const realWindow = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
    const fromThisPage = (e) => e.source === window || e.source === realWindow;
    window.addEventListener("message", (e) => {
      if (!fromThisPage(e) || !e.data || e.data.source !== "pnp-bridge" || e.data.type !== "items") return;
      const d = e.data;
      if (d.href !== href) {
        href = d.href;
        resetPage();
      }
      game = d.game;
      if (d.ctx) ctx = d.ctx;
      for (const { uid, item } of d.items) if (!items.has(uid)) items.set(uid, { raw: item, result: null, sent: false });
      for (const { uid, item } of d.bg || []) if (!items.has(uid)) items.set(uid, { raw: item, result: null, sent: false, bg: true });
      if (Array.isArray(d.focus)) focus = new Set(d.focus);
      uiLang = detectUiLang();
      flush();
      scheduleRender();
    });
    function resetPage() {
      for (const uid of items.keys()) post({ type: "forget", uid });
      items.clear();
      ctx = null;
      waitInfo = null;
      focus = null;
      focusSig = "";
      document.querySelectorAll(".pnp-badge").forEach((b) => b.remove());
      hideTip();
    }
    function num(v) {
      if (v >= 100) return String(Math.round(v));
      if (v >= 10) return String(Math.round(v * 10) / 10);
      return String(Math.round(v * 100) / 100);
    }
    function money(value, rates) {
      if (value === void 0 || value === null || !isFinite(value)) return null;
      const mode = settings?.displayCurrency || "auto";
      const ex = rates?.exalted;
      const ch = rates?.chaos;
      if (mode === "divine" || mode === "auto" && value >= 0.95 || !ex && !ch) return { text: `${num(value)} div`, tier: value >= 100 ? 4 : value >= 10 ? 3 : value >= 1 ? 2 : 1 };
      if ((mode === "chaos" || mode === "auto" && ch && value * ch >= 1) && ch) return { text: `${num(value * ch)} c`, tier: value >= 1 ? 2 : 1 };
      if (ex) {
        const v = value * ex;
        return { text: v < 0.1 ? "<0.1 ex" : `${num(v)} ex`, tier: value >= 1 ? 2 : 0 };
      }
      return { text: `${num(value)} div`, tier: 1 };
    }
    function allMoney(value, rates) {
      if (value === void 0 || value === null) return "";
      const parts = [`${num(value)} div`];
      if (rates?.chaos) parts.push(`${num(value * rates.chaos)} c`);
      if (rates?.exalted) parts.push(`${num(value * rates.exalted)} ex`);
      return parts.join(" · ");
    }
    function badgeFor(img) {
      const uid = img.dataset.pnpUid;
      const it = items.get(uid);
      const isGemRow = it && Number(it.raw.frameType) === 4;
      let host2;
      let inline = false;
      let place = "";
      if (isGemRow && MOBA) {
        const row = img.closest("[data-socket-gem-slug]");
        if (row && row.children.length > 1) {
          host2 = row;
          inline = true;
          place = "pnp-inline pnp-end";
        } else {
          host2 = img.parentElement?.parentElement || img.parentElement;
          place = "pnp-side";
        }
      } else if (isGemRow) {
        host2 = img.parentElement?.parentElement || img.parentElement;
        inline = true;
        place = "pnp-inline";
      } else {
        host2 = img.parentElement;
        if (MOBA) place = "pnp-top";
      }
      if (!host2) return null;
      let b = null;
      for (const c of host2.children) if (c.classList?.contains("pnp-badge")) {
        b = c;
        break;
      }
      if (!b) {
        b = document.createElement("span");
        b.className = "pnp-badge" + (place ? ` ${place}` : "");
        b.dataset.place = place;
        if (!inline && getComputedStyle(host2).position === "static") host2.style.position = "relative";
        b.addEventListener("click", (ev) => {
          const r = items.get(b.dataset.uid)?.result;
          if (r?.link) {
            ev.preventDefault();
            ev.stopPropagation();
            if (r.linkKind !== "ninja") post({ type: "userSearch", game });
            window.open(r.link, "_blank", "noopener");
          }
        });
        b.addEventListener("mouseenter", () => showTip(b));
        b.addEventListener("mouseleave", hideTip);
        for (const evName of ["mousedown", "mouseup", "pointerdown"]) b.addEventListener(evName, (ev) => ev.stopPropagation());
        host2.appendChild(b);
      }
      b.dataset.uid = uid;
      return b;
    }
    function paintBadge(b, it) {
      const r = it?.result;
      let text = "";
      let cls = "pnp-s-wait";
      let hidden = false;
      if (!r || r.status === "queued") text = "···";
      else if (r.status === "skip") hidden = true;
      else if (r.status === "pending" && r.value === void 0) {
        text = r.progress ? `${r.progress.step}/${r.progress.of}` : "···";
        cls = "pnp-s-work";
      } else if (r.status === "none") {
        text = t("noneShort");
        cls = "pnp-s-none";
      } else if (r.status === "error" && r.value === void 0) {
        text = "!";
        cls = "pnp-s-err";
      } else {
        const m = money(r.value, r.rates);
        if (!m) {
          text = "—";
          cls = "pnp-s-none";
        } else {
          text = (r.noTrade ? "~ " : r.relaxed ? "≥ " : "") + m.text;
          cls = `pnp-s-done pnp-t${m.tier}` + (r.status === "pending" ? " pnp-refining" : "") + (r.noTrade ? " pnp-notrade" : "");
        }
      }
      if (it?.raw && Number(it.raw.frameType) === 4 && (!r || r.status !== "done")) hidden = true;
      b.style.display = hidden ? "none" : "";
      if (b.textContent !== text) b.textContent = text;
      const full = "pnp-badge " + (b.dataset.place ? `${b.dataset.place} ` : "") + cls + (r?.link ? " pnp-link" : "");
      if (b.className !== full) b.className = full;
    }
    function scheduleRender() {
      if (!renderTimer) renderTimer = setTimeout(render, 120);
    }
    function render() {
      renderTimer = null;
      if (!settings || !settings.enabled || !GAME_RE.test(location.pathname)) {
        document.querySelectorAll(".pnp-badge").forEach((b) => b.remove());
        panel?.remove();
        panel = null;
        return;
      }
      const live = /* @__PURE__ */ new Set();
      for (const img of document.querySelectorAll("img[data-pnp-uid]")) {
        const it = items.get(img.dataset.pnpUid);
        if (!it) continue;
        const b = badgeFor(img);
        if (b) {
          paintBadge(b, it);
          live.add(b);
        }
      }
      document.querySelectorAll(".pnp-badge").forEach((b) => {
        if (!live.has(b)) b.remove();
      });
      renderPanel();
      if (waitInfo && waitInfo.until > Date.now() && status.queued) setTimeout(scheduleRender, 1e3);
    }
    function el(tag, cls, text) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text !== void 0) e.textContent = text;
      return e;
    }
    function showTip(b) {
      const it = items.get(b.dataset.uid);
      const r = it?.result;
      if (!r) return;
      hideTip();
      tip = el("div", "pnp-tip");
      tip.appendChild(el("div", "pnp-tip-title", r.title || it.raw.typeLine || ""));
      if (r.value !== void 0) tip.appendChild(el("div", "pnp-tip-price", (r.relaxed ? "≥ " : "") + allMoney(r.value, r.rates)));
      else if (r.status === "none") tip.appendChild(el("div", "pnp-tip-price pnp-dim", t("none")));
      const src = r.source ? t(`src_${r.source}`) : "";
      if (r.source === "trade" && r.total !== void 0) {
        tip.appendChild(el("div", "pnp-tip-line", `${src}: ${r.total} ${t("listings")}, ${t("matched")}: ${r.used}/${r.of}, ${t("step")} ${r.step}/${r.steps}`));
        if (r.propsOnly) tip.appendChild(el("div", "pnp-tip-note", t("propsOnly")));
        else if (r.relaxed) tip.appendChild(el("div", "pnp-tip-note", t("relaxed")));
        if (r.rows?.length) tip.appendChild(el("div", "pnp-tip-line", `${t("cheapest")}: ` + r.rows.slice(0, 6).map((x) => `${x.amount} ${x.currency}`).join(", ")));
      } else if (src) tip.appendChild(el("div", "pnp-tip-line", src));
      if (r.status === "pending") tip.appendChild(el("div", "pnp-tip-line pnp-dim", r.progress ? `${t(r.progress.stage === "fetch" ? "fetching" : "searching")} ${r.progress.step}/${r.progress.of}…` : `${t("queued")}…`));
      if (r.status === "queued") tip.appendChild(el("div", "pnp-tip-line pnp-dim", `${t("queued")}…`));
      if (r.ninjaValue !== void 0 && r.source !== "ninja") tip.appendChild(el("div", "pnp-tip-line", `${t("ninjaPrice")}: ${allMoney(r.ninjaValue, r.rates)}`));
      if (r.error) tip.appendChild(el("div", "pnp-tip-note pnp-warn", t(`e_${r.error}`) + (r.message && r.error !== "auth" ? ` (${r.message})` : "")));
      if (r.mods?.length) {
        tip.appendChild(el("div", "pnp-tip-hdr", t("modsHdr")));
        const ul = el("div", "pnp-tip-mods");
        r.mods.slice(0, 9).forEach((m, i) => ul.appendChild(el("div", r.used !== void 0 && r.source === "trade" && i >= r.used ? "pnp-dim" : "", m.text)));
        tip.appendChild(ul);
      }
      const aug = (r.augments || []).filter((a) => a.value !== null);
      if (aug.length) {
        tip.appendChild(el("div", "pnp-tip-hdr", t("augHdr")));
        for (const a of aug) tip.appendChild(el("div", "pnp-tip-line", `${a.name} — ${money(a.value, r.rates)?.text || ""}`));
      }
      if (r.noTrade) tip.appendChild(el("div", "pnp-tip-note pnp-warn", t("noTrade")));
      if (r.status === "none") tip.appendChild(el("div", "pnp-tip-note pnp-warn", t("noneLong")));
      if (r.thin) tip.appendChild(el("div", "pnp-tip-note", t("thin")));
      if (r.tier === "guest" && r.source === "trade") tip.appendChild(el("div", "pnp-tip-note", t("guest")));
      if (r.substituted) tip.appendChild(el("div", "pnp-tip-note", `${t("leagueSub")} ${r.league}.`));
      if (r.link) tip.appendChild(el("div", "pnp-tip-foot", t(r.linkKind === "ninja" ? "clickNinja" : "click")));
      document.body.appendChild(tip);
      const br = b.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();
      let left = br.left + br.width / 2 - tr.width / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - tr.width - 8));
      let top = br.bottom + 8;
      if (top + tr.height > window.innerHeight - 8) top = Math.max(8, br.top - tr.height - 8);
      tip.style.left = `${left + window.scrollX}px`;
      tip.style.top = `${top + window.scrollY}px`;
    }
    function hideTip() {
      tip?.remove();
      tip = null;
    }
    function renderPanel() {
      if (!settings.showPanel || !items.size) {
        panel?.remove();
        panel = null;
        return;
      }
      if (!panel) {
        panel = el("div", "pnp-panel");
        panel.innerHTML = '<div class="pnp-p-head"><span class="pnp-p-title"></span><button class="pnp-p-min" type="button"></button></div><div class="pnp-p-body"><div class="pnp-p-total"></div><div class="pnp-p-sub"></div><div class="pnp-p-status"></div><div class="pnp-p-league"></div><div class="pnp-p-note"></div><button type="button" class="pnp-p-login" data-a="login"></button><button type="button" class="pnp-p-login pnp-p-upd"></button><div class="pnp-p-btns"><button type="button" data-a="pause"></button><button type="button" data-a="recalc"></button><button type="button" data-a="options"></button></div></div>';
        panel.querySelector(".pnp-p-min").addEventListener("click", () => {
          collapsed = !collapsed;
          scheduleRender();
        });
        panel.querySelector(".pnp-p-login").addEventListener("click", () => chrome.runtime.sendMessage({ type: "openTrade", game }));
        panel.querySelector(".pnp-p-upd").addEventListener("click", () => chrome.runtime.sendMessage({ type: status.upd?.setup ? "openOptions" : "openSetup" }));
        panel.querySelector(".pnp-p-btns").addEventListener("click", (ev) => {
          const a = ev.target?.dataset?.a;
          if (a === "pause") post({ type: "pause", value: !status.paused });
          else if (a === "recalc") post({ type: "reset" });
          else if (a === "options") chrome.runtime.sendMessage({ type: "openOptions" });
        });
        document.body.appendChild(panel);
      }
      let total = 0;
      let priced = 0;
      let count = 0;
      let rates = null;
      let league = null;
      let sub = false;
      let err = null;
      let sockets = 0;
      let guest = false;
      let other = 0;
      let otherDone = 0;
      for (const [uid, it] of items) {
        const r = it.result;
        if (focus && !focus.has(uid)) {
          if (it.sent && r?.status !== "skip") {
            other++;
            if (r && ["done", "none", "error"].includes(r.status)) otherDone++;
          }
          continue;
        }
        if (!r || r.status === "skip") continue;
        count++;
        if (r.rates) rates = r.rates;
        if (r.league) {
          league = r.league;
          sub = sub || !!r.substituted;
        }
        if (r.error && r.value === void 0) err = r.error;
        if (r.tier === "guest" && r.source === "trade") guest = true;
        if (r.value !== void 0 && isFinite(r.value)) {
          total += r.value;
          priced++;
        }
        for (const a of r.augments || []) if (a.value) sockets += a.value;
      }
      panel.classList.toggle("pnp-collapsed", collapsed);
      panel.querySelector(".pnp-p-title").textContent = collapsed ? money(total + sockets, rates)?.text || t("title") : t("title");
      panel.querySelector(".pnp-p-min").textContent = collapsed ? "▴" : "▾";
      panel.querySelector(".pnp-p-min").title = t("collapse");
      const tot = panel.querySelector(".pnp-p-total");
      tot.textContent = money(total + sockets, rates)?.text || "—";
      tot.title = t("total_hint");
      panel.querySelector(".pnp-p-sub").textContent = `${allMoney(total + sockets, rates)}${sockets ? ` (${t("sockets")}: ${money(sockets, rates)?.text})` : ""}`;
      let st = `${t("priced")} ${priced} ${t("of")} ${count}`;
      if (status.paused) st += ` · ${t("paused")}`;
      else if (status.queued) {
        st += ` · ${t("queue")}: ${status.queued}`;
        const left = waitInfo ? Math.ceil((waitInfo.until - Date.now()) / 1e3) : 0;
        if (left > 1) st += ` · ${t("wait")} ${left}s`;
      }
      if (other) st += ` · ${t("others")}: ${otherDone}/${other}`;
      const ps = panel.querySelector(".pnp-p-status");
      ps.textContent = st;
      const reason = status.haltReason || err;
      ps.title = reason ? t(`e_${reason}`) : "";
      ps.classList.toggle("pnp-warn", !!reason);
      if (reason) ps.textContent = `${st} · ${t(`e_${reason}`)}`;
      panel.querySelector(".pnp-p-league").textContent = league ? `${t("league")}: ${league}${sub ? ` (${t("leagueSub")} ${league})` : ""}` : "";
      const note = panel.querySelector(".pnp-p-note");
      note.textContent = guest ? t("guest") : "";
      note.style.display = guest ? "" : "none";
      const lg = panel.querySelector(".pnp-p-login");
      lg.textContent = t("login");
      lg.style.display = guest && settings.useSession ? "" : "none";
      const needUpd = ["need-folder", "need-permission", "available"].includes(status.upd?.state);
      const ub = panel.querySelector(".pnp-p-upd");
      ub.textContent = needUpd ? `${t("upd")} ${status.upd.latest}: ${t("updGo")}` : "";
      ub.style.display = needUpd ? "" : "none";
      panel.querySelector('[data-a="pause"]').textContent = status.paused ? t("resume") : t("pause");
      panel.querySelector('[data-a="recalc"]').textContent = t("recalc");
      panel.querySelector('[data-a="options"]').textContent = t("options");
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !changes.settings) return;
      const prev = settings;
      settings = { ...settings || {}, ...changes.settings.newValue || {} };
      uiLang = detectUiLang();
      const keys = ["minRollPct", "status", "leagueMode", "leagueManual", "maxSteps", "refineUniques", "priceFlasks", "priceGems", "tradeLang", "enabled", "showAugments", "bgPresets"];
      if (prev && keys.some((k) => prev[k] !== settings[k])) {
        for (const it of items.values()) {
          it.sent = false;
          it.result = null;
        }
        flush();
      }
      scheduleRender();
    });
    new MutationObserver(() => scheduleRender()).observe(document.documentElement, { childList: true, subtree: true });
    setInterval(() => {
      post({ type: "ping" });
    }, 2e4);
    connect();
    window.postMessage({ source: "pnp-content", type: "rescan" }, location.origin);
  })();
})();
