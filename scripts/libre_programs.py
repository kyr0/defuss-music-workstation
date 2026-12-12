"""The Libre Studio program bank: 100 programs and 25 combinations written for this project's generated sounds.

Why written programs and not one preset per sound: VERIFIED: the bank held 11 programs for 146 sounds, and the human asked
for a big, genuinely new one (2026-12-14). The MULTI page already plays every single sound; a program adds what a sound
alone lacks: a second oscillator, envelopes, filter movement, vibrato and its own effects. Programs 00 to 10 keep the
slots they had. Levels, times and cutoffs are hardware units: a cutoff of 99 is 22 kHz and each 10 units an octave; an
envelope time of 30 is 21 ms, 50 is 0.11 s, 70 is 0.5 s and 90 is 2.5 s.
"""
from banks import encoded

THRU = 0x21
HALL, HALL2, HALL3, ROOM, ROOM2, LIVE = range(6)
EARLY, DELAY, CROSS, CHORUS, CHORUS2, FLANGER = 6, 9, 10, 11, 12, 13
PHASER, TREMOLO, DRIVE, DISTORT, EXCITE, ENSEMBLE, ROTARY = 15, 17, 20, 21, 22, 23, 24


def reverb(kind, time, mix, damp=45, pre=15): return (kind, mix, [time, 0, damp, pre, 25, 0, 0, 0])
def echo(left, right, feedback, mix, damp=40, kind=DELAY):
    return (kind, mix, [left & 255, left >> 8, feedback, damp, right & 255, right >> 8, 0, 0])
def chorus(mix=50, depth=45, speed=14): return (CHORUS, mix, [depth, speed, 2, 0, 20, 0, 0, 0])
def ensemble(mix=60): return (ENSEMBLE, mix, [60, 0, 2, 0, 20, 0, 0, 0])
def rotary(speed, mix=100): return (ROTARY, mix, [speed, 0, 0, 0, 0, 0, 0, 0])
def phaser(speed=8, mix=60, feedback=45): return (PHASER, mix, [60, speed, 2, feedback, 20, 0, 0, 0])
def flanger(speed=5, mix=50, feedback=55): return (FLANGER, mix, [70, speed, 2, feedback, 20, 0, 0, 0])
def tremolo(speed=119, depth=55, mix=100): return (TREMOLO, mix, [depth, speed, 2, 0, 0, 0, 0, 0])
def drive(amount, mix=100, kind=DRIVE): return (kind, mix, [1, 0, amount, 60, 0, 0, 0, 0])
def excite(mix=60): return (EXCITE, mix, [45, 5, 0, 0, 0, 0, 0, 0])


def effects(first=None, second=None):
    """The 25 effect bytes of a program or combination: both effects in series, all outputs on."""
    out = bytearray(25)
    for i, fx in enumerate((first, second)):
        kind, mix, data = fx or (THRU, 0, [0] * 8)
        out[i] = kind; out[2 + 2 * i:4 + 2 * i] = bytes([mix, mix]); out[9 + 8 * i:17 + 8 * i] = bytes(v % 256 for v in data)
    out[8] = 63
    return out


def patch(name, one, two=None, amp=(0, 55, 80, 30), amp2=None, octave=(0, 0), interval=0, detune=0, cut=(85, 85), track=0,
          sweep=0, filt=(0, 60, 40, 50), level=(90, 80), vel=45, bright=20, vibrato=None, wobble=None, mono=False, delay=0,
          fx=(reverb(HALL, 16, 14), None)):
    """One program record. `amp` and `filt` are (attack, decay, sustain, release); `sweep` is how far the filter envelope
    opens the cutoff; `vibrato` is (rate, depth, delay) and `wobble` (rate, depth) of the filter; `interval` in semitones,
    `detune` in cents and `delay` (an envelope time) belong to the second sound."""
    if len(name) > 10 or not name.isascii(): raise ValueError(name)
    r = bytearray(143)
    r[:10] = name.encode().ljust(10)
    r[10], r[11] = int(two is not None), int(mono)
    r[12:19] = bytes([one, octave[0] % 256, two or 0, octave[1] % 256, interval % 256, detune % 256, delay])
    rate, depth, wait = vibrato or (74, 0, 0)
    r[19:23] = bytes([96, rate, wait, depth])
    rate, depth = wobble or (46, 0)
    r[23:27] = bytes([96, rate, 0, depth])
    r[32], r[34] = 2, 9
    r[38:63] = effects(*fx)
    for osc, o in enumerate((63, 103)):
        a, d, s, e = (amp2 or amp) if osc else amp
        fa, fd, fs, fe = filt
        r[o + 8:o + 15] = bytes([cut[osc], 60, track % 256, sweep, 0, 0, bright])
        r[o + 15:o + 23] = bytes([fa, 99, fd, fs, 50, fs, fe, 0])
        r[o + 23:o + 36] = bytes([level[osc], 60, 0, vel, 0, 0, a, 99, d, s, 60, s, e])
    return encoded(r)


