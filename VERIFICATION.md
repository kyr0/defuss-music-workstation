# Verification

## Piano

The supplied Plus+1 image contains the original internal piano PCM. The separate EXS archive contains 16 mono WAV recordings at 44.1 kHz. An independent Python WAVE decode confirmed byte-for-byte PCM and root-note matches for all 16 archived source files. See evidence/originals.json. The hardware, effects, MIDI velocity and gain used to make those recordings are unknown.

The ROM directory selects eight piano zones with roots 29, 41, 53, 60, 66, 72, 84 and 96. The player interprets the source PCM at 31,250 Hz and uses signed cents from the region table. The supplied factory Piano 16' program lowers its oscillator one octave. The EXS keys are the notes to play on the program. Its roots run from MIDI 24 to 114 in six-semitone steps.

| Measurement | Result |
| --- | --- |
| Direct sample playback of all 16 EXS roots through WASM | Maximum absolute sample error 2.07e-8 against independent interpolation and known gain. All regions produced audio. |
| Original libre piano | 15 roots, three synthesized velocity layers per root, 45 generated samples. Maximum direct playback error 2.53e-8. All regions produced audio. |
| Dry factory program against the EXS attacks, all 16 roots | Median normalized correlation 0.9883. Range 0.9694 to 0.9960. Before the cutoff key-tracking correction: range 0.1695 to 0.9959. |
| Dry factory, seven roots from MIDI 48 through 84 | Range 0.9694 to 0.9897. MIDI 60 measured 0.9897. |
| Dry factory, uppermost two roots | MIDI 108 measured 0.9945 and MIDI 114 measured 0.9864, up from 0.2383 and 0.1695. |
| Factory effects enabled against the same EXS recordings | Median 0.595. It was 0.392 before the effect type correction and 0.575 before the key-tracking correction. The recording effects and gain settings are unknown. |
| Four-take audition | 33.963 s, 44.1 kHz, stereo PCM16. Zero clipped samples, highest peak 0.880 full scale. |

The sample-playback checks exercise address selection, gain, pitch stepping and interpolation. They compare against the imported source waveform and cannot establish instrument fidelity. The correlation experiment compares two independent inputs. It uses the first 11,290 samples after a 128-frame guard, permits a lag of up to 128 frames in either direction, and subtracts the local mean. The short MIDI 114 capture supplies 6,301 comparison frames. It averages channels before computing correlation, uses velocity 100 and applies no EQ or time warping. The comparison does not characterize complete decays, pedal response or the hardware output converters.

![Attack correlation at all 16 roots](evidence/piano-correlation.png)

In the full handoff, open evidence/piano-comparison.wav. All four takes use the same original performance. Each has one constant gain, targeting RMS 0.115 with a peak ceiling of 0.88. The libre take reaches the peak ceiling first.

| Start | Sound |
| --- | --- |
| 0.000 s | Original libre House 16ft |
| 8.741 s | Imported factory Piano 16', dry |
| 17.481 s | Imported factory Piano 16', factory effect settings |
| 26.222 s | Supplied EXS piano recordings |

See evidence/piano.json for every root, lag, pitch estimate and gain. The waveform and MIDI are available for individual renders with the scripts in HANDOVER.md.

## Level across keys and sounds

The original owner's manual sets the cutoff to follow the played pitch one to one at key tracking 0. The decoder had read 0 as no tracking. Most factory programs use negative values, so their filters closed toward the top of the keyboard. The slope factor was then fitted against the EXS piano recordings. Over factors 0.5 to 4, attack correlation peaked at 2 to 2.25. At factor 2 the mean is 0.986 and the minimum 0.969, against 0.866 and 0.169 with the old reading. tests/engine.test.mjs checks the tracking rule and the 0-99 level range.

| Measurement, factory bank, dry RMS, velocity 100 | Before | After |
| --- | --- | --- |
| Solo Sax, C1 to C5 | −23.4 to −18.8 dB | −19.8 to −18.2 dB |
| Solo Sax, C6 and C7 against C3 | −23.0 and −50.3 dB | −5.4 and −15.4 dB |
| All 100 programs, C6 against C4: median, worst tenth, minimum | −5.7, −17.9, −29.0 dB | −1.8, −6.3, −18.1 dB |
| Programs at C4, quietest to loudest | 31.8 dB apart | 34.2 dB apart |

