// Самообновление: расширение само смотрит выпуски на GitHub, качает архив и переписывает свои файлы
// в папке, откуда оно загружено. Доступ к папке даётся один раз в настройках.
export const REPO = 'lewa68/poe-ninja-price-tags';
export const ASSET_PREFIX = 'poe-ninja-price-tags-';
const WEB = 'https://github.com';

export class UpdateError extends Error {
  constructor(kind, message) { super(message || kind); this.kind = kind; }
}

export function cmpVersion(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// Свежий выпуск: адрес /releases/latest сам перенаправляет на страницу последнего тега.
// Открытый репозиторий отвечает любому, закрытый — только вошедшему на GitHub в этом же браузере (идём с его куками).
export async function latestRelease(fetchFn = fetch, repo = REPO) {
  let page;
  try { page = await fetchFn(`${WEB}/${repo}/releases/latest`, { credentials: 'include', redirect: 'follow', cache: 'no-store' }); }
  catch (e) { throw new UpdateError('network', String(e?.message || e)); }
  const m = /\/releases\/tag\/(v?\d[\d.]*)$/.exec(page.url || '');
  if (page.status === 404 || (page.ok && !m)) throw new UpdateError('private', 'no access to releases: the repository is private and there is no GitHub login in this browser');
  if (!page.ok) throw new UpdateError(page.status === 429 ? 'ratelimit' : 'http', `GitHub ${page.status}`);
  const version = m[1].replace(/^v/, '');
  return { tag: m[1], version, url: `${WEB}/${repo}/releases/download/${m[1]}/${ASSET_PREFIX}${version}.zip` };
}

export async function download(url, fetchFn = fetch) {
  let res;
  try { res = await fetchFn(url, { credentials: url.startsWith(WEB) ? 'include' : 'omit', redirect: 'follow', cache: 'no-store' }); }
  catch (e) { throw new UpdateError('network', String(e?.message || e)); }
  if (!res.ok) throw new UpdateError('download', `HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Разбор zip: только то, что нужно для архива выпуска (без сжатия и deflate).
export async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new UpdateError('zip', 'not a zip archive');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const td = new TextDecoder();
  const files = [];
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new UpdateError('zip', 'broken central directory');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const path = td.decode(buf.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    if (path.endsWith('/')) continue;
    if (dv.getUint32(lho, true) !== 0x04034b50) throw new UpdateError('zip', 'broken local header');
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw.slice();
    else if (method === 8) data = await inflateRaw(raw);
    else throw new UpdateError('zip', `unsupported compression ${method}`);
    if (data.length !== usize) throw new UpdateError('zip', `size mismatch in ${path}`);
    files.push({ path, data });
  }
  return files;
}

const safePath = (p) => !!p && !p.startsWith('/') && !/[\\:]/.test(p) && p.split('/').every((s) => s && s !== '.' && s !== '..');

// Приводит архив к виду "manifest.json в корне" и проверяет, что это действительно новая версия этого расширения.
export function prepare(files, current) {
  let list = files;
  if (!list.some((f) => f.path === 'manifest.json')) {
    const top = list[0]?.path.split('/')[0];
    if (top && list.every((f) => f.path.startsWith(`${top}/`))) list = list.map((f) => ({ path: f.path.slice(top.length + 1), data: f.data }));
  }
  const mf = list.find((f) => f.path === 'manifest.json');
  if (!mf) throw new UpdateError('package', 'no manifest.json in the archive');
  let manifest;
  try { manifest = JSON.parse(new TextDecoder().decode(mf.data)); } catch { throw new UpdateError('package', 'manifest.json is broken'); }
  if (manifest.name !== current.name) throw new UpdateError('package', 'the archive is a different extension');
  if (cmpVersion(manifest.version, current.version) <= 0) throw new UpdateError('package', `archive version ${manifest.version} is not newer than ${current.version}`);
  const sw = manifest.background?.service_worker;
  if (!sw || !list.some((f) => f.path === sw)) throw new UpdateError('package', 'the archive is incomplete');
  for (const f of list) if (!safePath(f.path)) throw new UpdateError('package', `bad path ${f.path}`);
  return { manifest, files: list };
}

async function writeFile(dir, path, data) {
  const parts = path.split('/');
  let d = dir;
  for (const seg of parts.slice(0, -1)) d = await d.getDirectoryHandle(seg, { create: true });
  const fh = await d.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

// Манифест пишется последним: пока он старый, прерванная установка просто повторится.
export async function writeFiles(dir, files, onProgress) {
  const rest = files.filter((f) => f.path !== 'manifest.json');
  let i = 0;
  try {
    for (const f of rest) { await writeFile(dir, f.path, f.data); onProgress?.(++i, files.length); }
    await writeFile(dir, 'manifest.json', files.find((f) => f.path === 'manifest.json').data);
  } catch (e) { throw new UpdateError('write', String(e?.message || e)); }
}

// ---- привязанная папка расширения ----
function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('pnp-updater', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function kv(mode, fn) {
  const db = await idb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export const loadDir = () => kv('readonly', (s) => s.get('dir')).catch(() => null);
export const saveDir = (handle) => kv('readwrite', (s) => s.put(handle, 'dir'));
export const forgetDir = () => kv('readwrite', (s) => s.delete('dir'));

// Та ли это папка: манифест в ней должен совпасть с манифестом загруженного расширения.
export async function isOwnFolder(dir, loadedManifestText) {
  try {
    const fh = await dir.getFileHandle('manifest.json');
    const text = await (await fh.getFile()).text();
    const a = JSON.parse(text), b = JSON.parse(loadedManifestText);
    return a.name === b.name && a.version === b.version && a.background?.service_worker === b.background?.service_worker;
  } catch { return false; }
}

export async function dirPermission(dir) {
  try { return await dir.queryPermission({ mode: 'readwrite' }); } catch { return 'denied'; }
}

// Полный цикл установки в уже разрешённую папку.
export async function installRelease(rel, dir, current, fetchFn = fetch, onProgress) {
  const zip = await download(rel.url, fetchFn);
  const { manifest, files } = prepare(await unzip(zip), current);
  await writeFiles(dir, files, onProgress);
  return manifest.version;
}
