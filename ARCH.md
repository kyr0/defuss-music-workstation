# Architecture

## Signal path

```mermaid
flowchart TD
  A["MIDI or song events"] --> B["Program or combination"]
  B --> C["Key and velocity zones"]
  C --> D["PCM oscillators"]
  D --> E["Pitch, filter and amplitude envelopes"]
  E --> F["Buses A, B, C and D"]
  F --> G["Two effect slots"]
  F --> H["Auxiliary outputs"]
  G --> I["Stereo PCM"]
```

`src/device.ts` resolves the bank and slot, allocates a note tag and starts the appropriate oscillators. Double programs consume two of 16 oscillator slots. When the pool is full, released voices go first, then the oldest voice. The stolen voice keeps sounding in one of eight extra slots and fades out over 3 ms, because an instant stop is a click at the new note. VERIFIED: tests/engine.test.mjs checks that the steal removes only the oldest voice, gradually. A note-off fades over at least 5 ms. VERIFIED: releases of 0 to 9 cut a note in under 2.7 ms and clicked on every note-off, in 852 of the 2,126 supplied programs (human report, 2026-12-13). Selecting a sound drops the voices and replaces the effects; the step this leaves in the output is faded out over 5 ms instead. Fading the old voices would pass them through the new program's effects. Repeated note-ons have separate tags. A note-off releases the oldest instance of that key on its channel. Damper and hold have separate state.

`native/lm1/voice.c` renders up to 256 frames per call. It reads signed interleaved PCM from WebAssembly linear memory, interpolates adjacent frames, wraps forward loops and applies modulation and envelopes. The pitch and cutoff tables update the per-voice increment and filter on an eight-sample control interval. The amplitude, pitch and filter envelopes advance at the audio rate. Two cascaded low-pass sections model the VDF. The timing laws, cutoff law and gain are behavioral estimates. The renderer exposes main L/R and optional C/D buffers.

Cutoff key tracking follows the original owner's manual: at 0 the cutoff follows the played pitch one to one. The slope is 1 + 2 × value / 99, so the cutoff stays put at about −50 and falls with the key below that. VERIFIED: that factor of 2 matches the supplied EXS piano recordings best (evidence/piano.json). Reading 0 as no tracking had closed the filter above the center key, and Solo Sax fell 50 dB from C3 to C7. The key-tracked oscillator level stays within 0 to 99, as the manual specifies.

Gain compensation (GAIN COMP, `Workstation.setCompensation`) brings every program, combination and multisound to the same loudness before the master volume. The engine plays C2 to C6 in octaves at velocity 100, each for 0.5 s from silence through the programmed effects. The loudest of those notes, by the highest 400 ms momentary loudness of ITU-R BS.1770 (`src/loudness.ts`), is set to −14.5 LUFS. Equal loudness rather than equal peaks: a sustained bright pad and a short pluck with the same peak do not sound equally loud. VERIFIED: −14.5 LUFS puts the median factory sound's single-note peak at −6 dBFS, the level first asked for. The gain is cached per sound and limited to ±24 dB. Songs keep their own track balance.

In the browser a worker (`docs/lm1/measure-worker.ts`) measures with its own engine and the page forwards the gain to the AudioWorklet, which ramps to it over about 10 ms (`applyTrim`). Measuring in the worklet would be simpler, but it blocks the audio thread. VERIFIED: each first measurement took 20 to 36 ms there, and Chromium reported 37 playout glitches over 20 program steps; with the worker, 0. Offline renders measure inline (`measureInline`).

`src/limiter.ts` keeps the output under 0.98 with a 1 ms look-ahead: the gain ramps down before a peak instead of dropping at it, and it releases over 150 ms. Below the ceiling the gain is exactly 1. The look-ahead delays live and offline output alike by `Workstation.latency` frames (47 at 48 kHz), so the worklet and `renderEvents` stay sample-identical. Sample-exact comparisons drop those frames first.

