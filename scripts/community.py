"""Build the public "Community samples" collection from the CC0 recordings in community_catalog.py.

Downloads only the files it uses (into input/community/cache), records each one's URL and SHA-256, and writes:
  output/community.dmw                    the pack (compressed into docs/lm1/assets by `bun scripts/build.ts`)
  docs/lm1/assets/community/manifest.json per slot: name, source, files with URL and SHA-256, root notes and tuning
  docs/lm1/assets/community/LICENSE.md     every source with its authors, license and the slots it fills
Why not ship the downloaded instruments as they are: VERIFIED: VCSL alone is 3.97 GB and VSCO 2 CE 2.33 GB of
multi-velocity, multi-microphone banks (GitHub repository sizes, 2026-12-12); the original's slots need one velocity
layer of a few roots each, which keeps the collection at 32 MB, 22 MB compressed.
Why roots come from note names checked by measurement rather than from either alone: VERIFIED: autocorrelation alone
jumped octaves within one instrument, and VCSL names middle C as C4 for its piano but C3 for its vibraphone.
Usage: uv run --group community python scripts/community.py
"""
import argparse, base64, hashlib, io, json, math, re, tarfile, urllib.parse, urllib.request
from pathlib import Path
import numpy as np
from scipy.signal import lfilter, resample_poly
from pack import Pack, zone
from banks import encoded
from libre_bank import program
from libre_timbres import LOOP_ROOTS, limit, taper, zones_of
from community_catalog import SOURCES, SLOTS

ROOT = Path(__file__).resolve().parents[1]
MAX_TRIM_CENTS = 30
CACHE, OUT, RATE = ROOT / 'input/community/cache', ROOT / 'docs/lm1/assets/community', 32000
NOTES = {'c': 0, 'd': 2, 'e': 4, 'f': 5, 'g': 7, 'a': 9, 'b': 11}


def midi(name):
    """C4 = 60. Accepts C#4, Cs4 (sharp), Bb1 and bb1 (flat)."""
    m = re.fullmatch(r'([A-Ga-g])(#|s|b)?(-?\d)', name)
    if not m: raise ValueError('not a note name: ' + name)
    return 12 * (int(m.group(3)) + 1) + NOTES[m.group(1).lower()] + {'#': 1, 's': 1, 'b': -1, None: 0}[m.group(2)]


def download(url, dest):
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'community-builder'}), timeout=300) as r:
            data = r.read()
        part = dest.with_name(dest.name + '.part')  # an interrupted write must not pass for a cached file
        part.write_bytes(data)
        part.replace(dest)
    return dest


