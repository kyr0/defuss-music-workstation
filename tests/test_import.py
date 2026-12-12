import io, json, struct, sys, tempfile, unittest, wave, zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from pack import Pack
from banks import decode_message, messages
from classics_waves import wave_map
from wav_import import wav, import_wavs
from sources import members

def raw_wave(pcm,channels=1,width=2):
    f=io.BytesIO()
    with wave.open(f,'wb') as w:
        w.setparams((channels,width,32000,0,'NONE','PCM'))
        w.writeframes(pcm)
    return f.getvalue()

def sysex(raw):
    encoded=bytearray()
    for offset in range(0,len(raw),7):
        group=raw[offset:offset+7]
        encoded.append(sum((value>>7)<<i for i,value in enumerate(group)))
        encoded.extend(v&127 for v in group)
    return bytes([240,66,48,25,76,0])+encoded+bytes([247])

class Inputs(unittest.TestCase):
    def test_pcm_depths(self):
        for width,raw,expected in [(1,b'\x00\xff',[-32768,32512]),(2,bytes.fromhex('0080ff7f'),[-32768,32767]),
                    (3,bytes.fromhex('000080ffff7f'),[-32768,32767]),(4,bytes.fromhex('00000080ffffff7f'),[-32768,32767])]:
            data,rate,ch,root,params=wav(raw_wave(raw,width=width))
            self.assertEqual(list(struct.unpack('<2h',data)),expected);self.assertEqual(rate,32000)
        stereo=raw_wave(bytes(20),channels=2);self.assertEqual(wav(stereo)[2],2)
        with self.assertRaises(ValueError):wav(stereo[:-10])
    def test_zone_mapping_loops_layers_and_base(self):
        p=Pack('p','test');w=raw_wave(struct.pack('<4h',5,6,7,8));v=raw_wave(struct.pack('<4h',10,12,14,16))
        items=[('low.wav',w),('hi.wav',v)]
        rows=[dict(file='low.wav',root=60,lo=0,hi=127,velHi=70,loopStart=1,loopEnd=4),
              dict(file='hi.wav',root=60,lo=0,hi=127,velLo=71)]
        import_wavs(p,items,rows,'0');self.assertEqual(len(p.meta['samples']),2)
        with tempfile.TemporaryDirectory() as t:
            f=Path(t)/'p.dmw';p.write(f);q=Pack.read(f);self.assertEqual(q.pcm,p.pcm)
            self.assertEqual(q.sample(wav(w)[0],32000),0)
        with self.assertRaises(ValueError):import_wavs(p,items,[rows[0],rows[0]])
        with self.assertRaises(ValueError):import_wavs(p,items,[rows[0]|{'loopEnd':12}])
        with self.assertRaises(ValueError):import_wavs(p,[('a/t.wav',w),('b/t.wav',v)],rows)
    def test_numeric_filenames_split_keys_at_the_midpoint(self):
        p=Pack('p','test');w=raw_wave(struct.pack('<2h',5,6))
        import_wavs(p,[('piano_midi72.wav',w),('piano_midi48.wav',w),('piano_midi60.wav',w)],key='local')
        self.assertEqual([(z['root'],z['lo'],z['hi']) for z in p.meta['sounds']['local']],[(48,0,54),(60,55,66),(72,67,127)])
        with self.assertRaises(ValueError):import_wavs(p,[('a_midi60.wav',w),('b_midi60.wav',w)])
    def test_sysex_seven_bit_roundtrip(self):
        # Global data uses documented model 0x19, function 0x51 and the allocation byte.
        payload=bytes(i%256 for i in range(861));b=sysex(payload);b=b[:4]+bytes([0x51])+b[5:]
        import base64
        result=decode_message(b)
        self.assertEqual(base64.b64decode(result['globalData']),payload)
        self.assertEqual(list(messages(b+b)),[b,b])
        with self.assertRaises(ValueError):decode_message(b[:-3]+bytes([247]))
    def test_wav_metadata_and_inventory(self):
        w=raw_wave(bytes(40))
        sm=struct.pack('<9I',0,0,0,60,0,0,0,1,0)+struct.pack('<6I',0,0,3,15,0,0)
        w=w[:4]+struct.pack('<I',len(w)+len(sm))+w[8:]+b'smpl'+struct.pack('<I',len(sm))+sm
        self.assertEqual(wav(w)[3:],(60,{'loopStart':3,'loopEnd':16}))
        p=Pack('','');import_wavs(p,[('p.wav',w)],key='0');self.assertEqual(p.meta['sounds']['0'][0]['hi'],127)
        with tempfile.TemporaryDirectory() as t:
            f=Path(t)/'a.zip'
            with zipfile.ZipFile(f,'w') as z:z.writestr('sub/p.wav',w);z.writestr('__MACOSX/.tmp',b'')
            self.assertEqual(list(members([f])),[('a.zip!sub/p.wav',w)])
    def test_i3_map(self):
        m=wave_map();self.assertEqual(len(m),341);self.assertEqual([m[str(i)] for i in [0,162,173,330,331]],[0,31,30,91,89])
if __name__=='__main__':unittest.main()
