/**
 * Measures gain compensation off the audio thread. It holds its own engine with the page's pack, selects what the page
 * selects and replies with that sound's compensation gain, which the page forwards to the AudioWorklet.
 * VERIFIED: measuring in the AudioWorklet took 20-36 ms per new sound and Chromium reported about two playout glitches per
 * program step (2026-12-12); with the measurement here the worklet only ramps to the received gain.
 */
import { Workstation, readPack } from '../../../src/index.ts';

export type MeasureRequest =
  | { type: 'load'; wasm: ArrayBuffer; pack: ArrayBuffer; rate: number }
  | { type: 'measure'; mode: string; bank: string; slot: number; key?: string };
export type MeasureReply = { type: 'trim'; selection: string; trim: number } | { type: 'error'; message: string };

let device: Workstation | undefined;
self.onmessage = ({ data: m }: MessageEvent<MeasureRequest>) => {
  const post = (r: MeasureReply) => (self as unknown as Worker).postMessage(r);
  try {
    if (m.type === 'load') {
      device = new Workstation(new WebAssembly.Module(m.wasm), readPack(m.pack), m.rate);
      device.setCompensation(true);
    } else if (device) {
      if (m.mode === 'sound') device.selectSound(m.key!);
      else if (m.mode === 'combi') device.selectCombi(m.bank, m.slot);
      else device.selectProgram(m.bank, m.slot);
      if (device.selectionKey) post({ type: 'trim', selection: device.selectionKey, trim: device.gainTrim });
    }
  } catch (e) {
    post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