`src/lm1/program.ts` reads LM-1 parameter bytes, which follow the original hardware's program format, and converts i3 oscillator records on demand. `src/lm1/effects.ts` implements 33 effect IDs plus dry. It has two independent slots, serial and parallel routing, C/D returns, modulated delay lines, four-line reverbs, early reflections, filters and nonlinear processors. Paired algorithms use a delay on one side and a second processor on the other. The implementation approximates the algorithms. Sample-level agreement with the original effect chips has not been established. VERIFIED: an effect record's type byte holds effects 1 to 33 as 0 to 32 and Thru as 33 (the original hardware's owner's manual, MIDI implementation table *11); `effects()` in `src/lm1/program.ts` is the single place that decodes it. `Workstation.render` ends in a peak limiter with a 0.98 ceiling: the browser's audio output hard-clips above full scale, which crackles, and loud chords exceeded it. The limiter drops the gain at once and recovers over 150 ms. Below the ceiling its gain is exactly 1, so ordinary playing is unchanged.

## Assets and import

DMW1 is an eight-byte header, UTF-8 JSON manifest padded to a four-byte boundary, then signed little-endian interleaved PCM16. The first four bytes spell DMW1. The next four contain the unpadded JSON byte length in little endian. Sample offsets count int16 elements. Region start and loop positions count frames. Loops are half-open. MIDI key and velocity ranges include both endpoints. Regions retain the source sample rate, root, optional signed fine tuning, gain and fixed-pitch flag. `readPack` validates ranges before the host copies PCM into WASM memory.

`scripts/sources.py` reads ZIP members in memory and records their SHA-256. `scripts/banks.py` parses MIDI files and Korg seven-bit packing. Identical SysEx payloads share a bank and retain their source paths. Native program and combination records retain their original bytes, including unused fields. `src/lm1/sysex.ts` exports single records and 50- or 100-slot native banks. The private pack preserves the Plus+1 program card image, modwave bundle and i3 sequence containers. Only decoded parameters and PCM enter the audio path. The full handoff's PCM-free patch overlay combines with the original libre samples using layerPatches. It shares a single public PCM asset between two browser collections.

`scripts/community.py` builds the Community samples pack from the slot table in `scripts/community_catalog.py`. Each slot names a CC0 source, a file-name pattern or SFZ file, and a few root notes. The builder downloads only those files, so the result keeps one velocity layer: about 30 MB, where the source banks span several gigabytes. Its steps:

- Roots come from the note names, because a pitch tracker alone confuses octaves on bowed, bell and reed tones. The names are not trusted either: libraries write middle C as C3 or C4, even within VCSL.
- YIN measures every take. When most of a slot's takes measure the same octave away from their names, the slot shifts by that octave, which put the flute's lowest file, named C3, at middle C. Organs keep their SFZ mapping because their 16-foot stop sounds below the key.
- Within 30 cents, the measurement trims a take's tuning. Bells, kalimbas and other inharmonic takes measure further off and keep the named note.
- Each zone is band-limited for its own span with the libre generator's rule. The top zone reaches one octave above its root. The keys above it get a darker copy stored at 8 or 16 kHz, which keeps the copy small.
- Each sample fills the 16-bit range, and the zone gain restores its level within the slot, so a quiet, darkly filtered zone stays above the quantization noise.
- Bowed and blown slots (`even`) set each zone's gain by its loudness over the first half second instead, after ITU-R BS.1770, and start where the take first reaches a quarter of its peak level. VERIFIED: the takes' own levels left middle C of the flute 15 dB and of the alto recorder 26 dB under their loudest key. Gain compensation sets one gain per program from its loudest key, so it could not correct that.
- Bass slots (`wide`) get a zone for each of the next three octaves above their highest take. VERIFIED: with one zone filtered for key 127, every bass had the same dull tone from E3 up.

`scripts/libre_programs.py` writes Libre Studio's programs and combinations as LM-1 records. Why written programs and not one preset per sound, as in Community samples: the generated plucked sounds lie close together, and a second oscillator, an envelope, a filter sweep or an effect is what sets two programs apart. The Community pack's third bank plays the same records over the recordings.

`scripts/build.ts` compresses `output/community.dmw` only when its SHA-256 differs from the listed one. A fresh clone keeps the published file.

The rendered collections turn the supplied banks' programs into new multisamples in two steps. `scripts/render-banks.mjs` plays each distinct program through the engine over Libre Studio PCM: six keys at velocity 100, effects bypassed, LFO depths at 0 so a sustained note can loop. A program counts as distinct by its parameters and the global data it plays with, which gives 1,669 renders of 2,126 programs. `scripts/rendered.py` cuts the takes with the Community builder's band limiting and looping and writes one pack per group of banks. Why each choice beats its alternative:

