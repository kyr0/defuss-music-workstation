#!/usr/bin/env node
/**
 * Aliasing headroom of looped multisounds. A zone is played up to its highest key; pitch envelopes, vibrato and bend add
 * --headroom semitones. Whatever the loop holds above 24 kHz / pitch ratio then lands above the 48 kHz output's Nyquist
 * frequency and folds back as inharmonic tones. This measures that share of each loop's energy with a 16th-order
 * high-pass (two 8th-order Butterworth passes) on the repeated loop, so it judges the sample data alone, not the engine's
 * interpolation. VERIFIED: one 8th-order pass let a 250 Hz sine through at -49 dB against a 501 Hz fold frequency, so
 * low-rooted zones band-limited far below their fold point read as aliasing (tests/engine.test.mjs).
 * VERIFIED: an engine render mixes in the linear interpolation's images (-17 dB for a 6.6 kHz tone 9 semitones up), which
 * the original hardware's PCM shows as well; this measure separates the samples from the engine.
 * Prints a JSON summary; exits 1 if a zone exceeds --limit dB.
 * Usage: node scripts/alias-check.mjs [pack] [--headroom 7] [--limit -60] [--out FILE]
 */
import {writeFileSync} from 'node:fs';
import {open} from './render.mjs';
const args=process.argv.slice(2),flag=(k,d)=>{const i=args.indexOf(k);return i<0?d:args.splice(i,2)[1];};
const headroom=Number(flag('--headroom',7)),limit=Number(flag('--limit',-60)),out=flag('--out',undefined),NYQUIST=24000;
const {pack}=open(args[0]),{samples,sounds,soundNames}=pack.meta;
// Q values of the four second-order sections of an 8th-order Butterworth filter.
const Q=[.50979558,.60134489,.89997622,2.56291545];
function above(x,rate,fc){
  let y=x;
  for(const q of Q){
    const w=2*Math.PI*fc/rate,c=Math.cos(w),al=Math.sin(w)/(2*q),a0=1+al,b0=(1+c)/2/a0,b1=-(1+c)/a0,a1=-2*c/a0,a2=(1-al)/a0;
    const o=new Float64Array(y.length);let x1=0,x2=0,y1=0,y2=0;
    for(let i=0;i<y.length;i++){const v=b0*y[i]+b1*x1+b0*x2-a1*y1-a2*y2;x2=x1;x1=y[i];y2=y1;y1=v;o[i]=v;}
    y=o;
  }
  return y;
}
const rows=[];
for(const [key,zones] of Object.entries(sounds)){
  if(key.startsWith('drum:'))continue;
  for(const z of zones){
    if(!(z.loopEnd>z.loopStart)||z.fixed)continue;
    const s=samples[z.sample],P=z.loopEnd-z.loopStart,ratio=2**((Math.min(127,z.hi+headroom)-z.root+(z.tune??0)/100)/12);
    const fc=NYQUIST/ratio;let db=-150;
    if(fc<s.rate*.49){
      // Enough repeats for the filter to settle, then measure whole loops.
      const reps=Math.max(4,Math.ceil(16384/P)),x=new Float64Array(P*reps);
      for(let i=0;i<x.length;i++)x[i]=pack.pcm[s.offset+(z.loopStart+i%P)*s.channels];
      const y=above(above(x,s.rate,fc),s.rate,fc);let hi=0,all=0;
      for(let i=P*(reps-2);i<x.length;i++){hi+=y[i]*y[i];all+=x[i]*x[i];}
      if(all)db=Math.max(-150,10*Math.log10(hi/all||1e-15));
    }
    rows.push({sound:key,name:soundNames[key],root:z.root,hi:z.hi,aliasDb:+db.toFixed(1)});
  }
}
rows.sort((a,b)=>b.aliasDb-a.aliasDb);
const over=rows.filter(r=>r.aliasDb>limit),report={zones:rows.length,headroom,limit,over:over.length,rows};
if(out)writeFileSync(out,JSON.stringify(report,null,1));
console.log(JSON.stringify({zones:rows.length,over:over.length,worst:rows.slice(0,4)}));
if(over.length)process.exitCode=1;
