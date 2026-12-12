import { type Bank } from './pack';
export interface Event {
    frame: number;
    data: number[];
}
export interface Tick {
    tick: number;
    data: number[];
    tempo?: number;
}
export declare function framesFromTicks(events: Tick[], ppq: number, rate: number, bpm?: number): Event[];
export declare function readMidi(buffer: ArrayBuffer, rate: number): Event[];
export declare function readSong(bank: Bank, song: number, rate: number): {
    name: string;
    channels: number[];
    slots: number[];
    levels: number[];
    pans: number[];
    transpose: number[];
    detune: number[];
    route: import(".").Routing;
    events: Event[];
};
export declare function pianoPhrase(rate: number): Event[];
