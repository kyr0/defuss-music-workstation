"""Build the private "LM-1 Originals" experiment: Libre Studio's PCM mixed 70/30 with the bought sample library.

For every slot mapped below, each library zone is mixed with the Libre Studio slot played at the same root: 70 % libre
and 30 % library, both at equal loudness (RMS) first. The mix is band-limited for its zone, trimmed, and looped when the
library note sustains. Unmapped slots and the drum kit keep the Libre Studio sounds, so the Libre Studio programs play.
VERIFIED: the library was bought for the human's private use (2026-12-11), so every mix holds a share of it and stays
private: the pack goes to private/ (gitignored, left out of archives) and only private/collections.json lists it.
Why 70/30 by RMS and not by peak: the library samples' crest factors differ widely, so peak-matched mixes vary in how
much of each one is heard.
Usage: uv run --locked --group community python scripts/originals.py [--library private/lm1-library] [--out private/lm1-originals.dmw]
"""
import argparse, json, sys
from pathlib import Path
import numpy as np
from scipy.signal import resample_poly
from pack import Pack, zone
from community import RATE, deviation, key_ranges, octave_shift, pcm, shape

ROOT = Path(__file__).resolve().parents[1]
LIBRE_SHARE = .7
# Slot -> (library category, instrument number). The library numbers its instruments per category without naming
# them, so each category's instruments are assigned in order to the slots of that family.
MAP = {0: ('acoustic-piano', 1), 1: ('electric-piano', 1), 2: ('electric-piano', 2), 3: ('percussion-key', 1),
       4: ('percussion-key', 2), 5: ('organ', 1), 6: ('organ', 2), 7: ('organ', 3), 13: ('bass', 1), 14: ('bass', 2),
       15: ('bass', 3), 16: ('bass', 4), 17: ('bass', 5), 18: ('bass', 6), 19: ('percussion-key', 3), 20: ('bell', 1),
       21: ('bell', 2), 22: ('bell', 3), 23: ('percussion-key', 4), 25: ('percussion-key', 5), 29: ('vocal', 1),
       30: ('vocal', 2), 31: ('string', 1), 32: ('brass', 1), 33: ('brass', 2), 34: ('brass', 3), 35: ('brass', 4),
       36: ('brass', 5), 37: ('brass', 6), 38: ('brass', 7), 41: ('sound-effect', 1), 42: ('sound-effect', 2),
       45: ('bell', 4), 54: ('sound-effect', 3), 61: ('sound-effect', 4), 64: ('synthesizer', 1), 69: ('sound-effect', 5),
       70: ('enigmatic-pad', 1), 71: ('bell', 5), 72: ('cinematic-pad', 1), 73: ('string-pad', 1), 74: ('vocal', 3),
       77: ('electric-piano', 3), 78: ('electric-piano', 4), 79: ('electric-piano', 5), 80: ('acoustic-piano', 2),
       81: ('percussion-key', 6), 82: ('percussion-key', 7), 83: ('bass', 7), 84: ('bass', 8), 85: ('bell', 6),
       86: ('organ', 4), 87: ('organ', 5), 88: ('vocal', 4),
       **{s: ('synthesizer', s - 87) for s in range(89, 100)}}


def samples(p, z):
    s = p.meta['samples'][z['sample']]
    x = np.frombuffer(bytes(p.pcm[s['offset'] * 2:(s['offset'] + s['frames'] * s['channels']) * 2]), '<i2')
    return x.reshape(-1, s['channels']).mean(axis=1) / 32768, s['rate']


def play(p, key, note, frames):
    """A sound of pack `p` held at `note` for `frames` frames at RATE, by linear interpolation through its zone's loop."""
    zones = p.meta['sounds'][str(key)]
    z = min(zones, key=lambda z: 0 if z['lo'] <= note <= z['hi'] else min(abs(note - z['lo']), abs(note - z['hi'])))
    x, rate = samples(p, z)
    step = 2 ** (((z['root'] if z.get('fixed') else note) - z['root'] + z.get('tune', 0) / 100) / 12) * rate / RATE
    pos = z.get('start', 0) + np.arange(frames) * step
    i = np.floor(pos).astype(int); frac = pos - i
    if z.get('loopEnd', 0) > z.get('loopStart', 0):
        start, end = z['loopStart'], z['loopEnd']
        wrap = lambda k: np.where(k >= end, start + (k - start) % (end - start), k)
        i, nxt = wrap(i), wrap(i + 1)
    else:
        i, nxt = np.minimum(i, len(x) - 1), np.minimum(i + 1, len(x) - 1)
        frac = np.where(pos >= len(x) - 1, 0, frac)
    y = x[i] * (1 - frac) + x[nxt] * frac
    return y if z.get('loopEnd', 0) > z.get('loopStart', 0) else np.where(pos >= len(x) - 1, 0, y)


