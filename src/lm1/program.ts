import {bytes, type Bank, type Region, type Sample} from '../pack';
export const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
export const signed=(n:number)=>(n<<24)>>24;
export type Effect={id:number;mix:[number,number];data:Uint8Array};
export type Routing={slots:[Effect,Effect];serial:boolean;returns:[number,number]};
// VERIFIED: LM-1 effect pattern bytes 00-20 hex select effects 1-33 and 21 hex is Thru (original owner's manual, MIDI
// implementation table *11). Effect.id uses the manual's numbers 1-33, with 0 for Thru.
export const THRU=0x21;
const effectId=(pattern:number)=>pattern<THRU?pattern+1:0;
export const dry=():Routing=>{const r=new Uint8Array(25);r[0]=r[1]=THRU;return effects(r,0);};
export function effects(r:Uint8Array,o:number):Routing{
  const enable=r[o+8];
  const slot=(i:number):Effect=>({id:effectId(r[o+i]),mix:[enable&(1<<(2*i))?clamp(r[o+2+2*i]/100,0,1):0,
    enable&(2<<(2*i))?clamp(r[o+3+2*i]/100,0,1):0],data:r.slice(o+9+i*8,o+17+i*8)});
  return {slots:[slot(0),slot(1)],serial:!!(enable&16),returns:[r[o+6],r[o+7]]};
}
export function normalizeI3(b:Uint8Array,map:Record<string,number>){
  const r=new Uint8Array(143);r.set(b.slice(0,12));
  r[12]=map[b[12]+256*b[13]]??255;r[14]=map[b[15]+256*b[16]]??255;
  if(r[10]===2){
    const kit=b[12]+256*b[13];
    // i3 kits have a separate namespace. The LM-1 provides four kit slots.
    r[12]=kit<4?kit:kit===8?0:kit%4;
  }
  [13,15,16,17,18].forEach((to,i)=>r[to]=b[[14,17,18,19,20][i]]);
  r[19]=(b[41]&131)|96;r[20]=b[42];r[21]=b[43];r[22]=b[45];
  r.set(b.slice(29,33),23);r[27]=b[33];r[28]=b[47];r[29]=b[34];r[30]=b[35];r[31]=b[36];
  r[32]=b[37];r[33]=b[38];r[34]=b[48];r[36]=b[39];
  for(let i=0;i<2;i++){
    const o=40*i, from=47*i;
    r.set(b.slice(21,29),o+63);
    r.set(b.slice(50+from,82+from),o+71);
  }
  // Foreign effects use a different parameter block. Converted voices start dry.
  r[38]=r[39]=THRU;
  return r;
}
export function programData(bank:Bank,slot:number,map:Record<string,number>={}){
  if(!bank.programs[slot])throw Error('Unknown program slot '+slot);
  const b=bytes(bank.programs[slot]);return bank.model==='i3'?normalizeI3(b,map):b;
}
export function soundFor(r:Uint8Array,osc:number,card:boolean){
  const index=r[12+2*osc];
  return card&&index<100&&(r[11]&(osc?64:16))?index+100:index;
}
export interface Timbre {slot:number; volume:number;pan:number; transpose:number;fine:number;lo:number;hi:number;
  minVel:number;maxVel:number;channel:number; group:number; instrumentPan:boolean;filter:number}