The level gap between sounds is what gain compensation removes. With GAIN COMP on, the loudest of five reference notes reaches −14.5 LUFS momentary loudness for every sound, and a test asserts that to within 0.1 LU. Over the 200 factory programs and combinations, loudness before compensation spans −38.6 to −3.0 LUFS. The median gap from peak to loudness is 8.8 dB, so the median sound's single-note peak lands at −6 dBFS. tests/browser.py presses GAIN COMP on the installed page and waits for the measured gain to reach the AudioWorklet.

## Crackling and dropouts

On the live page, audio dropped out whenever a sound was selected for the first time, while the samples themselves played without a glitch. Chromium's playout statistics, with the private collections:

| Measurement | Glitches |
| --- | --- |
| 10 s of the phrase, GAIN COMP off: supplied banks, Libre Studio, libre patches | 0, 0, 0 |
| 20 program steps, GAIN COMP measured in the AudioWorklet | 37 |
| 20 program steps, GAIN COMP measured in the worker | 0 |

The old limiter dropped its gain at a peak, which also clicked. Fed the same audio at the page's level, it added about 60 click frames over the factory bank's held notes and chords, and the look-ahead limiter adds 11 to 18. A test checks that its gain moves in steps of at most a forty-eighth of the reduction.

## Libre samples without aliasing

The generated libre loops held harmonics up to 0.46 times their sample rate, and their zones reached 9 to 37 semitones above the root. A pitch sweep therefore pushed their upper harmonics past 24 kHz, where they folded back as inharmonic chirps. scripts/alias-check.mjs measures, from the sample data alone, the share of each loop's energy that lands above 24 kHz at its zone's top key plus 7 semitones of modulation.

| Pack | Looped zones | Above −60 dB | Worst |
| --- | --- | --- | --- |
| Libre, before | 208 | 101 | −1.0 dB |
| Libre, rebuilt | 816 | 0 | −93 dB |
| Original hardware PCM (supplied) | 565 | 396 (385 with the 16th-order filter) | −0.1 dB |

The rebuilt loops have a root every 6 semitones, and each harmonic stays below 20 kHz at the zone's top key plus 7 semitones, fading out over the octave below that limit. One-shots keep five roots and the same limit. The original hardware's PCM aliases as much as before; the engine plays it as it is. tests/engine.test.mjs runs the check on the shipped pack. The engine's linear interpolation still images high notes of any bright sample.

The check first used one 8th-order high-pass, whose skirt let a pure 250 Hz sine through at −49 dB against a 501 Hz fold frequency. It now filters twice; a test plays that sine and expects no finding. The figures above came from the 8th-order filter; the rebuilt libre pack reads −93 dB with either.

## Community samples

VERIFIED (2026-12-12): every GitHub source's license endpoint reports CC0-1.0: VCSL, VSCO 2 CE, Meta Open Sound with both guitar folders, Big Rusty Drums, the double bass and AKWF-FREE. The Discord SFZ GM Bank has no repository license; its sitar folder's readme states CC0. The FreePats pages of the five archives used state CC0 1.0.

| Measurement | Result |
| --- | --- |
| Slots filled | 100 multisounds and 44 drum sounds: 115 from recordings and waveforms, 11 drums reusing a multisound, 18 generated in this project |
| Pack | 905 samples, 32.1 MB; 22.3 MB as Brotli |
| Looped zones above −60 dB | 0 of 646; worst −79 dB |
| Pitch at keys 48, 60 and 72 | 22 harmonic slots within 30 cents, through the engine |
| Build | Deterministic: two runs give the same SHA-256 |

The generated slots are the voices, the choir, the rhythm pulse, the finger snap, pop, water drop, breath, slapped bass, and the plain square, saw, pulse, triangle and sine waves. VERIFIED: the sources the research named for those, Freesound and SampleCloud, require an account to download. Where the generated band-limited waves are the same shapes as the AKWF basics, the collection uses them.

