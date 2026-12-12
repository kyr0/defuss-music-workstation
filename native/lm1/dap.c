/* MIT. The LM-1 multisound player as a defuss-audio-processors producer (engines/lm1-dap.wasm).

   The human asked (2026-12-12) for the smallest integration: multisounds only, received through DAP's recording input.
   This module is the voice core of voice.c behind the processor ABI that defuss-audio-processors drives (dap_init,
   dap_set, dap_process, dap_sample_buffer, dap_sample_load); it imports nothing. It plays one multisound of a collection
   at a time, 16 voices, with an amplitude envelope, the voice filter, transpose, tuning, pan, pitch bend and the damper.
   Programs and effects stay in the workstation: DAP racks put their own effects after a producer.

   The recording is one float channel that src/dap.ts lm1Recording builds from a DMW1 pack: a header, the zone table and
   the PCM as int16 / 32768, which float32 holds exactly. Loading copies the table and packs the PCM back to int16 in
   place, so a collection costs four bytes per PCM value of capacity, reserved at dap_init.
   VERIFIED: tests/dap.test.mjs renders it through defuss-audio-processors 0.2.1: no imports, MIDI A4 at 440 Hz within 0.5 Hz. */
#include <stdint.h>
#define LM1_DAP 1

static double exp2(double x) {
  if (!(x > -1022.0)) return 0.0;
  if (x > 1023.0) x = 1023.0;
  double whole = __builtin_floor(x), t = (x - whole) * 0.6931471805599453, term = 1.0, sum = 1.0;
  for (int k = 1; k < 18; k++) { term *= t / k; sum += term; } /* VERIFIED: for t < ln 2 the first omitted term, t^18 / 18!, is below 3e-19 */
  union { double d; uint64_t u; } v = { .d = sum };
  v.u += (uint64_t)(int64_t)whole << 52;
  return v.d;
}
static double exp(double x) { return exp2(x * 1.4426950408889634); }

#include "voice.c"

#define DAP_EXPORT(name) __attribute__((export_name(#name)))
#define MAGIC 1213.0f
#define HEADER 8
#define ZONE 16
#define MAX_SOUNDS 256
#define MAX_ZONES 8192

enum { SOUND, LEVEL, ATTACK, DECAY, SUSTAIN, RELEASE, CUTOFF, TRANSPOSE, TUNE, SENSITIVITY, BEND_RANGE, PAN, KEY, NOTE_ON,
       NOTE_OFF, BEND, DAMPER, ALL_OFF, PARAMS };
/* Ranges and defaults as in src/dap.ts lm1Spec; every write is clamped to them, NaN to the minimum. */
static const float LOW[PARAMS] = {0, 0, 0, 0, 0, 0, 0, -24, -100, 0, 0, -1, 0, 0, 0, -1, 0, 0};
static const float HIGH[PARAMS] = {255, 1, 10, 20, 1, 10, 99, 24, 100, 1, 12, 1, 127, 127, 1, 1, 1, 1};
static const float DEFAULT[PARAMS] = {0, .7f, 0, 0, 1, .3f, 99, 0, 0, .66f, 2, 0, 60, 0, 0, 0, 0, 0};

typedef struct { uint32_t pcm, frames, channels; float rate; int root, lo, hi, vel_lo, vel_hi, start, loop_start, loop_end, fixed;
                 float tune, gain; } Zone;
static Zone zones[MAX_ZONES];
static uint32_t sound_first[MAX_SOUNDS], sound_count[MAX_SOUNDS], sounds;
static float set[PARAMS], *out[2], *bank;
static uint32_t capacity_frames, ready, loaded, tags, key_tag[128];
extern unsigned char __heap_base;

static float limit(float x, int p) {
  x = x >= LOW[p] ? x : LOW[p];
  return x <= HIGH[p] ? x : HIGH[p];
}

static void release_key(int key) {
  if (key_tag[key]) note_off((int)key_tag[key]);
  key_tag[key] = 0;
}

