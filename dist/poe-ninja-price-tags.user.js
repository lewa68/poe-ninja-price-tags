// ==UserScript==
// @name         poe.ninja Price Tags
// @name:ru      poe.ninja Price Tags: цены на предметы в билдах poe.ninja и Mobalytics
// @namespace    https://github.com/lewa68/poe-ninja-price-tags
// @version      0.4.2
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
      getManifest: () => ({ name: "poe.ninja Price Tags", version: true ? "0.4.2" : "0.0.0" })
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
        out[k] = (v || []).map((s) => ({ id: s.id, typeLine: s.typeLine, baseType: s.baseType, icon: s.icon, frameType: s.frameType, frameTypeId: s.frameTypeId, support: s.support }));
      } else if (k === 'mods' && v && typeof v === 'object') {
        continue; // внутренние идентификаторы статов расширению не нужны
      } else out[k] = v;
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
    return value >= 0 ? Math.floor(t) : Math.ceil(t);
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
          await this.env.sleep(Math.min(w, 5e3));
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
        const types = [...n.exchangeTypes];
        const worker = async () => {
          for (; ; ) {
            const type = types.shift();
            if (!type) return;
            try {
              const url = `${n.apiBase}${n.exchangePath}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(type)}`;
              const j = await this.getJson(url, `eco:${this.game.id}:x:${league}:${type}`);
              const names = new Map((j.items || []).map((i) => [i.id, i]));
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
        return { byName, find, rates, primary, coreRates };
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
  var LEGACY_NAME_RE = /^(legacy of |наследие )/i;
  var LEGACY_HINT_RE = /aldur.s legacy|наследие альдура/i;
  function legacyKeys(d) {
    const keys = /* @__PURE__ */ new Set();
    for (const s of d.socketedItems || []) {
      const name = stripMarkup(s.typeLine || s.baseType || s.name || "");
      if (LEGACY_HINT_RE.test(name)) continue;
      let hint = LEGACY_NAME_RE.test(name);
      if (!hint) {
        try {
          hint = LEGACY_HINT_RE.test(JSON.stringify([s.properties, s.descrText, s.secDescrText, s.limit, s.requirements]));
        } catch {
          hint = false;
        }
      }
      if (!hint) continue;
      for (const raw of s.explicitMods || []) {
        for (const part of stripMarkup(raw).split(/\n/)) {
          const line = part.replace(/^[^:\d+\-−–%]{2,40}:\s+/, "").trim();
          if (line) keys.add(normalizeLine(line).key);
        }
      }
    }
    return keys;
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
          mods.push(mod);
        }
      }
    }
    const legacy = kind !== "currency" && kind !== "gem" ? legacyKeys(d) : /* @__PURE__ */ new Set();
    if (legacy.size) {
      const lines = (d.runeMods && d.runeMods.length ? d.runeMods : []).flatMap((l) => stripMarkup(l).split(/\n/)).map((l) => l.trim()).filter(Boolean);
      const seen = /* @__PURE__ */ new Set();
      for (const line of lines) {
        const key = normalizeLine(line).key;
        if (!legacy.has(key) || seen.has(key)) continue;
        seen.add(key);
        const m = dataIndex.match(line, ["rune"], preferLocal);
        if (!m) continue;
        mods.push({ text: line, source: "rune", ids: m.ids, values: m.values, value: scalarValue(m.values), negated: !!m.negated, enText: enIndex.textOf(m.ids[0]) || line, must: true });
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
    const augments = (d.socketedItems || []).filter((s) => rarityOf(s) === "currency").map((s) => ({ name: s.typeLine || s.baseType, icon: s.icon }));
    return {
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
      support: !!d.support,
      lineage: (!!d.pnpLineage || /LineageSupports|Lineage|Родов/i.test(d.properties?.[0]?.name || "")) && !!d.support,
      tagsText
    };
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
  function collectFilters(item, build2, pct, hasStat) {
    const out = [];
    let ele = 0, chaos = 0;
    const resTexts = [];
    for (const m of item.mods) {
      if (!m.ids.length || m.inProps) continue;
      const en = m.enText.replace(/\s*\(Local\)\s*$/i, "");
      if (m.source !== "implicit" && m.value !== null) {
        if (RES_RE.fire.test(en) || RES_RE.cold.test(en) || RES_RE.lightning.test(en)) {
          ele += m.value;
          resTexts.push(m.text);
          continue;
        }
        if (RES_RE.all.test(en)) {
          ele += m.value * 3;
          resTexts.push(m.text);
          continue;
        }
        if (RES_RE.chaos.test(en)) {
          chaos += m.value;
          resTexts.push(m.text);
          continue;
        }
        const h = en.match(RES_RE.hybrid);
        if (h) {
          for (const part of [h[1], h[2]]) {
            if (part.toLowerCase() === "chaos") chaos += m.value;
            else ele += m.value;
          }
          resTexts.push(m.text);
          continue;
        }
      }
      const weight = m.must ? MUST_WEIGHT : modWeight(en, build2) * (m.source === "implicit" ? 0.5 : 1);
      const twin = m.value !== null ? out.find((f) => f.source === m.source && f.value !== null && !f.fixed === !m.fixed && f.ids.join() === m.ids.join()) : null;
      if (twin) {
        twin.value += m.value;
        twin.text += ` + ${m.text}`;
        twin.weight = Math.max(twin.weight, weight);
        continue;
      }
      out.push({ ids: m.ids, value: m.value, negated: m.negated, weight, text: m.text, source: m.source, fixed: m.fixed, must: !!m.must });
    }
    if (ele > 0) {
      const id = "pseudo.pseudo_total_elemental_resistance";
      if (hasStat(id)) out.push({ ids: [id], value: ele, weight: Math.round(Math.min(7.5, 3 + ele / 22) * 100) / 100, text: `+${ele}% total Elemental Resistance`, source: "pseudo", pseudo: "ele" });
    }
    if (chaos > 0) {
      const id = "pseudo.pseudo_total_chaos_resistance";
      if (hasStat(id)) out.push({ ids: [id], value: chaos, weight: Math.round(Math.min(7, 3.5 + chaos / 12) * 100) / 100, text: `+${chaos}% total Chaos Resistance`, source: "pseudo", pseudo: "chaos" });
    }
    out.sort((a, b) => b.weight - a.weight);
    return out.filter((f) => f.weight >= MIN_WEIGHT).slice(0, MAX_FILTERS);
  }
  function statGroups(required, optional, optionalMin, pct) {
    const groups = [];
    const and = { type: "and", filters: [] };
    const pctOf = (f) => f.fixed ? 100 : pct;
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

  // src/core/pricer.js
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
    }
    async context(raw, ctx) {
      const settings = this.getSettings();
      const dataLang = detectLang(raw);
      const charLeague = ctx?.league || raw.league || "Standard";
      const { league, substituted } = await this.economy.resolveLeague(charLeague, settings);
      const [dataTables, enTables] = await Promise.all([this.trade.tables(dataLang), this.trade.tables("en")]);
      const types = await this.trade.typeSet(dataLang).catch(() => null);
      const tables = { dataIndex: dataTables.index, enIndex: enTables.index, categories: dataTables.categories, types };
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
        v: 7,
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
      base.mods = [...plan.filters.map((f) => ({ text: f.text, weight: f.weight })), ...plan.prop ? [plan.prop] : []].sort((a, b) => b.weight - a.weight);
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
      sleep: (ms) => new Promise((r) => setTimeout(r, ms))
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
