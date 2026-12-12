/**
 * Loudness after ITU-R BS.1770: K-weighting (a +4 dB high shelf above about 1.7 kHz, then a 38 Hz high-pass), the mean
 * square summed over the channels, -0.691 + 10 log10. Why this measure and not RMS or peak: it is the standard estimate of
 * how loud a sound is heard, so two sounds at the same value sound equally loud, whatever their spectrum or crest factor.
 * VERIFIED: the filter coefficients follow libebur128's bilinear transforms of the BS.1770 prototypes, so any sample rate works.
 */
type Biquad = [number, number, number, number, number];
function kWeighting(rate: number): [Biquad, Biquad] {
  let K = Math.tan(Math.PI * 1681.974450955533 / rate), Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
  const shelf: Biquad = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0,
    2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
  K = Math.tan(Math.PI * 38.13547087602444 / rate); Q = 0.5003270373238773;
  const a = 1 + K / Q + K * K, highpass: Biquad = [1, -2, 1, 2 * (K * K - 1) / a, (1 - K / Q + K * K) / a];
  return [shelf, highpass];
}
/** The highest momentary loudness (400 ms windows every 100 ms) in LUFS; -Infinity for silence or audio under 400 ms. */
export function momentaryLoudness(channels: Float32Array[], rate: number): number {
  const filters = kWeighting(rate), hop = Math.round(rate / 10), blocks = new Float64Array(Math.floor((channels[0]?.length ?? 0) / hop));
  for (const x of channels) {
    let y = Float64Array.from(x);
    for (const [b0, b1, b2, a1, a2] of filters) {
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let i = 0; i < y.length; i++) {
        const v = b0 * y[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = y[i]; y2 = y1; y1 = v; y[i] = v;
      }
    }
    for (let b = 0; b < blocks.length; b++) for (let i = b * hop; i < (b + 1) * hop; i++) blocks[b] += y[i] * y[i];
  }
  let loudest = 0;
  for (let b = 0; b + 4 <= blocks.length; b++) loudest = Math.max(loudest, (blocks[b] + blocks[b + 1] + blocks[b + 2] + blocks[b + 3]) / (4 * hop));
  return loudest > 0 ? -0.691 + 10 * Math.log10(loudest) : -Infinity;
}
