// Собирает таблицу тиров модов PoE 2, которая вшивается в сборку как запасная (src/data/poe2-tiers.js).
// В работе скрипт сам перечитывает свежую таблицу из того же источника, см. src/core/tiers.js.
// Запуск: node tools/build-tiers.mjs [путь к mods.min.json]. Без пути файл скачивается.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildTiers, TIERS_SRC } from '../src/core/tiers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.argv[2];
const mods = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : await (await fetch(TIERS_SRC.poe2)).json();
const data = { ...buildTiers(mods), src: TIERS_SRC.poe2, built: new Date().toISOString().slice(0, 10) };
const js = `// Сгенерировано tools/build-tiers.mjs из ${TIERS_SRC.poe2}. Руками не править.\nexport default ${JSON.stringify(data)};\n`;
fs.writeFileSync(path.join(root, 'src/data/poe2-tiers.js'), js);
console.log(`mods ${Object.keys(data.m).length}, keys ${data.k.length}, ${Math.round(js.length / 1024)} KB`);