static void start(int key, int velocity) {
  uint32_t s = (uint32_t)set[SOUND];
  if (!loaded || s >= sounds) return;
  const Zone *z = 0;
  for (uint32_t i = sound_first[s]; i < sound_first[s] + sound_count[s]; i++)
    if (key >= zones[i].lo && key <= zones[i].hi && velocity >= zones[i].vel_lo && velocity <= zones[i].vel_hi) { z = &zones[i]; break; }
  if (!z) return;
  release_key(key);
  float *p = parameters;
  for (int i = 0; i < 72; i++) p[i] = 0;
  p[0] = (float)z->start; p[1] = (float)z->loop_start; p[2] = (float)z->loop_end;
  double semitones = (z->fixed ? 0 : key - z->root) + set[TRANSPOSE] + (z->tune + set[TUNE]) / 100.0;
  p[3] = (float)(z->rate / rate * exp2(semitones / 12.0));
  p[4] = z->gain * (1 - set[SENSITIVITY] * (1 - velocity / 127.0f));
  float right = (set[PAN] + 1) * .5f; /* equal power: left^2 + right^2 = 1 */
  p[5] = __builtin_sqrtf(1 - right); p[6] = __builtin_sqrtf(right);
  p[10] = set[ATTACK]; p[11] = 1; p[12] = set[DECAY]; p[13] = set[SUSTAIN]; p[15] = set[SUSTAIN]; p[16] = set[RELEASE];
  p[35] = set[CUTOFF]; p[45] = set[BEND_RANGE];
  p[56] = set[CUTOFF] >= 99; /* filter fully open: play the samples unfiltered */
  p[57] = 2 | 8;             /* the damper holds released notes; channel volume and pan apply */
  key_tag[key] = ++tags;
  trigger((uintptr_t)bank + 2 * z->pcm, (int)z->frames, (int)z->channels, (int)key_tag[key], 0, 0);
}

static void reset_all(void) {
  silence();
  for (int k = 0; k < 128; k++) key_tag[k] = 0;
  controller(0, 0, 0); controller(0, 6, 0);
}

DAP_EXPORT(dap_init) int dap_init(float sample_rate, uint32_t channels, float capacity) {
  if (ready) return -1;
  if (!(sample_rate >= 8000.0f && sample_rate <= 192000.0f) || channels != 2) return -2;
  if (!(capacity >= 0.0f)) capacity = 0.0f;
  capacity_frames = (uint32_t)__builtin_ceil((double)capacity * (double)sample_rate);
  uintptr_t heap = ((uintptr_t)&__heap_base + 15) & ~(uintptr_t)15;
  uint64_t end = (uint64_t)heap + 2u * BLOCK * sizeof(float) + (uint64_t)capacity_frames * sizeof(float);
  uint64_t have = (uint64_t)__builtin_wasm_memory_size(0) * 65536u;
  if (end > 0xffff0000u) return -3;
  if (end > have && __builtin_wasm_memory_grow(0, (uintptr_t)((end - have + 65535u) / 65536u)) == (uintptr_t)-1) return -3;
  out[0] = (float *)heap; out[1] = out[0] + BLOCK; bank = out[1] + BLOCK;
  init((int)sample_rate);
  for (int i = 0; i < PARAMS; i++) set[i] = DEFAULT[i];
  reset_all();
  ready = 1;
  return 0;
}

DAP_EXPORT(dap_block) uint32_t dap_block(void) { return BLOCK; }
DAP_EXPORT(dap_param_count) uint32_t dap_param_count(void) { return PARAMS; }
DAP_EXPORT(dap_input_channels) uint32_t dap_input_channels(void) { return 0; }
DAP_EXPORT(dap_output_channels) uint32_t dap_output_channels(void) { return 2; }
DAP_EXPORT(dap_input) float *dap_input(uint32_t c) { (void)c; return 0; }
DAP_EXPORT(dap_output) float *dap_output(uint32_t c) { return c < 2 ? out[c] : 0; }

DAP_EXPORT(dap_set) void dap_set(uint32_t param, float value) {
  if (!ready || param >= PARAMS) return;
  value = limit(value, (int)param);
  set[param] = value;
  int key = (int)set[KEY];
  if (param == NOTE_ON && value >= 1) start(key, (int)value);
  else if (param == NOTE_OFF && value >= .5f) release_key(key);
  else if (param == ALL_OFF && value >= .5f) for (int k = 0; k < 128; k++) release_key(k);
  else if (param == BEND) controller(0, 0, value);
  else if (param == DAMPER) controller(0, 6, value >= .5f ? 1 : 0);
}

