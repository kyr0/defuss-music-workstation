"""Build, pack and install in a clean consumer before opening the packaged UI."""
import json,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
subprocess.run(['bun','run','build'],cwd=root,check=True)
(root/'tmp').mkdir(exist_ok=True)
with tempfile.TemporaryDirectory(dir=root/'tmp') as folder:
    t=Path(folder)
    subprocess.run(['bun','pm','pack','--destination',str(t)],cwd=root,check=True,stdout=subprocess.DEVNULL)
    tgz,=t.glob('*.tgz')
    app=t/'consumer';app.mkdir()
    (app/'package.json').write_text(json.dumps({'name':'workstation-qa','version':'0.0.0','private':True,'type':'module'}))
    subprocess.run(['bun','add','--offline',str(tgz)],cwd=app,check=True,stdout=subprocess.DEVNULL)
    check="""import fs from 'node:fs';
import {Workstation,readPack} from 'defuss-music-workstation';
import {renderTrack} from 'defuss-music-workstation/track';
import {createScheduledWorklet} from 'defuss-music-workstation/live';
const load=p=>Uint8Array.from(fs.readFileSync(new URL(import.meta.resolve('defuss-music-workstation/'+p)))).buffer;
const wasm=new WebAssembly.Module(load('engines/lm1.wasm')),pack=readPack(load('assets/libre.dmw'));
const frames=9600,rate=48000,events=[{frame:77,data:[144,60,100]}];
const r=renderTrack({wasm,pack,rate,frames,events,bank:'studio'});
if(!r.left.some(x=>Math.abs(x)>.01)||r.left[65]!==0||typeof createScheduledWorklet!=='function')throw Error('Broken consumer');
console.log('Installed package rendered '+frames+' frames');
"""
    (app/'consumer.mjs').write_text(check)
    subprocess.run(['node','consumer.mjs'],cwd=app,check=True)
    # VERIFIED: sys.executable is the uv-locked interpreter `make e2e` starts, so Playwright comes from uv.lock, not the host Python.
    subprocess.run([sys.executable,str(root/'tests/browser.py'),'--site',str(app/'node_modules/defuss-music-workstation')],cwd=root,check=True)
