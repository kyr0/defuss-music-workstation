/**
 * A look-ahead peak limiter: the output is delayed by `latency` frames, so the gain can ramp down before a peak arrives
 * instead of dropping at the peak. Per frame: the gain each frame needs (ceiling / peak, else 1), its minimum over the
 * look-ahead window, a 150 ms release, then the mean of that over the same window. Every frame inside the mean's window has
 * a minimum that includes the delayed frame's own need, so the gain never exceeds it, and the gain moves in ramps.
 * VERIFIED: the instant-drop limiter it replaces turned each overshoot into a broadband click (2026-12-12: about 600 click
 * frames over the factory bank's chords at the page's level); tests/engine.test.mjs checks peaks, clicks and unity gain.
 * Why 1 ms: shorter ramps click again, longer ones add latency to live playing for no audible gain.
 */
export declare class Limiter {
    private readonly ceiling;
    readonly latency: number;
    private readonly need;
    private readonly gains;
    private readonly frames;
    private readonly recover;
    private at;
    private released;
    constructor(rate: number, ceiling?: number, releaseSeconds?: number);
    /** Takes the next four-channel frame and writes the frame from `latency` frames earlier, limited, into `out`. */
    push(a: number, b: number, c: number, d: number, out: Float64Array): void;
}
