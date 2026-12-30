// Описания игр. Всё, что отличает PoE 2 от PoE 1 (адреса, пути API, категории),
// лежит здесь, чтобы вторую игру можно было подключить правкой одного файла.

const LANG_PREFIX = { en: '', ru: '/ru' };
const ACCEPT_LANGUAGE = { en: 'en-US,en;q=0.9', ru: 'ru-RU,ru;q=0.9' };

export const GAMES = {
  poe2: {
    id: 'poe2',
    enabled: true,
    ninja: {
      // /poe2/builds/... и /ru/poe2/builds/...
      pathRe: /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?poe2\//,
      apiBase: 'https://poe.ninja/poe2/api',
      leaguesPath: '/economy/leagues',
      exchangePath: '/economy/exchange/current/overview',
      stashPath: '/economy/stash/current/item/overview',
      currencyType: 'Currency',
      exchangeTypes: [
        'Currency', 'Runes', 'SoulCores', 'Idols', 'LineageSupportGems', 'UncutGems', 'Abyss',
        'Essences', 'Ritual', 'Expedition', 'Delirium', 'Breach', 'Verisium', 'Forgemarks', 'Fragments',
      ],
      stashTypes: [
        'UniqueWeapons', 'UniqueArmours', 'UniqueAccessories', 'UniqueFlasks', 'UniqueCharms', 'UniqueJewels',
      ],
      // адрес страницы предмета в экономике: /poe2/economy/<лига>/<раздел>/<предмет>
      economyTypeSlug: {
        Currency: 'currency', Fragments: 'fragments', Runes: 'runes', SoulCores: 'soul-cores', Idols: 'idols',
        LineageSupportGems: 'lineage-support-gems', UncutGems: 'uncut-gems', Essences: 'essences', Breach: 'breach-catalyst',
      },
      economyUrl(league, type, detailsId) {
        const slug = this.economyTypeSlug[type];
        if (!slug || !detailsId || !league) return null;
        return `https://poe.ninja/poe2/economy/${String(league).toLowerCase().replace(/[^a-z0-9]/g, '')}/${slug}/${detailsId}`;
      },
    },
    trade: {
      origin: 'https://pathofexile2.com',
      apiPath: '/api/trade',
      realm: 'poe2',
      searchUrl(league) { return `${this.origin}${this.apiPath}/search/${this.realm}/${encodeURIComponent(league)}`; },
      fetchUrl(ids, queryId) { return `${this.origin}${this.apiPath}/fetch/${ids.join(',')}?query=${encodeURIComponent(queryId)}&realm=${this.realm}`; },
      dataUrl(kind) { return `${this.origin}${this.apiPath}/data/${kind}`; },
      pageUrl(lang, league, queryId) {
        return `${this.origin}${LANG_PREFIX[lang] ?? ''}/trade/search/${this.realm}/${encodeURIComponent(league)}/${queryId}`;
      },
      acceptLanguage: ACCEPT_LANGUAGE,
      defaultLimits: {
        search: [[5, 10, 60], [15, 60, 300], [30, 300, 1800]],
        fetch: [[12, 4, 10], [16, 12, 300], [50, 300, 300]],
      },
    },
    // inventoryId -> категория трейда (если класс не удалось узнать по свойствам предмета)
    slotCategory: {
      Helm: 'armour.helmet', BodyArmour: 'armour.chest', Gloves: 'armour.gloves', Boots: 'armour.boots',
      Ring: 'accessory.ring', Ring2: 'accessory.ring', Ring3: 'accessory.ring',
      Amulet: 'accessory.amulet', Belt: 'accessory.belt',
      PassiveJewels: 'jewel',
    },
    // числовые коды свойств в JSON предмета (не зависят от языка)
    prop: {
      itemClass: 109, quality: 6, physDamage: 9, eleDamage: 10, chaosDamage: 11, crit: 12, aps: 13,
      block: 15, armour: 16, evasion: 17, energyShield: 18, spirit: 25, ward: 54,
    },
  },

  // Заготовка под первую PoE. Сайт тот же, отличаются адреса трейда и экономики.
  // Чтобы включить: проверить пути ниже, выставить enabled: true и добавить
  // "https://poe.ninja/*" уже есть в манифесте, www.pathofexile.com тоже.
  poe1: {
    id: 'poe1',
    enabled: false,
    ninja: {
      pathRe: /^\/(?:[a-z]{2}(?:-[a-z]{2,4})?\/)?poe1\//,
      apiBase: 'https://poe.ninja/poe1/api',
      leaguesPath: '/economy/leagues',
      exchangePath: '/economy/exchange/current/overview',
      stashPath: '/economy/stash/current/item/overview',
      currencyType: 'Currency',
      exchangeTypes: ['Currency', 'Fragment', 'Essence', 'Fossil', 'Resonator', 'Scarab', 'Oil', 'Tattoo', 'Runegraft', 'Omen', 'DeliriumOrb'],
      stashTypes: ['UniqueWeapon', 'UniqueArmour', 'UniqueAccessory', 'UniqueFlask', 'UniqueJewel', 'SkillGem', 'ClusterJewel'],
    },
    trade: {
      origin: 'https://www.pathofexile.com',
      apiPath: '/api/trade',
      realm: 'pc',
      searchUrl(league) { return `${this.origin}${this.apiPath}/search/${encodeURIComponent(league)}`; },
      fetchUrl(ids, queryId) { return `${this.origin}${this.apiPath}/fetch/${ids.join(',')}?query=${encodeURIComponent(queryId)}`; },
      dataUrl(kind) { return `${this.origin}${this.apiPath}/data/${kind}`; },
      pageUrl(lang, league, queryId) {
        const host = lang === 'ru' ? 'https://ru.pathofexile.com' : this.origin;
        return `${host}/trade/search/${encodeURIComponent(league)}/${queryId}`;
      },
      acceptLanguage: ACCEPT_LANGUAGE,
      defaultLimits: {
        search: [[5, 10, 60], [15, 60, 300], [30, 300, 1800]],
        fetch: [[12, 4, 10], [16, 12, 300]],
      },
    },
    slotCategory: {
      Helm: 'armour.helmet', BodyArmour: 'armour.chest', Gloves: 'armour.gloves', Boots: 'armour.boots',
      Ring: 'accessory.ring', Ring2: 'accessory.ring', Amulet: 'accessory.amulet', Belt: 'accessory.belt',
      PassiveJewels: 'jewel',
    },
    prop: {
      itemClass: 109, quality: 6, physDamage: 9, eleDamage: 10, chaosDamage: 11, crit: 12, aps: 13,
      block: 15, armour: 16, evasion: 17, energyShield: 18, ward: 54,
    },
  },
};

export function gameForPath(pathname) {
  for (const g of Object.values(GAMES)) if (g.enabled && g.ninja.pathRe.test(pathname)) return g;
  return null;
}
