/**
 * Fetches a sound pack for the page: the download with its progress, Brotli decoding of a `.br` pack
 * (defuss-brotli) and a copy of the decoded pack in the origin-private file system (defuss-storage/opfs), which the
 * next visit reads instead of the network. Why a dedicated worker: OPFS sync access handles exist only there, and
 * decoding is one synchronous call that would block the panel's thread for a pack of a few hundred MB.
 * Why the cache is keyed by the pack's SHA-256 rather than its URL: a rebuilt pack at the same URL gets a new key, and
 * a read that does not hash to its key (a write cut short) counts as a miss.
 */
import { init, decompress } from 'defuss-brotli/decompressor';
import { createOPFSStorage } from 'defuss-storage/opfs';
import type { PackReply, PackRequest } from './packs.ts';

// VERIFIED: defuss-storage bounds a single read or write to 64 MiB by default; 16 MiB parts stay well inside it.
const PART = 16 * 2 ** 20;
type Store = Awaited<ReturnType<typeof createOPFSStorage>>;
let store: Promise<Store | undefined> | undefined;
// OPFS is missing in some private windows; the pack then loads without a cache.
const opfs = () => (store ??= createOPFSStorage({ name: 'defuss-music-workstation' }).catch(() => undefined));
const hex = async (data: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>)), (b) =>
    b.toString(16).padStart(2, '0')).join('');

async function fromCache(r: PackRequest, post: (m: PackReply) => void) {
  if (!r.sha256 || !r.size) return;
  const storage = await opfs();
  if (!storage) return;
  const file = await storage.open(r.sha256 + '.dmw', { create: false, readOnly: true }).catch(() => undefined);
  if (!file) return;
  try {
    if ((await file.size()) !== r.size) return;
    const out = new Uint8Array(r.size);
    for (let at = 0; at < r.size; at += PART) {
      out.set(await file.readExactly(at, Math.min(PART, r.size - at)), at);
      post({ id: r.id, type: 'progress', phase: 'cache', loaded: Math.min(r.size, at + PART), total: r.size });
    }
    return (await hex(out)) === r.sha256 ? out : undefined;
  } finally {
    await file.close();
  }
}

// VERIFIED: (probe 2026-12-11, Chromium 151) a fetch body read through getReader(), pipeTo() or a TransformStream is
// reported as net::ERR_ABORTED in most runs although every byte arrives; XMLHttpRequest with progress events finished
// 4 of 4 runs. It also gives the progress and the whole ArrayBuffer without joining chunks.
function download(r: PackRequest, post: (m: PackReply) => void) {
  return new Promise<Uint8Array>((done, fail) => {
    const x = new XMLHttpRequest();
    x.responseType = 'arraybuffer';
    x.onprogress = (e) =>
      post({ id: r.id, type: 'progress', phase: 'download', loaded: e.loaded, total: e.lengthComputable ? e.total : r.compressed ?? 0 });
    x.onload = () => (x.status >= 200 && x.status < 300 ? done(new Uint8Array(x.response)) : fail(Error(`${x.status} ${r.url}`)));
    x.onerror = () => fail(Error('Network error loading ' + r.url));
    x.open('GET', r.url);
    x.send();
  });
}

async function remember(data: Uint8Array, sha256: string) {
  const storage = await opfs();
  if (!storage) return false;
  const file = await storage.open(sha256 + '.dmw', { create: true });
  try {
    await file.truncate(0);
    for (let at = 0; at < data.byteLength; at += PART) await file.write(at, data.subarray(at, at + PART));
    await file.flush();
    return true;
  } finally {
    await file.close();
  }
}

async function load(r: PackRequest, post: (m: PackReply) => void) {
  const hit = await fromCache(r, post);
  if (hit) return post({ id: r.id, type: 'done', buffer: hit.buffer as ArrayBuffer, cached: true, stored: true });
  let data: Uint8Array = await download(r, post);
  if (new URL(r.url).pathname.endsWith('.br')) {
    post({ id: r.id, type: 'progress', phase: 'decode', loaded: 0, total: r.size ?? 0 });
    await init();
    // The decoder caps its output (64 MiB by default); the collection states the pack's size.
    data = decompress(data, { maxOutputSize: r.size ?? 2 ** 31 - 1 });
  }
  if (r.size !== undefined && data.byteLength !== r.size) throw Error(`${r.url}: ${data.byteLength} bytes, expected ${r.size}`);
  if (r.sha256 && (await hex(data)) !== r.sha256) throw Error(`${r.url}: checksum differs from the collection`);
  // A full disk or a quota refusal only costs the cache, not the pack.
  const stored = r.sha256 ? await remember(data, r.sha256).catch(() => false) : false;
  const buffer = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data.buffer : data.slice().buffer;
  post({ id: r.id, type: 'done', buffer: buffer as ArrayBuffer, cached: false, stored });
}

self.onmessage = (e: MessageEvent<PackRequest>) => {
  const post = (m: PackReply) => (self as unknown as Worker).postMessage(m, m.type === 'done' ? [m.buffer] : []);
  load(e.data, post).catch((error: Error) => post({ id: e.data.id, type: 'error', message: error.message ?? String(error) }));
};
