// Сборка пользовательского скрипта в dist/: node tools/build-userscript.mjs
// Нужен esbuild: либо установленный рядом (npm i esbuild), либо путь к нему в переменной ESBUILD.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const require = createRequire(import.meta.url);
const esbuild = require(process.env.ESBUILD || 'esbuild');
const version = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).version;
const REPO = 'lewa68/poe-ninja-price-tags';
const RAW = `https://raw.githubusercontent.com/${REPO}/main`;
const NAME = 'poe-ninja-price-tags';

const header = `// ==UserScript==
// @name         poe.ninja Price Tags
// @name:ru      poe.ninja Price Tags: цены на предметы в билдах poe.ninja и Mobalytics
// @namespace    https://github.com/${REPO}
// @version      ${version}
// @description  Price tags on items in poe.ninja and Mobalytics builds (PoE 2): trade listings plus the poe.ninja economy.
// @description:ru Ценники на предметах в билдах poe.ninja и Mobalytics (PoE 2): лоты трейда и экономика poe.ninja.
// @author       lewa68
// @match        https://poe.ninja/*
// @match        https://mobalytics.gg/*
// @icon         ${RAW}/icons/icon48.png
// @homepageURL  https://github.com/${REPO}
// @supportURL   https://github.com/${REPO}/issues
// @updateURL    ${RAW}/dist/${NAME}.meta.js
// @downloadURL  ${RAW}/dist/${NAME}.user.js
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
`;

const raw = {
  name: 'raw',
  setup(build) {
    build.onResolve({ filter: /\?raw$/ }, (a) => ({ path: path.resolve(a.resolveDir, a.path.replace(/\?raw$/, '')), namespace: 'raw' }));
    build.onLoad({ filter: /.*/, namespace: 'raw' }, (a) => ({ contents: fs.readFileSync(a.path, 'utf8'), loader: 'text' }));
  },
};

const out = await esbuild.build({
  entryPoints: [path.join(root, 'src/userscript/entry.js')],
  bundle: true, format: 'iife', target: 'chrome111', charset: 'utf8', legalComments: 'none', write: false,
  loader: { '.css': 'text', '.html': 'text' },
  inject: [path.join(root, 'src/userscript/chromeGlobal.js')],
  define: { __PNP_VERSION__: JSON.stringify(version) },
  plugins: [raw],
});
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, `dist/${NAME}.user.js`), `${header}\n${out.outputFiles[0].text}`);
fs.writeFileSync(path.join(root, `dist/${NAME}.meta.js`), header);
console.log(`built dist/${NAME}.user.js v${version}, ${(out.outputFiles[0].text.length / 1024).toFixed(0)} KB`);