- Program n of a bank plays its own multisound, with the original's effects, LFOs, mono and hold, velocity sensitivity and release; envelopes and filter are in the samples. Takes are mono at velocity 100, so a program's panning and the drum kits' per-drum pan are not kept, and velocity changes level but not brightness. Combinations keep their records and play the rendered programs, so they add no audio. Rendering 600 combinations as audio of their own would have pushed the site past GitHub Pages' 1 GB.
- Each zone keeps its take's level, so a rendered program drives its effects and the limiter as the original does. Normalizing each instrument to full scale played some 21 dB louder, which crackled.
- Each sound is published once. `scripts/repeats.mjs` plays every program and combination of the complete packs and compares third-octave levels over time, note by note. Comparing records instead would miss programs that sound the same under other bytes or names. `scripts/rendered.py` drops the listed repeats, closes the gaps in the banks and renumbers the combinations. A dropped program that a combination plays stays behind the listed ones: the bank's `listed` count tells the panel where to stop.
- A program addresses its multisound with one byte, and GitHub refuses files over 100 MB, so a pack holds at most 256 renders. Banks that share programs with the same global data share a pack, which stores their audio once.
- A sustained take loops after its attack and decay, at most 2 s in. Waiting for the slope as well stored 3.3 s per zone on average, 87 % of the size; a slope changes level slowly.
- A zone is stored at the lowest of 8, 16 and 32 kHz that holds its content within 70 dB of its strongest component. Many programs are dark after the filter. These two steps took the packs from 1.56 GB to 679 MB.
- The engine interpolates samples linearly, which mirrors content near a low storage rate's Nyquist frequency into audible bands. The 29 programs the human heard crackle are stored at 32 kHz, which moves the mirrors to 14 to 18 kHz. Storing every render at 32 kHz would push packs past GitHub's 100 MB a file.
- A loop that would fold back above -60 dB plays once instead. The check measures the stored int16 samples: a loop 46 dB under its attack peak read -122 dB unquantized and -52 dB stored.

`scripts/pcm_rom.py` reads the supported Plus+1 layout. Core samples interleave the low IC36..39 and high IC40..43 byte lanes. Expansion samples concatenate U201..204. The table at 0x1dc44 holds 146 multisound entries. A descriptor base of 0x17150 resolves the regions, lengths, endpoints and loop boundaries. The importer checks every address and refuses unknown layouts. It reads 89 drum descriptors as a separate namespace. This reader uses the Plus+1 directory as a source of data. The software runs its own voice engine.

## Playback and extensibility

`src/sequence.ts` decodes LM-1 track and pattern events and type 0/1 metrical SMF. It turns ticks and tempo changes into absolute sample frames. Live scheduling and offline rendering split a render quantum at the same sample index for each MIDI event. The browser sends raw WASM bytes to the worklet so the instrument also works without cross-origin isolation. Creating an initialized worklet via processor options supports an OfflineAudioContext that begins rendering at frame zero. Opening a different bank or combination stops the previous voices.

`native/lm1/dap.c` builds `engines/lm1-dap.wasm`, a defuss-audio-processors producer. It compiles the same voice core behind DAP's processor ABI and defines `exp2` and `exp` itself, because a DAP module imports nothing. A collection arrives through DAP's recording input, the one bulk input DAP has, as one float channel built by `src/dap.ts`: a header, the zone table and the PCM as int16 / 32768, which float32 holds exactly. Loading packs the PCM back to int16 in place. A new byte input in DAP would halve that memory but needs a change on DAP's side. Notes are parameter writes, as the drum machines' triggers are: a `noteOn` of 0 does nothing.

`dist/index.js` exposes Workstation, readPack, readSong, readMidi, renderEvents, encodeWav and encodeLM1Dump. `dist/live.js` exposes connectWorkstation and createScheduledWorklet. The package subpath `./worklet` resolves the loadable processor. The demo and DAW adapter use these public paths. Keep PCM storage, MIDI events, worklet scheduling and offline WAV portable when adding another device. A JV/XP backend needs its own Roland import and parameter model, tone allocation, modulation and effects, followed by device-specific qualification. This release supplies the LM-1 backend (Libertas Music 1). Its page is `docs/lm1/`; `docs/index.html` lists the instruments, so a further workstation gets its own folder beside it.

