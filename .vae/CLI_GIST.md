# Agent commands

- VERIFIED[serve] `python3 scripts/serve.py [--port N]` serves http://127.0.0.1:4747/docs/; `make start` runs it detached BC tests/test_serve.py
- VERIFIED[setup] `make setup` installs the locked Bun and uv dependencies and Playwright's Chromium
- UNKNOWN[verify] `make verify`, then `make vae` for the consumer and agent checks
- VERIFIED[exs] `node scripts/check-wavs.mjs private/imported.dmw capture` is the actual EXS sample playback gate BC 16 regions, maxError 2.06e-8 on 2026-12-10
- UNKNOWN[piano] Reproduce evidence/piano.json with the commands in HANDOVER.md
- VERIFIED[libre] Rebuild the public sound bank: `uv run python scripts/libre_bank.py` (4 s), then `bun run build` for docs/lm1/assets BC 2026-12-12
- VERIFIED[alias] `node scripts/alias-check.mjs [pack]` reports loop energy that would fold above 24 kHz; exits 1 over --limit BC tests/engine.test.mjs
- VERIFIED[wav-key] Keep re-recorded programs under a dedicated sound key; key 0 replaces raw oscillator samples BC HANDOVER.md
- VERIFIED[library] Build the private LM-1 Library collections: `uv run python scripts/lm1_library.py` (17 min at quality 11) BC 14 packs, exit 0 on 2026-12-11
- VERIFIED[community] Rebuild the Community samples: `uv run --locked --group community python scripts/community.py` (downloads into input/community, 25 s cached), then `bun run build` BC tests/engine.test.mjs 2026-12-12
- VERIFIED[originals] Build the private LM-1 Originals mix: `uv run --locked --group community python scripts/originals.py` (14 s; needs private/lm1-library) BC scripts/verify_private.py 2026-12-12
- VERIFIED[rendered] Rebuild the rendered collections: `node scripts/render-banks.mjs` (411 s, about 7 GB of takes in output/render), `uv run --locked python scripts/rendered.py`, then `bun run build`; repeats: `rendered.py --all`, `node scripts/repeats.mjs [--check]` (6 min each, all cores) BC 2026-12-14
- VERIFIED[dap] defuss-audio-processors producer: `defineProcessor(lm1Spec)` from `defuss-music-workstation/dap`, rendered with `sample: lm1Recording(pack)` and `capacity: lm1Capacity(sample, rate)` BC tests/dap.test.mjs
