"""WAVE PCM 8/16/24/32 and float32 import, optional EXS24 little-endian zone map."""
import math
import re
import struct
from pathlib import Path
from pack import zone


def wav(data):
    if data[:4] != b'RIFF' or data[8:12] != b'WAVE':
        raise ValueError('expected RIFF/WAVE')
    size=8+int.from_bytes(data[4:8],'little')
    if size>len(data): raise ValueError('truncated RIFF')
    chunks={}
    p=12
    while p+8<=size:
        key,n=struct.unpack_from('<4sI',data,p)
        if p+8+n>size: raise ValueError('truncated WAV chunk')
        chunks[key]=data[p+8:p+8+n]
        p+=8+n+(n&1)
    fmt,ch,sr,_,align,bits=struct.unpack_from('<HHIIHH',chunks[b'fmt '])
    if fmt == 0xfffe and len(chunks[b'fmt '])>=40:
        fmt=struct.unpack_from('<H',chunks[b'fmt '],24)[0]
    if ch not in (1,2) or bits not in (8,16,24,32) or fmt not in (1,3) or (fmt==3 and bits!=32):
        raise ValueError(f'unsupported WAV format {fmt}/{ch}/{bits}')
    raw=chunks[b'data']; width=bits//8
    if align!=ch*width or len(raw)%align: raise ValueError('invalid WAV alignment')
    if fmt==3:
        vals=[x[0] for x in struct.iter_unpack('<f',raw)]
        if not all(map(math.isfinite,vals)): raise ValueError('non-finite float WAV')
        raw=b''.join(struct.pack('<h',max(-32768,min(32767,round(x*32768)))) for x in vals)
    elif bits==8: raw=b''.join(struct.pack('<h',(x-128)*256) for x in raw)
    elif bits!=16: raw=b''.join(raw[i+width-2:i+width] for i in range(0,len(raw),width))
    root=None; params={}
    smpl=chunks.get(b'smpl',b'')
    if len(smpl)>=36:
        root,frac=struct.unpack_from('<II',smpl,12)
        if root>127: raise ValueError('invalid smpl unity note')
        if frac: params['tune']=-100*frac/2**32
        if struct.unpack_from('<I',smpl,28)[0]:
            if len(smpl)<60: raise ValueError('truncated smpl loop')
            _,kind,start,end,_,count=struct.unpack_from('<6I',smpl,36)
            if kind!=0 or count: raise ValueError('only continuous forward smpl loops are supported')
            if not 0<=start<end+1<=len(raw)//(ch*2):raise ValueError('invalid smpl loop')
            params.update(loopStart=start,loopEnd=end+1)
    return raw,sr,ch,root,params


def exs_zones(data):
    chunks=[]; names={}; p=0
    while p<len(data):
        if p+84>len(data) or data[p+16:p+20]!=b'TBOS':raise ValueError('expected little-endian EXS24 chunks')
        n,idx=struct.unpack_from('<II',data,p+4)
        if p+84+n>len(data):raise ValueError('truncated EXS24 chunk')
        b=data[p:p+84+n]
        if b[3]==1:
            if len(b)<180: raise ValueError('short EXS zone')
            chunks.append((struct.unpack_from('<I',b,176)[0],b[85],b[90],b[91],b[93],b[94]))
        if b[3]==3:names[len(names)]=b[20:84].split(b'\0')[0].decode()
        p+=84+n
    return [(names[i],root,lo,hi,max(1,vl),vh) for i,root,lo,hi,vl,vh in chunks]


def key_ranges(roots):
    """Single-layer key ranges for ascending distinct roots: adjacent zones split at the midpoint, the outer ones reach
    MIDI 0 and 127. VERIFIED: tests/test_import.py and tests/test_korg_library.py check the split."""
    return [(0 if i==0 else (roots[i-1]+r)//2+1,127 if i+1==len(roots) else (r+roots[i+1])//2) for i,r in enumerate(roots)]


def import_wavs(pack, items, mapping=None, key='capture', label='EXS piano capture'):
    files={}
    for path,data in items:
        if not path.lower().endswith('.wav'):continue
        name=Path(path.split('!')[-1]).name
        if name in files and files[name]!=data:raise ValueError(f'conflicting WAV basename {name}')
        files[name]=data
    if not files:return
    exs=next((b for n,b in items if n.lower().endswith('.exs')),None)
    samples={name:wav(b) for name,b in files.items()}
    if mapping is not None:
        rows=[(r['file'],r['root'],r['lo'],r['hi'],r.get('velLo',1),r.get('velHi',127)) for r in mapping]
    elif exs:
        rows=exs_zones(exs)
    else:
        roots=[]
        for name,(_,_,_,root,_) in samples.items():
            if root is None:
                m=re.search(r'(?:^|[_ -])(?:midi)?(\d{1,3})(?:\.wav)$',name,re.I)
                if not m:raise ValueError(f'{name} needs a MIDI root in smpl, a numeric filename or a JSON map')
                root=int(m[1])
            roots.append((root,name))
        roots.sort()
        if len(set(r for r,_ in roots))!=len(roots): raise ValueError('duplicate roots require a velocity/key map')
        rows=[(n,r,lo,hi,1,127) for (r,n),(lo,hi) in zip(roots,key_ranges([r for r,_ in roots]))]
    zones=[]
    for i,(name,root,lo,hi,vl,vh) in enumerate(rows):
        if not (0<=root<=127 and 0<=lo<=hi<=127 and 1<=vl<=vh<=127):raise ValueError('invalid key/velocity zone')
        pcm,rate,ch,_,params=samples[name]
        params=dict(params)
        if mapping is not None:
            for field in ('start','loopStart','loopEnd','tune','gain','fixed'):
                if field in mapping[i]:params[field]=mapping[i][field]
        frames=len(pcm)//(2*ch)
        if not 0<=params.get('start',0)<frames:raise ValueError('invalid WAV start frame')
        if 'loopStart' in params or 'loopEnd' in params:
            if not 0<=params.get('loopStart',-1)<params.get('loopEnd',0)<=frames or params.get('start',0)>=params['loopEnd']:
                raise ValueError('invalid WAV loop frames')
        if not math.isfinite(params.get('gain',1)) or not abs(params.get('tune',0))<=2400:raise ValueError('invalid WAV tuning or gain')
        if any(max(lo,z['lo'])<=min(hi,z['hi']) and max(vl,z['velLo'])<=min(vh,z['velHi']) for z in zones):
            raise ValueError('overlapping MIDI/velocity regions')
        zones.append(zone(pack.sample(pcm,rate,ch),root,lo,hi,velLo=vl,velHi=vh,**params))
    pack.sound(key,label,sorted(zones,key=lambda z:(z['lo'],z['velLo'])))
