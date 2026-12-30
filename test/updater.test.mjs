// Самообновление: разбор архива, проверки пакета, запись файлов, ответы GitHub.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { cmpVersion, unzip, prepare, writeFiles, latestRelease, installRelease, UpdateError } from '../src/core/updater.js';

assert.equal(cmpVersion('0.1.10', '0.1.9'), 1); assert.equal(cmpVersion('v0.2.0', '0.2'), 0); assert.equal(cmpVersion('0.1.4', '0.1.5'), -1);

const root = path.resolve(new URL('..', import.meta.url).pathname);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pnp-upd-'));
const zipPath = path.join(tmp, 'pkg.zip');
execSync(`zip -qr ${zipPath} . -x 'test/*' 'package.json' '.git/*'`, { cwd: root });
const buf = new Uint8Array(fs.readFileSync(zipPath));
const files = await unzip(buf);
const mf = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
assert.ok(files.length > 20, 'files in zip');
for (const f of files) assert.deepEqual(Buffer.from(f.data), fs.readFileSync(path.join(root, f.path)), `content ${f.path}`);

const older = { name: mf.name, version: '0.0.1' };
const pkg = prepare(files, older);
assert.equal(pkg.manifest.version, mf.version);
assert.throws(() => prepare(files, { name: mf.name, version: mf.version }), (e) => e instanceof UpdateError && e.kind === 'package');
assert.throws(() => prepare(files, { name: 'other', version: '0.0.1' }), /different extension/);
assert.throws(() => prepare([...files, { path: '../evil.js', data: new Uint8Array(1) }], older), /bad path/);
// архив с одной папкой верхнего уровня тоже годится
assert.equal(prepare(files.map((f) => ({ path: `pkg-1/${f.path}`, data: f.data })), older).files.some((f) => f.path === 'manifest.json'), true);

// поддельная папка с тем же интерфейсом, что у File System Access
const out = path.join(tmp, 'ext'); fs.mkdirSync(out);
const order = [];
const dirHandle = (p) => ({
  getDirectoryHandle: async (n, o) => { const q = path.join(p, n); if (o?.create) fs.mkdirSync(q, { recursive: true }); return dirHandle(q); },
  getFileHandle: async (n) => ({ createWritable: async () => { let d; return { write: async (x) => { d = x; }, close: async () => { fs.writeFileSync(path.join(p, n), d); order.push(n); } }; } }),
});
await writeFiles(dirHandle(out), pkg.files);
assert.equal(order.at(-1), 'manifest.json', 'manifest goes last');
for (const f of pkg.files) assert.deepEqual(fs.readFileSync(path.join(out, f.path)), fs.readFileSync(path.join(root, f.path)));

// GitHub: есть доступ к выпускам, нет доступа, сбой
const ok = async () => ({ ok: true, status: 200, url: 'https://github.com/a/b/releases/tag/v1.2.3' });
const r2 = await latestRelease(ok, 'a/b');
assert.deepEqual([r2.tag, r2.version, r2.url], ['v1.2.3', '1.2.3', 'https://github.com/a/b/releases/download/v1.2.3/poe-ninja-price-tags-1.2.3.zip']);
await assert.rejects(latestRelease(async () => ({ ok: false, status: 404, url: 'https://github.com/a/b/releases/latest' }), 'a/b'), (e) => e.kind === 'private');
await assert.rejects(latestRelease(async () => ({ ok: true, status: 200, url: 'https://github.com/login?return_to=x' }), 'a/b'), (e) => e.kind === 'private');
await assert.rejects(latestRelease(async () => ({ ok: false, status: 502, url: '' }), 'a/b'), (e) => e.kind === 'http');
await assert.rejects(latestRelease(async () => { throw new Error('offline'); }, 'a/b'), (e) => e.kind === 'network');

// полный цикл: скачали, проверили, записали
const out2 = path.join(tmp, 'ext2'); fs.mkdirSync(out2);
const v = await installRelease({ url: 'https://example.test/pkg.zip' }, dirHandle(out2), older, async () => ({ ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }));
assert.equal(v, mf.version); assert.ok(fs.existsSync(path.join(out2, 'src/background.js')));

if (process.env.LIVE) {
  for (const repo of [undefined, 'cli/cli']) try { console.log('live:', repo || 'own', await latestRelease(fetch, repo)); } catch (e) { console.log('live error:', repo || 'own', e.kind, e.message); }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('updater ok');
