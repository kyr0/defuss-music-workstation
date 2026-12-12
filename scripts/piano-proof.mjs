/** Render real WASM programs for comparison with the independently supplied EXS recordings. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {open,select} from './render.mjs';
import {renderEvents,encodeWav,pianoPhrase} from '../dist/index.js';
const [privatePack,dest]=process.argv.slice(2);
if(!privatePack||!dest)throw Error('Usage: node scripts/piano-proof.mjs PRIVATE.dmw OUTPUT_DIRECTORY');
mkdirSync(dest,{recursive:true});
const rate=44100, device=open(privatePack,rate);
const reference=device.pack.meta.sounds.capture;
if(!reference)throw Error('Include the EXS or mapped piano captures in sound "capture"');
const save=(name,left,right)=>writeFileSync(join(dest,name),encodeWav(left,right,rate));
const energy=(a,b)=>{let sum=0,peak=0,clip=0;for(const ch of [a,b])for(const v of ch){sum+=v*v;peak=Math.max(peak,Math.abs(v));clip+=Math.abs(v)>=1;}return {rms:Math.sqrt(sum/(2*a.length)),peak,clip};};
for(const z of reference){
  const n=z.root,ref=device.pack.meta.samples[z.sample];
  // At the EXS root the source file itself is the reference, before any VDA or filter.
  const ch=(k)=>Float32Array.from({length:ref.frames},(_,i)=>device.pack.pcm[ref.offset+i*ref.channels+Math.min(k,ref.channels-1)]/32768);
  if(ref.rate!==rate)throw Error('The supplied comparison expects 44.1 kHz references');
  save('ref-'+n+'.wav',ch(0),ch(1));
  for(const mode of ['source','dry','wet']){
    if(mode==='source')device.selectSound('0');else select(device,'LM1preld','program',1);
    device.rack.bypass=mode!=='wet';device.master=.45;
    const key=mode==='source'?Math.max(0,n-12):n;
    // Drop the engine's output delay (the limiter's look-ahead) so the attack lines up with the reference as before.
    const {left,right}=renderEvents(device,[{frame:0,data:[144,key,100]}],rate+device.latency);
    save(mode+'-'+n+'.wav',left.subarray(device.latency),right.subarray(device.latency));
  }
}
const metrics=[];
for(const [id,file,bank,mode,slot] of [
  ['libre',undefined,'Libre Studio','program',1],['dry',privatePack,'LM1preld','program',1],['program',privatePack,'LM1preld','program',1],
  ['recordings',privatePack,undefined,'sound','capture']]){
  const d=open(file,rate);select(d,bank,mode,slot);d.master=.4;d.rack.bypass=id==='dry';
  const ev=pianoPhrase(rate),frames=ev.at(-1).frame+Math.round(rate*1.7);
  const {left,right}=renderEvents(d,ev,frames);
  const initial=energy(left,right);
  const gain=Math.min(.88/initial.peak,.115/initial.rms);
  for(const c of [left,right])for(let i=0;i<c.length;i++)c[i]*=gain;
  const m=energy(left,right);if(!m.peak||m.clip)throw Error('Invalid audition');
  metrics.push({id,gain,frames,...m});save('phrase-'+id+'.wav',left,right);
}
writeFileSync(join(dest,'takes.json'),JSON.stringify({rate,windows:reference.map(z=>z.root),phrases:metrics},null,2)+'\n');
