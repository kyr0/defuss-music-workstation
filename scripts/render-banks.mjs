#!/usr/bin/env node
/** Renders every program of the supplied banks over Libre Studio PCM into dry mono takes for scripts/rendered.py.
 *
 * The human's request (2026-12-12): render the 2,126 programs of the supplied banks, layered over the project's own PCM,
 * into new multisamples. A program sounds the same in every bank that holds it, given the same global data, so each
 * distinct one renders once. Each take is one key held at velocity 100 through the engine at 48 kHz, effects bypassed,
 * with the program's LFO depths at 0 so a sustained note can loop; the new program applies the LFOs, the effects and the
 * release again. Pitched programs render at six roots, a drum program at each drum's top key.
 * VERIFIED: (2026-12-12) 1,669 distinct renders of 2,126 programs in 411 s; at master 0.5 the loudest of 11,378 takes
 * peaked at 0.50, so the output limiter never acted on a take.
 *
 * Usage: node scripts/render-banks.mjs [BASE.dmw] [OVERLAY.dmw] [OUT_DIR]
 *   defaults: assets/libre.dmw private/patches.dmw output/render
 * Writes OUT_DIR/takes/<render>_<key>.f32 (float32, mono, 48 kHz) and OUT_DIR/index.json. */
import {mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Workstation,readPack,layerPatches,bytes,nameOf,programData,egTime} from '../dist/index.js';
import {contents} from './render.mjs';

const RATE=48000, VELOCITY=100, MASTER=.5, ROOTS=[36,48,60,72,84,96];
/** Seconds after note-on from which a sustained take may loop, and the longest one-shot and drum takes. */
const SETTLE_MAX=3, SHOT=3, DRUM=2, LOOP_TAIL=.9;
const [base='assets/libre.dmw',overlay='private/patches.dmw',out='output/render']=process.argv.slice(2);

const b64=(u8)=>Buffer.from(u8).toString('base64');
function encodePack(meta){
  const json=new TextEncoder().encode(JSON.stringify(meta)),start=8+Math.ceil(json.length/4)*4;
  const buf=new ArrayBuffer(start),v=new DataView(buf);
  v.setUint32(0,0x444d5731);v.setUint32(4,json.length,true);new Uint8Array(buf,8,json.length).set(json);
  return buf;
}
/** The overlay with every program's pitch and filter LFO depth at 0 (LM-1 bytes 22 and 26; i3 bytes 45 and 32). */
function withoutLfo(meta){
  const depth=(model)=>model==='i3'?[45,32]:[22,26];
  return {...meta,banks:meta.banks.map(b=>({...b,programs:b.programs.map(p=>{
    const r=bytes(p);for(const i of depth(b.model))r[i]=0;return b64(r);})}))};
}

const patches=readPack(contents(overlay));
const own=new Set(patches.meta.banks.map(b=>b.id));
const pack=readPack(layerPatches(contents(base),encodePack(withoutLfo(patches.meta))));
const device=new Workstation(new WebAssembly.Module(contents('engines/lm1.wasm')),pack,RATE);
device.master=MASTER;
const banks=pack.meta.banks, find=(label)=>banks.find(b=>b.label.toLowerCase()===label);
const internal=find('lm1preld')??banks.find(b=>b.model==='lm1'&&b.programs.length);
// The global data a program plays with: Workstation.part's choice, including its fallback for an empty drum kit.
function globalOf(bank,raw){
  const gm=bank.label.toLowerCase().includes('_gm')?find('gm_glo'):undefined;
  let global=bank.globalData??gm?.globalData??internal?.globalData;
  if(!bank.globalData&&!gm&&global&&raw[10]===2){
    const kit=bytes(global).subarray(21+(raw[12]%4)*210);
    if(!Array.from({length:30},(_,i)=>kit[7*i]).some(Boolean))global=find('lm1_all')?.globalData??global;
  }
  return global;
}
/** Seconds until every envelope of the program's oscillators has reached its sustain stage. */
function settle(raw){
  let s=0;
  for(const o of raw[10]===1?[0,40]:[0]){
    const amp=egTime(raw[92+o])+egTime(raw[94+o])+egTime(raw[96+o]);
    const filter=egTime(raw[78+o])+egTime(raw[80+o])+egTime(raw[82+o]);
    const pitch=egTime(raw[64+o])+egTime(raw[66+o]);
    s=Math.max(s,amp,filter,pitch+egTime(raw[67+o]));
  }
  return Math.min(SETTLE_MAX,s+(raw[10]===1?egTime(raw[18]):0));
}
/** A drum kit's drums as [lowest key, top key]: a drum covers the keys above the previous top key up to its own. */
function drums(global,kit){
  const g=bytes(global),start=21+(kit%4)*210,tops=new Set();
  for(let i=0;i<30;i++)if(g[start+i*7])tops.add(g[start+i*7+1]);
  const sorted=[...tops].sort((a,b)=>a-b);
  return sorted.map((top,i)=>[i?sorted[i-1]+1:0,top]);
}

