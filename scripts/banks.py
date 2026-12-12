"""Lossless bank records; the original owner's manual appendix tables 1-4 and i2/i3 table 1."""
import base64
import hashlib
import re
import struct
from pathlib import Path


def encoded(data):
    return base64.b64encode(data).decode('ascii')


def unpack7(data):
    if any(v & 128 for v in data) or len(data) % 8 == 1:
        raise ValueError('invalid SysEx 7-bit group')
    out = bytearray()
    for pos in range(0, len(data), 8):
        mask = data[pos]
        block = data[pos+1:pos+8]
        if mask >> len(block):
            raise ValueError('nonzero unused MSB bits')
        out.extend(v | (((mask >> i) & 1) << 7) for i, v in enumerate(block))
    return bytes(out)


def vlq(data, p):
    value = 0
    for _ in range(4):
        if p >= len(data):
            raise ValueError('truncated MIDI VLQ')
        b = data[p]
        p += 1
        value = (value << 7) | (b & 127)
        if b < 128:
            return value, p
    raise ValueError('MIDI VLQ exceeds four bytes')


def messages(data):
    if not data.startswith(b'MThd'):
        p = 0
        while p < len(data):
            if data[p] != 0xf0:
                raise ValueError('expected SysEx start')
            end = data.find(b'\xf7', p+1)
            if end < 0:
                raise ValueError('missing SysEx end')
            yield data[p:end+1]
            p = end+1
        return
    if len(data) < 14:
        raise ValueError('truncated MIDI header')
    p = 8+int.from_bytes(data[4:8], 'big')
    while p < len(data):
        if data[p:p+4] != b'MTrk' or p+8 > len(data):
            raise ValueError('invalid MIDI track header')
        end = p+8+int.from_bytes(data[p+4:p+8], 'big')
        if end > len(data):
            raise ValueError('truncated MIDI track')
        track, p = data[p+8:end], end
        t = 0
        running = 0
        pending = bytearray()
        while t < len(track):
            _, t = vlq(track, t)
            if t >= len(track):
                raise ValueError('missing MIDI event')
            status = track[t]
            if status < 128:
                status = running
            else:
                t += 1
            if status in (0xf0, 0xf7, 0xff):
                running = 0
                t += int(status == 0xff)
                size, t = vlq(track, t)
                body = track[t:t+size]
                if len(body) != size:
                    raise ValueError('truncated MIDI event')
                t += size
                if status == 0xf0:
                    if pending:
                        raise ValueError('unterminated SysEx')
                    pending.extend(b'\xf0'+body)
                elif status == 0xf7 and pending:
                    pending.extend(body)
                if pending and pending[-1] == 247:
                    yield bytes(pending)
                    pending.clear()
            elif 0x80 <= status <= 0xef:
                running = status
                t += 1 if status >> 4 in (12, 13) else 2
                if t > len(track):
                    raise ValueError('truncated channel message')
            else:
                raise ValueError('invalid MIDI status')
        if pending:
            raise ValueError('unterminated MIDI SysEx')


def records(buf, size):
    if len(buf) % size:
        raise ValueError(f'partial {size}-byte record')
    return [encoded(buf[i:i+size]) for i in range(0, len(buf), size)]


def decode_message(m):
    if len(m) < 6 or m[0] != 240 or m[-1] != 247:
        raise ValueError('bad SysEx framing')
    if m[1] != 0x42 or m[2] >> 4 != 3:
        return None
    model, fn = m[3:5]
    bank = dict(model='lm1', programs=[], combis=[])
    if model == 0x39 and fn == 0x4c:
        raw = unpack7(m[6:-1])
        if len(raw) != 66*164:
            raise ValueError('unexpected i3 program bank length')
        return dict(model='i3', programs=records(raw, 164), combis=[])
    if model != 0x19 or fn not in [0x40,0x49,0x4c,0x4d,0x50,0x51,0x48]:
        return None
    start = 5 if fn in (0x40,0x49) else 8 if fn in (0x48,0x50) else 6
    raw = unpack7(m[start:-1])
    count = 50 if (fn in (0x4c,0x4d,0x50) and m[5] & 2) else 100
    if fn in (0x40,0x49,0x4c,0x4d):
        prog = fn in (0x40,0x4c)
        if len(raw) != (143 if prog else 124)*(1 if fn in (0x40,0x49) else count):
            raise ValueError('declared bank allocation differs from dump')
        bank['programs' if prog else 'combis'] = records(raw, 143 if prog else 124)
    elif fn == 0x50:
        split = 861+124*count
        stop = split+143*count
        expected = 1522+4*(m[6]+128*m[7])
        if len(raw) != stop+expected:
            raise ValueError('all-data sections disagree with header')
        bank.update(globalData=encoded(raw[:861]), combis=records(raw[861:split],124),
                    programs=records(raw[split:stop],143), sequence=encoded(raw[stop:]))
    elif fn == 0x51:
        if len(raw) != 861:
            raise ValueError('invalid global data size')
        bank['globalData'] = encoded(raw)
    else:
        if len(raw) != 1522+4*(m[6]+128*m[7]):
            raise ValueError('invalid sequence size')
        bank['sequence'] = encoded(raw)
    return bank


