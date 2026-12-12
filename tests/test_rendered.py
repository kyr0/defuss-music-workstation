"""The rendered collections' builder (scripts/rendered.py): program rewriting and the loop fold check."""
import base64
import json
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from rendered import CENTER, GROUPS, STORED, card_timbre, folds, loop_at, program, timbre_offsets, without_repeats, zone_gain  # noqa: E402


def record(**bytes_at):
    r = bytearray(143)
    for k, v in bytes_at.items(): r[int(k[1:])] = v
    return bytes(r)


class Program(unittest.TestCase):
    def test_plays_its_multisound_and_keeps_effects_lfo_and_release(self):
        """The design (2026-12-12): one oscillator on the rendered multisound, envelopes baked, the filter open, and the
        original's effects, LFOs, mono and hold, velocity sensitivity and release kept."""
        r = bytearray(143)
        r[:10] = b'Test name '
        r[10], r[11], r[12], r[13], r[14] = 1, 1 | 2 | 16, 7, 255, 9   # double, mono + hold + card bit, sounds, octave
        r[19], r[22], r[23], r[26] = 64 | 1, 30, 64 | 2, 20           # both LFOs on oscillator 2
        r[38:63] = bytes(range(1, 26))                                # effects
        r[89], r[98], r[138] = 40, 20, 55                             # velocity sensitivity, releases of both oscillators
        r[71], r[74], r[92] = 10, 80, 50                              # a closed filter with envelope, a slow attack
        p = program(bytes(r), 42)
        self.assertEqual(p[:10], b'Test name ')
        self.assertEqual((p[10], p[11], p[12], p[13], p[14]), (0, 3, 42, 0, 0))
        self.assertEqual((p[19], p[22], p[23], p[26]), (32 | 1, 30, 32 | 2, 20))
        self.assertEqual(p[38:63], bytes(range(1, 26)))
        self.assertEqual((p[71], p[74], p[89]), (99, 0, 40))
        self.assertEqual(p[92:99], bytes([0, 99, 0, 99, 0, 99, 55]))


class Folds(unittest.TestCase):
    def test_a_quiet_loop_folds_through_its_quantization_noise(self):
        """VERIFIED defect (2026-12-12): a loop 46 dB under its attack peak measured -122 dB unquantized but -52 dB as stored
        int16, so the builder must measure the stored samples."""
        rate, t = 32000, np.arange(32000) / 32000
        attack = np.sin(2 * np.pi * 1000 * t[:3200])
        for level, folding in ((.005, True), (.7, False)):
            y = np.concatenate([attack, level * np.sin(2 * np.pi * 100 * t)])
            params = dict(loopStart=3200 + 16000, loopEnd=3200 + 16000 + 3200)
            self.assertEqual(folds(y, rate, 36, 42, params) > -60, folding, level)

    def test_a_one_shot_never_folds(self):
        self.assertEqual(folds(np.ones(100), 32000, 36, 42, {}), -150)


class Level(unittest.TestCase):
    def test_a_zone_plays_at_its_takes_level(self):
        """VERIFIED defect (2026-12-12): instruments normalized to full scale played up to 21 dB louder than the original
        programs and crackled through their effects and the limiter. A stored zone times its gain, centred, times the
        program's velocity gain at the take's velocity must give back the take divided by the render's master."""
        take_peak, master = .3, .5
        for byte, gain_at_100 in ((0, 1.0), (65, 1 - 65 / 99 * (1 - 100 / 127)), (256 - 40, 1 - 40 / 99 * 100 / 127)):
            r = bytearray(143); r[89] = byte
            played = STORED * zone_gain(take_peak, bytes(r), master, 100) * CENTER * gain_at_100
            self.assertAlmostEqual(played, take_peak / master, places=9)


class Repeats(unittest.TestCase):
    """Human decision (2026-12-14): publish each sound once, as long as every sound stays in some collection."""

    def combination(self, *slots):
        c = bytearray(124); c[10] = 4
        for i in range(8): c[36 + 11 * i], c[46 + 11 * i] = (slots[i], 0) if i < len(slots) else (0, 16)
        return base64.b64encode(bytes(c)).decode()

    def bank(self, label, programs, combis=(), model='lm1'):
        return dict(label=label, model=model, programs=[None] * programs, combis=list(combis))

    def played(self, c):
        c = base64.b64decode(c)
        return [c[o] for o in timbre_offsets(c)]

    def test_slots_close_up_and_combinations_follow_their_programs(self):
        banks = [self.bank('LM1preld', 4, [self.combination(3, 1), self.combination(0, 102)]),
                 self.bank('Plus+1 card', 3, model='lm1-card')]
        plan = without_repeats(banks, {'programs': {'LM1preld': {0, 2}, 'Plus+1 card': {0}}, 'combis': {}})
        slots, listed, combis = plan['LM1preld']
        self.assertEqual((slots, listed), ([1, 3, 0], 2))  # program 0 is dropped, but the second combination plays it
        self.assertEqual([self.played(c) for c in combis], [[1, 0], [2, 101]])
        self.assertEqual(plan['Plus+1 card'], ([1, 2], 2, []))

    def test_a_combination_bank_plays_its_peer_and_an_emptied_bank_goes(self):
        banks = [self.bank('LM1_gmmix', 2), self.bank('Gmmix_c', 0, [self.combination(1), self.combination(0)]), self.bank('LM1_all', 1)]
        plan = without_repeats(banks, {'programs': {'LM1_gmmix': {0}, 'LM1_all': {0}}, 'combis': {'Gmmix_c': {1}}})
        self.assertEqual(list(plan), ['LM1_gmmix', 'Gmmix_c'])
        self.assertEqual(plan['LM1_gmmix'][:2], ([1], 1))
        self.assertEqual([self.played(c) for c in plan['Gmmix_c'][2]], [[0]])

    def test_every_dropped_entry_names_one_that_stays(self):
        gone = json.loads((Path(__file__).resolve().parents[1] / 'scripts/rendered_repeats.json').read_text())
        published = {label for _, _, labels in GROUPS for label in labels}
        for mode, banks in gone.items():
            for bank, rows in banks.items():
                self.assertIn(bank, published)
                for slot, keeper in rows.items():
                    if keeper == 'no sound': continue
                    home = next(b for b in sorted(published, key=len, reverse=True) if keeper.startswith(b + ' '))
                    self.assertNotIn(keeper[len(home) + 1:].split(' ')[0], gone[mode].get(home, {}), f'{mode} {bank} {slot}')


class Helpers(unittest.TestCase):
    def test_loop_waits_for_attack_and_decay_within_limits(self):
        self.assertEqual(loop_at(record()), .45)
        self.assertEqual(loop_at(record(r92=99, r94=99)), 2.0)

    def test_card_timbres_are_found_unless_muted(self):
        c = bytearray(124); c[10] = 4; c[36] = 105
        self.assertTrue(card_timbre(bytes(c)))
        c[46] = 16
        self.assertFalse(card_timbre(bytes(c)))


if __name__ == '__main__':
    unittest.main()
