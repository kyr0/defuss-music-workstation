import { Workstation } from './device';
import type { Event } from './sequence';
export declare function renderEvents(device: Workstation, events: Event[], frames: number): {
    left: Float32Array<ArrayBuffer>;
    right: Float32Array<ArrayBuffer>;
    rate: number;
};
export declare function encodeWav(left: Float32Array, right: Float32Array, rate: number): Uint8Array<ArrayBuffer>;
