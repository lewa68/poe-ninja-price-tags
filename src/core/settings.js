export const DEFAULTS = {
  enabled: true,
  uiLang: 'auto',          // auto | ru | en
  tradeLang: 'auto',       // auto | ru | en  — язык сайта трейда, на который ведут ссылки
  minRollPct: 80,          // минимальный процент от значения мода
  status: 'securable',     // securable | available | online | any
  leagueMode: 'auto',      // auto | manual
  leagueManual: '',
  maxSteps: 5,             // сколько раз можно ослаблять запрос на один предмет
  refineUniques: true,     // уточнять уники на трейде по роллам
  priceFlasks: true,       // оценивать флаконы и чармы
  priceGems: true,         // родовые (lineage) камни по экономике poe.ninja
  showAugments: true,      // руны и ядра в гнёздах — в подсказке
  limitUsage: 0.7,         // доля лимита GGG, которую разрешено занимать
  useSession: true,        // слать запросы с куками pathofexile2.com: вошедшему трейд разрешает подробные запросы
  cacheHours: 6,
  displayCurrency: 'auto', // auto | divine | exalted | chaos
  showPanel: true,
  autoUpdate: true,        // ставить новые выпуски с GitHub без вопросов
};

export async function loadSettings() {
  const { settings } = await chrome.storage.sync.get('settings');
  return { ...DEFAULTS, ...(settings || {}) };
}

export async function saveSettings(patch) {
  const cur = await loadSettings();
  const next = { ...cur, ...patch };
  await chrome.storage.sync.set({ settings: next });
  return next;
}
