"""Builds the "Rendered" collections: new multisamples rendered from the supplied banks' programs over Libre Studio PCM.

The human decided (2026-12-12) to publish the supplied banks' programs and combinations as rendered multisamples:
"layered they are genuinely new". scripts/render-banks.mjs plays each distinct program through the engine and writes
dry takes; this script cuts them into multisounds and writes one pack per group of banks, in which program n of every
bank plays its own rendered multisound and the combinations play those programs. Why combinations are not rendered to
audio of their own: they layer and split the programs, which are rendered already, so they cost no extra audio; the
2,726 rendered programs and combinations would not fit GitHub Pages' 1 GB site limit. The demo songs are left out,
because a song is a composition whatever sounds play it.

Why groups: a program addresses its multisound with one byte, so a pack holds at most 256, and GitHub refuses files
over 100 MB. Banks that share programs with the same global data (the preload and its factory copy) share a group, so their audio
is stored once; a bank with its own global data renders its own takes.
Repeats: the supplied banks hold the same programs several times over, and unused slots. The human decided (2026-12-14) to
publish each sound once, as long as every sound stays in some collection. scripts/rendered_repeats.json names every dropped
program and combination with the published one it repeats; scripts/repeats.mjs measures it from the complete packs that
`--all` writes. A dropped program that a kept combination plays stays in its bank after the listed ones, off the panel.

Usage: uv run --group community python scripts/rendered.py [--takes output/render] [--all]
Writes output/rendered/<group>.dmw and docs/lm1/assets/rendered/index.json, which `bun run build` reads; with --all only
the complete packs, as output/rendered-all/<group>.dmw.
"""
import argparse, base64, json, math, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from scipy.signal import butter, resample_poly, sosfilt
from pack import Pack, zone
from banks import encoded
from community import RATE, key_ranges, pcm, shape

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.vae/checks'))
from instrument_name import hits  # noqa: E402

# Collection titles chosen by the human (2026-12-13); the slugs keep the published file names.
GROUPS = [
    ('libre-studio-multisamples', 'Libre Studio Multisamples', ['LM1preld', 'Plus+1 card', 'LM1_fac_p', 'LM1_fac_c']),
    ('libre-studio-gm', 'Libre Studio GM', ['LM1_gmmix', 'Gmmix_c', 'Gm_all', 'LM1_all']),
    ('libre-studio-general-midi-sets', 'Libre Studio General MIDI Sets', ['LM1_gm1', 'LM1_gm2']),
    ('public-domain-a', 'Public Domain A', ['Bass_Guit', 'Bras_vox', 'Perc']),
    ('public-domain-b', 'Public Domain B', ['Pianoorg', 'Strings']),
    ('public-domain-c', 'Public Domain C', ['Synthi']),
    ('libre-studio-sets', 'Libre Studio Sets', ['I3_LM1_GM', 'I3_LM1_P', 'I3_LM1_P2']),
    ('libre-studio-classics-a', 'Libre Studio Classics A', ['2BASS_G', '2BRS_RD', '2ENS_ORG', '2FXPAD']),
    ('libre-studio-classics-b', 'Libre Studio Classics B', ['2LEAD', '2PAD', '2PERC', '2PIANO']),
]
SHOT, DRUM = 3.0, 2.0
# Programs the human heard crackle (2026-12-13), by bank, slot and name: their renders are stored at 32 kHz. VERIFIED: at
# 8 kHz the engine's linear interpolation mirrored Tartarus's content below 2.3 kHz into bands at 6-10 and 14-16 kHz that
# the original program lacks; at 32 kHz the mirrors fall to 14-18 kHz about 47 dB down. Why only these, not every render:
# the human asked to remove the crackle selectively, and 32 kHz everywhere would grow packs past GitHub's 100 MB a file.
FULL_RATE = [('LM1_all', 26, 'A.Bass'), ('LM1_all', 38, 'Solo Synth'), ('LM1_all', 46, 'Slap Bass'),
             ('LM1_all', 47, 'Pipe Organ'), ('LM1_all', 67, 'Organ 1'), ('LM1_all', 86, 'Digital 4'), ('LM1_all', 89, 'Drop'),
             ('Gm_all', 3, 'Classical'), ('Gm_all', 8, 'Drop'), ('Gm_all', 17, 'Organ 1'), ('Gm_all', 19, 'Pipe Organ'),
             ('LM1_gm1', 17, 'Organ 1'), ('LM1_gm1', 32, 'A.Bass'), ('LM1_gm1', 37, 'Slap Bass'), ('LM1_gm1', 87, 'Bass&Lead'),
             ('2BASS_G', 8, 'Fretless 4'), ('2BASS_G', 9, 'FlangSharp'), ('2BASS_G', 11, 'Bad Slapp2'),
             ('2BASS_G', 12, 'StrongBass'), ('2BASS_G', 29, 'Mandolin'), ('2BASS_G', 33, 'Boring'), ('2LEAD', 14, 'Fat Ana 4'),
             ('I3_LM1_GM', 2, 'A.Bass'), ('I3_LM1_GM', 31, 'Slap Bass'), ('Synthi', 4, 'Fat Ana 2'),
             ('Synthi', 27, 'DblDigRise'), ('Synthi', 44, 'Foxy Bass'), ('Synthi', 59, 'Tartarus'), ('Synthi', 72, 'Green Men')]