# Envelope shapes used more than once: (attack, decay, sustain, release). Why no pad swells longer than 0.3 s: VERIFIED: the
# page's gain compensation measures a sound's first half second, so a 1.2 s swell was boosted 20 dB and then far too loud.
SLOW, SWELL, HOLD, PLUCK, SHORT = (54, 60, 95, 74), (62, 70, 92, 80), (12, 40, 96, 34), (0, 72, 0, 50), (0, 56, 0, 40)
DEEP, WIDE, SMALL = reverb(HALL2, 34, 28, 35, 30), reverb(HALL, 24, 22), reverb(ROOM, 8, 16)
SING = (74, 5, 72)  # a vibrato that fades in on held notes

PROGRAMS = [
    # Keys
    patch('Felt Grand', 0, amp=(0, 60, 85, 34), cut=(56, 56), bright=45, vel=60, fx=(reverb(ROOM2, 10, 20), None)),
    patch('Bright Duo', 80, 101, octave=(0, 1), level=(88, 76), amp2=(0, 78, 0, 40), vel=55, cut=(95, 95), fx=(excite(60), WIDE)),
    patch('SaloonKeys', 0, 4, detune=24, octave=(0, 1), level=(88, 50), amp=(0, 72, 45, 30), amp2=(0, 70, 0, 30), bright=45, cut=(92, 92), fx=(chorus(55, 70, 22), SMALL)),
    patch('Keys&Bows', 0, 31, level=(92, 62), amp2=SLOW, cut=(85, 66), fx=(WIDE, None)),
    patch('Tremolo EP', 100, 99, octave=(0, -1), level=(90, 40), amp=(0, 84, 50, 38), vel=60, bright=40, cut=(62, 70), fx=(tremolo(119, 70), SMALL)),
    patch('Wide Tines', 1, 1, octave=(0, 1), detune=6, level=(90, 48), amp=(0, 82, 30, 40), fx=(chorus(60, 60, 9), WIDE)),
    patch('Barking EP', 2, 94, level=(88, 60), amp=(0, 80, 40, 30), amp2=(0, 66, 0, 24), vel=75, bright=70, cut=(72, 50), sweep=40, filt=(0, 58, 10, 30), fx=(drive(80), tremolo(119, 40))),
    patch('EP & Haze', 100, 122, level=(90, 64), amp=(0, 80, 10, 44), amp2=SWELL, cut=(80, 48), fx=(chorus(45), DEEP)),
    patch('Clav Phase', 3, 93, octave=(0, 1), detune=5, level=(84, 54), amp=(0, 76, 45, 18), vel=65, cut=(92, 74), fx=(phaser(16, 90, 70), SMALL)),
    patch('Clav Snap', 3, 63, octave=(0, 0), level=(92, 66), amp=(0, 50, 0, 18), cut=(38, 90), sweep=62, filt=(0, 44, 0, 24), vel=70, fx=(excite(70), SMALL)),
    patch('Court Keys', 4, 12, octave=(0, 1), detune=4, level=(84, 78), amp=(0, 78, 30, 24), vel=10, bright=0, cut=(95, 95), fx=(reverb(ROOM2, 14, 22), None)),
    patch('Toy Box', 113, 53, octave=(1, 0), level=(88, 58), amp=(0, 58, 0, 34), amp2=(0, 44, 0, 20), cut=(90, 80), fx=(reverb(ROOM, 6, 24), None)),
    # Organs
    patch('FullRotary', 5, 87, level=(88, 58), amp=HOLD, vel=0, bright=0, fx=(rotary(99), SMALL)),
    patch('SlowRotary', 5, 102, octave=(0, 1), level=(86, 48), amp=HOLD, vel=0, bright=0, cut=(74, 70), fx=(rotary(4), SMALL)),
    patch('Stone Nave', 6, 102, octave=(0, -1), level=(84, 76), amp=(34, 40, 96, 62), vel=0, bright=0, fx=(DEEP, reverb(HALL3, 45, 20))),
    patch('Perc Wheel', 86, 25, octave=(0, 1), level=(88, 66), amp=HOLD, amp2=(0, 48, 0, 20), vel=10, fx=(rotary(60), SMALL)),
    patch('DirtyWheel', 103, 86, octave=(0, -1), level=(84, 72), amp=HOLD, vel=20, fx=(drive(52), rotary(90))),
    patch('SmallPipes', 103, amp=(26, 40, 96, 40), vel=0, bright=0, fx=(reverb(ROOM2, 18, 26), None)),
    patch('Nave Choir', 7, 29, octave=(1, 0), level=(66, 84), amp=(40, 40, 96, 66), amp2=SLOW, vel=0, fx=(ensemble(50), DEEP)),
    patch('Matinee', 87, 86, detune=9, octave=(0, 1), level=(84, 66), amp=HOLD, vel=0, vibrato=(76, 5, 0), fx=(tremolo(127, 35), WIDE)),
    # Bells and mallets
    patch('Motor Vibe', 19, 99, octave=(0, 1), level=(88, 46), amp=(0, 92, 30, 66), amp2=(0, 72, 0, 40), vel=55, fx=(tremolo(124, 75), WIDE)),
    patch('Rosewood', 111, 99, octave=(0, -1), level=(84, 74), amp=(0, 66, 0, 46), amp2=(0, 62, 0, 44), cut=(66, 60), vel=60, bright=40, fx=(SMALL, None)),
    patch('Glass Rain', 20, 45, octave=(0, 0), delay=56, level=(84, 46), amp=(0, 88, 0, 76), fx=(echo(310, 465, 45, 34), DEEP)),
    patch('Tube Tower', 21, amp=(0, 95, 20, 82), vel=50, fx=(reverb(HALL3, 48, 34), None)),
    patch('Ring Dust', 22, 113, octave=(0, 1), detune=7, level=(84, 52), amp=(0, 86, 0, 70), fx=(chorus(40), DEEP)),
    patch('Thumb Box', 23, 50, octave=(1, 0), level=(90, 60), amp=(0, 70, 0, 48), amp2=(0, 40, 0, 20), vel=60, fx=(echo(250, 375, 25, 18), SMALL)),
    patch('WindingBox', 112, 23, octave=(1, 1), detune=-9, level=(76, 70), amp=(0, 80, 0, 64), cut=(72, 72), fx=(tremolo(112, 40), reverb(ROOM2, 16, 30))),
    patch('Mallet Dly', 25, amp=(0, 70, 0, 50), vel=60, fx=(echo(375, 250, 48, 40, kind=CROSS), SMALL)),
    patch('Night Bell', 116, 99, octave=(0, -1), level=(80, 70), amp=(0, 90, 0, 76), fx=(chorus(35), DEEP)),
    patch('Bronze Row', 22, 46, interval=7, level=(84, 66), amp=(0, 84, 0, 66), cut=(72, 66), fx=(reverb(HALL, 20, 24), None)),
    patch('FrozenBell', 20, 88, octave=(1, 0), level=(74, 80), amp=(0, 92, 10, 78), amp2=SWELL, cut=(85, 60), fx=(flanger(4, 45), DEEP)),
    patch('Ice Mallet', 82, 99, octave=(1, 2), level=(86, 50), amp=(0, 78, 0, 58), fx=(echo(330, 220, 35, 28, kind=CROSS), WIDE)),
    # Plucked strings
    patch('Nylon Room', 8, 54, octave=(0, 0), level=(92, 34), amp=(0, 82, 25, 42), amp2=(0, 46, 0, 24), vel=60, bright=45, cut=(66, 66), fx=(reverb(ROOM2, 12, 18), None)),
    patch('Twelve Str', 9, 9, octave=(0, 1), detune=9, level=(80, 84), amp=(0, 86, 50, 44), cut=(95, 95), fx=(chorus(40, 50, 18), WIDE)),
    patch('CleanCombo', 107, amp=(0, 84, 45, 36), vel=55, fx=(chorus(55, 50, 11), echo(330, 330, 22, 18))),
    patch('Lead Stack', 105, 91, detune=6, level=(88, 78), amp=(0, 80, 92, 34), mono=True, vibrato=(74, 6, 78), cut=(85, 70), fx=(drive(70, 100, DISTORT), echo(380, 380, 30, 24))),
    patch('Palm Mute', 64, 10, level=(86, 80), amp=(0, 46, 0, 22), cut=(48, 54), sweep=20, filt=(0, 40, 0, 20), vel=60, fx=(drive(70, 100, DISTORT), SMALL)),
    patch('Harp Cloud', 108, 108, octave=(0, 1), delay=52, level=(86, 50), amp=(0, 88, 20, 70), fx=(echo(290, 435, 35, 24), DEEP)),
    patch('WireGarden', 109, 45, octave=(0, 0), interval=0, delay=40, level=(86, 52), amp=(0, 88, 20, 66), fx=(phaser(6, 85, 65), echo(280, 420, 45, 30))),
    patch('Lute Court', 11, 12, octave=(-1, 0), detune=6, level=(84, 80), amp=(0, 80, 20, 44), vel=55, bright=40, fx=(reverb(ROOM2, 16, 24), None)),
    patch('Zither Air', 39, 28, octave=(0, 1), level=(88, 46), amp=(0, 84, 30, 56), amp2=SLOW, fx=(chorus(35), WIDE)),
    patch('Pluck Grid', 56, 91, level=(86, 60), amp=SHORT, cut=(85, 40), sweep=45, filt=(0, 46, 0, 30), fx=(echo(375, 188, 50, 36, kind=CROSS), SMALL)),
    # Basses
    patch('Night Bass', 13, 60, level=(94, 58), amp=(0, 80, 20, 22), amp2=(0, 42, 0, 20), vel=55, cut=(56, 84), bright=35, fx=(SMALL, None)),
    patch('Pick Punch', 14, 18, level=(90, 66), amp=(0, 82, 70, 16), amp2=(0, 62, 0, 14), vel=60, cut=(95, 80), fx=(drive(50), excite(60))),
    patch('Glide Bass', 110, 99, octave=(0, -1), level=(88, 72), amp=(24, 60, 94, 26), mono=True, vibrato=(72, 6, 70), cut=(54, 60), fx=(chorus(55, 60, 10), SMALL)),
    patch('Thumb Slap', 66, 57, octave=(0, 0), level=(88, 70), amp=(0, 78, 40, 14), amp2=(0, 46, 0, 14), vel=70, bright=50, cut=(60, 90), sweep=45, filt=(0, 48, 5, 24), fx=(excite(70), chorus(25))),
    patch('Sub Floor', 99, 98, octave=(-1, 0), level=(95, 44), amp=(6, 50, 92, 20), mono=True, vel=20, fx=(None, None)),
    patch('Squelch Ln', 91, amp=(0, 60, 70, 18), octave=(-1, 0), mono=True, cut=(34, 34), sweep=62, filt=(0, 54, 8, 30), vel=60, bright=50, fx=(drive(40), echo(188, 375, 35, 18))),
    patch('Hollow Low', 89, 99, octave=(-1, -1), level=(82, 70), amp=(0, 66, 78, 20), cut=(50, 70), sweep=22, filt=(0, 50, 20, 30), fx=(SMALL, None)),
    patch('Twin Bass', 91, 91, octave=(-1, -1), detune=14, level=(84, 84), amp=(0, 64, 82, 22), cut=(46, 46), sweep=30, filt=(0, 58, 25, 34), fx=(chorus(25), None)),
    patch('Metal Bass', 84, 25, octave=(-1, 0), level=(90, 54), amp=(0, 72, 45, 18), amp2=SHORT, vel=65, fx=(excite(50), SMALL)),
    patch('Pedal Low', 86, 102, octave=(-1, -1), level=(90, 60), amp=HOLD, vel=0, cut=(62, 60), fx=(SMALL, None)),
    patch('Wobble Low', 91, 89, octave=(-1, -1), level=(84, 74), amp=(0, 50, 95, 22), mono=True, cut=(48, 48), wobble=(60, 62), fx=(drive(34), None)),
    # Strings, voices and pads
    patch('Slow Bows', 31, amp=SLOW, cut=(74, 74), fx=(ensemble(55), DEEP)),
    patch('Short Bows', 31, 115, level=(88, 56), amp=(22, 54, 60, 46), vel=60, fx=(WIDE, None)),
    patch('SoloFiddle', 115, amp=(36, 50, 94, 46), vibrato=SING, cut=(78, 78), fx=(reverb(HALL, 22, 24), None)),
    patch('Wide Bows', 31, 31, octave=(0, -1), detune=8, level=(84, 78), amp=(56, 50, 96, 66), fx=(ensemble(45), WIDE)),
    patch('Vocal Hall', 29, 30, octave=(0, 1), level=(84, 50), amp=(60, 50, 94, 72), fx=(chorus(45), DEEP)),
    patch('Breath Oo', 30, 28, octave=(0, 1), level=(86, 52), amp=(52, 50, 92, 66), cut=(66, 74), fx=(WIDE, None)),
    patch('Warm Cloud', 98, 91, octave=(0, 0), detune=11, level=(84, 78), amp=SWELL, cut=(60, 38), sweep=12, filt=(70, 80, 60, 78), fx=(chorus(60), DEEP)),
    patch('Glass Pad', 85, 122, octave=(1, 0), level=(72, 80), amp=(0, 90, 0, 80), amp2=SWELL, cut=(82, 52), fx=(flanger(3, 35), DEEP)),
    patch('Hollow Pad', 89, 98, detune=12, octave=(0, -1), level=(80, 80), amp=SLOW, cut=(48, 60), fx=(chorus(70, 65, 8), DEEP)),
    patch('Slow Sweep', 91, 122, detune=-9, level=(80, 76), amp=(66, 60, 96, 82), cut=(42, 42), sweep=46, filt=(82, 92, 30, 84), fx=(phaser(3, 45), DEEP)),
    patch('Phase Pad', 95, 144, octave=(0, 0), detune=9, level=(80, 62), amp=SWELL, cut=(70, 62), fx=(phaser(6, 95, 75), DEEP)),
    patch('Shoreline', 28, 74, octave=(0, -1), level=(70, 84), amp=SWELL, cut=(66, 58), wobble=(12, 24), fx=(flanger(2, 40), reverb(HALL3, 45, 30))),
    patch('Dusk Layer', 42, 30, level=(84, 62), amp=SWELL, cut=(74, 58), fx=(echo(420, 560, 40, 24), DEEP)),
    patch('Ee to Ah', 72, 73, level=(84, 88), amp=(30, 82, 0, 60), amp2=(72, 60, 95, 72), fx=(chorus(50), DEEP)),
    patch('Stair Pad', 90, 92, octave=(0, -1), detune=7, level=(72, 80), amp=SLOW, cut=(54, 60), wobble=(30, 24), fx=(chorus(50), DEEP)),
    patch('Open Fifth', 91, 91, interval=7, detune=5, level=(80, 74), amp=(50, 60, 90, 70), cut=(52, 52), sweep=18, filt=(60, 80, 40, 70), fx=(ensemble(50), WIDE)),
    # Winds and brass
    patch('Wood Flute', 114, 63, level=(92, 34), amp=(34, 40, 94, 34), amp2=(0, 42, 0, 20), vibrato=(74, 9, 66), cut=(74, 80), fx=(reverb(HALL, 22, 24), None)),
    patch('PanBreath', 27, 54, level=(84, 78), amp=(26, 50, 88, 40), amp2=(0, 58, 35, 30), fx=(echo(340, 510, 35, 24), WIDE)),
    patch('Smoky Reed', 34, amp=(26, 46, 92, 32), vibrato=(73, 4, 70), cut=(70, 70), vel=60, bright=45, fx=(reverb(ROOM2, 14, 22), None)),
    patch('Mute Horn', 35, amp=(14, 46, 88, 28), vibrato=SING, vel=55, fx=(reverb(ROOM2, 16, 26), None)),
    patch('Lone Horn', 36, amp=(28, 46, 94, 36), vibrato=SING, cut=(70, 70), bright=50, vel=55, fx=(DEEP, None)),
    patch('Big Horns', 32, 33, detune=7, octave=(-1, 0), level=(84, 84), amp=(16, 50, 88, 32), vel=60, bright=45, cut=(74, 82), fx=(ensemble(35), WIDE)),
    patch('Low Horns', 37, 32, octave=(0, -1), level=(88, 68), amp=(26, 50, 92, 36), vel=55, cut=(66, 60), fx=(WIDE, None)),
    patch('Reed Pipe', 38, amp=(28, 44, 94, 32), vibrato=SING, fx=(reverb(HALL, 20, 22), None)),
    patch('Saw Brass', 91, 91, detune=13, level=(84, 84), amp=(22, 60, 84, 38), cut=(42, 42), sweep=42, filt=(38, 66, 50, 46), vel=55, bright=40, fx=(chorus(40), WIDE)),
    # Leads
    patch('Chip Lead', 89, amp=(0, 40, 92, 20), mono=True, vibrato=(76, 8, 66), vel=10, fx=(echo(188, 375, 36, 26), None)),
    patch('Sync Lead', 143, 91, detune=7, level=(86, 56), amp=(0, 60, 90, 28), mono=True, vibrato=SING, cut=(60, 60), sweep=34, filt=(0, 70, 30, 40), fx=(echo(375, 500, 38, 28), SMALL)),
    patch('Razor Lead', 91, 94, octave=(0, 1), detune=-8, level=(86, 60), amp=(6, 60, 92, 30), mono=True, vibrato=SING, fx=(flanger(6, 35), echo(330, 440, 32, 24))),
    patch('Whistler', 99, 54, octave=(1, 1), level=(88, 60), amp=(34, 40, 95, 38), amp2=(0, 46, 0, 20), mono=True, vibrato=(75, 8, 60), fx=(DEEP, None)),
    patch('Talk Wire', 74, 73, detune=6, level=(86, 70), amp=(10, 50, 92, 34), mono=True, cut=(48, 60), wobble=(56, 44), fx=(phaser(10, 45), echo(250, 375, 30, 22))),
    # Textures
    patch('Pulse Run', 41, 94, octave=(0, -1), level=(84, 50), amp=(0, 60, 80, 40), cut=(70, 44), wobble=(48, 36), fx=(echo(375, 188, 45, 34, kind=CROSS), SMALL)),
    patch('Wet Garden', 52, 23, octave=(0, 2), delay=60, level=(88, 60), amp=(0, 76, 0, 60), vel=60, cut=(74, 80), fx=(echo(180, 270, 60, 48), DEEP)),
    patch('Metal Fog', 96, 44, octave=(-1, 0), level=(80, 66), amp=SWELL, amp2=(0, 90, 0, 80), cut=(64, 78), fx=(flanger(2, 60, 70), DEEP)),
    patch('North Wind', 40, 27, octave=(0, 1), level=(86, 76), amp=SWELL, cut=(66, 66), wobble=(20, 30), fx=(phaser(3, 85, 70), DEEP)),
]


