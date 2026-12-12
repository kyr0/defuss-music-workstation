/**
 * The instrument page: it renders the front panel and the tools once (panel.tsx), owns the panel's state, writes the
 * display (display.ts) and the lamps from it, and drives the voice engine in an AudioWorklet (src/transport/live.ts).
 * Packs come from the pack worker with progress and an OPFS cache (packs.ts). Why the state lives here and the
 * display is a pure function of it: every key only changes the state, then one render() writes the display, the lamps
 * and the sound selection, so no key can leave the display and the sound out of step.
 * VERIFIED: tests/browser.py drives each kind of panel key, the joystick, the keyboard and the tools on the installed page.
 */
import './styles.css';
import 'defuss-shadcn/dist/components/core.js';
import 'defuss-shadcn/dist/components/lcd/lcd.js';
import 'defuss-shadcn/dist/components/led/led.js';
import 'defuss-shadcn/dist/components/haptic-button/haptic-button.js';
import 'defuss-shadcn/dist/components/fader/fader.js';
import 'defuss-shadcn/dist/components/lever/lever.js';
import 'defuss-shadcn/dist/components/keyboard/keyboard.js';
import { morph } from 'defuss-morph';
import { readPack, nameOf, pianoPhrase, readSong, type Bank, type SoundPack } from '../../../src/index.ts';
import { connectWorkstation } from '../../../src/transport/live.ts';
import { Panel, Tools } from './panel.tsx';
import { collectionList, collectionPack, type Collection, type Progress } from './packs.ts';
import { FIELDS, GLOBAL_PAGES, screen, type Mode, type Params, type View } from './display.ts';
import type { MeasureReply, MeasureRequest } from './measure-worker.ts';

type Api = { api?: { setState: (state: string, config: object) => void } };
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const ORDER: Mode[] = ['program', 'combi', 'song', 'sound', 'foreign'];
const MODE_KEYS: Record<string, Mode> = {
  prog: 'program', combi: 'combi', seq: 'song', global: 'global', 'edit-prog': 'sound', 'edit-combi': 'foreign',
};

let wasm: ArrayBuffer, data: ArrayBuffer | undefined, pack: SoundPack | undefined;
let ctx: AudioContext | undefined, node: AudioWorkletNode | undefined, opening: Promise<void> | undefined, measurer: Worker | undefined;
let collections: Collection[] = [], collection = 0, request = 0, playing = false, generation = 0;
let midiAccess: MIDIAccess | undefined, recentFile: { label: string; buffer: ArrayBuffer } | undefined;
let messageTimer = 0, entryTimer = 0;
const held = new Set<number>();
const state = {
  mode: 'program' as Mode, back: 'program' as Mode, bankId: '', slot: 0, page: 0, cursor: -1,
  params: { cutoff: 0, release: 1, dry: false } as Params, master: 84, compensate: true,
  entry: undefined as string | undefined, message: undefined as string | undefined, load: undefined as View['load'],
};

const status = (s: string) => ($('status').textContent = s);
const send = (m: object) => node?.port.postMessage(m);
/** Asks the measure worker for a sound's compensation gain; its reply goes on to the worklet. */
const measure = (m: Omit<Extract<MeasureRequest, { type: 'measure' }>, 'type'>) => measurer?.postMessage({ type: 'measure', ...m } satisfies MeasureRequest);
const banks = () => pack?.meta.banks.filter((b) => b.programs.length || b.combis.length) ?? [];
const bank = (): Bank | undefined => banks().find((b) => b.id === state.bankId);
const objects = () => pack?.meta.foreign.flatMap((f) => f.objects ?? []) ?? [];
const soundKeys = () => Object.keys(pack?.meta.soundNames ?? {});

function names(mode: Mode): string[] {
  const b = bank();
  if (mode === 'program') return b?.programs.slice(0, b.listed).map((s) => nameOf(s) || '(empty)') ?? [];
  if (mode === 'combi') return b?.combis.map((s) => nameOf(s) || '(empty)') ?? [];
  if (mode === 'song') return b?.sequence ? Array.from({ length: 10 }, (_, i) => readSong(b, i, 48000).name || 'Song ' + i) : [];
  if (mode === 'sound') return soundKeys().map((k) => pack!.meta.soundNames[k]!);
  if (mode === 'foreign') return objects().map((o) => o.kind + ' ' + o.name);
  return [];
}
const available = (mode: Mode) => mode === 'global' || names(mode).length > 0;

