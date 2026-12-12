"""Run the pinned upstream VAE verifier. Save its machine-readable receipt."""
import hashlib,json,subprocess,sys,tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[1];src=root/'vendor/defuss-vae-0.9.0.tar.gz'
if not (root/'.git').exists():
    subprocess.run(['git','init','-q'],cwd=root,check=True)
receipt=root/'.vae/receipts/verify.json';receipt.parent.mkdir(exist_ok=True)
expected=(root/'vendor/defuss-vae.sha256').read_text().split()[0]
if hashlib.sha256(src.read_bytes()).hexdigest()!=expected:raise SystemExit('Verifier archive hash differs')
work=root/'tmp/tooling';work.mkdir(exist_ok=True,parents=True)
with tarfile.open(src) as t:t.extractall(work,filter='data')
cli=work/'defuss-vae-main/plugin/scripts/vae.py'
r=subprocess.run([sys.executable,str(cli),'verify','--repo',str(root),'--json'],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
if r.stderr:print(r.stderr,file=sys.stderr)
data=json.loads(r.stdout)
def portable(x):
    if isinstance(x,str):return x.replace(str(root),'[project]')
    if isinstance(x,list):return [portable(v) for v in x]
    if isinstance(x,dict):return {k:portable(v) for k,v in x.items()}
    return x
receipt.write_text(json.dumps(portable(data),indent=2)+'\n')
for c in data.get('checks',[]):print(c.get('id'),c.get('value'),str(c.get('evidence',''))[-300:])
print('Receipt:',receipt.relative_to(root))
raise SystemExit(r.returncode)