export function timbres(raw:Uint8Array,channel:number):Timbre[]{
  const type=raw[10], count=type===4?8:type===0?1:2, result:Timbre[]=[];
  for(let i=0;i<count;i++){
    const o=36+i*11;
    if(type===4&&(raw[o+10]&16))continue;
    result.push({slot:raw[o],volume:raw[o+1]/99,pan:raw[o+4]&15,transpose:signed(raw[o+2]),
      fine:signed(raw[o+3]),lo:raw[o+6],hi:raw[o+5],minVel:raw[o+8],maxVel:raw[o+7],
      channel:type===4?raw[o+10]&15:channel,group:i,instrumentPan:!!(raw[o+4]&128),filter:raw[o+9]});
  }
  return result;
}
export function drumHit(global:Uint8Array|undefined,kit:number,note:number){
  if(!global)return;
  const start=21+(kit%4)*210;
  // A drum index covers the keys below its assigned top key.
  let best=-1,top=128;
  for(let i=0;i<30;i++){
    const o=start+i*7, key=global[o+1];
    if(global[o]&&key>=note&&key<top){best=o;top=key;}
  }
  if(best<0)return;
  return {sound:'drum:'+global[best],pan:global[best+2], semitones:note-top+signed(global[best+3])*.1,
    gain:clamp(1+signed(global[best+4])/60,0,2),decay:signed(global[best+5])};
}
// Seconds and response curves are perceptual calibrations. Raw parameters survive import.
const majorRatios=[1,16/15,9/8,6/5,5/4,4/3,45/32,3/2,8/5,5/3,9/5,15/8];
const minorRatios=[1,16/15,9/8,6/5,5/4,4/3,45/32,3/2,8/5,5/3,16/9,15/8];
export function scaleCents(global:Uint8Array|undefined,key:number,strike:number){
  if(!global)return 0;
  const type=global[5];
  if(type===4)return clamp(signed(global[7+key%12]),-50,50);
  if(type===2||type===3){
    const pos=(key-(global[6]%12)+12)%12;
    return 1200*Math.log2((type===2?majorRatios:minorRatios)[pos])-100*pos;
  }
  // Equal Temp. 2 specifies random pitch. Its hardware distribution is unmeasured.
  if(type===1){let v=Math.imul(strike+key*193,0x45d9f3b);v=Math.imul(v^(v>>>16),0x45d9f3b);return ((v>>>0)/4294967295-.5)*10;}
  return 0;
}
/** Cutoff units per semitone: the engine's filter table spans ten octaves over 0-99 (filter_lut in native/lm1/voice.c). */
export const CUTOFF_PER_SEMITONE=99/120;
export const egTime=(x:number)=>x<=0?0:.0023*(2**(x/8.9)-1);
const pitchLevel=(v:number)=>signed(v)*12/99;
const lfoRate=(x:number)=>.08*2**(x/12);
function timeTracking(raw:Uint8Array,o:number,k:number,vel:number,stage:number,amp:boolean){
  const at=amp?101:99, base=amp?90:75,center=raw[(amp?87:72)+o];
  let exponent=0;
  for(let j=0;j<2;j++){
    const mask=raw[at+o+j];
    if(mask&(1<<stage)){
      const x=j?(vel-64)/63:(k-center)/48;
      exponent+=x*(mask&(16<<stage)?1:-1)*raw[base+o+j]/32;
    }
  }
  return 2**clamp(exponent,-4,4);
}
export function voiceParams(raw:Uint8Array,osc:number,z:Region,s:Sample,rate:number,key:number,vel:number,
  pan:number,level:number,fine:number,drumSemis:number,drumDecay=0){
  const p=new Float32Array(56),o=osc*40, v=vel/127, panPos=clamp(pan/10,0,1);
  p[0]=z.start??0;p[1]=z.loopStart??0;p[2]=z.loopEnd??0;
  const semi=(z.fixed?0:key-z.root)+12*signed(raw[13+osc*2])+osc*signed(raw[16])+drumSemis;
  p[3]=s.rate/rate*2**((semi+((z.tune??0)+osc*signed(raw[17])+fine)/100)/12);
  const sensitivity=signed(raw[89+o])/99;
  const velocityGain=sensitivity>=0?1-sensitivity*(1-v):1+sensitivity*v;
  // VERIFIED: the key-tracked oscillator level stays within 0-99 (original owner's manual, F4-3 VDA keyboard tracking).
  // HYPOTHESIS: the slope, at most one doubling per four octaves; no hardware recording measures it.
  p[4]=level*(z.gain??1)*Math.min(99,raw[86+o]*2**clamp(signed(raw[88+o])*(key-raw[87+o])/(99*48),-4,2))/99*velocityGain;
  p[5]=pan>10?(pan===13?0:pan===12?.707:1):Math.cos(panPos*Math.PI/2);
  p[6]=pan>10?(pan===11?0:pan===12?.707:1):Math.sin(panPos*Math.PI/2);p[7]=pan>10?2:0;
  p[8]=osc?egTime(raw[18]):0;p[9]=raw[11]&2;
  for(let j=0;j<4;j++){
    p[10+2*j]=egTime(clamp(raw[92+o+2*j]+(j===1?drumDecay:0),0,99))*timeTracking(raw,o,key,vel,j,true);
    p[11+2*j]=j<3?raw[93+o+2*j]/99:0;
    p[18+2*j]=egTime(raw[78+o+2*j])*timeTracking(raw,o,key,vel,j,false);
    p[19+2*j]=signed(raw[79+o+2*j])/99;
  }
  const pitchScale=1+signed(raw[70+o])/99*(v-1),pt=2**((.5-v)*signed(raw[69+o])/32);
  p[26]=pitchLevel(raw[63+o])*pitchScale;
  p.set([egTime(raw[64+o])*pt,pitchLevel(raw[65+o])*pitchScale,egTime(raw[66+o])*pt,0,0,0,
    egTime(raw[67+o])*pt,pitchLevel(raw[68+o])*pitchScale],27);
  // VERIFIED: at cutoff key tracking 0 the cutoff follows the played pitch one to one; "+" tracks more steeply and "-" less
  // (original owner's manual, F2-4). Treating 0 as no tracking closed the filter above the center key: a -88 program
  // fell 50 dB from C3 to C7. VERIFIED: of slopes 1+k*value/99 for k 0.5-4, k=2 matches the supplied EXS piano recordings
  // best with the factory piano (value -58): mean attack correlation 0.986 against 0.866 before (evidence/piano.json).
  // HYPOTHESIS: those recordings come from the original hardware, and the slope is linear in the value across -99..+99.
  p[35]=raw[71+o]+(1+2*signed(raw[73+o])/99)*(key-raw[72+o])*CUTOFF_PER_SEMITONE;
  p[36]=raw[74+o]*(1+(v-1)*signed(raw[77+o])/99);
  const enabled=32<<osc;
  p.set([raw[19]&3,lfoRate(raw[20]),egTime(raw[21]),raw[19]&enabled?raw[22]*.065:0,
    raw[23]&3,lfoRate(raw[24]),egTime(raw[25]),raw[23]&enabled?raw[26]*.48:0,
    signed(raw[32]),signed(raw[27]),signed(raw[29]),signed(raw[31])/99,raw[28]*.06,raw[30]*.5,
    raw[34]*.08,raw[36]*.45,signed(raw[33]),raw[19]&128,raw[23]&128],37);
  return p;
}
