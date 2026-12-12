# Handover for the next coding agent

## Establish the baseline

The full handoff contains the source, runnable bundles, private/imported.dmw, two audition WAVs and measured results. The private/originals folder contains the 13 supplied files the import reads: patch banks, the EXS instrument, the Plus+1 card and PCM images, the modwave bundle and the i3 classics, with their distribution notes and MIDI wrappers. Their file and member names, and six program names inside them, carry the LM-1 name instead of the original hardware's. The bytes the engine plays are unchanged. Firmware archives that the import never reads are not part of the inventory. Extract the ZIP and enter its defuss-music-workstation directory. Start the demo with `python3 scripts/serve.py` and open http://127.0.0.1:4747/docs/. Factory Piano 16' is program I01 in LM1preld. Compare the Dry output checkbox with the factory effect chain. Choose Multisound / EXS piano capture for the independently supplied note recordings. Choose Supplied patches / libre PCM to audition the same patches over the fully generated sound set. Choose Libre Studio for the project's original programs.

Save stdout, exact input hashes, map and a JSON report for each change. Run the proof once against the distributed pack before importing additional samples.

```sh
mkdir -p output
python3 scripts/check_originals.py private/imported.dmw private/originals/lm1pianoEXS24.zip --out output/originals.json
node scripts/check-wavs.mjs private/imported.dmw capture output/capture-playback.json
node scripts/piano-proof.mjs private/imported.dmw output/proof
uv run python scripts/compare_piano.py output/proof --report output/piano.json --audition output/comparison.wav
node scripts/bank-sweep.mjs private/imported.dmw output/banks.json
```

For one reproducible qualification run, execute `uv run python scripts/verify_private.py` in the full handoff. It rebuilds the libre overlay, checks both sets and writes its evidence under output/qualification. Its numeric regression threshold applies to the supplied reference recordings.

## Integrate more WAVs

The native importer accepts folders, individual files or ZIPs. It supports mono/stereo RIFF PCM8/16/24/32, float32 and forward loops. Audio is stored as PCM16. Supply unique WAV basenames. For a single sample set the importer uses an explicit map first, then a supplied EXS24 little-endian region map, then WAVE smpl root metadata or a numeric MIDI-key filename such as piano_midi60.wav. Automatic single-layer zones divide adjacent roots at their midpoint. A map is required for repeated roots at different velocities. EXS import covers the supplied instrument's key and velocity ranges. Other EXS articulations, release triggers and group behavior need explicit modeling.

The following map is a complete example for two local files. Use your own filenames and measured keys. Inclusive MIDI ranges are 0 through 127 and playable velocities are 1 through 127. Tune is in cents. Start, loopStart and the exclusive loopEnd are in sample frames.

```json
[
  {"file":"my-piano-soft.wav","root":60,"lo":0,"hi":127,"velLo":1,"velHi":79},
  {"file":"my-piano-loud.wav","root":60,"lo":0,"hi":127,"velLo":80,"velHi":127}
]
```

For separately recorded, already-shaped program output, add a new directly playable sound. Choose Multisound / Local WAVs in the UI or select its key via the API. It preserves the private pack's other sounds.

```sh
python3 scripts/import_assets.py /path/to/wavs --base private/imported.dmw --wav-map /path/to/map.json --wav-key local-piano --wav-label "Local WAVs" -o output/local.dmw --report output/local-import.json
node scripts/check-wavs.mjs output/local.dmw local-piano output/local-playback.json
node scripts/render.mjs --pack output/local.dmw --sound local-piano --note 60 --out output/local-c4.wav
```

For raw oscillator samples, set `--wav-key 0` instead. Native patches selecting multisound 0 will use those samples with their own VDF, VDA, octave and effects. To work without the private pack, use `--base assets/libre.dmw`. That bank supplies generated replacement samples for all 146 melodic and 89 percussion IDs. Their timbres are original approximations.

The full handoff includes a compact PCM-free overlay. Recreate the exact supplied-patches/libre-PCM collection as a standalone file with the following command.

```sh
node scripts/layer-patches.mjs assets/libre.dmw private/patches.dmw output/patches-libre.dmw
node scripts/render.mjs --pack output/patches-libre.dmw --bank Pianoorg --program 1 --out output/libre-community-grand.wav
```

The distributed EXS recordings already include the 16-foot register. The smpl chunk of LM1_Piano_C3.wav specifies MIDI 60. A strike at that mapped key has a fundamental near 131 Hz. Replacing oscillator 0 with those program recordings and applying the factory octave setting again would shift the result down a second octave.

To rebuild the supplied corpus from the raw local inputs, pass the original source folders without a base. Keep the new output outside the source folders. `scripts/sources.py` lists the inner paths, sizes and checksums for comparison with evidence/input-members.json.

```sh
python3 scripts/import_assets.py /path/to/firmware-zips /path/to/patch-and-exs-files -o output/rebuilt.dmw --report output/import.json
node scripts/render.mjs --pack output/rebuilt.dmw --bank Pianoorg --program 1 --out output/community-grand.wav
```

## Compatibility and remaining measurements

1. Capture dry hardware output for MIDI roots 24, 30, ..., 114 at known velocity, program, tuning, sample rate and damper state. Repeat with the program's serial Stereo Delay and Ensemble Hall, then capture each effect alone. Keep the converter gain fixed. The supplied recordings have unknown effects, velocity and recording chain.
2. The register-specific discrepancy begins near the upper end of the piano. At MIDI 108 and 114 compare raw PCM, VDF and VDA separately. Measure pitch, key tracking, spectral decay and attack timing. The 114 recording has only 6,557 frames. Check adjacent semitones at every region boundary.
3. Inspect unique EG times, velocity curves, cutoff, aliasing, DWGS addressing, drum choke and voice-steal behavior against isolated hardware phrases. Validate the phase, pre-delay, wet level, tap pattern and decay of each effect with impulses. Preserve the existing measurements when changing any law.
4. Sweep output/banks.json. Blank and Init Sound slots are present in source banks. The named Perc program D-E.Ref 11 has zero oscillator level on the tested path. Verify its intended routing against the contributing bank or hardware before introducing gain. Calibrate Pure Major/Minor chromatic ratios and random-detuning distribution. Original MIDI multi filters, drum exclusive groups, sequence edit/record operations and on-device parameter editing warrant further hardware testing. The browser exposes performance controls and song playback.
5. i3 records remain intact. Their LM-1 wave substitutions and dry effects are a translation. For native i3 fidelity, supply i3 multisamples, implement the i3 effect and drum architecture and test against i3 recordings. The 24 modwave objects remain byte-preserved. Each has a nearby LM-1 preset audition in the browser. Those links use the LM-1 factory bank. Native modwave synthesis and the foreign SQD/SQL sequencer require separate backends.
6. The JV/XP work belongs in a new device backend. Start with one independently identified tone, its native patch format and known-key WAVs. Reuse the PCM pack, sample-timed MIDI events, offline writer and worklet tests. Add Roland-specific comparisons before enabling that backend.

Use `make vae` for the agent gate. The runnable release can be tested with the bundled WASM and assets. Review evidence/browser.json, evidence/bank-sweep.json, evidence/piano.json and .vae/receipts/verify.json alongside VERIFICATION.md.