function counterpart() {
  const ref = objects()[state.slot]?.audition;
  const b = ref && pack?.meta.banks.find((x) => x.label === ref.bank);
  const record = b && (ref.mode === 'combi' ? b.combis : b.programs)[ref.slot];
  return record ? { ...ref, id: b.id, name: nameOf(record) } : undefined;
}

function view(): View {
  const mode = state.mode, b = bank();
  return {
    mode, slot: state.slot, name: names(mode)[state.slot] ?? '', card: b?.model === 'lm1-card', bank: b?.label ?? 'NO BANK',
    collection: collections[collection]?.label ?? recentFile?.label ?? '', page: state.page, cursor: state.cursor,
    params: state.params, entry: state.entry, message: state.message, load: state.load,
  };
}

/** Writes the display and the lamps from the state. */
function render() {
  const lines = screen(view()), lcd = $('lcd') as HTMLElement & Api;
  if (lcd.api) lcd.api.setState('default', { lines });
  else lcd.querySelectorAll('.lcd-line').forEach((line, i) => (line.textContent = lines[i] ?? ''));
  const lit = (id: string, on: boolean) => $('led-' + id)?.toggleAttribute('data-lit', on);
  for (const [id, mode] of Object.entries(MODE_KEYS)) lit(id, state.mode === mode);
  lit('int', !!bank() && bank()!.model !== 'lm1-card');
  lit('card', bank()?.model === 'lm1-card');
  lit('gain-comp', state.compensate);
}

/** Shows a message on line 2: for 1.6 s, or until the next key when `stay` (an error must not vanish unseen). */
function flash(message: string, stay = false) {
  state.message = message;
  clearTimeout(messageTimer);
  if (!stay) messageTimer = window.setTimeout(() => ((state.message = undefined), render()), 1600);
  render();
}

/** Sends the selected sound to the engine. */
function select() {
  const mode = state.mode;
  if (!pack || mode === 'global') return;
  if (mode === 'foreign') {
    send({ type: 'panic' });
    const ref = counterpart();
    if (ref) {
      send({ type: 'select', mode: ref.mode, bank: ref.id, slot: ref.slot });
      measure({ mode: ref.mode, bank: ref.id, slot: ref.slot });
    }
    status(ref ? 'LM-1 audition: ' + ref.name : 'Original modwave object · LM-1 factory audition unavailable');
  } else if (mode === 'song') {
    send({ type: 'panic' });
    status('Press START/STOP to play the eight-track song.');
  } else {
    const key = mode === 'sound' ? soundKeys()[state.slot] : String(state.slot);
    send({ type: 'select', mode, bank: state.bankId, slot: Number(key), key });
    measure({ mode, bank: state.bankId, slot: Number(key), key });
    status(bank()?.model === 'i3' && mode !== 'sound' ? 'i3 voice parameters · LM-1 multisound substitution' : 'Ready');
  }
}

function controls() {
  send({ type: 'controls', cutoff: state.params.cutoff, release: state.params.release, master: state.master / 127, dry: state.params.dry,
    compensate: state.compensate });
}

function setMode(mode: Mode) {
  if (!available(mode)) return flash('NOT IN THIS ' + (mode === 'sound' || mode === 'foreign' ? 'COLLECTION' : 'BANK'));
  if (mode !== 'global') state.back = mode;
  if (state.mode !== mode) state.slot = 0;
  state.mode = mode;
  state.entry = undefined;
  select();
  render();
}

function setBank(id: string) {
  state.bankId = id;
  if (state.mode !== 'global' && !available(state.mode)) state.mode = ORDER.find(available) ?? 'global';
  state.slot = Math.min(state.slot, Math.max(0, names(state.mode).length - 1));
  select();
  render();
}

