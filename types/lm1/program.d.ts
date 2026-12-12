import { type Bank, type Region, type Sample } from '../pack';
export declare const clamp: (n: number, lo: number, hi: number) => number;
export declare const signed: (n: number) => number;
export type Effect = {
    id: number;
    mix: [number, number];
    data: Uint8Array;
};
export type Routing = {
    slots: [Effect, Effect];
    serial: boolean;
    returns: [number, number];
};
export declare const THRU = 33;
export declare const dry: () => Routing;
export declare function effects(r: Uint8Array, o: number): Routing;
export declare function normalizeI3(b: Uint8Array, map: Record<string, number>): Uint8Array<ArrayBuffer>;
export declare function programData(bank: Bank, slot: number, map?: Record<string, number>): Uint8Array<ArrayBufferLike>;
export declare function soundFor(r: Uint8Array, osc: number, card: boolean): number;
export interface Timbre {
    slot: number;
    volume: number;
    pan: number;
    transpose: number;
    fine: number;
    lo: number;
    hi: number;
    minVel: number;
    maxVel: number;
    channel: number;
    group: number;
    instrumentPan: boolean;
    filter: number;
}
export declare function timbres(raw: Uint8Array, channel: number): Timbre[];
export declare function drumHit(global: Uint8Array | undefined, kit: number, note: number): {
    sound: string;
    pan: number;
    semitones: number;
    gain: number;
    decay: number;
} | undefined;
export declare function scaleCents(global: Uint8Array | undefined, key: number, strike: number): number;
/** Cutoff units per semitone: the engine's filter table spans ten octaves over 0-99 (filter_lut in native/lm1/voice.c). */
export declare const CUTOFF_PER_SEMITONE: number;
export declare const egTime: (x: number) => number;
export declare function voiceParams(raw: Uint8Array, osc: number, z: Region, s: Sample, rate: number, key: number, vel: number, pan: number, level: number, fine: number, drumSemis: number, drumDecay?: number): Float32Array<ArrayBuffer>;