def drum_kit(name, kit):
    """A drum program on one of the bank's kits; each kit maps 30 drum sounds from C2 up."""
    r = bytearray(143)
    r[:10] = name.encode().ljust(10)
    r[10], r[12] = 2, kit
    r[38:63] = effects(reverb(ROOM, 6, 10), None)
    r[32] = 2
    r[71:78] = bytes([95, 60, 0, 0, 0, 0, 15])
    r[78:86] = bytes([0, 99, 60, 99, 60, 99, 60, 0])
    r[86:99] = bytes([92, 60, 0, 70, 0, 0, 0, 99, 60, 99, 60, 99, 60])
    return encoded(r)


def combination(name, layers, fx=(WIDE, None)):
    """`layers`: (program, volume 0-99, {transpose, pan 0-10, lo, hi, soft, hard}). Up to eight sound together."""
    if len(name) > 10 or not 2 <= len(layers) <= 8: raise ValueError(name)
    r = bytearray(124)
    r[:10] = name.encode().ljust(10)
    r[10] = 1 if len(layers) == 2 else 4
    r[11:36] = effects(*fx)
    for i in range(8):
        program, volume, o = (*layers[i], {})[:3] if i < len(layers) else (0, 0, {})
        r[36 + i * 11:47 + i * 11] = bytes([program, volume, o.get('transpose', 0) % 256, o.get('fine', 0) % 256, o.get('pan', 5),
                                            o.get('hi', 127), o.get('lo', 0), o.get('hard', 127), o.get('soft', 1), 15, 0 if i < len(layers) else 16])
    return encoded(r)


