# defuss-music-workstation: LM-1

LM-1 (Libertas Music 1) is a sample-based workstation with a 16-oscillator C/WebAssembly engine, a program and combination reader for the original hardware's format, an eight-track song player and an original libre sound bank. The browser and offline renderer run the same voices and effects. Source, prebuilt binaries, browser bundles and TypeScript declarations are included.

## Play

From the extracted project directory run:

```sh
python3 scripts/serve.py
```

Open http://127.0.0.1:4747/docs/, choose LM-1 (or open /docs/lm1/ directly) and enable audio. The `docs/` folder is self-contained: GitHub Pages set to publish `docs/` from the main branch serves the same instrument with its two public collections, Libre Studio and Community samples. The page is a front panel laid out like the original hardware's, built from defuss-shadcn synth parts. Play the 61 keys with the mouse or the computer keys (Z and X shift the octave), connect a Web MIDI input, or press START/STOP for the supplied phrase. Space operates the damper. The joystick bends the pitch sideways, adds vibrato forward and sweeps the filter back. The local server binds to loopback. Python 3.10+ suffices for serving and importing assets.

| Panel control | Does |
| --- | --- |
| PROG, COMBI, SEQ | Program, combination and song mode of the current bank |
| EDIT PROG | Multisound mode: the pack's raw multisounds, such as the EXS piano capture or a Korg library instrument |
| EDIT COMBI | The modwave inventory, auditioned through its LM-1 counterpart |
| INT, CARD | The next internal bank, or the Plus+1 card bank |
| GLOBAL with PAGE + and PAGE − | The collection page and the bank page; UP and DOWN change the value |
| 0 to 9, UP, DOWN | The program, combination, song or multisound number |
| A, B, C with VALUE | Filter cutoff, release time and effects on or off; D to H have no parameter |
| COMPARE | Effects bypass on or off |
| GAIN COMP | Gain compensation, on at start: every sound plays at the same loudness, its loudest reference note at −14.5 LUFS (a typical sound peaks near −6 dBFS). Off plays the programmed levels |
| PROG/SEQ DATA (above the display) | The collection: a listed pack or a loaded local file |
| MASTER VOLUME | Output level |

REC and BANK HOLD show that they have no function here. The source edition starts with Hammer 8ft. Its generated PCM covers all 146 melodic and 89 drum slots. The free substitutes have their own timbres. Libre Studio also includes House 16ft, two-oscillator patches, percussion and a combination. The full handoff opens the supplied LM-1 factory Piano 16' and offers the same supplied patches over fully libre PCM as well as the original Libre Studio bank in the Collection menu. The EXS recording set appears in EDIT PROG mode as EXS piano capture. Load pack opens another local DMW file.

The page downloads a collection and shows its progress on the display. A pack listed with its size and SHA-256 is decoded from Brotli if needed and kept in the browser's origin-private file system, so the next visit loads it from there.

![The workstation running the factory piano](evidence/workstation.png)

## Render

Node 22+ can use the bundled engine without a package installation.

```sh
node scripts/render.mjs --bank "Libre Studio" --program 1 --out output/house.wav
node scripts/render.mjs --pack private/imported.dmw --bank LM1preld --program 1 --dry --out output/factory-dry.wav
node scripts/render.mjs --pack private/imported.dmw --bank LM1preld --song 0 --seconds 30 --out output/song.wav
node scripts/render.mjs --pack private/imported.dmw --list
```

The second through fourth commands use the handoff's asset pack. For a standalone render from MIDI, pass `--midi song.mid`. For a single strike, pass `--note 60 --velocity 100 --hold 0.7`. MIDI note numbers are absolute. Song, program and combination numbers are zero-based. Use the DAW adapter in `integration/defuss-daw/track.mjs` for sample-frame clips.

## Develop

The project layout follows defuss-va-synth. Browser controls use defuss-query, defuss-morph and defuss-shadcn component CSS. defuss-vae 0.9.0 supplies the project policy and verification gate.

```sh
make setup
make build
make test
```

Full verification needs Git and curl. `make setup` installs mise and uv when they are missing, Node 24.24.0 and Bun 1.4.3 from `mise.toml`, the locked Bun and uv dependencies including Python Playwright, and Playwright's Chromium. uv runs Python 3.13 from `.python-version`. Node and Bun already on `PATH` take precedence over the mise versions.

The distribution already contains the DSP and libre multisamples. Native rebuilds use Zig (0.17.0 built the current engine) or LLVM clang with wasm-ld. Regenerating the procedural sound bank uses NumPy. The recording analysis uses SciPy and plots with matplotlib. All three are in the `assets` dependency group of `pyproject.toml`, which uv installs by default.

```sh
make setup
make verify
make vae
```

The VAE verifier initializes a local Git repository for change detection in a fresh extraction. It creates no remote or commit.

The Community samples collection plays the same Libre Studio programs over CC0 recordings: VCSL, VSCO 2 CE, Meta Open Sound, Big Rusty Drums, D. Smolken's double bass, a CC0 sitar, AKWF waveforms and FreePats banks. `docs/lm1/assets/community/LICENSE.md` names the authors and licenses, and `manifest.json` lists each source file's URL and SHA-256. Rebuilding it downloads only the files it uses into the gitignored `input/community/` folder:

```sh
uv run --locked --group community python scripts/community.py
bun run build
```

A local sample library in `LM1_Sample_Library/` becomes one private collection per category folder. The build writes `private/korg/<category>.dmw`, its Brotli copy and the collection entries in `private/collections.json`. Each instrument is one multisound. The `.gitignore` file and the archive script keep the library and its packs out of the repository and the handoff ZIP.

The private LM-1 Originals collection mixes 65 Libre Studio multisounds with library instruments, 70 % libre and 30 % library at equal loudness; the other slots and the drum kit stay Libre Studio. Each mix holds part of the bought library, so it stays private like the library: `private/lm1-originals.dmw`, listed only in `private/collections.json`.

```sh
uv run --locked --group community python scripts/originals.py
```

```sh
uv run python scripts/korg_library.py
```

Set `WORKSTATION_CHROMIUM` to select an existing Chromium executable. Run `python3 scripts/build_wasm.py --cc /path/to/zig` and `uv run python scripts/libre_bank.py` to regenerate the checked-in assets. A browser checks its own Web MIDI permissions. The offline renderer runs without a MIDI device.

## Evidence and handoff

- [VERIFICATION.md](VERIFICATION.md) records piano, patch, browser and package results.
- [HANDOVER.md](HANDOVER.md) gives the next agent the WAV mapping procedure, reproduction commands and hardware work.
- [ARCH.md](ARCH.md) describes data formats, implementation boundaries and the JV/XP extension point.
- [THIRD_PARTY.md](THIRD_PARTY.md) documents source and asset provenance.
- [Libre piano audition](evidence/libre-piano.wav) plays the original, distributable House 16ft multisamples.

The source and generated Libre Studio PCM use the MIT license. The Community samples recordings are CC0 1.0; their LICENSE.md names each source. The full handoff also includes third-party data supplied for this project. Its provenance is recorded separately. modwave and Roland JV/XP identify the respective instruments. LM-1 is this project's own instrument.