## Instrument page and pack delivery

`docs/lm1/src/main.tsx` renders the front panel (`panel.tsx`) once with defuss-morph and owns its state. Each key changes the state and then one `render()` writes the display text, the lamps and the engine's sound selection. `display.ts` derives the two 40-column display lines from the state as a pure function. That way a key cannot leave the display and the sound out of step. A controlled re-render of the panel would also discard the elements that the defuss-shadcn runtimes add to their parts. `scripts/build.ts` bundles the page into `docs/app.js` and `docs/app.css`, and the worker into `docs/pack-worker.js`.

```mermaid
flowchart LR
  A["collections.json<br/>url, size, sha256"] --> B["pack-worker.js"]
  B -->|"cache hit, hash matches"| C["OPFS<br/>sha256.dmw"]
  B -->|"miss"| D["XHR download<br/>progress events"]
  D --> E["defuss-brotli decode<br/>for .br"]
  E --> F["size and SHA-256 check"]
  F --> C
  C --> G["page: readPack, AudioWorklet"]
  F --> G
```

A dedicated worker loads the packs for two reasons. OPFS sync access handles, which `defuss-storage/opfs` uses, exist only in dedicated workers. Decoding is also one synchronous call, which for a pack of a few hundred MB would block the panel's thread. The cache key is the decoded pack's SHA-256 from the collection list, not its URL. A rebuilt pack therefore gets a new entry, and a stored copy that no longer hashes to its key, such as one cut short by a full disk, counts as a miss. A failed cache write costs only the cache.

Everything the page loads lies inside `docs/lm1/`. `bun run build` writes `app.js`, `app.css`, `pack-worker.js` and `worklet.js` there. It also writes `assets/lm1.wasm`, `assets/libre.dmw.br` and `assets/collections.json`. A static host that publishes only `docs/`, such as GitHub Pages, therefore serves a working instrument. Building into `dist/` and fetching `../../dist/` would not: `dist/` is not committed and lies outside the published folder. The page lists only `assets/collections.json`, as the published site does (human request, 2026-12-13). With `?private` in its address it first reads a full handoff's `../../private/collections.json`; a 404 there leaves the public list. VERIFIED: tests/browser.py serves only `docs/`, loads Libre Studio from `assets/` and plays it.

VERIFIED: in Chromium 151, a fetch body read through `getReader()`, `pipeTo()` or a TransformStream was reported as `net::ERR_ABORTED` in most runs although every byte arrived. XMLHttpRequest with progress events completed in four of four runs and already supplies the progress and one ArrayBuffer, so the worker downloads with it.

VERIFIED: Brotli quality 11 keeps 58.5 % of the generated Libre Studio pack, and 83 % of the recorded String pack of the Korg library, where quality 5 keeps 90.6 %. Packs are compressed once and downloaded often, so both builds use quality 11. `scripts/build.ts` compresses `assets/libre.dmw` into `dist/libre.dmw.br` and writes `dist/collections.json`. With `?private`, a full handoff's `private/collections.json` comes first, and its entries replace public ones of the same label.

`scripts/lm1_library.py` turns each category folder of the local sample library (`LM1_Sample_Library/`) into one pack with one multisound per instrument. Each zone's root is the key the file name gives, counted with C3 as MIDI 60 like the supplied EXS piano, as the project owner decided. VERIFIED: a file named A2 sounds 110 Hz on the piano, organ and synth instruments and 220 Hz on the strings and brass, so the instruments keep the octave they were recorded in. Key ranges split at the midpoint between adjacent roots. VERIFIED: the side-to-mid level of the worst file per instrument is at most −58.5 dB for 71 instruments and at least −44 dB for the other 137. An instrument at or below −50 dB is stored as the average of its two channels, as mono.

## Runtime data

Imported WAVs and patches stay in the local process or browser. The page fetches files from the server that serves it and keeps decoded packs in the browser's origin-private file system, which the visitor can clear with the site data. It requires no account or external service. `scripts/serve.py` serves the project directory to loopback clients. `private/` in the full handoff holds the supplied pack. Source archives omit that directory and the private audition. The private pack and evidence document the actual source hashes.
