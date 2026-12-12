/** The LM-1 as a defuss-audio-processors producer: a multisound player (requested 2026-12-12, "the smallest change;
 * multisound only", its collection through DAP's recording input). `lm1Spec` is the processor description a DAP host
 * turns into a processor with its own `defineProcessor`; `lm1Recording` turns a collection (a DMW1 pack) into the
 * recording the host loads, and `lm1Capacity` gives the capacity that recording needs. This module imports nothing of
 * defuss-audio-processors, so the host's single copy runs it, as defuss-drum-machine's `dap` entry does.
 *
 * The module (engines/lm1-dap.wasm, native/lm1/dap.c) plays one multisound of the collection at a time, 16 voices.
 * Parameters set the sound and its envelope, filter, tuning and pan for the next note; level, bend and the damper act at
 * once. Notes arrive as parameter writes: `key`, then `noteOn` with a velocity (1 to 127; a write of 0 does nothing, as
 * with the drum machines' triggers) or `noteOff` 1. The MIDI map writes them from note messages on any channel; a program
 * change selects the sound, CC 7 sets the level, CC 64 the damper, CC 120 and 123 release every note.
 * Programs and effects stay in the workstation: a DAP rack puts its own effects after a producer.
 * VERIFIED: tests/dap.test.mjs renders it through defuss-audio-processors 0.2.1. */
import type { SoundPack } from './pack';
/** One parameter, as defuss-audio-processors' ParamSpec has it. */
export interface DapParam {
    readonly name: string;
    readonly default: number;
    readonly min: number;
    readonly max: number;
    readonly unit?: string;
}
/** A parameter change one MIDI message makes (defuss-audio-processors' MidiChange). */
export interface DapMidiChange {
    readonly param: string;
    readonly value: number;
}
/** A processor description (defuss-audio-processors' ProcessorSpec) for its `defineProcessor`. */
export interface DapSpec {
    readonly name: string;
    readonly wasm: URL;
    readonly inputs: 0;
    readonly outputs: 2;
    readonly params: readonly DapParam[];
    readonly capacity: {
        readonly name: string;
        readonly default: number;
        readonly max: number;
    };
    readonly midi: (data: ArrayLike<number>) => readonly DapMidiChange[];
}
/** A recording as defuss-audio-processors takes one: planar float32 channels at a sample rate. */
export interface DapRecording {
    readonly sampleRate: number;
    readonly channels: readonly Float32Array[];
}
export declare const lm1Spec: DapSpec;
/** The collection's multisounds in the order the `sound` parameter counts them: numbered ones, then drums, then others. */
export declare function lm1Sounds(pack: SoundPack): {
    key: string;
    name: string;
}[];
/** The recording that carries a collection into the module: a header, the zone table and the PCM, one float channel. */
export declare function lm1Recording(pack: SoundPack, sampleRate?: number): DapRecording;
/** Seconds of capacity the module needs for `recording` at `sampleRate`: the smallest float32 number of seconds whose
 * frames, ceil(seconds * sampleRate), hold the recording, as defuss-audio-processors' sampleCapacity computes it. */
export declare function lm1Capacity(recording: DapRecording, sampleRate: number): number;
