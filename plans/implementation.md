# Implementation and resumption

The release target is LM-1, a firmware-independent PCM instrument that reads the original hardware's program format. Bring up the offline renderer first. Use the same WebAssembly module in a real browser worklet. Keep proprietary input bytes and the privately produced sample pack outside the libre release.

1. Inventory source archives and identify each device family before decoding. The LM-1 native format, i2/i3 and modwave differ.
2. Recover multisound and zone metadata from the supplied data tables. Check the piano against the separately saved EXS recording, including root note conventions and region boundaries.
3. Build the original libre piano, synth controls, program and combi readers, effects, MIDI transport and eight-track timeline.
4. Exercise both factory and community presets. Preserve program slots, references, duplicate source provenance and unrecognized data.
5. Package a runnable browser instrument, a public source ZIP, a private import pack, audition audio and the measured handover.

A successor can start with evidence/input-members.json and .vae/MEMORY.md. Checkpoints include source plus evidence available at that point. The final gate and remaining fidelity work are documented in VERIFICATION.md.
