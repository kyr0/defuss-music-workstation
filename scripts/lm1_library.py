"""Build one private DMW1 pack per category folder of the LM-1 sample library, one multisound per instrument, and
list each brotli-compressed pack in a collections file the instrument page reads."""
import argparse,hashlib,json,math,re,subprocess,sys
from pathlib import Path
import numpy as np
from logline import line
from pack import Pack,zone
from sources import digest
from wav_import import key_ranges,wav

PITCH=dict(C=0,D=2,E=4,F=5,G=7,A=9,B=11)
NAME=re.compile(r'^(?P<instrument>.+)_(?P<note>[A-G])(?P<sharp>#?)(?P<octave>-?\d)_\d+_\d+\.wav$')
# VERIFIED: side/mid level, worst file per instrument, over the supplied library: 71 instruments at or below -58.5 dB
# (both channels the same signal up to noise), the other 137 at or above -44 dB. -50 dB lies in that gap.
MONO_DB=-50.0
LABEL='LM-1 Library · '
# VERIFIED: on the String pack (67.7 MB, 2026-12-11) quality 5 kept 90.6 % in 3.5 s, 9 kept 90.1 % in 45 s, 11 kept
# 83.0 % in 60 s. A pack is compressed once and downloaded many times, so the smallest output wins.
QUALITY=11

def parse(name):
    """(instrument, MIDI root) from <instrument>_<note><octave>_<take>_<velocity>.wav."""
    m=NAME.match(name)
    if not m:raise ValueError(f'{name}: expected <instrument>_<note><octave>_<take>_<velocity>.wav')
    # VERIFIED: a file named A2 sounds 110 Hz on the piano, organ and synth instruments and 220 Hz on the strings and
    # brass. HYPOTHESIS: the names count C3 as MIDI 60, as the supplied EXS piano does, and the octave between the two
    # groups is the programs' 16-foot and 8-foot registers; the human chose this reading (2026-12-11). Falsifier: a
    # recording of the same program at a known key.
    return m['instrument'],12*(int(m['octave'])+2)+PITCH[m['note']]+bool(m['sharp'])

def side_db(pcm,channels):
    """Level of the channel difference relative to their sum, in dB; -inf for mono or identical channels."""
    if channels==1:return -math.inf
    x=np.frombuffer(pcm,'<i2').reshape(-1,2).astype(np.float64)
    side=float(np.sqrt(np.mean(((x[:,0]-x[:,1])/2)**2)))
    mid=float(np.sqrt(np.mean(((x[:,0]+x[:,1])/2)**2)))
    return -math.inf if side==0 else 20*math.log10(side/max(mid,1e-12))

def downmix(pcm):
    x=np.frombuffer(pcm,'<i2').reshape(-1,2).astype(np.int32)
    return ((x[:,0]+x[:,1])>>1).astype('<i2').tobytes()

def slug(text):
    return re.sub(r'[^a-z0-9]+','-',text.lower()).strip('-')

def build(folder):
    """The pack of one category folder and how many of its instruments are stored mono."""
    category=folder.name.removesuffix(' Samples')
    pack=Pack(LABEL+category,f'user-supplied: LM1_Sample_Library/{folder.name}')
    instruments={}
    for f in sorted(folder.glob('*.wav')):
        name,root=parse(f.name);instruments.setdefault(name,[]).append((root,f))
    mono=0
    for name,files in sorted(instruments.items()):
        files.sort()
        roots=[r for r,_ in files]
        if len(set(roots))!=len(roots):raise ValueError(f'{name}: two files share a root; a velocity map is needed')
        data=[f.read_bytes() for _,f in files]
        decoded=[wav(b) for b in data]
        single=all(side_db(pcm,ch)<=MONO_DB for pcm,_,ch,_,_ in decoded)
        mono+=single
        zones=[]
        for (root,f),(lo,hi),raw,(pcm,rate,ch,_,params) in zip(files,key_ranges(roots),data,decoded):
            if single and ch==2:pcm,ch=downmix(pcm),1
            zones.append(zone(pack.sample(pcm,rate,ch),root,lo,hi,velLo=1,velHi=127,**params))
            pack.meta['sources'].append(dict(member=f'{folder.name}/{f.name}',bytes=len(raw),sha256=digest(raw)))
        pack.sound(slug(name),name,zones)
    return pack,len(instruments),mono

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('library',type=Path,nargs='?',default=Path('LM1_Sample_Library'))
    p.add_argument('--out',type=Path,default=Path('private/lm1-library'))
    p.add_argument('--collections',type=Path,default=Path('private/collections.json'))
    p.add_argument('--url-base',default='../../private/lm1-library/',help='URL of --out as the instrument page sees it')
    p.add_argument('--quality',type=int,default=QUALITY,help='Brotli quality 0 to 11')
    a=p.parse_args()
    # A category is a folder with WAVs; others (a tool's hidden folder) are not part of the library.
    folders=sorted(d for d in a.library.iterdir() if d.is_dir() and any(d.glob('*.wav')))
    if not folders:raise SystemExit(f'{a.library}: no category folders')
    entries=[]
    for folder in folders:
        pack,count,mono=build(folder)
        target=a.out/(slug(folder.name.removesuffix(' Samples'))+'.dmw');pack.write(target)
        packed=target.with_name(target.name+'.br')
        subprocess.run(['bunx','--bun','defuss-brotli','-q',str(a.quality),'-f','-o',str(packed),str(target)],check=True)
        raw=target.read_bytes()
        entries.append(dict(label=pack.meta['label'],url=a.url_base+packed.name,size=len(raw),
                            sha256=hashlib.sha256(raw).hexdigest(),compressed=packed.stat().st_size))
        print(line('INFO','pack built',pack=packed,instruments=count,mono=mono,bytes=len(raw),
                   compressed=packed.stat().st_size),flush=True)
    old=json.loads(a.collections.read_text()) if a.collections.exists() else []
    kept=[e for e in old if not e['label'].startswith(LABEL)]
    a.collections.parent.mkdir(parents=True,exist_ok=True)
    a.collections.write_text(json.dumps(kept+entries,indent=2,ensure_ascii=False)+'\n')

if __name__=='__main__':
    sys.exit(main())
