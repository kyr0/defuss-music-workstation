/** Compare the renderer to an independent linear interpolation of every local WAV region. */
import {open} from './render.mjs';
import {writeFileSync} from 'node:fs';
const [file,key='capture',out]=process.argv.slice(2);
if(!file)throw Error('Usage: node scripts/check-wavs.mjs PACK [SOUND_KEY [REPORT.json]]');
const data=open(file),zones=data.pack.meta.sounds[key];if(!zones?.length)throw Error('No zones for '+key);
const rows=[], devices=new Map([[data.rate,data]]);
for(const z of zones){
  const s=data.pack.meta.samples[z.sample],rate=Math.min(192000,s.rate);
  if(!devices.has(rate))devices.set(rate,open(file,rate));
  const d=devices.get(rate);
  d.selectSound(key);d.master=.5;
  const n=Math.max(z.lo,Math.min(z.hi,z.root)),vel=z.velHi??127;
  // The output starts d.latency frames late (the limiter's look-ahead); compare from there.
  const frames=Math.min(48000,Math.round(rate*.5)),l0=new Float32Array(frames+d.latency),r0=l0.slice();
  d.noteOn(n,vel);d.render(l0,r0);const l=l0.subarray(d.latency),r=r0.subarray(d.latency);
  const step=Math.fround(s.rate/rate*2**(((z.fixed?0:n-z.root)+(z.tune??0)/100)/12));
  const gain=.5*Math.SQRT1_2*(z.gain??1)*(1-65/99*(1-vel/127));
  let pos=z.start??0,maxError=0,peak=0;
  for(let i=0;i<frames;i++){
    const at=Math.floor(pos),fraction=pos-at;
    let next=at+1;if(z.loopEnd!==undefined&&next>=z.loopEnd)next=z.loopStart;else next=Math.min(next,s.frames-1);
    for(let c=0;c<2;c++){
      const read=k=>data.pack.pcm[s.offset+k*s.channels+Math.min(c,s.channels-1)]/32768;
      const expected=at>=s.frames?0:gain*(read(at)+(read(next)-read(at))*fraction);
      const actual=c?r[i]:l[i];
      maxError=Math.max(maxError,Math.abs(actual-expected));peak=Math.max(peak,Math.abs(actual));
    }
    pos+=step;if(z.loopEnd!==undefined&&pos>=z.loopEnd)pos=z.loopStart+(pos-z.loopStart)%(z.loopEnd-z.loopStart);
  }
  rows.push({key:n,root:z.root,velocity:vel,frames,sampleRate:s.rate,renderRate:rate,peak,maxError});
}
const report={sound:key,regions:rows.length,maxError:Math.max(...rows.map(z=>z.maxError)),silent:rows.filter(z=>!z.peak).length,rows};
if(out)writeFileSync(out,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({sound:key,regions:report.regions,maxError:report.maxError,silent:report.silent}));
if(!(report.maxError<2e-5)||report.silent)process.exitCode=1;