def sha256(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()


class GitHub:
    """Files of one repository: the recursive tree (or folder listings when GitHub truncates it) and raw downloads."""
    def __init__(self, src):
        self.src, self.repo, self.branch = src, src['repo'], src['branch']
        trees = ROOT / 'input/community/trees'
        listing = download(f"https://api.github.com/repos/{self.repo}/git/trees/{self.branch}?recursive=1",
                           trees / (self.repo.replace('/', '_') + '.json'))
        self.paths = [x['path'] for x in json.loads(listing.read_text())['tree'] if x['type'] == 'blob']

    def folder(self, prefix):
        found = [p for p in self.paths if p.startswith(prefix) or ('/' + prefix) in ('/' + p)]
        if not found and prefix.startswith('AKWF/'):
            # AKWF's tree exceeds the API limit; list that folder alone.
            d = prefix.rstrip('/').rsplit('/', 1)
            api = f"https://api.github.com/repos/{self.repo}/contents/{urllib.parse.quote(prefix.rstrip('/'))}?ref={self.branch}"
            data = json.loads(download(api, ROOT / 'input/community/trees' / ('akwf-' + d[-1] + '.json')).read_text())
            found = [x['path'] for x in data if x['type'] == 'file']
            self.paths += found
        return found

    def url(self, path): return f"https://raw.githubusercontent.com/{self.repo}/{self.branch}/{urllib.parse.quote(path)}"

    def fetch(self, path): return download(self.url(path), CACHE / self.repo.replace('/', '_') / path), self.url(path)


class Archive:
    """A FreePats SFZ archive: downloaded once, extracted, its regions read from the .sfz files."""
    def __init__(self, src):
        self.src, name = src, src['url'].rsplit('/', 1)[1]
        self.file = download(src['url'], CACHE / 'freepats' / name)
        self.dir = CACHE / 'freepats' / (name + '.d')
        if not self.dir.exists():
            self.dir.mkdir(parents=True)
            if name.endswith('.7z'):
                import py7zr
                with py7zr.SevenZipFile(self.file) as z: z.extractall(self.dir)
            else:
                with tarfile.open(self.file) as t: t.extractall(self.dir, filter='data')

    def regions(self):
        out = []
        for sfz in sorted(self.dir.rglob('*.sfz')):
            for r in parse_sfz(sfz.read_text(errors='ignore')):
                r['file'] = (sfz.parent / r['sample']).resolve()
                out.append(r)
        return out


def parse_sfz(text):
    """Regions of an SFZ file with their inherited <global>/<master>/<group> opcodes; sample paths use '/' and include
    default_path. Enough of SFZ for picking roots: no #include or #define."""
    text = re.sub(r'//[^\n]*', '', text)
    m = re.search(r'default_path=(\S+)', text)
    default_path, outer, group, out = (m.group(1) if m else ''), {}, {}, []
    for header, body in re.findall(r'<(\w+)>([^<]*)', text):
        attrs = dict(re.findall(r'(\w+)=([^\s]+(?: (?![\w]+=)[^\s]+)*)', body))
        if header in ('global', 'master'): outer, group = {**outer, **attrs}, {}
        elif header == 'group': group = attrs
        elif header == 'region':
            r = {**outer, **group, **attrs}
            if 'sample' in r:
                r['sample'] = default_path + r['sample'].replace('\\', '/')
                out.append(r)
    return out


def key_of(region):
    v = str(region.get('pitch_keycenter', region.get('key', 60)))
    return int(v) if v.lstrip('-').isdigit() else midi(v)


def load(path, resample=True):
    """Mono samples at RATE; with resample=False at the file's own rate (a single-cycle wave stays one whole period)."""
    import soundfile  # the 'community' dependency group; the pure helpers below need only NumPy and SciPy
    data, rate = soundfile.read(str(path), dtype='float64', always_2d=True)
    mono = data.mean(axis=1)
    if not resample: return mono
    g = math.gcd(int(rate), RATE)
    return resample_poly(mono, RATE // g, int(rate) // g) if rate != RATE else mono


def pitch(x, lo=25., hi=2500.):
    """Fundamental of 0.1-0.25 s into the note by YIN (de Cheveigne and Kawahara 2002): the first lag whose cumulative
    mean normalized difference drops below 0.15, refined by a parabola. None when the stretch is not periodic."""
    maxlag, start = int(RATE / lo), int(.1 * RATE)
    seg = x[start:start + 2 * maxlag + int(.03 * RATE)]
    w = len(seg) - maxlag
    if w <= 0 or not np.any(seg[:w]): return None
    energy = np.cumsum(np.r_[0., seg ** 2])
    acf = np.correlate(seg, seg[:w], 'valid')[:maxlag]
    taus = np.arange(maxlag)
    d = energy[w] + (energy[w + taus] - energy[taus]) - 2 * acf
    d[0] = 0
    cmnd = np.ones(maxlag); cmnd[1:] = d[1:] * taus[1:] / np.maximum(np.cumsum(d[1:]), 1e-12)
    first = max(2, int(RATE / hi))
    below = np.nonzero(cmnd[first:maxlag - 1] < .15)[0]
    if len(below): t = first + below[0]
    else:
        # YIN's fallback: the global minimum, accepted only while it still marks a clear period.
        t = first + int(np.argmin(cmnd[first:maxlag - 1]))
        if cmnd[t] > .35: return None
    while t + 1 < maxlag - 1 and cmnd[t + 1] < cmnd[t]: t += 1
    a, b, c = cmnd[t - 1], cmnd[t], cmnd[t + 1]
    shift = .5 * (a - c) / (a - 2 * b + c) if a - 2 * b + c else 0
    return RATE / (t + shift)


def deviation(x, root):
    """Cents from the named root to the measured fundamental, None when unmeasurable."""
    f = pitch(x[int(np.argmax(np.abs(x) > .1 * np.max(np.abs(x)))):])
    return 1200 * math.log2(f / (440 * 2 ** ((root - 69) / 12))) if f else None


def octave_shift(offsets):
    """Semitones to add to every root of a slot: the octave most takes measure at, when more than half of the measured
    takes sit within 50 cents of one octave. Instruments differ in naming middle C as C3 or C4, even within one library."""
    octaves = [round(c / 1200) for c in offsets if c is not None and abs(c - 1200 * round(c / 1200)) <= 50]
    measured = sum(c is not None for c in offsets)
    if not octaves: return 0
    best = max(set(octaves), key=octaves.count)
    return 12 * best if octaves.count(best) * 2 > measured else 0


def trim(x, sec, rate, fade=.02):
    """From 2 ms before the onset to `sec` seconds or the -60 dB tail, with a 1 ms fade-in and a `fade` fade-out."""
    peak = np.max(np.abs(x)) or 1
    on = int(np.argmax(np.abs(x) > peak * 10 ** (-40 / 20)))
    x = x[max(0, on - int(.002 * rate)):]
    x = x[:int(sec * rate)]
    loud = np.nonzero(np.abs(x) > peak * 10 ** (-60 / 20))[0]
    if len(loud): x = x[:loud[-1] + 1]
    n = min(len(x), int(fade * rate)); x = x.copy()
    x[len(x) - n:] *= np.linspace(1, 0, n) ** 2
    n = min(len(x), int(.001 * rate)); x[:n] *= np.linspace(0, 1, n)
    return x


def cut_attack(x, rate):
    """A bowed or blown take from where it first reaches a quarter of its loudest 10 ms, after a 10 ms fade-in: played two
    octaves down, a flute that took 340 ms to speak was still silent after a second."""
    w = int(.01 * rate); n = len(x) // w
    level = np.sqrt(np.mean(x[:n * w].reshape(n, w) ** 2, axis=1))
    x = x[max(0, int(np.argmax(level > level.max() / 4)) - 1) * w:].copy()
    x[:w] *= np.linspace(0, 1, w)
    return x


def loudness(y, rate, params, semitones):
    """The loudness in LUFS (ITU-R BS.1770, as src/loudness.ts) of a zone's first half second played `semitones` from its
    root: the loudest 400 ms, which is what the page's gain compensation measures."""
    fs = rate * 2 ** (semitones / 12); n = int(.5 * fs)
    if 'loopEnd' in params and len(y) < n + 1:
        period = y[params['loopStart']:params['loopEnd']]
        y = np.concatenate([y[:params['loopEnd']], np.tile(period, n // len(period) + 1)])
    y = y[:n]
    k, q = math.tan(math.pi * 1681.974450955533 / fs), .7071752369554196
    vh = 10 ** (3.999843853973347 / 20); vb, a0 = vh ** .4996667741545416, 1 + k / q + k * k
    y = lfilter([(vh + vb * k / q + k * k) / a0, 2 * (k * k - vh) / a0, (vh - vb * k / q + k * k) / a0],
                [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], y)
    k, q = math.tan(math.pi * 38.13547087602444 / fs), .5003270373238773; a0 = 1 + k / q + k * k
    y = lfilter([1, -2, 1], [1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0], y)
    w = int(.4 * fs)
    power = np.convolve(y ** 2, np.ones(w) / w, 'valid')[::max(1, int(.1 * fs))] if len(y) >= w else [np.sum(y ** 2) / w]
    return -.691 + 10 * math.log10(max(float(np.max(power)), 1e-12))


def band_limit(x, top):
    """Zero-phase FFT low-pass: unity up to a quarter octave below `top`, a cos² fade to nothing at `top`."""
    n = 1 << int(np.ceil(np.log2(2 * len(x))))
    f, knee = np.fft.rfftfreq(n, 1 / RATE), top * 2 ** -.25
    g = np.where(f <= knee, 1., np.where(f >= top, 0., np.cos(np.pi / 2 * (f - knee) / (top - knee)) ** 2))
    return np.fft.irfft(np.fft.rfft(x, n) * g, n)[:len(x)]


def shape(x, slot, f0, span):
    """One zone's sample from a take at RATE: band-limited for `span` semitones above its root, stored at the lowest of
    8, 16 and 32 kHz that holds what remains, then trimmed, or looped when the note sustains. Returns (pcm, rate, params)."""
    top = min(limit(span, RATE), slot.get('top', RATE))  # `top`: the take holds nothing audible above it
    # `rate`: the lowest storage rate allowed; linear interpolation mirrors content near a low rate's Nyquist into the audible range.
    rate = next(r for r in (8000, 16000, RATE) if .46 * r >= top and r >= slot.get('rate', 0))
    x = band_limit(x, top)
    if rate < RATE: x = resample_poly(x, 1, RATE // rate)
    if slot['kind'] == 'loop' or slot.get('loop_hit'):
        x = trim(x, 6.0, rate, fade=.005)
        x, s, e = loop(x, f0 if slot['kind'] == 'loop' else None, rate, at=slot.get('at', .45 if slot['kind'] == 'loop' else .6),
                       length=.5 if slot['kind'] == 'loop' else .8)
        return x, rate, dict(loopStart=s, loopEnd=e)
    return trim(x, slot.get('sec', 2.0), rate), rate, {}


def loop(x, f0, rate, at=.45, length=.5, fade=.12):
    """Cut a sustained note after its attack and loop a stretch of whole periods with an equal-power crossfade into the
    loop start, so the loop seam continues the waveform. Returns (samples, loopStart, loopEnd)."""
    period = rate / f0 if f0 else 1
    start = min(int(at * rate), max(int(.1 * rate), len(x) - int((length + fade) * rate) - 1))
    L = max(int(period), round(round(length * rate / period) * period)) if f0 else int(length * rate)
    L = min(L, len(x) - start - 1)
    win, best = int(min(.03 * rate, L // 4)), (start, -2)
    for s in range(start, start + int(max(period, 64) * 2), max(1, int(period / 32))):
        e = s + L
        if e + win >= len(x): break
        a, b = x[s - win // 2:s + win // 2], x[e - win // 2:e + win // 2]
        c = float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-12))
        if c > best[1]: best = (s, c)
    s = best[0]; e = s + L; F = min(int(fade * rate), s, L // 2)
    y = x[:e].copy(); w = np.linspace(0, 1, F)
    y[e - F:e] = x[e - F:e] * np.cos(w * np.pi / 2) + x[s - F:s] * np.sin(w * np.pi / 2)
    return y, s, e


def cycle_zones(wave, fixed):
    """A single-cycle wave rebuilt from its harmonics as band-limited loops, one root every 6 semitones."""
    spec = np.fft.rfft(wave)[1:len(wave) // 2]
    out = []
    for root, lo, hi in ([(60, 0, 127)] if fixed else zones_of(LOOP_ROOTS)):
        f = 440 * 2 ** ((root - 69) / 12); top = limit(0 if fixed else hi - root, RATE)
        period = round(16 * RATE / f); t = np.arange(period) * 16 * 2 * np.pi / period
        y = np.zeros(period)
        for h, c in enumerate(spec, 1):
            if h * f >= top: break
            y += abs(c) * taper(h * f, top) * np.cos(h * t + np.angle(c))
        out.append((y, root, lo, hi, dict(loopStart=0, loopEnd=period, tune=1200 * math.log2(f / (16 * RATE / period)))))
    return out


def key_ranges(roots, wide=False):
    """Per sorted root, its (lowest key, highest key, semitones above the root) zones: neighbours meet halfway. The top
    zone reaches one octave up; the keys above it get a second, darker zone, which shape() stores at a lower rate. With
    `wide` the next three octaves get a zone each: VERIFIED: a bass recorded up to D#2 was filtered for key 127 from E3
    on, which left every bass the same dull tone there, 12 dB under its low notes (human report, 2026-12-14)."""
    out = []
    for j, root in enumerate(roots):
        lo = 0 if j == 0 else (roots[j - 1] + root) // 2 + 1
        hi = 127 if j == len(roots) - 1 else (root + roots[j + 1]) // 2
        tops = [t for t in (root + 12, *((root + 24, root + 36, root + 48) if wide else ())) if t < hi] + [hi]
        out.append([(a, b, b - root) for a, b in zip([lo] + [t + 1 for t in tops], tops)])
    return out


def spread(items, n):
    """At most n items, evenly spread over the sorted list."""
    items = sorted(items)
    if len(items) <= n: return items
    return [items[round(i * (len(items) - 1) / (n - 1))] for i in range(n)] if n > 1 else [items[len(items) // 2]]


def pcm(x): return np.round(np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()


# Abbreviations for the 10-character program name field, applied to the longest word first until a name fits.
SHORT = {'electric': 'E.', 'piano': 'Pno', 'guitar': 'Gtr', 'organ': 'Org', 'pizzicato': 'Pizz', 'double': 'Dbl',
         'percussive': 'Perc', 'bright': 'Brt', 'steel': 'Stl', 'finger': 'Fngr', 'round': 'Rnd', 'vibraphone': 'Vibes',
         'glockenspiel': 'Glock', 'tubular': 'Tub', 'recorder': 'Rec', 'vocal': 'Vox', 'ensemble': 'Ens', 'violin': 'Vln',
         'section': 'Sect', 'french': 'Fr.', 'tenor': 'Ten', 'saxophone': 'Sax', 'trumpet': 'Tpt', 'harmon': 'Harm',
         'rhythm': 'Rhy', 'pulse': 'Pls', 'ratchet': 'Rtch', 'woodblock': 'WoodBlk', 'crank': 'Crnk', 'water': 'Wtr', 'strumstick': 'Strum',
         'pluck': 'Plk', 'strike': 'Strk', 'distorted': 'Dist', 'slapped': 'Slap', 'psaltery': 'Psalt', 'clavinet': 'Clav',
         'bit-reduced': 'Bit', 'quarter': 'Qtr', 'narrow': 'Nrw', 'overtone': 'Ovtn', 'blended': 'Blend',
         'renaissance': 'Ren.', 'driven': 'Drv', 'concert': 'Conc', 'outrigger': 'Outr', 'medium': 'Med',
         'metallic': 'Metal', 'undamped': 'Open', 'wooden': 'Wood', 'large': 'Lg', 'drum': 'Dr', 'muted': 'Mute',
         'small': 'Sm', 'fixed': 'Fx', 'harpsichord': 'Harpsi', 'wave': 'Wv', 'vibes': 'Vib', 'bass': 'Bs', 'choir': 'Ch',
         'voice': 'Voc', 'kalimba': 'Kalmb', 'anvil': 'Anvl', 'soft': 'Sft', 'hard': 'Hrd', 'quiet': 'Qt', 'full': 'Fl',
         'plain': 'Pln', 'picked': 'Pk', 'high': 'Hi', 'low': 'Lo', 'marimba': 'Marim', 'nylon': 'Nyl', 'pipe': 'Pp'}


def short_name(name, width=10):
    """A sound's name in the program record's 10 ASCII characters; the MULTI page shows the full name."""
    words = [w[:1].upper() + w[1:] for w in name.replace(' (generated)', '').replace(',', '').split()]
    while len(' '.join(words)) > width:
        shorter = [i for i, w in enumerate(words) if SHORT.get(w.lower(), w) != w]
        if not shorter: break
        i = max(shorter, key=lambda i: len(words[i])); words[i] = SHORT[words[i].lower()]
    text = ' '.join(words)
    return (text if len(text) <= width else ''.join(words))[:width]


def sound_banks(names, drums, global_data):
    """Programs that make every Community sound a preset (human decision 2026-12-13: one per sound). Bank A plays
    multisounds 0 to 99 as programs 00 to 99, bank B multisounds 100 and up, then one drum kit per 30 drum sounds.
    Why banks of 100: the panel numbers programs with two digits like the original, so a longer bank would need
    three-digit entry on the display. Each program is Libre Studio's plain single-oscillator program, hall included."""
    g = bytearray(base64.b64decode(global_data))
    kits = []
    for k in range(math.ceil(drums / 30)):
        g[21 + k * 210:21 + (k + 1) * 210] = bytes(210)
        for i, n in enumerate(range(30 * k + 1, min(drums, 30 * k + 30) + 1)):
            g[21 + k * 210 + i * 7:21 + k * 210 + i * 7 + 3] = bytes([n, 36 + i, 5])
        kit = bytearray(base64.b64decode(program(f'Kit {30 * k + 1:02d}-{min(drums, 30 * k + 30):02d}', osc=k)))
        kit[10] = 2
        kits.append(encoded(kit))
    melodic = [program(short_name(names[i]), osc=i) for i in range(len(names))]
    rest = melodic[100:] + kits
    if len(rest) > 100: raise ValueError(f'{len(rest)} programs do not fit bank B')
    bank = lambda key, programs: dict(id='community-' + key, model='lm1', label='Community sounds ' + key.upper(),
                                      programs=programs, combis=[], globalData=encoded(g), sources=['community'])
    return [bank('a', melodic[:100]), bank('b', rest)]


def build():
    libre = Pack.read(ROOT / 'assets/libre.dmw')
    pack = Pack('Community samples', 'CC0 recordings listed in docs/lm1/assets/community/LICENSE.md; generated slots MIT')
    gh, archives, manifest, used, warnings = {}, {}, [], {}, []
    def source(key):
        s = SOURCES[key]
        if s['kind'] == 'github': return gh.setdefault(key, GitHub(s))
        return archives.setdefault(key, Archive(s))
    def generated(slot, name):
        """A Libre Studio sound, retuned by `tune` cents, or a hard-synced saw that runs `sync` times per cycle. Why not
        plain copies throughout: VERIFIED: Libre Studio's sync waves and its rhythm pulse, and its three vocal hits, lie
        within 0.5 dB of each other, as near as the pairs the human heard as the same sound (2026-12-14)."""
        key, zones = slot['id'], []
        used.setdefault('libre', set()).add(str(key))
        if slot.get('sync'):
            for y, root, lo, hi, extra in cycle_zones(2 * (np.arange(2048) / 2048 * slot['sync'] % 1) - 1, False):
                y = .7 * y / (np.max(np.abs(y)) or 1)
                zones.append(zone(pack.sample(pcm(y), RATE), root, lo, hi, **extra))
            pack.sound(key, name, zones)
            return dict(slot=key, name=name, source='libre', files=[])
        for z in libre.meta['sounds'][str(key)]:
            s = libre.meta['samples'][z['sample']]
            data = bytes(libre.pcm[s['offset'] * 2:(s['offset'] + s['frames'] * s['channels']) * 2])
            tune = {'tune': z.get('tune', 0) + slot['tune']} if slot.get('tune') else {}
            zones.append({**z, **tune, 'sample': pack.sample(data, s['rate'], s['channels'])})
        pack.sound(key, name, zones)
        return dict(slot=key, name=name, source='libre', files=[])
    for slot in SLOTS:
        key, name = slot['id'], slot.get('name')
        if slot.get('gen'):
            manifest.append(generated(slot, name or libre.meta['soundNames'][str(key)])); continue
        if 'alias' in slot:
            pack.sound(key, name, pack.meta['sounds'][str(slot['alias'])])
            manifest.append(dict(slot=key, name=name, source='alias', of=slot['alias'], files=[])); continue
        src = source(slot['src']); files, takes = [], []
        if isinstance(src, GitHub):
            candidates = src.folder(slot['path'])
            if slot.get('pick'):
                chosen = [p for want in slot['pick'] for p in candidates if p.endswith('/' + want) or p == want][:1]
            elif slot.get('sfz'):
                local, _ = src.fetch(slot['sfz'])
                by_name = {p.rsplit('/', 1)[-1]: p for p in candidates}
                notes = {}
                for r in parse_sfz(local.read_text(errors='ignore')):
                    file = r['sample'].rsplit('/', 1)[-1]
                    if file in by_name: notes.setdefault(key_of(r), by_name[file])
                keys = spread(list(notes), 1 if slot.get('fixed') else slot.get('roots', 6))
                chosen = [notes[k] for k in keys]
                sfz_roots = {notes[k]: k for k in keys}
            elif slot['kind'] == 'hit':
                audio = sorted(p for p in candidates if p.lower().endswith(('.wav', '.flac', '.ogg')))
                chosen = [audio[len(audio) // 2 + (1 if slot.get('second') else 0)]] if audio else []
            else:
                notes = {}
                for p in candidates:
                    m = re.search(slot['re'], p.rsplit('/', 1)[-1])
                    if m and p.lower().endswith(('.wav', '.flac', '.ogg')):
                        try: notes.setdefault(midi(m.group(1)), []).append(p)
                        except ValueError: pass
                keys = spread(list(notes), slot.get('roots', 6))
                if slot.get('fixed'): keys = spread(list(notes), 1)
                chosen = [sorted(notes[k])[0] for k in keys]
            if not chosen: raise SystemExit(f'slot {key}: no file in {slot["path"]}')
            for p in chosen:
                local, url = src.fetch(p)
                m = re.search(slot['re'], p.rsplit('/', 1)[-1]) if slot.get('re') and slot['kind'] in ('shot', 'loop') else None
                takes.append((local, midi(m.group(1)) if m else sfz_roots.get(p, 60) if slot.get('sfz') else 60))
                files.append(dict(url=url, sha256=sha256(local)))
        else:
            regions = src.regions()
            if slot['kind'] == 'hit':
                wanted = [r for want in slot['pick'] for r in regions if want in str(r['file']).lower()][:1]
                takes = [(wanted[0]['file'], 60)] if wanted else []
            else:
                by_key = {}
                for r in regions:
                    if int(r.get('lovel', 1)) <= 100 <= int(r.get('hivel', 127)) and int(r.get('lorand', 0) or 0) == 0:
                        k = key_of(r)
                        by_key.setdefault(k, r['file'])
                takes = [(by_key[k], k) for k in spread(list(by_key), slot.get('roots', 6))]
            if not takes: raise SystemExit(f'slot {key}: no region in {SOURCES[slot["src"]]["title"]}')
            files = [dict(url=SOURCES[slot['src']]['url'], member=str(Path(f).relative_to(src.dir)), sha256=sha256(f)) for f, _ in takes]
        used.setdefault(slot['src'], set()).add(str(key))
        zones, notes = [], []
        if slot['kind'] == 'cycle':
            for y, root, lo, hi, extra in cycle_zones(load(takes[0][0], resample=False), slot.get('fixed')):
                y = .7 * y / (np.max(np.abs(y)) or 1)
                zones.append(zone(pack.sample(pcm(y), RATE), root, lo, hi, fixed=bool(slot.get('fixed')), **extra))
        else:
            loaded = [(load(path), root, path) for path, root in sorted(takes, key=lambda t: t[1])]
            pitched = slot['kind'] in ('shot', 'loop')
            offsets = [deviation(x, root) if pitched else None for x, root, _ in loaded]
            shift = 0 if slot.get('keep_octave') else octave_shift(offsets)
            if shift: warnings.append(f'{key}: the files sound {shift:+d} semitones from their note names; roots shifted')
            takes = []
            for (x, root, path), cents in zip(loaded, offsets):
                root, tune = root + shift, 0.
                if cents is not None: cents -= 100 * shift
                if cents is not None and slot.get('keep_octave'): cents -= 1200 * round(cents / 1200)
                # The note name, corrected by the slot's octave, gives the root; the measurement only trims tuning within
                # 30 cents. Bells, kalimbas and noisy attacks measure far off and keep the named note untuned.
                if cents is not None and abs(cents) <= MAX_TRIM_CENTS: tune = -cents
                elif pitched: warnings.append(f'{key} {Path(path).name}: measured {"nothing" if cents is None else f"{cents:+.0f} cents"}, kept the named note')
                # A round bass: four one-pole low-passes at 600 Hz. VERIFIED: one at 1.8 kHz left it at a correlation of
                # 0.98 to 1.00 with the bass it was made from, and the human heard no difference (2026-12-14).
                for _ in range(4 if slot.get('soften') else 0):
                    a = math.exp(-2 * math.pi * 600 / RATE); x = lfilter([1 - a], [1, -a], x)
                if slot.get('even'): x = cut_attack(x, RATE)
                if slot.get('damp'):  # a palm-muted string: `damp` is the added decay's time constant in seconds
                    on = int(np.argmax(np.abs(x) > .1 * np.max(np.abs(x))))
                    x = x * np.exp(-np.maximum(np.arange(len(x)) - on, 0) / (slot['damp'] * RATE))
                if slot.get('drive'):  # an overdriven guitar from a clean take: tanh saturation; shape() band-limits it
                    x = np.tanh(4 * x / (np.max(np.abs(x)) or 1))
                takes.append((x, root, tune + slot.get('tune', 0)))  # `tune`: cents that set a twin apart from its neighbour
            fixed = (slot['kind'] == 'hit' and not slot.get('pitched')) or bool(slot.get('fixed'))
            ranges = [(0, 127, 0)] if fixed else None
            spans = [(x, root, tune, lo, hi, span) for j, (x, root, tune) in enumerate(takes)
                     for lo, hi, span in (ranges or key_ranges([r for _, r, _ in takes], slot.get('wide'))[j])]
            shaped = [(shape(x, slot, 440 * 2 ** ((root - tune / 100 - 69) / 12), span), root, tune, lo, hi)
                      for x, root, tune, lo, hi, span in spans]
            peak = max(np.max(np.abs(y)) for (y, _, _), *_ in shaped) or 1
            # `even`: every zone equally loud at its root (or its nearest key). VERIFIED: the takes' own levels left a flute's
            # middle C 15 dB, and an alto recorder's 26 dB, under its loudest key; gain compensation matches only that
            # key, so the human found flutes, brass and strings far too quiet (2026-12-14).
            even = [10 ** (-loudness(.7 * y / (np.max(np.abs(y)) or 1), rate, params, min(max(root, lo), hi) - root) / 20)
                    for (y, rate, params), root, tune, lo, hi in shaped] if slot.get('even') else None
            for j, ((y, rate, params), root, tune, lo, hi) in enumerate(shaped):
                # Each sample uses the full 16-bit range; the zone gain restores its level within the slot, so a
                # quiet, darkly filtered top zone keeps its detail above the quantization noise.
                own = np.max(np.abs(y)) or 1
                gain = even[j] / max(even) if even else own / peak
                level = {'gain': round(gain, 4)} if gain < 1 else {}
                zones.append(zone(pack.sample(pcm(.7 * y / own), rate), 60 if slot['kind'] == 'hit' else root, lo, hi,
                                  fixed=fixed, **({'tune': round(tune, 2)} if tune else {}), **level, **params))
            notes = [dict(root=root, tune=round(tune, 1)) for _, root, tune in takes]
        pack.sound(key, name, zones)
        manifest.append(dict(slot=key, name=name, source=slot['src'], files=files, zones=notes or len(zones)))
    # One preset per sound first; then the Libre Studio programs, which address these slot numbers, over the recordings.
    names = [pack.meta['soundNames'][str(i)] for i in range(sum(k.isdigit() for k in pack.meta['sounds']))]
    drums = sum(k.startswith('drum:') for k in pack.meta['sounds'])
    pack.meta['banks'] = sound_banks(names, drums, libre.meta['banks'][0]['globalData']) + [
        {**b, 'id': 'community', 'label': 'Community studio'} for b in libre.meta['banks']]
    out = ROOT / 'output/community.dmw'; pack.write(out)
    OUT.mkdir(parents=True, exist_ok=True)
    sources = {k: {f: v for f, v in SOURCES[k].items() if f in ('title', 'author', 'license', 'repo', 'url', 'page')} for k in used}
    (OUT / 'manifest.json').write_text(json.dumps(dict(collection='Community samples', rate=RATE, sources=sources, slots=manifest),
                                                  indent=1) + '\n')
    write_license(used, [m for m in manifest if m['source'] == 'alias'])
    for w in warnings: print('note: slot', w)
    print(json.dumps(dict(pack=str(out.relative_to(ROOT)), bytes=out.stat().st_size, sounds=len(pack.meta['sounds']),
                          samples=len(pack.meta['samples']))))


def write_license(used, aliases):
    order = lambda s: (int(s.split(':')[1]) + 1000) if s.startswith('drum:') else int(s)
    label = lambda s: ('drum ' + s.split(':')[1]) if s.startswith('drum:') else s
    lines = ['# Community samples: authors and licenses', '',
             'The "Community samples" collection of the LM-1 page (`community.dmw.br`) is assembled from the recordings below.',
             'Each one was published by its authors under the license named here. The collection edits them: one velocity layer,',
             'a few root notes, mono at 32 kHz or less, trimmed, looped where the note sustains, filtered, retuned or damped where a',
             'slot asks for it, sustained zones brought to equal loudness, and single-cycle waves rebuilt without',
             'aliasing. `manifest.json` lists every source file with its URL and SHA-256.', '',
             'CC0 1.0 places a work in the public domain as far as the law allows; naming the authors is a courtesy, not a condition.',
             'Slot numbers follow the original hardware\'s multisound and drum numbering. Drum sounds '
             + ', '.join(f"{a['slot'].split(':')[1]} ({a['name']})" for a in aliases)
             + ' play the multisounds of the same names and carry their sources\' licenses.', '']
    for key, src in SOURCES.items():
        if key not in used: continue
        where = src.get('page') or (GH_URL(src) if src['kind'] == 'github' else '')
        lines += [f"## {src['title']}", '', f"- Authors: {src['author']}", f"- License: {LICENSES[src['license']]}"]
        if where: lines.append(f'- Source: <{where}>')
        lines += [f"- Slots: {', '.join(label(s) for s in sorted(used[key], key=order))}", '']
    Path(OUT / 'LICENSE.md').write_text('\n'.join(lines))


LICENSES = {'CC0-1.0': 'CC0 1.0 Universal (<https://creativecommons.org/publicdomain/zero/1.0/>)',
            'MIT': 'MIT (the project\'s own generated sounds; see the repository LICENSE)'}
GH_URL = lambda src: 'https://github.com/' + src['repo']

if __name__ == '__main__':
    argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter).parse_args()
    build()
