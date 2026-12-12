import { type Effect, type Routing } from './program';
export declare const effectNames: string[];
declare class Line {
    data: Float32Array;
    pos: number;
    constructor(size: number);
    read(delay: number): number;
    write(x: number): void;
}
declare class Network {
    lines: Line[];
    lengths: number[];
    damp: Float64Array<ArrayBuffer>;
    gains: number[];
    smooth: number;
    constructor(rate: number, size: number, rt: number, damping: number);
    tick(x: number, side: number): number;
}
declare class Unit {
    id: number;
    d: Uint8Array;
    line: Line;
    net?: Network;
    state: Float64Array<ArrayBuffer>;
    rate: number;
    side: number;
    /** The raw delay-line output, before the EQ: the other channel's cross feedback. */
    echo: number;
    phase: number;
    phase2: number;
    speed: number;
    smooth: number;
    low: number;
    mid: number;
    feedback: number;
    lcoef: number;
    hcoef: number;
    bassGain: number;
    trebleGain: number;
    eqB0: number;
    eqB1: number;
    eqB2: number;
    eqA1: number;
    eqA2: number;
    eqZ1: number;
    eqZ2: number;
    constructor(id: number, d: Uint8Array, rate: number, side: number);
    process(x: number, otherDelay: number): number;
}
declare class Slot {
    units: Unit[];
    spec: Effect;
    left: number;
    right: number;
    constructor(s: Effect, rate: number);
    tick(l: number, r: number): void;
}
export declare class EffectRack {
    readonly route: Routing;
    a: Slot;
    b: Slot;
    serial: boolean;
    gains: number[];
    bypass: boolean;
    constructor(route: Routing, rate: number);
    process(b: Float32Array[], n: number): void;
}
export {};