STORED, CENTER = .7, math.sqrt(.5)  # a zone's stored peak; the centred pan gain of the takes and of the new programs
# A pad still swelling after LOOP_MAX seconds loops from there and swells slightly with each pass; a later loop would
# store that many more seconds in every zone.
LOOP_MAX = 2.0
QUIET_DB = 70


def zone_gain(own, r, master, velocity):
    """The gain that plays a zone stored at STORED peak at its take's level. A take is the original program's output at
    `master`, centred, at `velocity`; the new program centres it again and applies the original's velocity sensitivity
    (byte 89) once more, so its gain at `velocity` is divided out. Why not normalize each instrument to full scale:
    VERIFIED: that played the preload's programs a median 1.6 dB and up to 21 dB louder than the originals, drove
    their distortion and exciter effects harder and put 8 of 100 three-note chords on the limiter against 3, heard as
    crackling (2026-12-12)."""
    sens = ((r[89] + 128) % 256 - 128) / 99
    v = velocity / 127
    g = 1 - sens * (1 - v) if sens >= 0 else 1 + sens * v
    return own / (STORED * master * CENTER * g)


def bandwidth(x):
    """The highest frequency within QUIET_DB of the take's strongest component: what is above it is not heard."""
    m = np.abs(np.fft.rfft(x * np.hanning(len(x))))
    loud = np.nonzero(m > np.max(m) * 10 ** (-QUIET_DB / 20))[0]
    return (loud[-1] + 1) * RATE / (2 * (len(m) - 1)) if len(loud) else RATE / 2


def eg_time(x): return 0 if x <= 0 else .0023 * (2 ** (x / 8.9) - 1)  # src/lm1/program.ts egTime


def loop_at(r):
    """Seconds into a sustained take where its loop may start: after the attack and the decay of every oscillator.
    Why not after the slope as well, which render-banks.mjs waited for: slopes run for seconds at slowly changing level,
    and a loop that waits for them stores 3.3 s per zone on average, 87 % of the packs (VERIFIED: Libre Studio Classics A, 2026-12-12)."""
    oscs = (0, 40) if r[10] == 1 else (0,)
    settle = max(eg_time(r[92 + o]) + eg_time(r[94 + o]) for o in oscs) + (eg_time(r[18]) if r[10] == 1 else 0)
    return min(LOOP_MAX, max(.45, settle + .1))
