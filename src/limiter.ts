/**
 * A look-ahead peak limiter: the output is delayed by `latency` frames, so the gain can ramp down before a peak arrives
 * instead of dropping at the peak. Per frame: the gain each frame needs (ceiling / peak, else 1), its minimum over the
 * look-ahead window, a 150 ms release, then the mean of that over the same window. Every frame inside the mean's window has
 * a minimum that includes the delayed frame's own need, so the gain never exceeds it, and the gain moves in ramps.
 * VERIFIED: the instant-drop limiter it replaces turned each overshoot into a broadband click (2026-12-12: about 600 click
 * frames over the factory bank's chords at the page's level); tests/engine.test.mjs checks peaks, clicks and unity gain.
 * Why 1 ms: shorter ramps click again, longer ones add latency to live playing for no audible gain.
 */
export class Limiter {
  readonly latency: number;
  private readonly need: Float64Array;
  private readonly gains: Float64Array;
  private readonly frames: Float64Array;
  private readonly recover: number;
  private at = 0;
  private released = 1;
  constructor(rate: number, private readonly ceiling = 0.98, releaseSeconds = 0.15) {
    const n = Math.max(1, Math.round(rate / 1000));
    this.latency = n - 1;
    this.need = new Float64Array(n).fill(1);
    this.gains = new Float64Array(n).fill(1);
    this.frames = new Float64Array(4 * n);
    this.recover = 1 - Math.exp(-1 / (releaseSeconds * rate));
  }
  /** Takes the next four-channel frame and writes the frame from `latency` frames earlier, limited, into `out`. */
  push(a: number, b: number, c: number, d: number, out: Float64Array) {
    const n = this.need.length, i = this.at, f = this.frames;
    const peak = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
    this.need[i] = peak > this.ceiling ? this.ceiling / peak : 1;
    let hold = 1, sum = 0;
    for (let k = 0; k < n; k++) if (this.need[k] < hold) hold = this.need[k];
    this.released = Math.min(hold, this.released + (1 - this.released) * this.recover);
    this.gains[i] = this.released;
    for (let k = 0; k < n; k++) sum += this.gains[k];
    f[4 * i] = a; f[4 * i + 1] = b; f[4 * i + 2] = c; f[4 * i + 3] = d;
    const o = 4 * ((i + 1) % n), g = sum / n;
    out[0] = f[o] * g; out[1] = f[o + 1] * g; out[2] = f[o + 2] * g; out[3] = f[o + 3] * g;
    this.at = (i + 1) % n;
  }
}
