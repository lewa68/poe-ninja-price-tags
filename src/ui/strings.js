export const S = {
  ru: {
    lead: 'Ценники на предметах в билдах poe.ninja. Редкие вещи оцениваются по трейду, уники, руны и родовые камни — по экономике poe.ninja.',
    s_general: 'Общее', enabled: 'Расширение включено', uiLang: 'Язык подписей', auto_site: 'Как на poe.ninja', tradeLang: 'Язык сайта трейда (куда ведут ссылки)', auto_ui: 'Как язык подписей',
    displayCurrency: 'В чём показывать цены', cur_auto: 'Авто (div → chaos → ex)', showPanel: 'Показывать панель с суммой билда',
    s_pricing: 'Оценка', minRollPct: 'Минимальный ролл мода:', minRollPct_h: 'Вещь на трейде считается похожей, если её моды не ниже этой доли от модов на персонаже.',
    status: 'Какие лоты учитывать', st_securable: 'Мгновенный выкуп', st_available: 'Выкуп и лично', st_online: 'Лично, продавец в сети', st_any: 'Любые',
    maxSteps: 'Сколько раз ослаблять запрос', maxSteps_h: 'Если точных аналогов нет, запрос упрощается: сначала уходят самые бесполезные для билда моды. Больше попыток — точнее цена, но дольше из-за лимитов GGG.',
    refineUniques: 'Уточнять уники на трейде по роллам', refineUniques_h: 'Сразу показывается цена poe.ninja за любой ролл, потом она уточняется по модам с разбросом значений.',
    priceFlasks: 'Оценивать флаконы и чармы', priceGems: 'Оценивать родовые (lineage) камни', showAugments: 'Считать руны и ядра в гнёздах',
    s_league: 'Лига', leagueMode: 'Откуда брать цены', lg_auto: 'Лига персонажа, иначе текущая', lg_manual: 'Указать вручную', leagueManual: 'Название лиги (как на трейде)',
    league_h: 'Если лига персонажа уже закрыта, цены берутся из текущей лиги, и об этом пишется в подсказке.',
    s_limits: 'Лимиты и кэш', limitUsage: 'Какую долю лимита GGG занимать', lu_low: 'Бережно (оставить мне место)', lu_mid: 'Обычно', lu_high: 'Почти весь',
    limitUsage_h: 'GGG считает поиски по IP: около 30 за 5 минут вместе с твоими собственными на сайте трейда. За превышение блокируют до получаса, поэтому расширение само притормаживает.',
    useSession: 'Использовать мой вход на сайте трейда', useSession_h: 'Без входа трейд пропускает только короткие запросы: база и до пяти модов. Если ты вошёл на pathofexile2.com в этом браузере, в запрос идут все моды и оценка точнее. Запросы уходят от имени твоего аккаунта, как при обычном поиске на сайте, с теми же лимитами.',
    cacheHours: 'Сколько часов помнить цены', clearCache: 'Сбросить цены', clearAll: 'Сбросить всё, включая справочники', cleared: 'Готово, удалено записей:',
    p_open: 'Все настройки', p_auth: 'Вход на трейде', p_auth_yes: 'есть, запросы подробные', p_auth_no: 'нет, запросы урезаны', p_auth_unknown: 'проверю при первом поиске', p_auth_off: 'выключен в настройках', p_status_idle: 'Очередь пуста', p_status_q: 'В очереди:', p_paused: 'пауза',
  },
  en: {
    lead: 'Price tags on items in poe.ninja builds. Rares are priced through trade; uniques, runes and lineage gems through the poe.ninja economy.',
    s_general: 'General', enabled: 'Extension enabled', uiLang: 'Label language', auto_site: 'Same as poe.ninja', tradeLang: 'Trade site language (for links)', auto_ui: 'Same as labels',
    displayCurrency: 'Show prices in', cur_auto: 'Auto (div → chaos → ex)', showPanel: 'Show the build total panel',
    s_pricing: 'Pricing', minRollPct: 'Minimum mod roll:', minRollPct_h: 'A listing counts as similar when its mods are at least this share of the mods on the character.',
    status: 'Which listings count', st_securable: 'Instant buyout', st_available: 'Buyout and in person', st_online: 'In person, seller online', st_any: 'Any',
    maxSteps: 'How many times to relax the query', maxSteps_h: 'When nothing matches, the query is simplified: the least useful mods for the build go first. More attempts give a better price but take longer under GGG limits.',
    refineUniques: 'Refine uniques on trade by rolls', refineUniques_h: 'The poe.ninja price for any roll shows at once, then it is refined by the mods that actually roll.',
    priceFlasks: 'Price flasks and charms', priceGems: 'Price lineage gems', showAugments: 'Count socketed runes and cores',
    s_league: 'League', leagueMode: 'Price source', lg_auto: 'Character league, else current', lg_manual: 'Set manually', leagueManual: 'League name (as on trade)',
    league_h: 'If the character league is closed, prices come from the current league and the tooltip says so.',
    s_limits: 'Limits and cache', limitUsage: 'Share of the GGG limit to use', lu_low: 'Gentle (leave room for me)', lu_mid: 'Normal', lu_high: 'Almost all',
    limitUsage_h: 'GGG counts searches per IP: about 30 per 5 minutes including your own on the trade site. Going over means a lockout of up to half an hour, so the extension paces itself.',
    useSession: 'Use my trade site login', useSession_h: 'Signed out, trade only accepts short queries: base plus up to five mods. If you are logged in to pathofexile2.com in this browser, every mod goes into the query and estimates get sharper. Requests go out as your account, same as searching on the site, under the same limits.',
    cacheHours: 'Hours to remember prices', clearCache: 'Clear prices', clearAll: 'Clear everything incl. reference data', cleared: 'Done, entries removed:',
    p_open: 'All options', p_auth: 'Trade login', p_auth_yes: 'found, full queries', p_auth_no: 'none, short queries', p_auth_unknown: 'will check on first search', p_auth_off: 'disabled in options', p_status_idle: 'Queue is empty', p_status_q: 'Queued:', p_paused: 'paused',
  },
};
export function lang(settings) {
  if (settings.uiLang === 'ru' || settings.uiLang === 'en') return settings.uiLang;
  return (navigator.language || '').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}
export function applyStrings(l) {
  document.documentElement.lang = l;
  for (const e of document.querySelectorAll('[data-i]')) { const v = S[l][e.dataset.i]; if (v !== undefined) e.textContent = v; }
}
