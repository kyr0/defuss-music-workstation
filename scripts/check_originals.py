"""Compare original WAV payloads from the supplied EXS archive with their DMW storage and zones."""
import argparse,hashlib,io,json,struct,wave,zipfile
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__);p.add_argument('pack',type=Path);p.add_argument('source',type=Path);p.add_argument('--out',type=Path)
a=p.parse_args();rows=[];raw=a.pack.read_bytes()
if raw[:4]!=b'DMW1':raise ValueError('Expected DMW1')
n=struct.unpack_from('<I',raw,4)[0];meta=json.loads(raw[8:8+n]);start=8+(n+3)//4*4
linked={meta['samples'][z['sample']]['sha256']:z for z in meta['sounds']['capture']}
with zipfile.ZipFile(a.source) as z:
    for name in sorted(z.namelist()):
        if '__MACOSX' in name or not name.lower().endswith('.wav'):continue
        payload=z.read(name)
        with wave.open(io.BytesIO(payload)) as w:
            if w.getsampwidth()!=2:raise ValueError('The supplied corpus should be PCM16')
            frames=w.readframes(w.getnframes());rate=w.getframerate();channels=w.getnchannels()
        sha=hashlib.sha256(frames).hexdigest();zone=linked[sha];s=meta['samples'][zone['sample']]
        at=start+2*s['offset']
        if frames!=raw[at:at+len(frames)] or s['channels']!=channels or s['rate']!=rate:raise ValueError(name+' PCM mismatch')
        pos=12;note=None
        while pos+8<=len(payload):
            cid,size=struct.unpack_from('<4sI',payload,pos)
            if cid==b'smpl':note=struct.unpack_from('<I',payload,pos+20)[0]
            pos+=8+size+(size&1)
        if note!=zone['root']:raise ValueError(name+' root mismatch')
        rows.append(dict(file=name,root=note,channels=channels,rate=rate,sha256=sha,pcmBytes=len(frames)))
if len(rows)!=16 or len(linked)!=len(rows):raise ValueError('Incomplete EXS reference set')
report=dict(originalFile=a.source.name,identicalPcmFiles=len(rows),rows=rows)
if a.out:a.out.write_text(json.dumps(report,indent=2)+'\n')
print('Matched exact decoded PCM bytes and smpl root on',len(rows),'original WAVs')
