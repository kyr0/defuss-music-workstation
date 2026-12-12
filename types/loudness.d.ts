/** The highest momentary loudness (400 ms windows every 100 ms) in LUFS; -Infinity for silence or audio under 400 ms. */
export declare function momentaryLoudness(channels: Float32Array[], rate: number): number;