mkdirSync(out+'/takes',{recursive:true});
const renders=new Map(), index={rate:RATE,velocity:VELOCITY,master:MASTER,renders:[],banks:[]};
let silent=0;
function take(bank,slot,key,seconds,file){
  device.selectProgram(bank.id,slot);device.rack.bypass=true;device.panic();
  // VERIFIED defect (2026-12-14): the limiter holds the last millisecond it was given, so 927 of 1,669 programs began
  // their lowest take with the previous program's last note, a click about 15 dB under the take's peak, and most other
  // takes began with the previous key's. A hard stop and 10 ms of silence empty it.
  const flush=new Float32Array(RATE/100);device.render(flush,flush.slice());
  device.noteOn(key,VELOCITY,0);
  const n=Math.round(seconds*RATE),l=new Float32Array(n),r=new Float32Array(n);
  device.render(l,r);
  const y=new Float32Array(n);let peak=0;
  for(let i=0;i<n;i++){y[i]=(l[i]+r[i])/2;peak=Math.max(peak,Math.abs(y[i]));}
  if(peak<1e-5){silent++;return null;}
  writeFileSync(`${out}/takes/${file}.f32`,y);
  return peak;
}
const started=Date.now();
for(const bank of banks){
  if(!own.has(bank.id))continue;
  const row={id:bank.id,label:bank.label,model:bank.model,sources:bank.sources,programs:[],combis:bank.combis};
  for(let slot=0;slot<bank.programs.length;slot++){
    const raw=programData(bank,slot,pack.meta.i3Map),global=globalOf(bank,raw);
    const key=createHash('sha1').update(bank.model==='lm1-card'?'card':'').update(raw.subarray(10)).update(global??'').digest('hex');
    if(!renders.has(key)){
      const id=renders.size,drum=raw[10]===2,sustained=!drum&&(raw[10]===1?[0,40]:[0]).some(o=>raw[97+o]>0);
      const at=sustained?Math.max(.45,settle(raw)+.1):0;
      const zones=[];
      if(drum)for(const [lo,top] of global?drums(global,raw[12]):[]){
        const peak=take(bank,slot,top,DRUM,`${id}_${top}`);if(peak)zones.push({key:top,lo,hi:top,peak});
      }
      else for(const k of ROOTS){
        const peak=take(bank,slot,k,sustained?at+LOOP_TAIL:SHOT,`${id}_${k}`);if(peak)zones.push({key:k,peak});
      }
      renders.set(key,id);
      index.renders.push({id,name:nameOf(bank.programs[slot]),kind:drum?'drum':sustained?'loop':'shot',at,zones});
    }
    row.programs.push({slot,name:nameOf(bank.programs[slot]),render:renders.get(key),record:b64(raw)});
  }
  index.banks.push(row);
  console.log(`${new Date().toISOString()} info bank=${bank.label} programs=${bank.programs.length} renders=${renders.size} silent_takes=${silent} seconds=${((Date.now()-started)/1000).toFixed(0)}`);
}
writeFileSync(out+'/index.json',JSON.stringify(index));
console.log(`${new Date().toISOString()} info done renders=${renders.size} silent_takes=${silent}`);
