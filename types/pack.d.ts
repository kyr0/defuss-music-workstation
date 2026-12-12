export interface Region {
    sample: number;
    root: number;
    lo: number;
    hi: number;
    velLo?: number;
    velHi?: number;
    start?: number;
    loopStart?: number;
    loopEnd?: number;
    fixed?: boolean;
    tune?: number;
    gain?: number;
}
export interface Sample {
    offset: number;
    frames: number;
    rate: number;
    channels: number;
    sha256: string;
}
export interface Bank {
    id: string;
    label: string;
    model: 'lm1' | 'lm1-card' | 'i3';
    programs: string[];
    combis: string[];
    sources: string[];
    globalData?: string;
    sequence?: string;
    /** How many of the programs a panel offers; the ones after them only sound inside combinations. All when absent.
     * VERIFIED: a combination resolves its programs in one bank, so a program that repeats another bank's stays here. */
    listed?: number;
}
export interface Manifest {
    version: number;
    label: string;
    provenance: string;
    samples: Sample[];
    sounds: Record<string, Region[]>;
    soundNames: Record<string, string>;
    banks: Bank[];
    foreign: {
        model: string;
        source: string;
        status: string;
        objects?: {
            kind: string;
            name: string;
            sha256: string;
            audition?: {
                bank: string;
                mode: 'program' | 'combi';
                slot: number;
            };
        }[];
    }[];
    i3Map?: Record<string, number>;
}
export interface SoundPack {
    meta: Manifest;
    pcm: Int16Array;
}
export declare function bytes(s: string): Uint8Array;
export declare const recordName: (r: Uint8Array) => string;
export declare const nameOf: (s: string) => string;
export declare function readPack(buffer: ArrayBuffer): SoundPack;
/** Mount a PCM-free bank package over a complete sound set. Existing slot IDs are stable. */
export declare function layerPatches(baseBuffer: ArrayBuffer, patchBuffer: ArrayBuffer): ArrayBuffer;
