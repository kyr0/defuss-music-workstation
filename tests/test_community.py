"""The Community samples builder's pure parts on real inputs: note names, SFZ regions, the octave vote, pitch measurement
and the band limit. The download and the pack it writes are checked in tests/engine.test.mjs."""
import math
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from community import (RATE, band_limit, cut_attack, key_of, key_ranges, loudness, midi, octave_shift, parse_sfz, pitch,  # noqa: E402
                       shape)
from community_catalog import SLOTS, SOURCES  # noqa: E402


class Notes(unittest.TestCase):
    def test_names_with_sharps_and_flats(self):
        # SFZ and the sample libraries write C4 = 60; sharps as C#4 or Cs4, flats as Bb1 or bb1.
        self.assertEqual([midi(n) for n in ('C4', 'C#4', 'Cs4', 'Bb1', 'bb1', 'A0', 'G9')], [60, 61, 61, 34, 34, 21, 127])
        with self.assertRaises(ValueError): midi('H2')

    def test_sfz_regions_inherit_their_headers(self):
        text = """// a comment
<control> default_path=Samples/
<global> ampeg_release=1.5
<group> lovel=1 hivel=64
<region> pitch_keycenter=c2 sample=low\\a.flac
<group> lovel=65
<region> key=48 sample=b.flac
"""
        a, b = parse_sfz(text)
        self.assertEqual((a['sample'], a['hivel'], a['ampeg_release'], key_of(a)), ('Samples/low/a.flac', '64', '1.5', 36))
        self.assertEqual((b['sample'], b['lovel'], 'hivel' in b, key_of(b)), ('Samples/b.flac', '65', False, 48))


class Octaves(unittest.TestCase):
    def test_the_majority_octave_shifts_a_slot(self):
        self.assertEqual(octave_shift([1201, 1195, 1240, None, 3]), 12)
        self.assertEqual(octave_shift([-1200, -1203, 12]), -12)

    def test_a_split_or_far_measurement_keeps_the_named_notes(self):
        self.assertEqual(octave_shift([1200, 0]), 0)
        self.assertEqual(octave_shift([3255, -1870, None]), 0)
        self.assertEqual(octave_shift([]), 0)


def tone(f0, seconds=1.0, harmonics=8):
    t = np.arange(int(seconds * RATE)) / RATE
    return sum(np.sin(2 * np.pi * h * f0 * t) / h for h in range(1, harmonics + 1) if h * f0 < RATE / 2)


class Signals(unittest.TestCase):
    def test_pitch_finds_the_fundamental_of_a_harmonic_tone(self):
        # VERIFIED: within 1.2 cents up to 988 Hz; the builder trims tuning within 30 cents.
        for f0 in (41.2, 220.0, 987.8):
            self.assertLess(abs(1200 * math.log2(pitch(tone(f0)) / f0)), 2, f0)

    def test_pitch_of_silence_is_unknown(self):
        self.assertIsNone(pitch(np.zeros(RATE)))

    def test_band_limit_removes_everything_above_its_top(self):
        t = np.arange(RATE) / RATE
        low, high = np.sin(2 * np.pi * 1000 * t), np.sin(2 * np.pi * 9000 * t)
        y = band_limit(low + high, 5000)
        spectrum, f = np.abs(np.fft.rfft(y)), np.fft.rfftfreq(len(y), 1 / RATE)
        # VERIFIED: -91 dB, the filter's ringing at the signal's ends; scripts/alias-check.mjs fails a zone above -60 dB.
        self.assertLess(20 * np.log10(spectrum[f > 5000].max() / spectrum.max()), -80)
        self.assertAlmostEqual(float(np.abs(y - low)[RATE // 4:-RATE // 4].max()), 0, places=3)

    def test_a_zone_far_above_its_root_is_stored_at_a_lower_rate_and_loops_inside_its_data(self):
        x, rate, params = shape(tone(110.0, 2.0), dict(kind='loop'), 110.0, 40)
        self.assertEqual(rate, 8000)
        self.assertTrue(0 < params['loopStart'] < params['loopEnd'] <= len(x))

    def test_a_slot_can_require_a_storage_rate(self):
        # Human request (2026-12-13): the rendered programs heard crackling are stored at 32 kHz whatever their content.
        x, rate, params = shape(tone(110.0, 2.0), dict(kind='loop', rate=32000), 110.0, 40)
        self.assertEqual(rate, 32000)
        self.assertTrue(0 < params['loopStart'] < params['loopEnd'] <= len(x))


class Levels(unittest.TestCase):
    def test_a_full_scale_sine_at_997_hz_measures_minus_3_lufs(self):
        # ITU-R BS.1770-4: a 0 dBFS, 997 Hz sine in one channel reads -3.01 LKFS.
        self.assertAlmostEqual(loudness(tone(997.0, 1.0, 1), RATE, {}, 0), -3.01, delta=.05)

    def test_loudness_reads_a_short_loop_as_held(self):
        x = tone(1000.0, .05)
        self.assertAlmostEqual(loudness(x, RATE, dict(loopStart=32 * 10, loopEnd=32 * 40), 0), loudness(tone(1000.0, 1.0), RATE, {}, 0), delta=.1)

    def test_a_slow_intro_is_cut(self):
        x = tone(440.0, 2.0) * np.minimum(np.arange(2 * RATE) / RATE, 1)  # one second of fade-in
        y = cut_attack(x, RATE)
        self.assertAlmostEqual((len(x) - len(y)) / RATE, .25, delta=.03)

    def test_a_wide_slot_gives_each_octave_above_its_last_recording_its_own_zone(self):
        self.assertEqual(key_ranges([39], True), [[(0, 51, 12), (52, 63, 24), (64, 75, 36), (76, 87, 48), (88, 127, 88)]])
        self.assertEqual(key_ranges([36, 60]), [[(0, 48, 12)], [(49, 72, 12), (73, 127, 67)]])


class Catalog(unittest.TestCase):
    def test_every_slot_names_a_known_source_or_is_generated(self):
        keys = [s['id'] for s in SLOTS]
        self.assertEqual(sorted(str(k) for k in keys), sorted([str(i) for i in range(146)] + [f'drum:{i}' for i in range(1, 90)]))
        for s in SLOTS:
            if not s.get('gen') and 'alias' not in s: self.assertIn(s['src'], SOURCES, s['id'])
        self.assertTrue(all(src['license'] in ('CC0-1.0', 'MIT') for src in SOURCES.values()))


if __name__ == '__main__':
    unittest.main()