function stepBank(d: number, internalOnly = false) {
  const list = banks().filter((b) => !internalOnly || b.model !== 'lm1-card');
  if (!list.length) return flash('NO BANKS IN THIS COLLECTION');
  const at = list.findIndex((b) => b.id === state.bankId);
  setBank(list[(at + d + list.length) % list.length]!.id);
}

function step(d: number) {
  if (state.mode === 'global') {
    if (state.page === 0) return void chooseCollection((collection + d + collections.length) % collections.length).catch(fail);
    return stepBank(d);
  }
  const n = names(state.mode).length;
  if (!n) return;
  state.slot = (state.slot + d + n) % n;
  select();
  render();
}

function digit(n: number) {
  if (state.mode === 'global') return;
  const count = names(state.mode).length, width = String(Math.max(1, count - 1)).length;
  state.entry = (state.entry ?? '') + n;
  clearTimeout(entryTimer);
  const commit = () => {
    const slot = Number(state.entry);
    state.entry = undefined;
    if (slot < count) {
      state.slot = slot;
      select();
      render();
    } else flash('NO ' + slot + ' IN THIS ' + (state.mode === 'sound' ? 'COLLECTION' : 'BANK'));
  };
  if (state.entry.length >= width) commit();
  else {
    entryTimer = window.setTimeout(commit, 1500);
    render();
  }
}

function cursor(i: number) {
  if (i >= FIELDS.length) return flash('NO PARAMETER ON ' + 'ABCDEFGH'[i]);
  state.cursor = state.cursor === i ? -1 : i;
  const p = state.params, v = [((p.cutoff + 45) / 90) * 127, ((p.release - 0.2) / 2.8) * 127, p.dry ? 127 : 0][i]!;
  const fader = $<HTMLInputElement>('value');
  fader.value = String(Math.round(v));
  render();
}

function value() {
  const v = Number($<HTMLInputElement>('value').value);
  if (state.cursor === 0) state.params.cutoff = Math.round((v / 127) * 90 - 45);
  else if (state.cursor === 1) state.params.release = Math.round((0.2 + (v / 127) * 2.8) * 10) / 10;
  else if (state.cursor === 2) state.params.dry = v >= 64;
  else if (state.mode !== 'global') {
    const n = names(state.mode).length;
    if (!n) return;
    const slot = Math.round((v / 127) * (n - 1));
    if (slot === state.slot) return;
    state.slot = slot;
    select();
    return render();
  } else return;
  controls();
  render();
}

async function startStop() {
  if (playing) return stop();
  const mode = state.mode === 'global' ? state.back : state.mode;
  if (mode === 'foreign' && !counterpart()) return flash('LM-1 FACTORY BANK REQUIRED');
  await enable();
  send({ type: 'panic' });
  select();
  if (mode === 'song') send({ type: 'song', bank: state.bankId, slot: state.slot });
  else {
    const start = Math.ceil((ctx!.currentTime + 0.035) * ctx!.sampleRate);
    send({ type: 'events', events: pianoPhrase(ctx!.sampleRate).map((e) => ({ ...e, frame: e.frame + start })) });
  }
  playing = true;
  status(mode === 'song' ? 'Playing song' : mode === 'foreign' ? 'Playing LM-1 reference preset · ' + counterpart()?.name : 'Playing phrase');
}

function stop() {
  playing = false;
  generation++;
  send({ type: 'panic' });
  status('Stopped');
}

