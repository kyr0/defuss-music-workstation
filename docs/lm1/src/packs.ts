/**
 * The page's side of pack loading: the collections the page offers and one call that returns a pack's bytes, with
 * progress, from the pack worker (pack-worker.ts). A collection may layer a PCM-free patch pack over a base pack.
 * VERIFIED: the packaged e2e downloads the compressed Libre Studio pack and reads it back from OPFS after a reload.
 */
import { layerPatches } from '../../../src/index.ts';

/** A pack file: size and sha256 describe the decoded pack and enable the OPFS cache; compressed is the download size. */
export type PackFile = { url: string; size?: number; sha256?: string; compressed?: number };
export type Collection = PackFile & { label: string; base?: string | PackFile; bank?: string; program?: number };
export type PackRequest = PackFile & { id: number };
export type Progress = { phase: 'download' | 'decode' | 'cache'; loaded: number; total: number };
export type PackReply =
  | ({ id: number; type: 'progress' } & Progress)
  | { id: number; type: 'done'; buffer: ArrayBuffer; cached: boolean; stored: boolean }
  | { id: number; type: 'error'; message: string };
export type Loaded = { buffer: ArrayBuffer; cached: boolean; stored: boolean };

let worker: Worker | undefined, next = 0;
const waiting = new Map<number, { done: (l: Loaded) => void; fail: (e: Error) => void; progress: (p: Progress) => void }>();

function packWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./pack-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<PackReply>) => {
    const m = e.data, job = waiting.get(m.id);
    if (!job) return;
    if (m.type === 'progress') job.progress(m);
    else {
      waiting.delete(m.id);
      if (m.type === 'done') job.done(m);
      else job.fail(Error(m.message));
    }
  };
  return worker;
}

/** The decoded bytes of one pack file; the URL is resolved against the page. */
export function fetchPack(file: PackFile, progress: (p: Progress) => void): Promise<Loaded> {
  const id = ++next;
  return new Promise((done, fail) => {
    waiting.set(id, { done, fail, progress });
    packWorker().postMessage({ ...file, id, url: new URL(file.url, location.href).href } satisfies PackRequest);
  });
}

/** A collection's pack: its own file, or its patches layered over its base. */
export async function collectionPack(c: Collection, progress: (p: Progress) => void): Promise<Loaded> {
  if (!c.base) return fetchPack(c, progress);
  const base = await fetchPack(typeof c.base === 'string' ? { url: c.base } : c.base, progress);
  const patches = await fetchPack(c, progress);
  return { buffer: layerPatches(base.buffer, patches.buffer), cached: base.cached && patches.cached, stored: base.stored && patches.stored };
}

/**
 * The collections the build lists, which the published site offers. With `?private` in the page address a full
 * handoff's private collections come first, each label once. Why not always merge them: the human asked that a local
 * page offer exactly what the published site offers (2026-12-13), and the private ones replaced its Libre Studio.
 */
export async function collectionList(): Promise<Collection[]> {
  const pub = await fetch('assets/collections.json');
  if (!pub.ok) throw Error('Collection directory returned ' + pub.status);
  const shared: Collection[] = await pub.json();
  if (!new URLSearchParams(location.search).has('private')) return shared;
  const local = await fetch('../../private/collections.json');
  if (!local.ok && local.status !== 404) throw Error('Collection directory returned ' + local.status);
  const own: Collection[] = local.ok ? await local.json() : [];
  return [...own, ...shared.filter(c => !own.some(o => o.label === c.label))];
}
