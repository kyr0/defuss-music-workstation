/**
 * What the 40 x 2 display shows: pure text from the panel's state. Line 1 names the mode, the slot and the sound as the
 * original hardware does ("PROG  I00 Piano 16'"); line 2 holds eight five-character fields under the cursor keys A to H, or a page,
 * a load bar or a message. Why pure: the page owns the state and only writes these lines, so every screen is a value a
 * test can compare.
 */
export const COLS = 40;
export type Mode = 'program' | 'combi' | 'song' | 'sound' | 'foreign' | 'global';
export type Params = { cutoff: number; release: number; dry: boolean };
export type View = {
  mode: Mode;
  slot: number;
  name: string;
  card: boolean;
  bank: string;
  collection: string;
  page: number;
  cursor: number;
  params: Params;
  entry?: string;
  message?: string;
  load?: { label: string; loaded: number; total: number; phase: string };
};

const LABEL: Record<Mode, string> = {
  program: 'PROG', combi: 'COMBI', song: 'SEQ', sound: 'MULTI', foreign: 'INVENT', global: 'GLOBAL',
};
/** The parameters under cursor keys A, B and C; D to H have none. */
export const FIELDS = ['cutoff', 'release', 'dry'] as const;
export const GLOBAL_PAGES = ['COLLECTION', 'BANK'] as const;

const fit = (s: string) => s.slice(0, COLS).padEnd(COLS);
// VERIFIED: the LCD font covers ASCII and → ← ↑ ↓ ° · █ ♪ (defuss-shadcn lcd skill); anything else would draw hollow.
const ascii = (s: string) => s.replace(/[^\x20-\x7e→←↑↓°·█♪]/g, '?');
const signed = (v: number) => (v < 0 ? '-' : '+') + String(Math.abs(Math.round(v))).padStart(2, '0');

export function field(params: Params, i: number) {
  if (i === 0) return 'F' + signed(params.cutoff);
  if (i === 1) return 'R' + params.release.toFixed(1);
  if (i === 2) return params.dry ? 'EOFF' : 'E ON';
  return '    ';
}

export function bar(loaded: number, total: number, width: number) {
  const n = total ? Math.round((Math.min(loaded, total) / total) * width) : 0;
  return '█'.repeat(n) + '·'.repeat(width - n);
}

export function screen(v: View): [string, string] {
  const digits = v.mode === 'sound' ? 3 : 2;
  const number = v.entry !== undefined ? v.entry.padEnd(digits, '_') : String(v.slot).padStart(digits, '0');
  const top = v.mode === 'global'
    ? `GLOBAL  ${v.page + 1} ${GLOBAL_PAGES[v.page]}`
    : `${LABEL[v.mode].padEnd(6)} ${v.mode === 'program' || v.mode === 'combi' ? (v.card ? 'C' : 'I') : ''}${number} ${ascii(v.name)}`;
  let bottom: string;
  if (v.load) {
    const pct = v.load.total ? Math.floor((100 * Math.min(v.load.loaded, v.load.total)) / v.load.total) : 0;
    bottom = `${v.load.phase.toUpperCase().slice(0, 6).padEnd(7)}${bar(v.load.loaded, v.load.total, 27)} ${String(pct).padStart(3)}%`;
  } else if (v.message) bottom = ascii(v.message.toUpperCase());
  else if (v.mode === 'global') bottom = ascii(v.page === 0 ? v.collection : v.bank);
  else if (v.mode === 'song') bottom = 'START/STOP PLAYS THE 8-TRACK SONG';
  else bottom = Array.from({ length: 8 }, (_, i) => (i === v.cursor ? '→' : ' ') + field(v.params, i)).join('');
  return [fit(top), fit(bottom)];
}
