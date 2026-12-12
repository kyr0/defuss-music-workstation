#!/usr/bin/env node
/** Finds the programs and combinations of the rendered collections that repeat another one, by how they sound.
 *
 * Why by sound and not by record: VERIFIED (2026-12-14): the supplied banks hold the same factory programs up to eight
 * times, partly with other bytes or under other names, and unused slots. Every entry plays through the engine, effects on:
 * programs at 6 keys and 2 velocities for 3 s, drum kits on all 73 keys from 24 to 96, combinations on all 73 keys and at
 * 2 more velocities. An entry repeats an earlier one when no key differs by more than 0.25 dB on average over its
 * third-octave levels in time, nor by more than 2 dB in any band within 30 dB of that key's loudest. VERIFIED: pairs the
 * human heard as identical measure 0.00 to 0.17 dB, different instruments over 3 dB. An overall level difference counts as a
 * repeat, because gain compensation evens it out. An entry that makes no sound is dropped as well.
 *
 * Usage: node scripts/repeats.mjs [--check]
 *   Reads output/rendered-all/*.dmw (scripts/rendered.py --all) and writes scripts/rendered_repeats.json. With --check
 *   it writes nothing and fails unless every entry of the complete packs, or the one it repeats, plays the same in
 *   output/rendered/*.dmw. Takes several minutes on all cores. */
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {availableParallelism} from 'node:os';
import {Worker,isMainThread,parentPort,workerData} from 'node:worker_threads';
import {Workstation,readPack,nameOf,bytes} from '../dist/index.js';
import {contents} from './render.mjs';

const RATE=32000, N=4096, BANDS=24, FLOOR=-60, SILENT=1e-4;
const MEAN=.25, PEAK=2, LOUD=-30;
const range=(a,b,s=1)=>Array.from({length:Math.floor((b-a)/s)+1},(_,i)=>a+i*s);
/** Notes as [key, velocity], frames held, frames in all, and the time spans in FFT blocks whose energy is compared. */
const PLAN={
  program:{notes:[50,120].flatMap(v=>range(30,90,12).map(k=>[k,v])),held:2*RATE,frames:3*RATE,spans:[[0,1],[1,3],[3,8],[8,16],[16,19],[19,23]]},
  kit:{notes:range(24,96).map(k=>[k,100]),held:.8*RATE,frames:1.2*RATE,spans:[[0,1],[1,3],[3,6],[6,9]]},
  combi:{notes:[...range(24,96).map(k=>[k,100]),...[45,120].flatMap(v=>range(24,96,6).map(k=>[k,v]))],held:.8*RATE,frames:1.2*RATE,spans:[[0,1],[1,3],[3,6],[6,9]]},
};