const PANEL_KEYS: Record<string, () => unknown> = {
  int: () => stepBank(1, true),
  card: () => {
    const card = banks().find((b) => b.model === 'lm1-card');
    return card ? setBank(card.id) : flash('NO CARD IN THIS COLLECTION');
  },
  up: () => step(1),
  down: () => step(-1),
  'page-up': () => (state.mode === 'global' ? ((state.page = (state.page + 1) % GLOBAL_PAGES.length), render()) : stepBank(1)),
  'page-down': () => (state.mode === 'global' ? ((state.page = (state.page + GLOBAL_PAGES.length - 1) % GLOBAL_PAGES.length), render()) : stepBank(-1)),
  compare: () => {
    state.params.dry = !state.params.dry;
    controls();
    flash(state.params.dry ? 'COMPARE: DRY OUTPUT, EFFECTS BYPASSED' : 'COMPARE: EFFECTS ON');
  },
  start: () => startStop().catch(fail),
  // On by default: the factory sounds differ by up to 34 dB. Off plays the original levels.
  'gain-comp': () => {
    state.compensate = !state.compensate;
    controls();
    flash(state.compensate ? 'GAIN COMP ON: EQUAL LOUDNESS' : 'GAIN COMP OFF: ORIGINAL LEVELS');
  },
  rec: () => flash('RECORDING IS NOT AVAILABLE'),
  'bank-hold': () => flash('BANK HOLD IS NOT AVAILABLE'),
};
function key(id: string) {
  clearTimeout(messageTimer);
  state.message = undefined;
  if (!pack) return render();
  if (MODE_KEYS[id]) return setMode(MODE_KEYS[id]!);
  if (/^\d$/.test(id)) return digit(Number(id));
  if (id.startsWith('cur-')) return cursor(id.charCodeAt(4) - 97);
  PANEL_KEYS[id]?.();
}

function fail(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  status(message);
  flash('ERROR: ' + message, true);
}

async function enable() {
  if (!data) throw Error('The instrument is still loading');
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  await ctx.resume();
  if (node) return;
  opening ??= (async () => {
    node = await connectWorkstation(ctx!, new URL('worklet.js', location.href), wasm, data!);
    node.connect(ctx!.destination);
    node.port.onmessage = (e) => {
      if (e.data.type === 'meter') {
        $('voices').textContent = e.data.voices + ' / 16 oscillators';
        $('voices').dataset.gain = e.data.gain.toFixed(3);
      }
      else if (e.data.type === 'error') status(e.data.message);
    };
    $('audio').textContent = 'Audio enabled';
    measurer?.terminate();
    measurer = new Worker(new URL('./measure-worker.js', import.meta.url), { type: 'module' });
    measurer.onmessage = (e: MessageEvent<MeasureReply>) => {
      if (e.data.type === 'trim') send({ type: 'trim', selection: e.data.selection, trim: e.data.trim });
    };
    measurer.postMessage({ type: 'load', wasm, pack: data!, rate: ctx!.sampleRate } satisfies MeasureRequest);
    controls();
    select();
  })().finally(() => (opening = undefined));
  await opening;
}

function progress(label: string, p: Progress) {
  state.load = { label, phase: p.phase === 'download' ? 'LOAD' : p.phase === 'decode' ? 'DECODE' : 'CACHE', loaded: p.loaded, total: p.total };
  render();
}

async function usePack(fresh: ArrayBuffer, ticket: number, preferred?: Collection) {
  const checked = readPack(fresh);
  if (opening) await opening;
  if (ticket !== request) return;
  if (node) {
    send({ type: 'panic' });
    node.disconnect();
    node.port.close();
    node = undefined;
  }
  data = fresh;
  pack = checked;
  playing = false;
  const list = banks();
  const chosen = list.find((b) => b.label === preferred?.bank) ?? list.find((b) => b.label.toLowerCase() === 'lm1preld') ?? list[0];
  state.bankId = chosen?.id ?? '';
  state.mode = ORDER.find(available) ?? 'global';
  state.slot = preferred?.bank && chosen?.label === preferred.bank ? preferred.program ?? 0 : 0;
  state.back = state.mode;
  render();
  if (ctx) await enable();
  else select();
}

async function chooseCollection(index: number) {
  const item = collections[index];
  if (!item) return;
  const ticket = ++request;
  collection = index;
  $<HTMLSelectElement>('collection').value = String(index);
  status('Loading ' + item.label + '…');
  const loaded = await collectionPack(item, (p) => ticket === request && progress(item.label, p)).finally(() => {
    // A failed download must not leave the load bar on the display, where it would hide the error.
    if (ticket === request) state.load = undefined;
  });
  if (ticket !== request) return;
  await usePack(loaded.buffer, ticket, item);
  status(item.label + (loaded.cached ? ' · from the browser cache' : loaded.stored ? ' · downloaded and cached' : ' · downloaded'));
}

