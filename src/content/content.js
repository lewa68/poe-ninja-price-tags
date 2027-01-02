// Рисует ценники на странице билда (poe.ninja, Mobalytics) и общается с фоновым скриптом.
(() => {
  if (window.__pnpContent) return;
  window.__pnpContent = true;

  const MOBA = /(^|\.)mobalytics\.gg$/.test(location.hostname);
  const GAME_RE = MOBA ? /^\/(?:([a-z]{2})(?:-[a-z]{2,4})?\/)?(poe-2)\// : /^\/(?:([a-z]{2})(?:-[a-z]{2,4})?\/)?(poe2|poe1)\//;
  const T = {
    ru: {
      title: 'Цена билда', priced: 'оценено', of: 'из', queue: 'в очереди', wait: 'жду лимит трейда', paused: 'пауза',
      pause: 'Пауза', resume: 'Продолжить', recalc: 'Пересчитать', options: 'Настройки', none: 'нет лотов', err: 'ошибка',
      src_trade: 'Трейд', src_ninja: 'Экономика poe.ninja', src_exchange: 'Обменник (poe.ninja)',
      listings: 'лотов', matched: 'модов в запросе', step: 'ступень', cheapest: 'Дешёвые лоты',
      relaxed: 'Точных аналогов нет, запрос ослаблен: цена — нижняя граница.',
      propsOnly: 'Сравнение только по базе и свойствам (урон, защита).',
      modsHdr: 'Моды по убыванию важности', augHdr: 'В гнёздах', click: 'Клик по ценнику откроет этот поиск на трейде.', alike: 'Shift+клик: аналоги по силе. Трейд ищет вещи, у которых моды в сумме весят не меньше, даже если набор другой. Так находятся равные вещи дешевле.', same: 'Shift+клик: поиск вещей с точно такими же модами.', byPower: 'аналоги по силе', comparable: 'сравнимых с вещью', ofChecked: 'из проверенных', bestMatch: 'Сравнимых лотов нет: вещь лучше всего, что нашлось. Цена — нижняя граница по самому похожему лоту, похожесть', staleNote: 'Это прошлая оценка, идёт пересчёт.', noAnalog: 'Ничего похожего на трейде нет: найденные лоты про другое. Цена — самый дешёвый из них, всерьёз её принимать нельзя.', clickNinja: 'Этот предмет торгуется в обменнике, а не на трейде. Клик откроет его страницу в экономике poe.ninja.',
      ninjaPrice: 'poe.ninja (любой ролл)', league: 'Лига цен', leagueSub: 'лига персонажа закрыта, цены взяты из',
      searching: 'ищу', fetching: 'читаю лоты', queued: 'в очереди',
      e_auth: 'Трейд не пустил. Войди на pathofexile2.com и включи «Использовать мою сессию» в настройках.',
      e_network: 'Нет связи с трейдом.', e_ratelimit: 'GGG притормозил запросы, жду.', e_query: 'Трейд не понял запрос.', e_error: 'Что-то сломалось.',
      upd: 'Вышла версия', updGo: 'обновить',
      login: 'Открыть трейд и войти', noneShort: 'нет лотов', noneLong: 'На трейде сейчас нет ничего похожего даже после ослабления запроса. Ссылка откроет самый мягкий вариант поиска.',
      noTrade: 'Лотов с такими роллами на трейде сейчас нет. Показана цена poe.ninja за любой ролл, клик откроет все лоты этого уника.', thin: 'Лотов с такими модами всего один-два, цена ненадёжная.',
      guest: 'Вход на сайте трейда не найден: трейд пропускает только короткие запросы (база и до пяти модов), оценка грубее. Сам сайт трейда тоже показывает поиск только после входа. Войди на pathofexile2.com в этом браузере и нажми «Пересчитать».',
      total_hint: 'Сумма по всем найденным предметам, включая второй набор оружия.', others: 'другие пресеты', noPrice: 'Цены нет', collapse: 'Свернуть', sockets: 'руны и ядра',
    },
    en: {
      title: 'Build cost', priced: 'priced', of: 'of', queue: 'queued', wait: 'waiting for trade limit', paused: 'paused',
      pause: 'Pause', resume: 'Resume', recalc: 'Recalculate', options: 'Options', none: 'no listings', err: 'error',
      src_trade: 'Trade', src_ninja: 'poe.ninja economy', src_exchange: 'Currency exchange (poe.ninja)',
      listings: 'listings', matched: 'mods in query', step: 'level', cheapest: 'Cheapest listings',
      relaxed: 'No exact matches, query relaxed: the price is a lower bound.',
      propsOnly: 'Compared by base and properties only (damage, defences).',
      modsHdr: 'Mods by importance', augHdr: 'Socketed', click: 'Click the tag to open this search on trade.', alike: 'Shift+click: equivalents by power. Trade looks for items whose mods add up to the same weight even if the set differs. That is how equal items turn up cheaper.', same: 'Shift+click: search for items with exactly these mods.', byPower: 'equivalents by power', comparable: 'comparable to the item', ofChecked: 'of checked', bestMatch: 'No comparable listings: the item beats everything found. The price is a lower bound from the closest listing, similarity', staleNote: 'This is the previous estimate, recalculating.', noAnalog: 'Nothing similar on trade: the listings found are about something else. The price is the cheapest of them and means little.', clickNinja: 'This item is traded on the currency exchange, not on trade. Click to open its poe.ninja economy page.',
      ninjaPrice: 'poe.ninja (any roll)', league: 'Price league', leagueSub: 'character league is closed, prices from',
      searching: 'searching', fetching: 'reading listings', queued: 'queued',
      e_auth: 'Trade refused. Log in to pathofexile2.com and enable "Use my session" in options.',
      e_network: 'Cannot reach trade.', e_ratelimit: 'GGG throttled requests, waiting.', e_query: 'Trade rejected the query.', e_error: 'Something broke.',
      upd: 'New version', updGo: 'update',
      login: 'Open trade to log in', noneShort: 'no listings', noneLong: 'Nothing similar on trade right now, even after relaxing the query. The link opens the loosest search.',
      noTrade: 'No listings with these rolls on trade right now. This is the poe.ninja price for any roll; click to see every listing of this unique.', thin: 'Only one or two listings match, the price is shaky.',
      guest: 'No trade site login found: trade only accepts short queries (base plus up to five mods), so estimates are rougher. The trade site itself also shows searches only after login. Log in to pathofexile2.com in this browser and hit Recalculate.',
      total_hint: 'Sum of every item found, including the second weapon set.', others: 'other presets', noPrice: 'No price', collapse: 'Collapse', sockets: 'runes and cores',
    },
  };

  let settings = null; let port = null; let game = null; let uiLang = 'en';
  const items = new Map(); // uid -> { raw, result, sent }
  let focus = null; let focusSig = ''; // Mobalytics: uid вещей выбранного пресета; null — на виду всё
  let ctx = null; let href = location.href; let status = { queued: 0, paused: false }; let waitInfo = null;
  let panel = null; let tip = null; let renderTimer = null; let collapsed = false;

  const t = (k) => (T[uiLang] || T.en)[k] || k;

  function detectUiLang() {
    if (settings && settings.uiLang !== 'auto') return settings.uiLang;
    const m = GAME_RE.exec(location.pathname);
    if (m && m[1]) return m[1] === 'ru' ? 'ru' : 'en';
    return (navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
  }

  // ---- связь с фоном ----
  function connect() {
    try { port = chrome.runtime.connect({ name: 'pnp' }); } catch { port = null; return; }
    port.onMessage.addListener(onPortMessage);
    port.onDisconnect.addListener(() => {
      port = null;
      // фоновый скрипт уснул или расширение перезагрузили: переподключаемся и досылаем неоценённое
      setTimeout(() => { if (!chrome.runtime?.id) return; connect(); focusSig = ''; for (const it of items.values()) if (!it.result || ['queued', 'pending'].includes(it.result.status)) { it.sent = false; } flush(); }, 1500);
    });
  }
  function post(msg) { try { port?.postMessage(msg); return !!port; } catch { return false; } }

  function onPortMessage(msg) {
    if (msg.type === 'hello') { settings = msg.settings; uiLang = detectUiLang(); status = msg; flush(); scheduleRender(); }
    else if (msg.type === 'update') {
      const it = items.get(msg.uid); if (!it) return;
      // предварительная цена не должна затирать более полную
      it.result = { ...(it.result && msg.result.status === 'pending' ? it.result : {}), ...msg.result };
      scheduleRender();
    } else if (msg.type === 'status') { status = msg; if (!msg.queued) waitInfo = null; scheduleRender(); }
    else if (msg.type === 'wait') { waitInfo = { until: Date.now() + msg.ms, kind: msg.kind, reason: msg.reason }; scheduleRender(); }
    else if (msg.type === 'resetDone') { for (const it of items.values()) { it.sent = false; it.result = null; } focusSig = ''; flush(); scheduleRender(); }
  }

  function flush() {
    if (!port || !settings || !game) return;
    if (!settings.enabled) return;
    // сначала говорим, что на виду: от этого зависит очерёдность
    if (focus) { const sig = [...focus].sort().join('|'); if (sig !== focusSig && post({ type: 'focus', uids: [...focus] })) focusSig = sig; }
    for (const [uid, it] of items) {
      if (it.sent) continue;
      if (focus && !focus.has(uid) && settings.bgPresets === false) continue; // чужие пресеты считать не просили
      if (post({ type: 'price', game, uid, item: it.raw, ctx: { ...(ctx || {}), uiLang } })) it.sent = true;
    }
  }

  // ---- данные со страницы ----
  // в менеджере скриптов window бывает обёрткой над настоящим окном страницы, поэтому сверяем с обоими
  const realWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const fromThisPage = (e) => e.source === window || e.source === realWindow;
  window.addEventListener('message', (e) => {
    if (!fromThisPage(e) || !e.data || e.data.source !== 'pnp-bridge' || e.data.type !== 'items') return;
    const d = e.data;
    if (d.href !== href) { href = d.href; resetPage(); }
    game = d.game;
    if (d.ctx) ctx = d.ctx;
    for (const { uid, item } of d.items) if (!items.has(uid)) items.set(uid, { raw: item, result: null, sent: false });
    for (const { uid, item } of d.bg || []) if (!items.has(uid)) items.set(uid, { raw: item, result: null, sent: false, bg: true });
    if (Array.isArray(d.focus)) focus = new Set(d.focus);
    uiLang = detectUiLang();
    flush(); scheduleRender();
  });

  function resetPage() {
    for (const uid of items.keys()) post({ type: 'forget', uid });
    items.clear(); ctx = null; waitInfo = null; focus = null; focusSig = '';
    document.querySelectorAll('.pnp-badge').forEach((b) => b.remove());
    hideTip();
  }

  // ---- формат цены ----
  function num(v) {
    if (v >= 100) return String(Math.round(v));
    if (v >= 10) return String(Math.round(v * 10) / 10);
    return String(Math.round(v * 100) / 100);
  }
  function money(value, rates) {
    if (value === undefined || value === null || !isFinite(value)) return null;
    const mode = settings?.displayCurrency || 'auto';
    const ex = rates?.exalted; const ch = rates?.chaos;
    if (mode === 'divine' || (mode === 'auto' && value >= 0.95) || (!ex && !ch)) return { text: `${num(value)} div`, tier: value >= 100 ? 4 : value >= 10 ? 3 : value >= 1 ? 2 : 1 };
    if ((mode === 'chaos' || (mode === 'auto' && ch && value * ch >= 1)) && ch) return { text: `${num(value * ch)} c`, tier: value >= 1 ? 2 : 1 };
    if (ex) { const v = value * ex; return { text: v < 0.1 ? '<0.1 ex' : `${num(v)} ex`, tier: value >= 1 ? 2 : 0 }; }
    return { text: `${num(value)} div`, tier: 1 };
  }
  function allMoney(value, rates) {
    if (value === undefined || value === null) return '';
    const parts = [`${num(value)} div`];
    if (rates?.chaos) parts.push(`${num(value * rates.chaos)} c`);
    if (rates?.exalted) parts.push(`${num(value * rates.exalted)} ex`);
    return parts.join(' · ');
  }

  // ---- ценники ----
  function badgeFor(img) {
    const uid = img.dataset.pnpUid;
    const it = items.get(uid);
    const isGemRow = it && Number(it.raw.frameType) === 4;
    let host; let inline = false;
    // где ценнику место: под картинкой (poe.ninja), наверху ячейки или сбоку от значка камня (Mobalytics)
    let place = '';
    if (isGemRow && MOBA) {
      // строка камня с названием: ценник в конец строки; свёрнутый столбик значков: справа от значка
      const row = img.closest('[data-socket-gem-slug]');
      if (row && row.children.length > 1) { host = row; inline = true; place = 'pnp-inline pnp-end'; }
      else { host = img.parentElement?.parentElement || img.parentElement; place = 'pnp-side'; }
    } else if (isGemRow) { host = img.parentElement?.parentElement || img.parentElement; inline = true; place = 'pnp-inline'; }
    else { host = img.parentElement; if (MOBA) place = 'pnp-top'; }
    if (!host) return null;
    let b = null;
    for (const c of host.children) if (c.classList?.contains('pnp-badge')) { b = c; break; }
    if (!b) {
      b = document.createElement('span');
      b.className = 'pnp-badge' + (place ? ` ${place}` : '');
      b.dataset.place = place;
      if (!inline && getComputedStyle(host).position === 'static') host.style.position = 'relative';
      b.addEventListener('click', (ev) => {
        const r = items.get(b.dataset.uid)?.result;
        // Shift+клик открывает поиск аналогов по силе вместо поиска таких же модов
        const url = ev.shiftKey && r?.alt ? r.alt : r?.link;
        if (url) {
          ev.preventDefault(); ev.stopPropagation();
          // сайт трейда сейчас сам сделает поиск по этой ссылке: предупреждаем очередь, чтобы не съела его лимит
          if (r.linkKind !== 'ninja') post({ type: 'userSearch', game });
          window.open(url, '_blank', 'noopener');
        }
      });
      b.addEventListener('mouseenter', () => {
        showTip(b);
        // вещь, на которую навели курсор, считается вне очереди
        const st = items.get(b.dataset.uid)?.result?.status;
        if (st === 'queued' || st === 'pending') post({ type: 'boost', uid: b.dataset.uid });
      });
      b.addEventListener('mouseleave', hideTip);
      for (const evName of ['mousedown', 'mouseup', 'pointerdown']) b.addEventListener(evName, (ev) => ev.stopPropagation());
      host.appendChild(b);
    }
    b.dataset.uid = uid;
    return b;
  }

  function paintBadge(b, it) {
    const r = it?.result;
    let text = ''; let cls = 'pnp-s-wait'; let hidden = false;
    if (!r || r.status === 'queued') text = '···';
    else if (r.status === 'skip') hidden = true;
    else if (r.status === 'pending' && r.value === undefined) { text = r.progress ? `${r.progress.step}/${r.progress.of}` : '···'; cls = 'pnp-s-work'; }
    else if (r.status === 'none') { text = t('noneShort'); cls = 'pnp-s-none'; }
    else if (r.status === 'error' && r.value === undefined) { text = '!'; cls = 'pnp-s-err'; }
    else {
      const m = money(r.value, r.rates);
      if (!m) { text = '—'; cls = 'pnp-s-none'; }
      else { text = (r.noTrade ? '~ ' : r.relaxed ? '≥ ' : '') + m.text; cls = `pnp-s-done pnp-t${m.tier}` + (r.status === 'pending' ? ' pnp-refining' : '') + (r.noTrade ? ' pnp-notrade' : ''); }
    }
    if (it?.raw && Number(it.raw.frameType) === 4 && (!r || r.status !== 'done')) hidden = true; // обычные камни без цены не подписываем
    b.style.display = hidden ? 'none' : '';
    if (b.textContent !== text) b.textContent = text;
    const full = 'pnp-badge ' + (b.dataset.place ? `${b.dataset.place} ` : '') + cls + (r?.link || r?.alt ? ' pnp-link' : '');
    if (b.className !== full) b.className = full;
  }

  function scheduleRender() { if (!renderTimer) renderTimer = setTimeout(render, 120); }

  function render() {
    renderTimer = null;
    if (!settings || !settings.enabled || !GAME_RE.test(location.pathname)) { document.querySelectorAll('.pnp-badge').forEach((b) => b.remove()); panel?.remove(); panel = null; return; }
    const live = new Set();
    for (const img of document.querySelectorAll('img[data-pnp-uid]')) {
      const it = items.get(img.dataset.pnpUid);
      if (!it) continue;
      const b = badgeFor(img);
      if (b) { paintBadge(b, it); live.add(b); }
    }
    document.querySelectorAll('.pnp-badge').forEach((b) => { if (!live.has(b)) b.remove(); });
    renderPanel();
    if (waitInfo && waitInfo.until > Date.now() && status.queued) setTimeout(scheduleRender, 1000);
  }

  // ---- подсказка ----
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

  function showTip(b) {
    const it = items.get(b.dataset.uid); const r = it?.result;
    if (!r) return;
    hideTip();
    tip = el('div', 'pnp-tip');
    tip.appendChild(el('div', 'pnp-tip-title', r.title || it.raw.typeLine || ''));
    if (r.value !== undefined) tip.appendChild(el('div', 'pnp-tip-price', (r.relaxed ? '≥ ' : '') + allMoney(r.value, r.rates)));
    else if (r.status === 'none') tip.appendChild(el('div', 'pnp-tip-price pnp-dim', t('none')));
    const src = r.source ? t(`src_${r.source}`) : '';
    if (r.source === 'trade' && r.total !== undefined) {
      tip.appendChild(el('div', 'pnp-tip-line', r.byPower
        ? `${src}, ${t('byPower')}: ${r.total} ${t('listings')}, ${t('matched')}: ${r.used}/${r.of}`
        : `${src}: ${r.total} ${t('listings')}, ${t('matched')}: ${r.used}/${r.of}, ${t('step')} ${r.step}/${r.steps}`));
      // лоты сверены с вещью по модам: говорим, сколько из них не хуже неё
      if (r.comparable > 0) tip.appendChild(el('div', 'pnp-tip-line', `${t('comparable')}: ${r.comparable} ${t('ofChecked')} ${r.checked}`));
      if (r.comparable === 0) tip.appendChild(el('div', 'pnp-tip-note', r.grounded && (r.similar || 0) >= 0.5 ? `${t('bestMatch')} ${Math.round((r.similar || 0) * 100)}%.` : t('noAnalog')));
      else if (r.propsOnly) tip.appendChild(el('div', 'pnp-tip-note', t('propsOnly')));
      else if (r.relaxed) tip.appendChild(el('div', 'pnp-tip-note', t('relaxed')));
      if (r.stale) tip.appendChild(el('div', 'pnp-tip-note', t('staleNote')));
      if (r.rows?.length) tip.appendChild(el('div', 'pnp-tip-line', `${t('cheapest')}: ` + r.rows.slice(0, 6).map((x) => `${x.amount} ${x.currency}`).join(', ')));
    } else if (src) tip.appendChild(el('div', 'pnp-tip-line', src));
    if (r.status === 'pending') tip.appendChild(el('div', 'pnp-tip-line pnp-dim', r.progress ? `${t(r.progress.stage === 'fetch' ? 'fetching' : 'searching')} ${r.progress.step}/${r.progress.of}…` : `${t('queued')}…`));
    if (r.status === 'queued') tip.appendChild(el('div', 'pnp-tip-line pnp-dim', `${t('queued')}…`));
    if (r.ninjaValue !== undefined && r.source !== 'ninja') tip.appendChild(el('div', 'pnp-tip-line', `${t('ninjaPrice')}: ${allMoney(r.ninjaValue, r.rates)}`));
    if (r.error) tip.appendChild(el('div', 'pnp-tip-note pnp-warn', t(`e_${r.error}`) + (r.message && r.error !== 'auth' ? ` (${r.message})` : '')));
    if (r.mods?.length) {
      tip.appendChild(el('div', 'pnp-tip-hdr', t('modsHdr')));
      const ul = el('div', 'pnp-tip-mods');
      r.mods.slice(0, 9).forEach((m, i) => ul.appendChild(el('div', r.used !== undefined && r.source === 'trade' && i >= r.used ? 'pnp-dim' : '', m.text)));
      tip.appendChild(ul);
    }
    const aug = (r.augments || []).filter((a) => a.value !== null);
    if (aug.length) {
      tip.appendChild(el('div', 'pnp-tip-hdr', t('augHdr')));
      for (const a of aug) tip.appendChild(el('div', 'pnp-tip-line', `${a.name} — ${money(a.value, r.rates)?.text || ''}`));
    }
    if (r.noTrade) tip.appendChild(el('div', 'pnp-tip-note pnp-warn', t('noTrade')));
    if (r.status === 'none') tip.appendChild(el('div', 'pnp-tip-note pnp-warn', t('noneLong')));
    if (r.thin) tip.appendChild(el('div', 'pnp-tip-note', t('thin')));
    if (r.tier === 'guest' && r.source === 'trade') tip.appendChild(el('div', 'pnp-tip-note', t('guest')));
    if (r.substituted) tip.appendChild(el('div', 'pnp-tip-note', `${t('leagueSub')} ${r.league}.`));
    if (r.link) tip.appendChild(el('div', 'pnp-tip-foot', t(r.linkKind === 'ninja' ? 'clickNinja' : 'click')));
    if (r.alt) tip.appendChild(el('div', 'pnp-tip-foot', t(r.altKind === 'same' ? 'same' : 'alike')));
    document.body.appendChild(tip);
    const br = b.getBoundingClientRect(); const tr = tip.getBoundingClientRect();
    let left = br.left + br.width / 2 - tr.width / 2; left = Math.max(8, Math.min(left, window.innerWidth - tr.width - 8));
    let top = br.bottom + 8; if (top + tr.height > window.innerHeight - 8) top = Math.max(8, br.top - tr.height - 8);
    tip.style.left = `${left + window.scrollX}px`; tip.style.top = `${top + window.scrollY}px`;
  }
  function hideTip() { tip?.remove(); tip = null; }

  // ---- панель ----
  function renderPanel() {
    if (!settings.showPanel || !items.size) { panel?.remove(); panel = null; return; }
    if (!panel) {
      panel = el('div', 'pnp-panel');
      panel.innerHTML = '<div class="pnp-p-head"><span class="pnp-p-title"></span><button class="pnp-p-min" type="button"></button></div><div class="pnp-p-body"><div class="pnp-p-total"></div><div class="pnp-p-sub"></div><div class="pnp-p-status"></div><div class="pnp-p-league"></div><div class="pnp-p-note"></div><button type="button" class="pnp-p-login" data-a="login"></button><button type="button" class="pnp-p-login pnp-p-upd"></button><div class="pnp-p-btns"><button type="button" data-a="pause"></button><button type="button" data-a="recalc"></button><button type="button" data-a="options"></button></div></div>';
      panel.querySelector('.pnp-p-min').addEventListener('click', () => { collapsed = !collapsed; scheduleRender(); });
      panel.querySelector('.pnp-p-login').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'openTrade', game }));
      panel.querySelector('.pnp-p-upd').addEventListener('click', () => chrome.runtime.sendMessage({ type: status.upd?.setup ? 'openOptions' : 'openSetup' }));
      panel.querySelector('.pnp-p-btns').addEventListener('click', (ev) => {
        const a = ev.target?.dataset?.a;
        if (a === 'pause') post({ type: 'pause', value: !status.paused });
        else if (a === 'recalc') post({ type: 'reset' });
        else if (a === 'options') chrome.runtime.sendMessage({ type: 'openOptions' });
      });
      document.body.appendChild(panel);
    }
    let total = 0; let priced = 0; let count = 0; let rates = null; let league = null; let sub = false; let err = null; let sockets = 0; let guest = false;
    let other = 0; let otherDone = 0;
    for (const [uid, it] of items) {
      const r = it.result;
      // сумма считается по выбранному пресету; остальные оцениваются в фоне и в неё не входят
      if (focus && !focus.has(uid)) { if (it.sent && r?.status !== 'skip') { other++; if (r && ['done', 'none', 'error'].includes(r.status)) otherDone++; } continue; }
      if (!r || r.status === 'skip') continue;
      count++;
      if (r.rates) rates = r.rates;
      if (r.league) { league = r.league; sub = sub || !!r.substituted; }
      if (r.error && r.value === undefined) err = r.error;
      if (r.tier === 'guest' && r.source === 'trade') guest = true;
      if (r.value !== undefined && isFinite(r.value)) { total += r.value; priced++; }
      for (const a of r.augments || []) if (a.value) sockets += a.value;
    }
    panel.classList.toggle('pnp-collapsed', collapsed);
    panel.querySelector('.pnp-p-title').textContent = collapsed ? (money(total + sockets, rates)?.text || t('title')) : t('title');
    panel.querySelector('.pnp-p-min').textContent = collapsed ? '▴' : '▾';
    panel.querySelector('.pnp-p-min').title = t('collapse');
    const tot = panel.querySelector('.pnp-p-total');
    tot.textContent = money(total + sockets, rates)?.text || '—'; tot.title = t('total_hint');
    panel.querySelector('.pnp-p-sub').textContent = `${allMoney(total + sockets, rates)}${sockets ? ` (${t('sockets')}: ${money(sockets, rates)?.text})` : ''}`;
    let st = `${t('priced')} ${priced} ${t('of')} ${count}`;
    if (status.paused) st += ` · ${t('paused')}`;
    else if (status.queued) {
      st += ` · ${t('queue')}: ${status.queued}`;
      const left = waitInfo ? Math.ceil((waitInfo.until - Date.now()) / 1000) : 0;
      if (left > 1) st += ` · ${t('wait')} ${left}s`;
    }
    if (other) st += ` · ${t('others')}: ${otherDone}/${other}`;
    const ps = panel.querySelector('.pnp-p-status');
    ps.textContent = st;
    const reason = status.haltReason || err;
    ps.title = reason ? t(`e_${reason}`) : '';
    ps.classList.toggle('pnp-warn', !!reason);
    if (reason) ps.textContent = `${st} · ${t(`e_${reason}`)}`;
    panel.querySelector('.pnp-p-league').textContent = league ? `${t('league')}: ${league}${sub ? ` (${t('leagueSub')} ${league})` : ''}` : '';
    const note = panel.querySelector('.pnp-p-note'); note.textContent = guest ? t('guest') : ''; note.style.display = guest ? '' : 'none';
    const lg = panel.querySelector('.pnp-p-login'); lg.textContent = t('login'); lg.style.display = guest && settings.useSession ? '' : 'none';
    const needUpd = ['need-folder', 'need-permission', 'available'].includes(status.upd?.state);
    const ub = panel.querySelector('.pnp-p-upd'); ub.textContent = needUpd ? `${t('upd')} ${status.upd.latest}: ${t('updGo')}` : ''; ub.style.display = needUpd ? '' : 'none';
    panel.querySelector('[data-a="pause"]').textContent = status.paused ? t('resume') : t('pause');
    panel.querySelector('[data-a="recalc"]').textContent = t('recalc');
    panel.querySelector('[data-a="options"]').textContent = t('options');
  }

  // для отладки из консоли в контексте расширения

  // ---- запуск ----
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.settings) return;
    const prev = settings; settings = { ...(settings || {}), ...(changes.settings.newValue || {}) };
    uiLang = detectUiLang();
    // изменились правила оценки — пересчитываем всё заново
    const keys = ['minRollPct', 'status', 'leagueMode', 'leagueManual', 'maxSteps', 'refineUniques', 'priceFlasks', 'priceGems', 'tradeLang', 'enabled', 'showAugments', 'bgPresets'];
    if (prev && keys.some((k) => prev[k] !== settings[k])) { for (const it of items.values()) { it.sent = false; it.result = null; } flush(); }
    scheduleRender();
  });
  new MutationObserver(() => scheduleRender()).observe(document.documentElement, { childList: true, subtree: true });
  setInterval(() => { post({ type: 'ping' }); }, 20000); // не даём фоновому скрипту уснуть посреди очереди
  connect();
  window.postMessage({ source: 'pnp-content', type: 'rescan' }, location.origin);
})();
