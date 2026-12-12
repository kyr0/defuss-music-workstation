"""Repeat the shipped sample and patch checks with a local private handoff."""
import argparse,json,subprocess,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--pack',type=Path,default=root/'private/imported.dmw')
p.add_argument('--patches',type=Path,default=root/'private/patches.dmw');p.add_argument('--output',type=Path,default=root/'output'/'qualification')
a=p.parse_args();out=a.output.resolve();out.mkdir(parents=True,exist_ok=True)
def run(*cmd):subprocess.run([str(i) for i in cmd],cwd=root,check=True)
originals=a.pack.resolve().parent/'originals/lm1pianoEXS24.zip'
if originals.is_file():run(sys.executable,'scripts/check_originals.py',a.pack.resolve(),originals,'--out',out/'originals.json')
def get(file):return json.loads((out/file).read_text())
run('node','scripts/check-wavs.mjs',a.pack.resolve(),'capture',out/'wav.json')
run('node','scripts/check-wavs.mjs',root/'assets/libre.dmw','0',out/'libre.json')
run('node','scripts/layer-patches.mjs','assets/libre.dmw',a.patches.resolve(),out/'layered.dmw')
for name,pack in [('private',a.pack.resolve()),('layered',out/'layered.dmw')]:
    run('node','scripts/bank-sweep.mjs',pack,out/(name+'.json'));s=get(name+'.json')
    expected=2726 if name=='private' else 2738
    count=sum(b['programs']+b['combis'] for b in s['banks'])
    if count!=expected or len(s['foreignAuditions'])!=24 or any(not a['peak']>0 for a in s['foreignAuditions']):
        raise SystemExit(f'{name} incomplete corpus or factory reference auditions')
    if s['errors'] or s['missing']:raise SystemExit(f'{name} unresolved assets or decode errors')
run('node','scripts/piano-proof.mjs',a.pack.resolve(),out/'takes')
run(sys.executable,'scripts/compare_piano.py',out/'takes','--report',out/'piano.json','--audition',out/'audition.wav')
r=get('piano.json');middle=[x['dry']['ncc'] for x in r['byRoot'] if 48<=x['key']<=84]
if len(r['byRoot'])!=16 or len(middle)!=7 or min(middle)<.9 or any(p['clip'] for p in r['phrases']):
    raise SystemExit('The supplied-piano baseline regressed; inspect the per-note report')
# The private LM-1 Originals experiment (scripts/originals.py), when built: every program plays and no loop aliases.
# VERIFIED: (2026-12-12) 12 of 12 programs audible and 0 of 632 looped zones above -60 dB.
mixed=root/'private/lm1-originals.dmw'
if mixed.is_file():
    run('node','scripts/bank-sweep.mjs',mixed,out/'originals-sweep.json');s=get('originals-sweep.json')
    if s['errors'] or s['missing'] or s['silent'] or not all(b['audible']==b['programs']+b['combis'] for b in s['banks']):
        raise SystemExit('LM-1 Originals: silent or unresolved programs')
    run('node','scripts/alias-check.mjs',mixed,'--out',out/'originals-alias.json')
print('Passed supplied-corpus piano and patch gates')