function fillCollections(selected: string) {
  const rows = collections.map((c, i) => <option value={String(i)}>{c.label}</option>);
  if (recentFile) rows.push(<option value="file">{'Local file · ' + recentFile.label}</option>);
  morph($('collection'), <>{rows}</>);
  $<HTMLSelectElement>('collection').value = selected;
}

async function midi() {
  if (!navigator.requestMIDIAccess) throw Error('Web MIDI is unavailable in this browser.');
  await enable();
  midiAccess ??= await navigator.requestMIDIAccess();
  const attach = () => {
    for (const port of midiAccess!.inputs.values()) port.onmidimessage = (e) => e.data && send({ type: 'midi', data: Array.from(e.data) });
    $('midi').textContent = midiAccess!.inputs.size + ' MIDI inputs';
  };
  midiAccess.onstatechange = attach;
  attach();
}

async function openFile() {
  const file = $<HTMLInputElement>('file').files?.[0];
  if (!file) return;
  const ticket = ++request, buffer = await file.arrayBuffer();
  await usePack(buffer, ticket);
  if (ticket !== request) return;
  recentFile = { label: file.name, buffer };
  fillCollections('file');
}

async function note(n: number, on: boolean, velocity: number) {
  if (!on) {
    held.delete(n);
    return send({ type: 'midi', data: [128, n, 0] });
  }
  held.add(n);
  const g = generation;
  await enable();
  if (g === generation && held.has(n)) send({ type: 'midi', data: [144, n, Math.max(1, Math.min(127, velocity))] });
}

morph($('app'), <>
  <Panel actions={{
    key: (id) => { try { key(id); } catch (e) { fail(e); } },
    collection: () => {
      const v = $<HTMLSelectElement>('collection').value;
      if (v === 'file' && recentFile) void usePack(recentFile.buffer, ++request).catch(fail);
      else void chooseCollection(Number(v)).catch(fail);
    },
  }} />
  <Tools actions={{
    audio: () => void enable().catch(fail),
    midi: () => void midi().catch(fail),
    open: () => $('file').click(),
    file: () => void openFile().catch(fail),
  }} />
</>);

$('value').addEventListener('input', () => value());
$('master').addEventListener('input', () => ((state.master = Number($<HTMLInputElement>('master').value)), controls()));
$('keys').addEventListener('keyboard-note', (e) => {
  const d = (e as CustomEvent<{ note: number; on: boolean; velocity: number }>).detail;
  note(d.note, d.on, d.velocity).catch(fail);
});
$('joystick').addEventListener('lever-change', (e) => {
  const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail, bend = Math.round(x) + 8192;
  // The LM-1 joystick: sideways bends the pitch, forward adds vibrato (CC1), back sweeps the filter (CC2).
  send({ type: 'midi', data: [224, bend & 127, bend >> 7] });
  send({ type: 'midi', data: [176, 1, Math.max(0, Math.round(y))] });
  send({ type: 'midi', data: [176, 2, Math.max(0, -Math.round(y))] });
});
const typing = (t: EventTarget | null) => t instanceof HTMLElement && ['SELECT', 'INPUT', 'TEXTAREA'].includes(t.tagName);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat && !typing(e.target)) {
    e.preventDefault();
    send({ type: 'midi', data: [176, 64, 127] });
  }
});
window.addEventListener('keyup', (e) => e.code === 'Space' && send({ type: 'midi', data: [176, 64, 0] }));
window.addEventListener('blur', () => {
  for (const n of held) send({ type: 'midi', data: [128, n, 0] });
  held.clear();
  send({ type: 'midi', data: [176, 64, 0] });
});

render();
Promise.all([fetch('assets/lm1.wasm').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(Error(r.status + ' lm1.wasm')))), collectionList()])
  .then(async ([w, list]) => {
    wasm = w;
    collections = list;
    fillCollections('0');
    await chooseCollection(0);
  })
  .catch(fail);