DAP_EXPORT(dap_reset) void dap_reset(void) { if (ready) reset_all(); }

DAP_EXPORT(dap_process) void dap_process(uint32_t offset, uint32_t frames) {
  if (!ready || offset > BLOCK || frames > BLOCK - offset) return;
  render((int)frames);
  float level = set[LEVEL];
  for (uint32_t n = 0; n < frames; n++) {
    out[0][offset + n] = (output[0][n] + output[2][n]) * level;
    out[1][offset + n] = (output[1][n] + output[3][n]) * level;
  }
}

/* Where channel 0 of a recording of `frames` floats goes; 0 if it does not fit. Staging unloads the playing collection. */
DAP_EXPORT(dap_sample_buffer) float *dap_sample_buffer(uint32_t channel, uint32_t frames) {
  if (!ready || channel != 0 || frames > capacity_frames) return 0;
  reset_all(); loaded = 0;
  return bank;
}

static int whole(float x, float lo, float hi) { return x >= lo && x <= hi && x == (float)(int64_t)x; }

/* Takes the collection written at dap_sample_buffer: 0 on success, else the collection stays unloaded. */
DAP_EXPORT(dap_sample_load) int dap_sample_load(uint32_t channels, uint32_t frames, float sample_rate) {
  (void)sample_rate;
  if (!ready || channels != 1 || frames > capacity_frames || frames < HEADER || bank[0] != MAGIC || bank[1] != 1) return 1;
  float *b = bank;
  if (!whole(b[2], 1, MAX_SOUNDS) || !whole(b[3], 1, MAX_ZONES)) return 2;
  uint32_t s = (uint32_t)b[2], z = (uint32_t)b[3], table = HEADER + 2 * s + ZONE * z;
  if (table > frames) return 3;
  uint32_t values = frames - table;
  for (uint32_t i = 0; i < s; i++) {
    float first = b[HEADER + 2 * i], count = b[HEADER + 2 * i + 1];
    if (!whole(first, 0, z - 1) || !whole(count, 1, z - first)) return 4;
    sound_first[i] = (uint32_t)first; sound_count[i] = (uint32_t)count;
  }
  for (uint32_t i = 0; i < z; i++) {
    const float *f = b + HEADER + 2 * s + ZONE * i;
    for (int k = 0; k < 13; k++) if (!whole(f[k], 0, 16777215)) return 5; /* offsets, sizes, keys and loop points */
    Zone *t = &zones[i];
    *t = (Zone){(uint32_t)f[0] * 4096u + (uint32_t)f[1], (uint32_t)f[2], (uint32_t)f[3], f[4], (int)f[5], (int)f[6], (int)f[7],
                (int)f[8], (int)f[9], (int)f[10], (int)f[11], (int)f[12], f[13] != 0, f[14], f[15]};
    if (t->channels < 1 || t->channels > 2 || t->frames < 1 || (uint64_t)t->pcm + (uint64_t)t->frames * t->channels > values ||
        !(t->rate >= 1000 && t->rate <= 768000) || t->root > 127 || t->lo > t->hi || t->hi > 127 || t->vel_lo < 1 ||
        t->vel_lo > t->vel_hi || t->vel_hi > 127 || t->start < 0 || (uint32_t)t->start >= t->frames || t->loop_start < 0 ||
        (uint32_t)t->loop_end > t->frames || (t->loop_end && t->loop_end <= t->loop_start) || !(t->tune >= -2400 && t->tune <= 2400) ||
        !(t->gain >= 0 && t->gain <= 16))
      return 6;
  }
  /* int16 value j lands at byte 2j, at or before float j + table (byte 4(j + table)), so the pass reads before it writes. */
  int16_t *pcm = (int16_t *)bank;
  for (uint32_t j = 0; j < values; j++) {
    float x = b[table + j] * 32768.0f;
    pcm[j] = (int16_t)(x >= 32767.0f ? 32767 : x <= -32768.0f ? -32768 : x);
  }
  sounds = s;
  loaded = 1;
  return 0;
}