def rms(x): return float(np.sqrt(np.mean(x ** 2))) or 1.


def build(library, out):
    libre = Pack.read(ROOT / 'assets/libre.dmw')
    pack = Pack('LM-1 Originals', 'Private experiment: Libre Studio PCM mixed 70/30 with the bought sample library')
    packs, mixed = {}, {}
    for key in list(libre.meta['sounds']):
        if not key.lstrip('-').isdigit() or int(key) not in MAP: continue
        category, number = MAP[int(key)]
        lib = packs.setdefault(category, Pack.read(library / (category + '.dmw')))
        name = next(n for k, n in lib.meta['soundNames'].items() if n.endswith(f'{number:02d}'))
        zones = sorted(lib.meta['sounds'][next(k for k, n in lib.meta['soundNames'].items() if n == name)], key=lambda z: z['root'])
        takes = []
        for z in zones:
            x, rate = samples(lib, z)
            x = resample_poly(x, 320, 441) if rate == 44100 else resample_poly(x, RATE, rate)
            takes.append(x[:6 * RATE])
        # VERIFIED: the library's notes sound 12 semitones below the roots its import assigns (YIN on electric piano,
        # bass, vocal, organ, brass and string instruments); the mix uses the sounding root so both parts agree.
        shift = octave_shift([deviation(x, z['root']) for x, z in zip(takes, zones)])
        roots = [z['root'] + shift for z in zones]
        out_zones = []
        for x, root, ranges in zip(takes, roots, key_ranges(roots)):
            base = play(libre, key, root, len(x))
            # Sustained when a quarter of the peak short-term level remains after 0.8 s.
            frame = int(.05 * RATE); levels = [rms(x[i:i + frame]) for i in range(0, len(x) - frame, frame)]
            sustained = len(levels) > 20 and levels[16] > .25 * max(levels)
            mix = LIBRE_SHARE * base / rms(base[:RATE // 2]) + (1 - LIBRE_SHARE) * x / rms(x[:RATE // 2])
            slot = dict(kind='loop') if sustained else dict(kind='shot', sec=3.0)
            for lo, hi, span in ranges:
                y, srate, params = shape(mix, slot, 440 * 2 ** ((root - 69) / 12), span)
                out_zones.append(zone(pack.sample(pcm(.7 * y / (np.max(np.abs(y)) or 1)), srate), root, lo, hi, **params))
        pack.sound(key, f"{libre.meta['soundNames'][key]} + {name}", out_zones)
        mixed[key] = name
    # Every other slot and the drum kit: the Libre Studio sounds unchanged.
    for key, zones in libre.meta['sounds'].items():
        if key in mixed: continue
        copied = []
        for z in zones:
            s = libre.meta['samples'][z['sample']]
            data = bytes(libre.pcm[s['offset'] * 2:(s['offset'] + s['frames'] * s['channels']) * 2])
            copied.append({**z, 'sample': pack.sample(data, s['rate'], s['channels'])})
        pack.sound(key, libre.meta['soundNames'][key], copied)
    pack.meta['banks'] = [{**b, 'id': 'originals', 'label': 'LM-1 Originals'} for b in libre.meta['banks']]
    pack.write(out)
    listing = ROOT / 'private/collections.json'
    entries = [c for c in json.loads(listing.read_text()) if c['label'] != 'LM-1 Originals']
    listing.write_text(json.dumps(entries + [dict(label='LM-1 Originals', url='../../' + out.relative_to(ROOT).as_posix())],
                                  indent=2, ensure_ascii=False) + '\n')
    print(json.dumps(dict(pack=str(out.relative_to(ROOT)), bytes=out.stat().st_size, mixed=len(mixed),
                          samples=len(pack.meta['samples']))))


if __name__ == '__main__':
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument('--library', type=Path, default=ROOT / 'private/lm1-library')
    a.add_argument('--out', type=Path, default=ROOT / 'private/lm1-originals.dmw')
    args = a.parse_args()
    if not (args.library / 'organ.dmw').exists(): sys.exit('build the private library packs first: scripts/lm1_library.py')
    build(args.library, args.out.resolve())