def read_card(data):
    start = 0x4d9
    prog = start+100*124
    if len(data) != 32768 or data[:6] != b'KORG\x10\x01':
        raise ValueError('unrecognized program card')
    # Card SRAM keeps the global drum entries in ten-byte records. The name
    # table follows 20 header bytes, 21 control bytes and 120 ten-byte slots.
    global_data = bytearray(data[20:41])
    for n in range(120):
        r=data[41+n*10:51+n*10]
        # instrument byte includes expansion flag in the following byte
        instrument=0 if r[0]==255 else r[0]-55 if r[1]&128 else r[0]+1
        global_data.extend([instrument,r[2],r[3],r[4],r[6],r[8],0])
    return dict(model='lm1-card',cardImage=encoded(data),programs=records(data[prog:prog+14300],143),
                combis=records(data[start:prog],124), globalData=encoded(global_data))


# Audition links from modwave presets to existing LM-1 factory sounds. The modwave data stays intact.
# VERIFIED: all 24 supplied presets begin with the tag of the hardware they recreate (a letter and digits); the catalog
# shows them without it, so no hardware model name reaches the page.
HARDWARE_TAG = re.compile(r'^[A-Za-z]\d+\s+')
AUDITIONS = {
    '12 string':('combi',7),'12-string':('program',24),'choir':('program',23),
    'choir sweep':('combi',41),'digital pad':('program',81),'dream pad':('program',20),
    'film score':('combi',0),'film score split':('combi',0),'organ':('program',67),
    'pan flute':('program',8),'piano':('program',1),'pick muted':('program',74),
    'slap bass':('program',46),'soundtrack':('combi',0),'space pad':('combi',89),
    'winter sweep':('program',57),'aeroglide':('program',90),'ooh/ahh':('program',3),
    'bell and piano':('program',21),'choir and string':('combi',41),'piano and bell':('program',21),
}


def modwave(data):
    if not data.startswith(b'Korg') or b'modwave' not in data[:90]:
        raise ValueError('unrecognized modwave container')
    pos = 8+int.from_bytes(data[4:8],'little')
    pos += 4+int.from_bytes(data[pos:pos+4],'little')
    out=[]
    while pos < len(data):
        size = int.from_bytes(data[pos:pos+4],'little')
        item = data[pos+4:pos+4+size]
        if len(item) != size or item[:4] != b'Korg':
            raise ValueError('truncated modwave object')
        h = 8+int.from_bytes(item[4:8],'little')
        body = item[h+4:h+4+int.from_bytes(item[h:h+4],'little')]
        if len(body)<2 or body[0]!=10:
            raise ValueError('invalid modwave name')
        n,k=vlq(body,1) if body[1]<128 else (None,None)
        if n is None:
            raise ValueError('unsupported modwave name length')
        kind='Performance' if b'Performance' in item[8:h] else 'Program'
        out.append(dict(kind=kind,name=HARDWARE_TAG.sub('',body[k:k+n].decode()),sha256=hashlib.sha256(item).hexdigest()))
        target=AUDITIONS.get(out[-1]['name'].lower())
        if target:out[-1]['audition']=dict(bank='LM1preld',mode=target[0],slot=target[1])
        pos+=4+size
    return out


def add_banks(pack, items):
    by_message={b['id']:b for b in pack.meta['banks']}
    for path, data in items:
        ext = Path(path).suffix.lower()
        if path.lower().endswith('plus+1_prog_card.bin'):
            bank = read_card(data)
            bank.update(id='plus1', label='Plus+1 card', sources=[path])
            if 'plus1' not in by_message:
                pack.meta['banks'].append(bank)
                by_message['plus1']=bank
        elif ext == '.mwbundle':
            pack.meta['foreign'].append(dict(model='modwave',source=path,objects=modwave(data),
                                             data=encoded(data),status='original objects preserved; LM-1 factory audition links'))
        elif ext in ('.sql','.sqd'):
            pack.meta['foreign'].append(dict(model='i3 sequencer',source=path,data=encoded(data),
                                             status='preserved container'))
        elif ext in ('.mid','.syx'):
            for msg in messages(data):
                key=hashlib.sha256(msg).hexdigest()
                if key[:16] in by_message:
                    if path not in by_message[key[:16]]['sources']:by_message[key[:16]]['sources'].append(path)
                    continue
                bank=decode_message(msg)
                if bank is None:
                    pack.meta['foreign'].append(dict(model='other MIDI',source=path,data=encoded(msg),
                                                     status='preserved message'))
                    continue
                bank.update(id=key[:16],label=Path(path.split('!')[-1]).stem,sources=[path])
                by_message[key[:16]]=bank
                pack.meta['banks'].append(bank)
