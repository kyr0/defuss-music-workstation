"""Import data tables and PCM from the dbtx Plus+1 snapshot. No firmware execution."""
import struct
from pack import zone


def s8(n):
    return n if n < 128 else n-256


def lanes(lo, hi):
    if len(lo) != len(hi):
        raise ValueError('mismatched byte lanes')
    b = bytearray(len(lo)*2)
    b[::2], b[1::2] = lo, hi
    return bytes(b)


def import_rom(pack, files):
    os_data = lanes(files['plus+1_lsb.bin'], files['plus+1_msb.bin'])
    waves = [b''.join(lanes(files[f'ic{i}.bin'], files[f'ic{i+4}.bin']) for i in range(36, 40)),
             b''.join(files[f'u{i}.bin'] for i in range(201, 205))]
    if any(len(w) != 4*1024*1024 for w in waves):
        raise ValueError('expected two 4 MiB PCM spaces')
    table = os_data.find(b'Piano     ')-4
    if table != 0x1dc44 or os_data[table+18:table+28] != b'E.Piano 1 ':
        raise ValueError('unrecognized Plus+1 descriptor layout')
    base = 0x17150

    def waveform(address, additional=0):
        length, loop, endpoint, flags = struct.unpack_from('<HH3sB', os_data, base+address)
        address24 = int.from_bytes(endpoint, 'little')
        rom = waves[int(bool(address24 & 0x400000))]
        end = (address24 & 0x3fffff) + additional
        looping = bool(flags & 4)
        start = end-length
        first = min(start, end-loop) if looping else start
        if not 0 <= first <= start < end <= len(rom)//2:
            raise ValueError(f'PCM address out of range at {address:#x}')
        sample = pack.sample(rom[first*2:end*2], 31250)
        params = dict(start=start-first)
        if looping:
            params.update(loopStart=end-loop-first, loopEnd=end-first)
        return sample, params

    for idx in range(146):
        address = table+idx*14
        zones_ptr, kind, count, raw_name = struct.unpack_from('<HBB10s', os_data, address)
        zones = []
        low = 0
        for j in range(count):
            desc, high, _, fine, key, _, gain = struct.unpack_from('<H6B', os_data, base+zones_ptr+j*8)
            offset = 1020*(idx-(143 if idx >= 143 else 77)) if kind == 2 else 0
            sample, params = waveform(desc, offset)
            # NT regions use a signed fixed-key field and play at the recorded rate.
            params.update(tune=s8(fine), fixed=bool(key & 128), gain=2**(s8(gain)/48))
            upper = high if j+1 < count else 127
            if upper < low:
                raise ValueError(f'unordered keys for multisound {idx}')
            zones.append(zone(sample, key & 127, low, upper, **params))
            low = upper+1
        pack.sound(idx, raw_name.decode('ascii').strip(), zones)

    # The 44 internal and 45 expansion drum entries are consecutive.
    drum_names = table+146*14
    for i in range(89):
        name = os_data[drum_names+10*i:drum_names+10*i+10].decode('ascii').strip()
        sample, params = waveform(0x5a4c+i*8)
        pack.sound('drum:'+str(i+1), name, [zone(sample, 60, fixed=True, **params)])
