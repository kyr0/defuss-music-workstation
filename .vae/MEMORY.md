# Agent memory

- VERIFIED[private/originals] The Plus+1 image holds internal and expansion PCM; the separate EXS archive holds 16 WAVs BC evidence/originals.json, evidence/import.json
- VERIFIED[piano] Use signed cent offsets, 31250 Hz source PCM and the program's 16-foot register BC evidence/piano.json lists every root and the high-register exceptions
- VERIFIED[banks] LM-1 SysEx uses model 0x19, i3 banks 0x39, LM1.mwbundle is a modwave bundle; each keeps its format identity and provenance BC scripts/banks.py, src/lm1/sysex.ts
- VERIFIED[src/transport/live.ts] A worklet takes raw WASM bytes on a plain localhost page; a serialized WebAssembly.Module needs cross-origin isolation BC the guard in live.ts, tests/browser.py parity
- VERIFIED[assets/libre.dmw] Generated PCM covers all 146 melodic and 89 drum positions; the patch overlay auditions over it or the supplied assets BC VERIFICATION.md Patches table
- VERIFIED[make e2e@claude-sandbox] `bun add` of the packed tgz writes the global Bun cache, so e2e fails with EPERM inside the agent sandbox and passes outside it BC observed 2026-12-10
- VERIFIED[LM1_Sample_Library] Third-party WAVs close to the original; the human wants them only as private multisound collections (one per category, C3=MIDI 60), never in git or archives BC human 2026-12-11
- VERIFIED[lm1-sysex] Original owner's manual (scan; address in agent user memory): SysEx tables PDF pp.125-131, effects *11 p.130; render with pypdfium2 BC effect fix 2026-12-11
- VERIFIED[naming] Instrument is LM-1; the original model name is banned in repo and private data names; .vae/checks/instrument_name.py guards the repo BC human 2026-12-11
- VERIFIED[LM1_Sample_Library pitch] Under the confirmed C3=MIDI 60 import its notes sound 12 semitones below their roots (YIN, 6 instruments); scripts/originals.py corrects per instrument; the import itself is the human's decision BC VERIFICATION.md 2026-12-12
- VERIFIED[rendered banks] The human decided to publish the supplied banks (all but the bought library) as multisamples rendered over Libre Studio PCM; demo songs stay out; the npm package leaves docs/lm1/assets/rendered out; each sound is published once, and a repeat goes only if its sound stays in another collection BC human 2026-12-12 and 2026-12-14, scripts/rendered.py
