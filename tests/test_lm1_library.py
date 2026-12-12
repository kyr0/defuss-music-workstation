import json, math, struct, subprocess, sys, tempfile, unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
from pack import Pack
from lm1_library import parse, side_db, MONO_DB

def wav24(path,left,right):
    frames=b''.join(int(l).to_bytes(3,'little',signed=True)+int(r).to_bytes(3,'little',signed=True) for l,r in zip(left,right))
    fmt=struct.pack('<HHIIHH',1,2,44100,44100*6,6,24)
    path.write_bytes(b'RIFF'+struct.pack('<I',4+8+len(fmt)+8+len(frames))+b'WAVE'+b'fmt '+struct.pack('<I',len(fmt))+fmt
                     +b'data'+struct.pack('<I',len(frames))+frames)

def tone(freq,n=600,amp=2**22):
    return [round(amp*math.sin(2*math.pi*freq*i/44100)) for i in range(n)]

class Lm1LibraryTest(unittest.TestCase):
    def test_filenames_use_c3_as_midi_60(self):
        self.assertEqual(parse('Acoustic Piano 01_A2_01_127.wav'),('Acoustic Piano 01',57))
        self.assertEqual(parse('Synth 01_C#5_01_127.wav'),('Synth 01',85))
        self.assertEqual(parse('Bells 03_F0_01_127.wav'),('Bells 03',29))
        with self.assertRaises(ValueError):parse('notes.txt')

    def test_side_level_separates_identical_and_different_channels(self):
        same=struct.pack('<4h',1000,1000,-2000,-2000)
        wide=struct.pack('<4h',1000,-1000,2000,0)
        self.assertLess(side_db(same,2),MONO_DB)
        self.assertGreater(side_db(wide,2),MONO_DB)

    def test_builds_one_compressed_pack_per_category_with_one_multisound_per_instrument(self):
        with tempfile.TemporaryDirectory(dir=ROOT/'tmp') as folder:
            lib=Path(folder)/'lib';out=Path(folder)/'lm1-library';piano=lib/'Acoustic Piano Samples';pads=lib/'String Pad Samples'
            piano.mkdir(parents=True);pads.mkdir();(lib/'.claude').mkdir()
            for note,f in (('C1',65.4),('G1',98.0),('D2',146.8)):
                t=tone(f);wav24(piano/f'Acoustic Piano 01_{note}_01_127.wav',t,t)
                wav24(pads/f'String Pad 01_{note}_01_127.wav',t,tone(f*1.01))
            collections=Path(folder)/'collections.json'
            collections.write_text(json.dumps([{'label':'Supplied LM-1 banks','url':'../../private/imported.dmw'},
                                               {'label':'LM-1 Library · Old','url':'../../private/lm1-library/old.dmw.br'}]))
            subprocess.run([sys.executable,str(ROOT/'scripts/lm1_library.py'),str(lib),'--out',str(out),
                            '--collections',str(collections),'--url-base','../private/lm1-library/','--quality','1'],
                           cwd=ROOT,check=True,stdout=subprocess.DEVNULL)
            entries=json.loads(collections.read_text())
            self.assertEqual([e['label'] for e in entries],['Supplied LM-1 banks','LM-1 Library · Acoustic Piano','LM-1 Library · String Pad'])
            self.assertEqual(sorted(f.name for f in out.iterdir()),['acoustic-piano.dmw','acoustic-piano.dmw.br','string-pad.dmw','string-pad.dmw.br'])
            entry=entries[1]
            self.assertEqual(entry['url'],'../private/lm1-library/acoustic-piano.dmw.br')
            pack=Pack.read(out/'acoustic-piano.dmw')
            self.assertEqual(entry['size'],(out/'acoustic-piano.dmw').stat().st_size)
            self.assertEqual(entry['compressed'],(out/'acoustic-piano.dmw.br').stat().st_size)
            self.assertEqual(pack.meta['soundNames'],{'acoustic-piano-01':'Acoustic Piano 01'})
            zones=pack.meta['sounds']['acoustic-piano-01']
            self.assertEqual([(z['root'],z['lo'],z['hi'],z['velLo'],z['velHi']) for z in zones],
                             [(36,0,39,1,127),(43,40,46,1,127),(50,47,127,1,127)])
            self.assertEqual({pack.meta['samples'][z['sample']]['channels'] for z in zones},{1})
            first=pack.meta['samples'][zones[0]['sample']]
            pcm=struct.unpack_from('<3h',pack.pcm,first['offset']*2)
            t=tone(65.4)
            self.assertEqual(pcm,tuple(v>>8 for v in t[:3]))
            stereo=Pack.read(out/'string-pad.dmw')
            self.assertEqual({stereo.meta['samples'][z['sample']]['channels'] for z in stereo.meta['sounds']['string-pad-01']},{2})
            tested=subprocess.run(['bunx','--bun','defuss-brotli','-t',str(out/'acoustic-piano.dmw.br')],cwd=ROOT)
            self.assertEqual(tested.returncode,0)

if __name__=='__main__':
    unittest.main()
