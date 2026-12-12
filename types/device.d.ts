import { type Bank, type SoundPack } from './pack';
import { EffectRack } from './lm1/effects';
export declare class Workstation {
    readonly rate: number;
    readonly pack: SoundPack;
    bank?: Bank;
    mode: 'program' | 'combi' | 'capture' | 'multi';
    selected: number;
    rack: EffectRack;
    master: number;
    cutoffOffset: number;
    releaseScale: number;
    lastMissingSound: string;
    compensation: boolean;
    /** Off in the AudioWorklet: there a worker measures (applyTrim), because a 20-36 ms measurement on the audio thread drops audio. */
    measureInline: boolean;
    private core;
    private samplesBase;
    private params;
    private buses;
    private parts;
    private receiveChannel;
    private tag;
    private held;
    private vol;
    private expression;
    private limiter;
    private frame;
    private last;
    private gap;
    private join;
    private joining;
    private trim;
    private applied;
    private smooth;
    private trims;
    private selection;
    private bankMsb;
    private internal?;
    private card?;
    private global?;
    private systemGlobal?;
    constructor(wasm: WebAssembly.Module, pack: SoundPack, rate?: number);
    get activeVoices(): number;
    /** Output delay in frames: the limiter's look-ahead (about 1 ms). Live and offline renders share it. */
    get latency(): number;
    private resolve;
    private reset;
    /** Silences everything at once, without the 5 ms join of a selection. */
    panic(): void;
    setGlobalBank(id: string): void;
    private part;
    selectProgram(id: string, slot: number, ch?: number): void;
    selectSound(key: string): void;
    selectCombi(id: string, slot: number, internalId?: string, cardId?: string, ch?: number): void;
    setMulti(id: string, slots: number[], channels?: number[], levels?: number[], pans?: number[], transpose?: number[], detune?: number[]): void;
    /** Turns gain compensation on or off. Measuring a sound the first time silences it, like selecting it. */
    setCompensation(on: boolean): void;
    /** The current sound's identity for gain compensation ('' for a song), and its compensation gain once known. */
    get selectionKey(): string;
    get gainTrim(): number;
    /** The compensation gain applied to the output now (it ramps towards gainTrim). */
    get appliedGain(): number;
    /** Stores a gain measured elsewhere for a sound; the current sound ramps to it over about 10 ms. */
    applyTrim(selection: string, trim: number): void;
    private selectionChanged;
    /** A selection has silenced the voices, so its gain applies at once; a later change ramps. */
    private compensate;
    /** The gain that brings the loudest reference note to TARGET_LUFS, from the stereo output before master volume and limiter. */
    private measure;
    noteOn(key: number, velocity: number, ch?: number): void;
    noteOff(key: number, ch?: number): void;
    midi(msg: ArrayLike<number>): void;
    render(left: Float32Array, right: Float32Array, offset?: number, count?: number, aux?: [Float32Array, Float32Array]): void;
}