def combinations(slot):
    """The bank's combinations; `slot` maps a program name to its number. Splits meet at middle C (60) or C3 (48)."""
    low, high, upper = dict(hi=59), dict(lo=60), dict(lo=48)
    rows = [
        ('GrandSwell', [('Hammer 8ft', 92), ('Slow Bows', 58), ('Warm Cloud', 40)], (WIDE, None)),
        ('Midnight', [('EP & Haze', 88), ('FrozenBell', 48, dict(transpose=12))], (chorus(35), DEEP)),
        ('Cathedral', [('Stone Nave', 80), ('Vocal Hall', 70), ('Tube Tower', 40, dict(transpose=12))], (DEEP, None)),
        ('Full Stage', [('Wide Bows', 82), ('Big Horns', 62), ('Low Horns', 58, dict(hi=55)), ('Tube Tower', 34, dict(soft=100))], (WIDE, None)),
        ('Bass+Tines', [('Night Bass', 94, dict(hi=47)), ('Wide Tines', 82, upper)], (SMALL, None)),
        ('Bass+Keys', [('Pick Punch', 92, dict(hi=47)), ('Bright Duo', 84, upper)], (SMALL, None)),
        ('Organ Trio', [('Pedal Low', 88, dict(hi=47)), ('FullRotary', 80, dict(lo=48, hi=71)), ('Lone Horn', 80, dict(lo=72))], (rotary(30, 30), SMALL)),
        ('Reed Duo', [('CleanCombo', 80, low), ('Smoky Reed', 90, high)], (WIDE, None)),
        ('Night Club', [('Glide Bass', 92, dict(hi=47)), ('Felt Grand', 84, upper), ('Short Bows', 40, dict(lo=72))], (SMALL, None)),
        ('Glass City', [('Glass Pad', 78), ('Mallet Dly', 64), ('Sine Bell', 44, dict(transpose=12))], (chorus(30), DEEP)),
        ('Deep Space', [('Slow Sweep', 82), ('Metal Fog', 48), ('Sub Floor', 60, dict(hi=52))], (phaser(3, 30), DEEP)),
        ('Rain Walk', [('Wet Garden', 60), ('Warm Cloud', 72), ('Harp Cloud', 60, dict(transpose=12))], (DEEP, None)),
        ('Saw Wall', [('Saw Brass', 78, dict(pan=2)), ('Razor Lead', 60, dict(pan=8)), ('Twin Bass', 80, dict(hi=52))], (chorus(45), WIDE)),
        ('Arena', [('Open Fifth', 78), ('Lead Stack', 72, dict(lo=64)), ('Sub Floor', 70, dict(hi=47))], (echo(375, 500, 30, 20), WIDE)),
        ('Folk Table', [('Twelve Str', 82), ('Wood Flute', 78, dict(lo=72)), ('Night Bass', 80, dict(hi=47))], (reverb(ROOM2, 14, 20), None)),
        ('Courtyard', [('Lute Court', 84), ('Court Keys', 60), ('Reed Pipe', 78, dict(lo=72))], (reverb(ROOM2, 18, 26), None)),
        ('Soft/Hard', [('Felt Grand', 90, dict(hard=80)), ('Bright Duo', 92, dict(soft=81))], (WIDE, None)),
        ('Bow Accent', [('Slow Bows', 84, dict(hard=90)), ('Short Bows', 94, dict(soft=91))], (WIDE, None)),
        ('Clockwork', [('WindingBox', 76), ('Pluck Grid', 60), ('Pulse Run', 44, dict(hi=59))], (echo(375, 188, 35, 26), SMALL)),
        ('Choir+Harp', [('Breath Oo', 80), ('Harp Cloud', 74), ('Night Bell', 36, dict(lo=72))], (DEEP, None)),
        ('Bass+Lead', [('Squelch Ln', 88, low), ('Sync Lead', 80, high)], (SMALL, None)),
        ('Dub Split', [('Wobble Low', 88, dict(hi=47)), ('Stair Pad', 66, upper), ('Chip Lead', 60, dict(lo=72))], (echo(375, 500, 45, 30), SMALL)),
        ('Horn Wall', [('Big Horns', 84, dict(pan=3)), ('Saw Brass', 60, dict(pan=7)), ('Low Horns', 72, dict(hi=59))], (WIDE, None)),
        ('Beat+Bass', [('Studio Kit', 99, dict(lo=0, hi=59)), ('Hollow Low', 62, high | dict(transpose=-24))], (SMALL, None)),
    ]
    return [combination(name, [(slot[n[0]], *n[1:]) for n in layers], fx) for name, layers, fx in rows]
