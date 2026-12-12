# Episodes

<!-- Newest last. The gate appends FAIL|DONE|FINDING; past 100 entries it trims only its own oldest DONE|FAIL|learned
FINDING (git keeps them). Leads (LESSON, FINDING learn=none) stay until wrap settles them; doctor fails above 30.
Agents append `<UTC ISO> s=<session> LESSON <VAE-DIALECT>` only for a falsified HYPOTHESIS, a dead end, or a root cause.
Session start injects the 3 newest open entries: LESSON, FINDING learn=none, FAIL without a later DONE.
Wrap: EVERY lead becomes a test | .vae/VERIFY.py rule | one MEMORY line with BC, then delete; OR delete BC evidence. -->

2026-12-10T22:37:39Z s=7961a142 FAIL lint,tests.e2e.1
2026-12-10T22:49:31Z s=7961a142 DONE fp=7ba87f54ccf7 cov=90.9% paths=HANDOVER.md,Makefile,README.md,docs/app.js(+15)
2026-12-10T22:49:31Z s=7961a142 FINDING tests/browser.py:6|scripts/consumer.py:27 learn=test: pyproject.toml+uv.lock lock playwright (dev), numpy/scipy/matplotlib (assets); make e2e runs under uv run --locked so an undeclared import fails e2e; docs.no-pip rule in .vae/VERIFY.py
2026-12-10T22:49:31Z s=7961a142 FINDING package.json:35|scripts/build.ts:4|tsconfig.check.json:1|tests/browser.py:16|scripts/serve.py|scripts/archive.py:24 learn=test: tests/browser.py drives the packaged docs/ page in Chromium; output/browser.json pageErrors=[] worklet maxError=0
2026-12-10T22:49:31Z s=7961a142 FINDING scripts/build.ts:6 learn=none: removed the skip so bun build fails loudly; a reintroduced skip is not mechanically detectable by a rule kind
2026-12-10T22:49:31Z s=7961a142 FINDING scripts/serve.py:log_message|__main__ learn=test: tests/test_serve.py runs the real server: ISO-8601 UTC + level on every line, one WARN per 404, exit 0 on SIGTERM
2026-12-10T22:49:31Z s=7961a142 FINDING scripts/archive.py:15 learn=memory: .vae/MEMORY.md LM1_Sample_Library line; human keeps the library out until the instrument is checked as is
2026-12-10T22:49:31Z s=7961a142 FINDING mise.toml learn=verifier: .vae/VERIFY.py toolchain.mise; human approved node 24.24.0 + bun 1.4.3, Python stays with uv .python-version
2026-12-10T22:49:31Z s=7961a142 FINDING .vae/MEMORY.md|.vae/CLI_GIST.md learn=memory: rewritten with BC evidence and tags; doctor REMAINS=∅
2026-12-10T22:49:31Z s=7961a142 FINDING README.md:42 learn=none: split into setup and regeneration paragraphs; vae.py prose findings=0
2026-12-10T22:55:57Z s=7961a142 DONE fp=c7d42f2616dd cov=90.9% paths=HANDOVER.md,Makefile,README.md,docs/app.js(+15)
2026-12-10T22:55:57Z s=7961a142 FINDING scripts/serve.py:34|README.md:13|HANDOVER.md:5 learn=none: default moved to 4747, docs updated; make start + curl /docs/ = 200; a pinned port value is config, not a test subject
2026-12-11T00:02:04Z s=7961a142 FAIL prose
2026-12-11T00:04:01Z s=7961a142 DONE fp=f73cd0a3c6df cov=90.9% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+31)
2026-12-11T00:04:01Z s=7961a142 FINDING scripts/korg_library.py:main learn=test: tests/test_korg_library.py adds a hidden folder and asserts only WAV category packs are written
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/pack-worker.ts:download learn=test: tests/browser.py fails on any failed request; the worker downloads with XMLHttpRequest progress events
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/main.tsx:chooseCollection learn=test: tests/browser.py writes a real collections.json with a missing pack into the installed site and waits for ERROR on line 2
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/main.tsx:flash|fail learn=test: same broken-pack e2e step checks ERROR is still on line 2 after 2 s
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/styles.css:.lm1-status learn=test: tests/browser.py runs the mobile width check after the broken-pack step
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/packs.ts:collectionPack learn=none: status wording only; fixed to base && patches
2026-12-11T00:04:01Z s=7961a142 FINDING docs/lm1/src/display.ts:screen learn=none: cosmetic display fix
2026-12-11T00:04:01Z s=7961a142 FINDING scripts/korg_library.py:parse|ARCH.md learn=verifier: the gate's prose check rejects HYPOTHESIS in ARCH.md; code comment carries HYPOTHESIS + falsifier
2026-12-11T00:04:01Z s=7961a142 FINDING tests/browser.py:grant_permissions learn=test: the e2e grants both and clicks Connect MIDI
2026-12-11T01:40:00Z s=7961a142 FINDING src/lm1/effects.ts:Line.read learn=test: a tap a rounding error below zero read data[len] → NaN kept by effect feedback → one ear dropped out on held notes
2026-12-11T01:40:00Z s=7961a142 FINDING native/lm1/voice.c:trigger learn=test: stolen voices stopped at once (click); they fade over 3 ms in 8 extra slots
2026-12-11T01:40:00Z s=7961a142 FINDING src/device.ts:render learn=test: chords peaked 2.16x full scale; the browser hard-clips → crackle; output limiter at 0.98
2026-12-11T01:40:00Z s=7961a142 FINDING Makefile:.PHONY learn=verifier:make.native-phony: `make native` was "up to date" because native/ exists
2026-12-11T00:44:10Z s=7961a142 DONE fp=9fb5424e6293 cov=91.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+37)
2026-12-11T00:44:10Z s=7961a142 FINDING src/lm1/effects.ts:Line.read learn=test: tests/engine.test.mjs "effect delay lines stay finite when a tap lands on the buffer edge" failed before the fix (effect 7 time 70 at 44100 Hz) and passes after
2026-12-11T00:44:10Z s=7961a142 FINDING native/lm1/voice.c:trigger learn=test: tests/engine.test.mjs "a stolen voice fades out instead of stopping at once" failed before (0.0723 of 0.0723) and passes after
2026-12-11T00:44:10Z s=7961a142 FINDING src/device.ts:Workstation.render learn=test: tests/engine.test.mjs "output peaks stay under full scale and quieter output is unchanged" failed before (peak 21.45) and passes after
2026-12-11T00:44:10Z s=7961a142 FINDING Makefile:.PHONY learn=verifier: .vae/VERIFY.py rule make.native-phony
2026-12-11T00:44:10Z s=7961a142 FINDING tests/browser.py:worklet parity learn=none: rewritten as not maxError<=1e-6; NaN behaviour is covered by the engine finiteness test
2026-12-11T03:10:00Z s=7961a142 FINDING src/lm1/program.ts:effects learn=test: LM-1 effect type byte n is effect n+1, 33=Thru (manual table *11); reading it as effect n gave every program its neighbor's effect and a false 0.5 s echo
2026-12-11T03:10:00Z s=7961a142 FINDING src/lm1/effects.ts:Slot.tick learn=test: cross delay fed back the EQ'd output → loop gain >1 at +12 dB → Infinity
2026-12-11T17:38:23Z s=7961a142 DONE fp=6e1d088a5a18 cov=91.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+43)
2026-12-11T17:38:23Z s=7961a142 FINDING src/lm1/program.ts:effects learn=test: tests/engine.test.mjs "effect type bytes follow the LM-1 MIDI implementation" failed before (Dry, Stereo delay) and passes after
2026-12-11T17:38:23Z s=7961a142 FINDING src/lm1/effects.ts:Slot.tick learn=test: tests/engine.test.mjs "cross delay feedback stays stable with the EQ at its limits" failed before (NaN) and passes after
2026-12-11T17:38:23Z s=7961a142 FINDING scripts/libre_bank.py:program learn=none: covered by the libre-pack engine tests; the convention lives in one decoder
2026-12-11T17:38:23Z s=7961a142 FINDING scripts/plot_piano.py:set_ylim learn=none: one-off plot range; axis now follows the data
2026-12-11T18:50:00Z s=7961a142 FINDING tsconfig.check.json:include learn=verifier:typecheck.pages: after docs/ moved to docs/lm1/ the docs/src glob matched nothing and lint skipped the UI silently
2026-12-11T18:50:00Z s=7961a142 FINDING .vae/checks/instrument_name.py learn=verifier:instrument_name: the instrument is LM-1; base64 runs (lock hashes, bundled Brotli WASM) hold the two characters by chance and are blanked
2026-12-11T18:55:33Z s=7961a142 DONE fp=c9adaea1cc69 cov=91.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+67)
2026-12-11T18:55:33Z s=7961a142 FINDING tsconfig.check.json:include learn=verifier: .vae/VERIFY.py rule typecheck.pages
2026-12-11T18:55:33Z s=7961a142 FINDING docs/lm1/src/panel.tsx:lm1-brand learn=test: tests/browser.py asserts .lm1-name is visible with text LM-1 at 1280 and 390 px
2026-12-11T18:55:33Z s=7961a142 FINDING .vae/checks/instrument_name.py:hits learn=verifier: .vae/VERIFY.py rule instrument_name runs the check; it passes on the repository
2026-12-11T18:55:33Z s=7961a142 FINDING evidence/release.json learn=none: one-off stale artifact, no producer exists
2026-12-12T00:56:16Z s=7961a142 DONE fp=2eeaee3b38fa cov=91.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+67)
2026-12-12T00:56:16Z s=7961a142 FINDING docs/lm1/src/styles.css:.lm1-screen .lcd learn=test: tests/browser.py asserts equal positive gaps at 1600 and 1100 px
2026-12-12T00:56:16Z s=7961a142 FINDING docs/lm1/src/styles.css:.lm1-cursor learn=test: same browser assertion at 1100 px
2026-12-12T00:56:16Z s=7961a142 FINDING docs/lm1/src/styles.css:.lm1-model learn=test: tests/browser.py asserts baseline within 1 px of the START/STOP bottom at 1600 px
2026-12-12T03:24:06Z s=7961a142 DONE fp=8ff5848e790a cov=91.4% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+67)
2026-12-12T03:24:06Z s=7961a142 FINDING src/lm1/program.ts:voiceParams p[35] learn=test: tests/engine.test.mjs checks 0 = one octave per octave and the +/- ordering; fails on the old build
2026-12-12T03:24:06Z s=7961a142 FINDING src/lm1/program.ts:voiceParams p[4] learn=test: tests/engine.test.mjs level cap test fails on the old build
2026-12-12T03:24:06Z s=7961a142 FINDING src/device.ts:Workstation.measure learn=test: tests/engine.test.mjs asserts -6 dBFS within 0.05 dB over five sounds spanning 8.9 dB, and off = unchanged
2026-12-12T03:24:06Z s=7961a142 FINDING src/device.ts:Workstation.measure learn=test: engine test asserts bypass survives setCompensation(true)
2026-12-12T03:24:06Z s=7961a142 FINDING docs/lm1/src/panel.tsx:Panel learn=test: tests/browser.py asserts centered within 1 px, above the bezel, legend, no old slot at 1600 and 1100 px
2026-12-12T03:27:31Z s=7961a142 DONE fp=a24e55ba1e88 cov=91.4% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+67)
2026-12-12T03:27:31Z s=7961a142 FINDING docs/lm1/src/panel.tsx:Tools learn=test: tests/browser.py asserts label, no progress element, status after the button, count right-aligned on the same line
2026-12-12T03:27:31Z s=7961a142 FINDING docs/lm1/src/styles.css:.lm1-status learn=test: observed in a 390 px screenshot; mobile width check in tests/browser.py still 390
2026-12-12T03:42:05Z s=7961a142 DONE fp=c851865d542b cov=91.4% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+67)
2026-12-12T03:42:05Z s=7961a142 FINDING scripts/archive.py:excluded learn=verifier: .vae/VERIFY.py rules third-party.front-panel.git and third-party.front-panel.archive
2026-12-12T03:46:31Z s=7961a142 DONE fp=ab2c9c582c0e cov=91.4% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+69)
2026-12-12T03:46:31Z s=7961a142 FINDING scripts/build.ts:docs/lm1/assets learn=test: tests/browser.py serves only docs/ and asserts Libre Studio loads from assets/ and plays, with no failed requests
2026-12-12T03:46:31Z s=7961a142 FINDING docs/lm1/assets/lm1.wasm learn=verifier: .vae/VERIFY.py rule pages.engine-copy (cmp)
2026-12-12T04:07:32Z s=7961a142 DONE fp=931fe7fbee59 cov=91.8% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+76)
2026-12-12T04:07:32Z s=7961a142 FINDING src/device.ts:measure (worklet) learn=test: tests/engine.test.mjs checks measureInline=false leaves gain 1 and applyTrim ramps without a step to the measured gain; tests/browser.py waits for the measured 
2026-12-12T04:07:32Z s=7961a142 FINDING src/limiter.ts:Limiter learn=test: tests/engine.test.mjs: peaks <= 0.98, gain steps <= 1/48 of the reduction, unity below the ceiling
2026-12-12T04:07:32Z s=7961a142 FINDING src/device.ts:TARGET_LUFS learn=test: tests/engine.test.mjs asserts five sounds spanning >3 LU reach -14.5 LUFS within 0.1 LU
2026-12-12T04:07:32Z s=7961a142 FINDING scripts/check-wavs.mjs, scripts/piano-proof.mjs learn=test: verify_private.py qualification gates both
2026-12-12T04:13:00Z s=7961a142 DONE fp=a1d07a3e7fec cov=91.8% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+78)
2026-12-12T04:13:00Z s=7961a142 FINDING scripts/libre_timbres.py:generate, scripts/libre_bank.py:main learn=test: tests/engine.test.mjs runs scripts/alias-check.mjs on assets/libre.dmw and requires 0 zones over -60 dB (fails on the previous pack)
2026-12-12T04:40:10Z s=7961a142 DONE fp=07fbe23d1523 cov=92.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+83)
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/alias-check.mjs:above (one 8th-order pass) learn=test: tests/engine.test.mjs 'alias-check counts only loop content above the fold frequency'
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/community.py:pitch (autocorrelation with octave candidates) learn=test: tests/engine.test.mjs 'pitched Community sounds play the key they are struck on'; tests/test_community.py octave vote and YIN accuracy
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/community.py:build (sitar SFZ loop variable `name`) learn=test: tests/test_community.py checks the catalog; slot names come from the catalog only
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/community.py:build (zone normalization) learn=test: tests/engine.test.mjs runs alias-check on the published community pack
2026-12-12T04:40:10Z s=7961a142 FINDING tests/engine.test.mjs (mkdtempSync(process.env.TMPDIR+...)) learn=none: No rule kind detects environment-dependent temp paths without false positives; the fix uses the platform API
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/community.py:download learn=none: Interruption is not reproducible in a test without fault injection
2026-12-12T04:40:10Z s=7961a142 FINDING scripts/build.ts:collections loop learn=none: Depends on file modification times of a developer checkout
2026-12-12T04:48:44Z s=7961a142 DONE fp=7ebab93ec340 cov=92.0% paths=ARCH.md,HANDOVER.md,Makefile,README.md(+84)
2026-12-12T04:48:44Z s=7961a142 FINDING docs/lm1/src/packs.ts:collectionList learn=test: tests/browser.py requires Libre Studio and Community samples in every install, public and private
2026-12-12T04:48:44Z s=7961a142 FINDING scripts/originals.py:build (library roots) learn=memory: .vae/MEMORY.md line; the import mapping is the human's confirmed decision, reported rather than changed