PROVENANCE = ('Rendered from the Libre Studio PCM of this project (MIT) through program banks supplied by the project '
              'owner; songs left out')


def program(r, sound):
    """A program that plays its rendered multisound: one oscillator, its envelopes baked into the samples, the filter
    open, and the original's mono and hold, LFOs, controller routing, effects, velocity sensitivity and release."""
    p = bytearray(r)
    p[10], p[11] = 0, r[11] & 3
    p[12:19] = bytes([sound, 0, 0, 0, 0, 0, 0])
    for lfo in (19, 23):  # the LFO reaches oscillator 1 when it reached either oscillator
        if r[lfo] & 96: p[lfo] = (r[lfo] & 0x9f) | 32
    release = max(r[98], r[138]) if r[10] == 1 else r[98]
    p[63:103] = bytes(40)
    p[71], p[72], p[73] = 99, 60, 256 - 50  # cutoff 99, key tracking -50: the cutoff stays put across the keyboard
    p[86], p[87], p[89] = 99, 60, r[89]
    p[92:99] = bytes([0, 99, 0, 99, 0, 99, release])
    return bytes(p)


def timbre_offsets(c):
    """Where a combination names its programs, as src/lm1/program.ts timbres reads them: a slot of 100 and up is the card's."""
    count = 8 if c[10] == 4 else 1 if c[10] == 0 else 2
    return [36 + 11 * i for i in range(count) if not (c[10] == 4 and c[46 + 11 * i] & 16)]


def without_repeats(banks, gone):
    """The banks of one pack without the programs and combinations in `gone`, as {label: (program slots, listed, combinations)}.
    The slots keep their order and close up, and the combinations follow them. A dropped program that a kept combination
    plays comes after the listed ones. `gone` is {'programs': {label: slots}, 'combis': {label: slots}}."""
    by = {b['label']: b for b in banks}
    card = next((b['label'] for b in banks if b['model'] == 'lm1-card'), None)

    def home(b):  # the bank of a combination's internal programs: Workstation.selectCombi's choice
        if b['model'] != 'lm1-card' and b['programs']: return b['label']
        if 'gmmix' in b['label'].lower() and 'LM1_gmmix' in by: return 'LM1_gmmix'
        return 'LM1preld' if 'LM1preld' in by else next((l for l, x in by.items() if x['model'] == 'lm1' and x['programs']), None)
    combis = {b['label']: [bytearray(base64.b64decode(c)) for i, c in enumerate(b['combis']) if i not in gone['combis'].get(b['label'], ())]
              for b in banks}
    kept = {b['label']: [i for i in range(len(b['programs'])) if i not in gone['programs'].get(b['label'], ())] for b in banks}
    slots = {l: list(k) for l, k in kept.items()}
    for b in banks:
        for c in combis[b['label']]:
            for o in timbre_offsets(c):
                owner = card if c[o] >= 100 else home(b)
                if owner is None: continue  # a card program without a card bank here: silent before as well
                if c[o] % 100 not in slots[owner]: slots[owner].append(c[o] % 100)
                c[o] = c[o] // 100 * 100 + slots[owner].index(c[o] % 100)
    return {l: (slots[l], len(kept[l]), [encoded(bytes(c)) for c in combis[l]]) for l in by if slots[l] or combis[l]}


def fitting(groups, banks):
    """The groups with each one split where its banks together hold more than the 256 renders a pack can address, which
    happens only to complete packs: <slug>, then <slug>-2. A bank of combinations alone follows the bank it plays."""
    for slug, label, labels in groups:
        parts, used = [[]], set()
        for l in (l for l in labels if l in banks):
            renders = {p['render'] for p in banks[l]['programs']}
            if len(used | renders) > 256: parts.append([]); used = set()
            parts[-1].append(l); used |= renders
        for n, part in enumerate(parts, 1): yield (slug if n == 1 else f'{slug}-{n}', label, part)