## Patches

The inputs comprise 18 top-level files and 123 inventoried members. The private pack contains 28 unique bank payloads including the card. Duplicate MIDI/SysEx wrappers are tracked as alternate sources. Slot counts include duplicates across banks and blank/initialization slots.

| Data | What the release reads and plays |
| --- | --- |
| LM-1 programs | 1,400 native program slots, including 600 from the six PD Collection files and 100 on the Plus+1 card |
| LM-1 combinations | 600 native combination slots with internal/card program resolution, key and velocity windows and MIDI-channel routing |
| i3 programs | 726 raw slots across 11 banks. Program envelopes and oscillators translate to LM-1. 341 source multisound IDs have explicit substitutes. i3 effect settings are retained in raw data and playback starts dry. |
| LM-1 songs | Three all-data banks each provide ten song slots. The supplied factory Oh Yes!1 decodes to 2,281 MIDI events and plays in the browser. Empty songs stay empty. |
| modwave | 18 Performances and six Programs remain in their original container. The browser catalogs each object separately, including equal names, and can audition a related LM-1 factory preset. |
| i3 SQD/SQL | Both source containers preserved for a future native reader |
| Supplied PCM | 146 melodic multisounds, 89 drum entries and the separate EXS instrument. 682 unique PCM buffers. |
| Libre PCM | 146 melodic multisounds and 89 drum entries. 653 unique, procedurally generated PCM buffers. All source and generation parameters are included. |

The sweep selected every native or translated program and combination and rendered five notes, recording all four output buses. All 2,726 selections resolved with finite output and zero missing multisound reports. 2,539 produced signal. The remaining 187 comprised 124 blank slots, 62 named Init Sound and one named D-E.Ref 11. Its oscillator level is zero on the tested path. The same imported banks produced the same audible count using the libre substitutes. All 24 modwave objects resolved to audible LM-1 reference presets in both collections. The libre overlay also carries 12 audible original program/combination slots. The probe uses 128 ms and extends named silent slots by three seconds. Audibility only establishes that a patch can be voiced, not how closely it matches its source instrument.

## LM-1 Originals

VERIFIED (2026-12-12): YIN measures the library's notes 12 semitones below the roots that the confirmed C3 = MIDI 60 mapping gives them. Six instruments were measured: electric piano, bass, vocal, organ, brass and string. So the library collections sound an octave below the keys. The mix takes each instrument's sounding root, and 12 probed mixed slots then play within 9 cents at keys 48, 60, 72 and 90. A thirteenth, the vibraphone, is inharmonic and gave no reading.

| Measurement | Result |
| --- | --- |
| Mixed slots | 65; the other 35 multisounds and the drum kit are Libre Studio |
| Pack | 1129 samples, 60.1 MB, private |
| Looped zones above −60 dB | 0 of 632; worst −66 dB |
| Programs and combination (bank sweep) | 12 of 12 audible, none silent or unresolved |

## Korg library collections

The local sample library (LM1_Sample_Library) holds 1,704 stereo 44.1 kHz 24-bit WAVs of 208 instruments in 14 category folders. The build stored 71 instruments as mono and 137 as stereo in 14 private packs: 1,494 MB decoded, 1,070 MB after Brotli quality 11. Every one of the 1,704 regions played through the WASM engine within 2.09e-8 of an independent linear interpolation of its PCM, and none was silent (evidence/korg-playback.json). Chromium downloaded the compressed Acoustic Piano collection, opened it in multisound mode and played Acoustic Piano 02. The other 13 collections passed the same engine check but were not opened in the browser.

## Playback faults

