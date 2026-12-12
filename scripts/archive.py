"""Write a reproducible source ZIP or a full handoff with explicit private data."""
import argparse,hashlib,json
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
root=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('destination',type=Path);p.add_argument('--tag',default='0.1.0')
p.add_argument('--private-pack',type=Path);p.add_argument('--patches',type=Path);p.add_argument('--audition',type=Path)
p.add_argument('--originals',type=Path,help='Private directory of original patch and EXS distribution files')
a=p.parse_args()
if a.originals and (not a.private_pack or not a.originals.is_dir()):p.error('Originals require a full handoff and an existing input directory')
private=[a.private_pack,a.patches,a.audition]
if any(private) and not all(private):p.error('A full handoff needs --private-pack, --patches and --audition')
a.destination.mkdir(parents=True,exist_ok=True);tmp=a.destination/(a.tag+'.partial')
# VERIFIED: own list, not .gitignore: dist/ is ignored yet ships; the local LM1_Sample_Library and the photo front-panel.png
# are third-party and stay out.
excluded={'.git','node_modules','__pycache__','output','input','tmp','var','.zig-cache','coverage','private','.venv','.cache','.pytest_cache','.ruff_cache','LM1_Sample_Library'}
def write(archive,rel,data,executable=False):
    info=ZipInfo('defuss-music-workstation/'+rel,(2026,12,10,0,0,0))
    info.compress_type=ZIP_DEFLATED;info.external_attr=(0o100755 if executable else 0o100644)<<16
    archive.writestr(info,data)
with ZipFile(tmp,'w') as archive:
    for f in sorted(root.rglob('*')):
        rel=f.relative_to(root)
        if not f.is_file() or excluded.intersection(rel.parts) or f.suffix=='.pyc' or (f.name in {'.env','.coverage','piano-comparison.wav'} or rel.as_posix()=='front-panel.png'):continue
        write(archive,rel.as_posix(),f.read_bytes(),bool(f.stat().st_mode&0o111))
    if a.private_pack:
        config=[dict(label='Supplied LM-1 banks',url='../../private/imported.dmw',bank='LM1preld',program=1),
                dict(label='Supplied patches / libre PCM',base='../../assets/libre.dmw',url='../../private/patches.dmw',bank='LM1preld',program=1),
                dict(label='Libre Studio',url='../../assets/libre.dmw')]
        write(archive,'private/collections.json',(json.dumps(config,indent=2)+'\n').encode())
        write(archive,'private/imported.dmw',a.private_pack.read_bytes())
        write(archive,'private/patches.dmw',a.patches.read_bytes())
        write(archive,'evidence/piano-comparison.wav',a.audition.read_bytes())
        if a.originals:
            for original in sorted(a.originals.iterdir()):
                if original.is_file() and not original.name.startswith('.'):
                    write(archive,'private/originals/'+original.name,original.read_bytes())
dest=a.destination/f"defuss-music-workstation-{a.tag}-{hashlib.sha256(tmp.read_bytes()).hexdigest()[:10]}.zip"
tmp.replace(dest);print(dest.absolute())