def card_timbre(c):
    """Whether a combination plays a card program (slot 100-199), as Workstation.selectCombi reads its timbres."""
    return any(c[o] >= 100 for o in timbre_offsets(c))


def folds(y, rate, root, hi, params):
    """A stored loop's energy that would fold back at 48 kHz, in dB, as scripts/alias-check.mjs measures it: the loop repeated,
    through two 8th-order Butterworth high-passes at the fold frequency of its top key plus 7 semitones."""
    if 'loopEnd' not in params: return -150
    fc = 24000 / 2 ** ((min(127, hi + 7) - root) / 12)
    if fc >= rate * .49: return -150
    # Measured on the stored int16 samples: a loop far below its attack peak is mostly quantization noise, which folds too.
    q = np.round(np.clip(.7 * y / (np.max(np.abs(y)) or 1), -1, 1) * 32767) / 32767
    period = q[params['loopStart']:params['loopEnd']]
    reps = max(4, -(-16384 // len(period)))
    sos = butter(8, fc, 'highpass', fs=rate, output='sos')
    h = sosfilt(sos, sosfilt(sos, np.tile(period, reps)))[-2 * len(period):]
    return 10 * np.log10(max(np.sum(h ** 2), 1e-30) / max(np.sum(np.tile(period, 2) ** 2), 1e-30))


def cut(job):
    """The zones of one rendered program from its takes: (sound, name, [(pcm, rate, root, lo, hi, params)])."""
    render, takes, at, low = job
    out = []
    for z in sorted(render['zones'], key=lambda z: z['key']):
        x = resample_poly(np.fromfile(takes / f"{render['id']}_{z['key']}.f32", dtype='<f4').astype(np.float64), 2, 3)
        if render['kind'] == 'drum':
            y, rate, params = shape(x, dict(kind='shot', sec=DRUM, top=bandwidth(x), rate=low), None, 0)
            out.append((y, rate, z['key'], z['lo'], z['hi'], params))
            continue
        out.append(x)
    if render['kind'] != 'drum':
        roots = [z['key'] for z in sorted(render['zones'], key=lambda z: z['key'])]
        xs, out = out, []
        for x, root, spans in zip(xs, roots, key_ranges(roots)):
            # A program whose envelope sustains can still fade: its PCM ends without a loop. Such a take is a one-shot.
            fades = np.max(np.abs(x[-int(.3 * RATE):])) < np.max(np.abs(x)) * 10 ** (-40 / 20)
            slot = dict(kind='shot' if fades else render['kind'], sec=SHOT, at=at, top=bandwidth(x), rate=low)
            for lo, hi, span in spans:
                y, rate, params = shape(x, slot, 440 * 2 ** ((root - 69) / 12), span)
                # A loop whose seam would alias above -60 dB (a noisy effect that has no period) plays once instead.
                if folds(y, rate, root, hi, params) > -60: y, rate, params = shape(x, {**slot, 'kind': 'shot'}, None, span)
                out.append((y, rate, root, lo, hi, params))
    return out


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('--takes', default=str(ROOT / 'output/render'))
    a.add_argument('--all', action='store_true', help='write the complete packs, repeats included, for scripts/repeats.mjs')
    args = a.parse_args()
    takes = Path(args.takes)
    gone = {'programs': {}, 'combis': {}}
    if not args.all:
        gone = {mode: {bank: {int(slot) for slot in rows} for bank, rows in listed.items()}
                for mode, listed in json.loads((ROOT / 'scripts/rendered_repeats.json').read_text()).items()}
    index = json.loads((takes / 'index.json').read_text())
    renders = {r['id']: r for r in index['renders']}
    banks = {b['label']: b for b in index['banks']}
    record = {}
    for b in index['banks']:
        for p in b['programs']: record.setdefault(p['render'], base64.b64decode(p['record']))
    at = {rid: loop_at(r) for rid, r in record.items()}
    master = index.get('master', .5)  # scripts/render-banks.mjs MASTER
    full = set()
    for bank, slot, name in FULL_RATE:
        p = banks[bank]['programs'][slot]
        if p['name'].strip() != name: raise SystemExit(f'{bank} {slot} is {p["name"]!r}, not {name!r}')
        # The same program is rendered again under another bank's global data; every copy needs the rate.
        same = base64.b64decode(p['record'])[10:]
        full |= {rid for rid, r in record.items() if r[10:] == same}
    grouped = {label for _, _, labels in GROUPS for label in labels}
    missing = [b for b in banks if b not in grouped and (banks[b]['programs'] or banks[b]['combis'])]
    if missing: raise SystemExit(f'banks without a group: {missing}')
    names = [p['name'] for b in banks.values() for p in b['programs']] + \
            [base64.b64decode(c)[:10].decode('latin-1') for b in banks.values() for c in b['combis']]
    bad = [n for n in names if hits(n)]
    if bad: raise SystemExit(f'the original model name appears in: {bad[:5]}')
    listing = []
    with ProcessPoolExecutor() as pool:
        for slug, label, labels in (fitting(GROUPS, banks) if args.all else GROUPS):
            members = [banks[l] for l in labels if l in banks]
            plan = without_repeats(members, gone)
            members = [b for b in members if b['label'] in plan]
            sound = {}
            for b in members:
                for p in (b['programs'][s] for s in plan[b['label']][0]):
                    if renders[p['render']]['zones']: sound.setdefault(p['render'], len(sound))
            if len(sound) > 256: raise SystemExit(f'{slug}: {len(sound)} rendered programs, more than 256')
            pack = Pack(label, PROVENANCE)
            for (rid, s), zones in zip(sound.items(), pool.map(cut, [(renders[rid], takes / 'takes', at[rid], 32000 if rid in full else 0) for rid in sound])):
                built = []
                for y, rate, root, lo, hi, params in zones:
                    own = np.max(np.abs(y)) or 1
                    gain = round(zone_gain(own, record[rid], master, index['velocity']), 5)
                    built.append(zone(pack.sample(pcm(STORED * y / own), rate), root, lo, hi, gain=gain, **params))
                pack.sound(s, renders[rid]['name'], built)
            rows = []
            for b in members:
                slots, shown, combis = plan[b['label']]
                records = [encoded(program(base64.b64decode(b['programs'][s]['record']), sound.get(b['programs'][s]['render'], 255))) for s in slots]
                rows.append(dict(id=b['id'], label=b['label'], model='lm1-card' if b['model'] == 'lm1-card' else 'lm1',
                                 programs=records, combis=combis, sources=b['sources'], **({'listed': shown} if shown < len(slots) else {})))
            pack.meta['banks'] = rows
            card = any(r['model'] == 'lm1-card' for r in rows)
            orphans = sum(1 for r in rows for c in r['combis'] if not card and card_timbre(base64.b64decode(c)))
            if orphans: print(f'note: {slug}: {orphans} combinations use card programs and have no card bank here', flush=True)
            out = ROOT / 'output' / ('rendered-all' if args.all else 'rendered') / f'{slug}.dmw'
            pack.write(out)
            first = next(b['label'] for b in members if plan[b['label']][1])
            listing.append(dict(label=label, source=str(out.relative_to(ROOT)), url=f'assets/rendered/{slug}.dmw.br', bank=first, program=0))
            print(json.dumps(dict(group=slug, sounds=len(sound), banks=len(rows), programs=sum(r.get('listed', len(r['programs'])) for r in rows),
                                  combis=sum(len(r['combis']) for r in rows), bytes=out.stat().st_size)), flush=True)
    if args.all: return
    target = ROOT / 'docs/lm1/assets/rendered/index.json'
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(listing, indent=1) + '\n')


if __name__ == '__main__':
    main()