Five defects made held notes and chords crackle, drop out or repeat. A delay-line read a rounding error below zero wrapped to one past the end of the buffer and returned NaN, which the effect feedback kept on that channel until the next program change. Before the fix, 257 of 4,252 program renders at 44.1 and 48 kHz from the supplied banks held a non-finite sample. Piano 16' lost its right channel 0.114 s into a note at 48 kHz. After the fix, none of those renders did. Voice stealing stopped the oldest voice within one sample. The 17th note now moves it to one of eight fade slots, where it fades out over 3 ms. Six-note chords at velocity 100 and 127 exceeded full scale in 25 of 200 renders, on 16 of the 100 LM1preld programs, peaking at 2.16 times full scale. After the output limiter none of the 200 chord renders exceeded 0.98. With no voice stolen, the new voice engine renders single notes on all 100 programs bit-identically to the previous one. Every factory effect played as its neighbor in the effect list. The original hardware's MIDI implementation (owner's manual, effect parameter table *11) stores effects 1 to 33 as bytes 0 to 32 and Thru as 33. The engine read byte n as effect n and byte 0 as no effect. Two of the manual's example displays appear byte for byte in factory programs under the corrected reading. Cross Delay "L180 R360 F+80 HD10" is HellsBells. Ensemble Hall "2.8 D030 E46 HD40 L-03" is the second effect of Piano 16'. Of the 2,800 effect slots in the supplied LM-1 banks, 601 hold byte 0 and had played dry, although byte 0 is Hall. Only the 127 slots holding byte 33 are Thru, and they had played Delay / Tremolo. In 17 LM1preld programs a chorus record was read as a delay longer than the 500 ms maximum, which produced a single echo at 0.50 s. After the correction those echoes are gone. The remaining repeats come from delay effects with 60 to 85 % feedback in the program data, from multisounds that loop recorded passages (Koto Trem, Flexatone, Rhythm, Lore), and from one-shot recordings whose level contour the output follows. The corrected Cross Delay fed the other channel's equalized output back into its delay. At +12 dB EQ that grew to infinity in 3 of 4,252 renders. The feedback now excludes the EQ, as in the manual's block diagram. After both fixes, 4,252 program renders and 1,200 four-note combination renders stayed finite and within full scale. The Libre Studio bank was regenerated with LM-1 type bytes. Its PCM is unchanged and all 12 of its programs and combinations render bit-identically. tests/engine.test.mjs covers each fix.

## LM-1 naming

The instrument is LM-1 (Libertas Music 1). Its code, paths, pages and the names of the supplied data carry that name instead of the original hardware's model name. `.vae/checks/instrument_name.py` fails the verifier if the old name appears in any repository path or text file. The supplied originals were renamed, and six program names inside their records were changed at equal length. Re-importing them reproduced the previous pack exactly:
- all 15,962,712 bytes of PCM, 682 waveforms and 236 multisounds and drums;
- every bank record except those six names;
- the modwave bundle's bytes. Its catalog now lists the presets without the hardware tag at the front of their names.

The bank sweep repeated the recorded counts: 2,539 audible selections, 187 silent, none missing, 30 songs and 24 modwave auditions. The piano comparison and its audition WAV came out byte-identical to the committed evidence. The voice engine built from its new path is byte-identical to the previous build.

## Runtime

A packaged consumer imports the public API and renders a MIDI clip. Chromium opens the installed landing page, follows its LM-1 link and drives every front-panel control: the mode keys and their lamps, the numeric keys 0 and 1, UP and DOWN, the PAGE keys, cursor keys A to D with VALUE, COMPARE, START/STOP, REC, BANK HOLD, MASTER VOLUME, the joystick and the keyboard. It connects Web MIDI, loads a pack from a local file and switches collections. The Brotli-compressed Libre Studio pack downloads to 100 %, and after a reload it comes from the origin-private file system. A collection whose pack is missing keeps the 404 on the display. With the private pack, Chromium also plays the factory piano, a factory song and the modwave catalog's LM-1 counterpart. The browser and offline renderer produced identical stereo PCM at 32 kHz for 18,000 frames with events at non-quantum-aligned offsets. The 390-pixel viewport test recorded no horizontal overflow.

Run make verify for type checks, unit tests, bundled engine line coverage and the installed-package browser test. Run make vae to repeat those gates using the bundled upstream verifier. The release gate passed 13 JavaScript tests, 10 Python tests and the installed browser consumer. V8 measured 90.90% line coverage of dist/index.js. The 19 upstream VAE checks passed. Original hardware envelopes, converter behavior, effect impulse responses and cycle timing remain unmeasured.
