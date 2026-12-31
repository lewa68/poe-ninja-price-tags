// Собирает таблицу тиров модов PoE 2, которая вшивается в сборку как запасная (src/data/poe2-tiers.js).
// В работе скрипт сам перечитывает свежую таблицу из того же источника, см. src/core/tiers.js.
// Запуск: node tools/build-tiers.mjs [mods.min.json] [base_items.min.json] [augments.min.json].
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTiers, TIERS_SRC } from '../src/core/tiers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Аргументы: пути к сохранённым mods.min.json, base_items.min.json, augments.min.json (по порядку). Чего нет, то скачивается.
const FILES = ['mods.min.json', 'base_items.min.json', 'augments.min.json'];
const [mods, bases, augments] = await Promise.all(FILES.map(async (f, i) => (process.argv[2 + i] ? JSON.parse(fs.readFileSync(process.argv[2 + i], 'utf8')) : (await fetch(TIERS_SRC.poe2 + f)).json())));
const data = { ...buildTiers(mods, bases, augments), src: TIERS_SRC.poe2, built: new Date().toISOString().slice(0, 10) };
const js = `// Сгенерировано tools/build-tiers.mjs из ${TIERS_SRC.poe2}. Руками не править.\nexport default ${JSON.stringify(data)};\n`;
fs.writeFileSync(path.join(root, 'src/data/poe2-tiers.js'), js);
console.log(`mods ${Object.keys(data.m).length}, keys ${data.k.length}, weapon bases ${Object.keys(data.b).length}, runes ${Object.keys(data.r).length}, ${Math.round(js.length / 1024)} KB`);