function spectrum(){
  const cos=Float64Array.from({length:N/2},(_,i)=>Math.cos(2*Math.PI*i/N)),sin=Float64Array.from({length:N/2},(_,i)=>-Math.sin(2*Math.PI*i/N));
  const hann=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/N)),bits=Math.log2(N),re=new Float64Array(N),im=new Float64Array(N);
  const rev=Uint16Array.from({length:N},(_,i)=>{let r=0;for(let b=0;b<bits;b++)r|=((i>>b)&1)<<(bits-1-b);return r;});
  const band=Int8Array.from({length:N/2},(_,k)=>{const b=Math.floor(3*Math.log2(k*RATE/N/60));return b>=0&&b<BANDS?b:-1;});
  return (x,at,sum)=>{
    for(let i=0;i<N;i++){re[rev[i]]=(x[at+i]??0)*hann[i];im[rev[i]]=0;}
    for(let s=2;s<=N;s*=2)for(let i=0;i<N;i+=s)for(let j=0;j<s/2;j++){
      const w=j*N/s,a=i+j,b=a+s/2,tr=re[b]*cos[w]-im[b]*sin[w],ti=re[b]*sin[w]+im[b]*cos[w];
      re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;
    }
    for(let k=0;k<N/2;k++)if(band[k]>=0)sum[band[k]]+=re[k]*re[k]+im[k]*im[k];
  };
}
/** Every listed program and every combination of a pack: its names and its levels in dB under its own loudest, per note, span and band. */
function measure(file){
  const pack=readPack(contents(file)),d=new Workstation(new WebAssembly.Module(contents(new URL('../engines/lm1.wasm',import.meta.url))),pack,RATE),add=spectrum(),rows=[];
  const one=(mode,bank,slot,record)=>{
    const zones=pack.meta.sounds[bytes(record)[12]]??[],kit=mode==='program'&&zones.length>6&&zones.every(z=>z.root===z.hi);
    const kind=kit?'kit':mode,{notes,held,frames,spans}=PLAN[kind],energy=new Float64Array(notes.length*spans.length*BANDS);let peak=0,at=0;
    for(const [key,velocity] of notes){
      if(mode==='combi')d.selectCombi(bank.id,slot);else d.selectProgram(bank.id,slot);
      d.panic();d.render(new Float32Array(RATE/100),new Float32Array(RATE/100)); // empties the limiter of the previous note
      const l=new Float32Array(frames),r=new Float32Array(frames);
      d.noteOn(key,velocity);d.render(l.subarray(0,held),r.subarray(0,held));d.noteOff(key);d.render(l.subarray(held),r.subarray(held));
      for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(l[i]),Math.abs(r[i]));
      for(const [a,b] of spans){const sum=energy.subarray(at,at+=BANDS);for(let i=a;i<b;i++){add(l,i*N,sum);add(r,i*N,sum);}for(let i=0;i<BANDS;i++)sum[i]/=b-a;}
    }
    const top=10*Math.log10(energy.reduce((m,x)=>Math.max(m,x),1e-12));
    rows.push({mode,kind,bank:bank.label,slot,name:nameOf(record).trim(),peak,levels:Float32Array.from(energy,e=>Math.max(FLOOR,10*Math.log10(e+1e-14)-top))});
  };
  for(const bank of pack.meta.banks){
    bank.programs.slice(0,bank.listed).forEach((p,s)=>one('program',bank,s,p));bank.combis.forEach((c,s)=>one('combi',bank,s,c));
  }
  return rows;
}
/** Whether two entries of one kind sound the same on every measured note. */
function same(a,b){
  const note=PLAN[a.kind].spans.length*BANDS,x=a.levels,y=b.levels;
  for(let at=0;at<x.length;at+=note){
    let sum=0,loudest=FLOOR;
    for(let i=at;i<at+note;i++){sum+=Math.abs(x[i]-y[i]);loudest=Math.max(loudest,x[i],y[i]);}
    if(sum>MEAN*note)return false;
    for(let i=at;i<at+note;i++)if(Math.max(x[i],y[i])>loudest+LOUD&&Math.abs(x[i]-y[i])>PEAK)return false;
  }
  return true;
}
async function measureAll(files){
  const out=[],queue=files.map((file,i)=>[file,i]);
  await Promise.all(Array.from({length:Math.min(files.length,availableParallelism())},async()=>{
    for(let job;(job=queue.shift());)out[job[1]]=await new Promise((done,fail)=>new Worker(new URL(import.meta.url),{workerData:job[0]}).once('message',done).once('error',fail));
  }));
  return out.flat();
}

if(!isMainThread)parentPort.postMessage(measure(workerData));
else{
  const root=new URL('..',import.meta.url).pathname,list=root+'scripts/rendered_repeats.json',check=process.argv.includes('--check');
  const order=[...readFileSync(root+'scripts/rendered.py','utf8').matchAll(/^    \('([a-z-]+)', '[^']+', \[/gm)].map(m=>m[1]);
  // A group too big for one complete pack goes on in <slug>-2.
  const packs=dir=>order.flatMap(slug=>[slug,slug+'-2']).map(slug=>`${root}output/${dir}/${slug}.dmw`).filter(existsSync);
  const all=await measureAll(packs('rendered-all')),label=e=>`${e.bank} ${e.slot} ${e.name}`;
  if(check){
    const gone=JSON.parse(readFileSync(list,'utf8')),published=await measureAll(packs('rendered')),lost=[];
    const key=e=>[e.mode,e.bank,e.name].join('|'),byKey=Map.groupBy(published,key),complete=new Map(all.map(e=>[e.mode+label(e),e]));
    let kept=0,repeats=0,silent=0;
    for(const e of all){
      const to=gone[e.mode+'s'][e.bank]?.[e.slot];
      if(to==='no sound'){silent++;if(e.peak>=SILENT)lost.push(`${e.mode} ${label(e)} was dropped as silent`);continue;}
      const keeper=to?complete.get(e.mode+to):e;
      if(to&&(!keeper||!same(e,keeper)))lost.push(`${e.mode} ${label(e)} does not sound like ${to}`);
      else if(!(byKey.get(key(keeper))??[]).some(p=>p.kind===keeper.kind&&same(p,keeper)))lost.push(`${e.mode} ${label(keeper)} is not published as it was`);
      else to?repeats++:kept++;
    }
    console.log(JSON.stringify({entries:all.length,kept,repeats,silent,published:published.length,lost:lost.length}));
    for(const line of lost)console.error(line);
    if(lost.length||kept!==published.length)process.exitCode=1;
  }else{
    const kept=[],gone={programs:{},combis:{}};
    for(const e of all){
      const twin=e.peak<SILENT?undefined:kept.find(k=>k.kind===e.kind&&same(e,k));
      if(e.peak>=SILENT&&!twin){kept.push(e);continue;}
      ((gone[e.mode+'s'][e.bank]??={})[e.slot]=twin?label(twin):'no sound');
    }
    writeFileSync(list,JSON.stringify(gone,null,1)+'\n');
    console.log(JSON.stringify({entries:all.length,kept:kept.length,programs:kept.filter(k=>k.mode==='program').length}));
  }
}
