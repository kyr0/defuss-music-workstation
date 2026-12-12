export interface Region {
  sample:number; root:number; lo:number; hi:number; velLo?:number; velHi?:number;
  start?:number; loopStart?:number; loopEnd?:number; fixed?:boolean; tune?:number; gain?:number;
}
export interface Sample { offset:number; frames:number; rate:number; channels:number; sha256:string }
export interface Bank {
  id:string; label:string; model:'lm1'|'lm1-card'|'i3'; programs:string[]; combis:string[];
  sources:string[]; globalData?:string; sequence?:string;
  /** How many of the programs a panel offers; the ones after them only sound inside combinations. All when absent.
   * VERIFIED: a combination resolves its programs in one bank, so a program that repeats another bank's stays here. */
  listed?:number;
}
export interface Manifest {
  version:number; label:string; provenance:string; samples:Sample[]; sounds:Record<string,Region[]>;
  soundNames:Record<string,string>; banks:Bank[];
  foreign:{model:string;source:string;status:string;objects?:{kind:string;name:string;sha256:string;audition?:{bank:string;mode:'program'|'combi';slot:number}}[]}[];
  i3Map?:Record<string,number>;
}
export interface SoundPack {meta:Manifest; pcm:Int16Array}
// WorkletGlobalScope does not expose Window.atob in every browser.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function bytes(s:string):Uint8Array{
  if(s.length%4)throw Error('Invalid base64 length');
  const end=s.length-(s.endsWith('==')?2:s.endsWith('=')?1:0);
  const out=new Uint8Array(Math.floor(end*6/8));
  let bits=0,value=0,j=0;
  for(let i=0;i<end;i++){
    const n=alphabet.indexOf(s[i]);if(n<0)throw Error('Invalid base64 character');
    value=(value<<6)|n;bits+=6;
    if(bits>=8){bits-=8;out[j++]=(value>>bits)&255;}
  }
  return out;
}
export const recordName=(r:Uint8Array)=>Array.from(r.subarray(0,10),b=>b>=32&&b<127?String.fromCharCode(b):' ').join('').trimEnd();
export const nameOf=(s:string)=>recordName(bytes(s));
function integer(x:number,low:number,high:number){return Number.isSafeInteger(x)&&x>=low&&x<=high;}
export function readPack(buffer:ArrayBuffer):SoundPack {
  const view=new DataView(buffer);
  if(buffer.byteLength<8||view.getUint32(0)!==0x444d5731)throw Error('Expected DMW1 pack');
  const length=view.getUint32(4,true), start=8+Math.ceil(length/4)*4;
  if(start>buffer.byteLength||(buffer.byteLength-start)%2)throw Error('Truncated pack');
  const meta:Manifest=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,8,length)));
  if(meta.version!==1||!Array.isArray(meta.samples)||!Array.isArray(meta.banks)||!meta.sounds)throw Error('Invalid pack directory');
  const pcm=new Int16Array(buffer,start);
  for(const s of meta.samples){
    if(!integer(s.channels,1,2)||!integer(s.frames,1,0x3fffffff)||!integer(s.rate,8000,384000)||
       !integer(s.offset,0,pcm.length-s.frames*s.channels))throw Error('Sample outside pack');
  }
  for(const zones of Object.values(meta.sounds))for(const z of zones){
    const s=meta.samples[z.sample];
    if(!s||!integer(z.sample,0,meta.samples.length-1)||!integer(z.root,0,127)||!integer(z.lo,0,z.hi)||
       !integer(z.hi,0,127)||!integer(z.velLo??1,1,z.velHi??127)||!integer(z.velHi??127,1,127)||
       !integer(z.start??0,0,s.frames-1)||!Number.isFinite(z.gain??1)||Math.abs(z.tune??0)>2400||
       !Number.isFinite(z.tune??0))throw Error('Invalid sample zone');
    if(z.loopStart!==undefined||z.loopEnd!==undefined){
      if(!integer(z.loopStart!,0,s.frames-1)||!integer(z.loopEnd!,z.loopStart!+1,s.frames)||
         (z.start??0)>=z.loopEnd!)throw Error('Invalid forward loop');
    }
  }
  for(const b of meta.banks){
    if(!['lm1','lm1-card','i3'].includes(b.model))throw Error('Unknown bank model');
    if(b.programs.some(x=>bytes(x).length!==(b.model==='i3'?164:143))||
       b.combis.some(x=>bytes(x).length!==124)||b.globalData&&bytes(b.globalData).length!==861)throw Error('Invalid bank record size');
    if(b.listed!==undefined&&!integer(b.listed,0,b.programs.length))throw Error('Invalid bank program count');
  }
  return {meta,pcm};
}

/** Mount a PCM-free bank package over a complete sound set. Existing slot IDs are stable. */
export function layerPatches(baseBuffer:ArrayBuffer,patchBuffer:ArrayBuffer):ArrayBuffer{
  const base=readPack(baseBuffer),patch=readPack(patchBuffer);
  if(patch.pcm.length||Object.keys(patch.meta.sounds).length)throw Error('Expected PCM-free patch overlay');
  const uniqueBanks=new Map(base.meta.banks.map(b=>[b.id,b]));
  for(const b of patch.meta.banks)uniqueBanks.set(b.id,b);
  const meta={...base.meta,label:'Supplied patches · libre PCM',banks:[...uniqueBanks.values()],
    foreign:[...base.meta.foreign,...patch.meta.foreign],i3Map:patch.meta.i3Map??base.meta.i3Map,
    provenance:'Base sample set: '+base.meta.provenance+'; patches: '+patch.meta.provenance,
    patchSources:(patch.meta as Manifest&{sources?:unknown[]}).sources??[]};
  const json=new TextEncoder().encode(JSON.stringify(meta)),start=8+Math.ceil(json.length/4)*4;
  const result=new ArrayBuffer(start+base.pcm.byteLength),v=new DataView(result);
  v.setUint32(0,0x444d5731);v.setUint32(4,json.length,true);new Uint8Array(result,8,json.length).set(json);
  new Int16Array(result,start).set(base.pcm);return result;
}
