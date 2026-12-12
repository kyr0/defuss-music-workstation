import {bytes, type Bank, type SoundPack, type Region} from './pack';
import {clamp,signed,scaleCents,dry,drumHit,effects,programData,soundFor,timbres,voiceParams,type Timbre} from './lm1/program';
import {EffectRack} from './lm1/effects';
import {Limiter} from './limiter';
import {momentaryLoudness} from './loudness';
interface Core extends WebAssembly.Exports{
  memory:WebAssembly.Memory;__heap_base:WebAssembly.Global;init(rate:number):void; params():number;
  bus_ptr(bus:number):number; active_voices():number; silence():void; silence_channel(ch:number):void;
  silence_group(group:number):void; trigger(ptr:number,frames:number,channels:number,tag:number,ch:number,group:number):void;
  note_off(tag:number):void;controller(ch:number,k:number,value:number):void;render(n:number):void;
}
const CEILING=.98;
/* Gain compensation (human requests 2026-12-12: sounds differed by 34 dB at C4; "all of them should have the same gain").
   The loudest of five single notes, each held from silence through the programmed effects, is brought to TARGET_LUFS of
   momentary loudness (src/loudness.ts) before the master volume. Equal loudness rather than equal peaks, because a
   sustained bright pad and a short pluck with the same peak do not sound equally loud. The limiter catches chords.
   Songs keep their own track balance and are left as mixed. VERIFIED: over the 200 factory programs and combinations the
   median distance from peak to loudness is 8.2-8.8 dB, so -14.5 LUFS puts the median sound's single-note peak at -6 dBFS. */
const TARGET_LUFS=-14.5, REFERENCE_KEYS=[36,48,60,72,84], REFERENCE_VELOCITY=100, REFERENCE_SECONDS=.5, TRIM_LIMIT=16;
interface Part extends Timbre{raw:Uint8Array;card:boolean;global?:Uint8Array;capture?:string;i3?:boolean}
const basic=(channel:number):Timbre=>({slot:0,volume:1,pan:5,transpose:0,fine:0,lo:0,hi:127,minVel:1,maxVel:127,
  channel,group:channel,instrumentPan:true,filter:15});
const captureProgram=()=>{
  const r=new Uint8Array(143);r[32]=2;r[71]=99;r[86]=99;r[89]=65;r[93]=99;r[95]=99;r[97]=99;r[98]=46;return r;
};
export class Workstation{
  readonly rate:number; readonly pack:SoundPack;
  bank?:Bank; mode:'program'|'combi'|'capture'|'multi'='program'; selected=0;
  rack:EffectRack; master=.66; cutoffOffset=0; releaseScale=1; lastMissingSound=''; compensation=false;
  /** Off in the AudioWorklet: there a worker measures (applyTrim), because a 20-36 ms measurement on the audio thread drops audio. */
  measureInline=true;
  private core:Core; private samplesBase:number; private params:Float32Array; private buses:Float32Array[];
  private parts:Part[]=[]; private receiveChannel=0;private tag=0;private held=new Map<number,number[]>();
  private vol=new Float32Array(16).fill(1);private expression=new Float32Array(16).fill(1);
  private limiter:Limiter;private frame=new Float64Array(4);private last=new Float64Array(4);private gap=new Float64Array(4);private join=0;private joining=-1;private trim=1;private applied=1;private smooth:number;private trims=new Map<string,number>();private selection='';
  private bankMsb=new Uint8Array(16);private internal?:Bank;private card?:Bank; private global?:Uint8Array;private systemGlobal?:Uint8Array;
  constructor(wasm:WebAssembly.Module,pack:SoundPack,rate=48000){
    if(!Number.isInteger(rate)||rate<8000||rate>192000)throw Error('Unsupported render rate');
    this.rate=rate;this.pack=pack;this.limiter=new Limiter(rate,CEILING);this.smooth=1-Math.exp(-1/(.01*rate));this.core=new WebAssembly.Instance(wasm,{math:{exp:Math.exp,exp2:(x:number)=>2**x}}).exports as Core;
    const c=this.core;
    this.samplesBase=(Number(c.__heap_base.value)+7)&~7;
    const extra=Math.ceil((this.samplesBase+pack.pcm.byteLength-c.memory.buffer.byteLength)/65536);
    if(extra>0)c.memory.grow(extra);
    new Int16Array(c.memory.buffer,this.samplesBase,pack.pcm.length).set(pack.pcm);
    c.init(rate);this.params=new Float32Array(c.memory.buffer,c.params(),72);
    this.buses=[0,1,2,3].map(i=>new Float32Array(c.memory.buffer,c.bus_ptr(i),256));
    this.rack=new EffectRack(dry(),rate);
    this.internal=pack.meta.banks.find(b=>b.label.toLowerCase()==='lm1preld')??pack.meta.banks.find(b=>b.model==='lm1'&&b.programs.length);
    if(this.internal?.globalData)this.systemGlobal=bytes(this.internal.globalData);
    this.card=pack.meta.banks.find(b=>b.model==='lm1-card');
    const start=this.internal??pack.meta.banks.find(b=>b.programs.length);
    if(start)this.selectProgram(start.id,0);
    else if(Object.keys(pack.meta.sounds).length)this.selectSound(pack.meta.sounds.capture?'capture':Object.keys(pack.meta.sounds)[0]);
  }
  get activeVoices(){return this.core.active_voices();}
  /** Output delay in frames: the limiter's look-ahead (about 1 ms). Live and offline renders share it. */
  get latency(){return this.limiter.latency;}
  private resolve(id:string){const bank=this.pack.meta.banks.find(b=>b.id===id);if(!bank)throw Error('Unknown bank '+id);return bank;}
  private reset(){this.core.silence();this.held.clear();}
  /** Silences everything at once, without the 5 ms join of a selection. */
  panic(){
    this.reset();this.joining=-1;
    const previous=this.rack;
    this.rack=new EffectRack(previous.route,this.rate);
    this.rack.bypass=previous.bypass;
  }
  setGlobalBank(id:string){const b=this.resolve(id);if(!b.globalData)throw Error('Bank has no global data');this.global=bytes(b.globalData);this.trims.clear();}
  private part(bank:Bank,slot:number,t:Timbre):Part{
    const label=bank.label.toLowerCase();
    const gm=label.includes('_gm')?this.pack.meta.banks.find(b=>b.label.toLowerCase()==='gm_glo'):undefined;
    const raw=programData(bank,slot,this.pack.meta.i3Map);
    let global=bank.globalData??gm?.globalData??this.internal?.globalData;
    if(!bank.globalData&&!gm&&global&&raw[10]===2){
      const kit=bytes(global).subarray(21+(raw[12]%4)*210);
      if(!Array.from({length:30},(_,i)=>kit[7*i]).some(Boolean))
        global=this.pack.meta.banks.find(b=>b.label.toLowerCase()==='lm1_all')?.globalData??global;
    }
    return {...t,raw,card:bank.model==='lm1-card',i3:bank.model==='i3',global:global?bytes(global):undefined};
  }
  selectProgram(id:string,slot:number,ch=0){
    const b=this.resolve(id),p=this.part(b,slot,basic(ch));
    this.reset();this.bank=b;this.selected=slot;this.receiveChannel=ch;this.mode='program';this.parts=[p];
    this.rack=new EffectRack(effects(p.raw,38),this.rate);this.selectionChanged('program:'+id+':'+slot);
  }
  selectSound(key:string){
    if(!this.pack.meta.sounds[key])throw Error('Unknown multisound '+key);
    this.reset();this.mode='capture';this.bank=undefined;this.selected=0;
    this.parts=[{...basic(0),raw:captureProgram(),card:false,capture:key}];this.receiveChannel=0;
    this.rack=new EffectRack(dry(),this.rate);this.selectionChanged('sound:'+key);
  }
  selectCombi(id:string,slot:number,internalId?:string,cardId?:string,ch=0){
    const bank=this.resolve(id);
    if(!bank.combis[slot])throw Error('Unknown combination slot');
    const raw=bytes(bank.combis[slot]);
    const peer=bank.label.toLowerCase().includes('gmmix')?this.pack.meta.banks.find(b=>b.label.toLowerCase()==='lm1_gmmix'):undefined;
    const internal=internalId?this.resolve(internalId):bank.model!=='lm1-card'&&bank.programs.length?bank:peer??this.internal;
    const card=cardId?this.resolve(cardId):this.card;
    const parts:Part[]=[];
    for(const t of timbres(raw,ch)){
      const b=t.slot>=100?card:internal;
      if(!b||!b.programs[t.slot%100])throw Error('Unresolved '+(t.slot>=100?'card':'internal')+' program '+t.slot%100);
      parts.push(this.part(b,t.slot%100,t));
    }
    this.reset();this.parts=parts;this.bank=bank;this.selected=slot;this.receiveChannel=ch;this.mode='combi';this.rack=new EffectRack(effects(raw,11),this.rate);
    this.selectionChanged(['combi',id,slot,internal?.id,card?.id].join(':'));
  }
  setMulti(id:string,slots:number[],channels?:number[],levels?:number[],pans?:number[],transpose?:number[],detune?:number[]){
    if(slots.length>8||slots.length<1)throw Error('Expected 1 to 8 tracks');
    if(slots.some(n=>!Number.isInteger(n)||n<0||n>199||n>=100&&!this.card))throw Error('Unresolved track program');
    const bank=this.resolve(id),parts=slots.map((slot,i)=>this.part(slot>=100&&this.card?this.card:bank,slot%100,
      {...basic(channels?.[i]??i),group:i,volume:levels?.[i]??1,pan:pans?.[i]??5,
        transpose:transpose?.[i]??0,fine:detune?.[i]??0}));
    this.reset();this.bank=bank;this.mode='multi';this.parts=parts;this.rack=new EffectRack(dry(),this.rate);this.selectionChanged('');
  }
  /** Turns gain compensation on or off. Measuring a sound the first time silences it, like selecting it. */
  setCompensation(on:boolean){this.compensation=on;this.compensate();}
  /** The current sound's identity for gain compensation ('' for a song), and its compensation gain once known. */
  get selectionKey(){return this.selection;}
  get gainTrim(){return this.trims.get(this.selection)??1;}
  /** The compensation gain applied to the output now (it ramps towards gainTrim). */
  get appliedGain(){return this.applied;}
  /** Stores a gain measured elsewhere for a sound; the current sound ramps to it over about 10 ms. */
  applyTrim(selection:string,trim:number){
    if(!Number.isFinite(trim)||trim<=0)return;
    this.trims.set(selection,trim);if(selection===this.selection)this.compensate(false);
  }
  /* A selection drops the voices and replaces the effects, so the output would step from its last value to the new
     program's (human report 2026-12-13: switching presets while a sound plays crackled). The step is added back and
     faded out over 5 ms, like the shortest release; why not fade the old voices and effects instead: their tails would
     pass through the new program's effects, or need a second effect rack running until they decay. */
  private selectionChanged(selection:string){this.selection=selection;this.joining=0;this.compensate(true);}
  /** A selection has silenced the voices, so its gain applies at once; a later change ramps. */
  private compensate(selected=false){
    let trim=1;
    if(this.compensation&&this.selection){
      const known=this.trims.get(this.selection);
      if(known!==undefined)trim=known;
      else if(this.measureInline){trim=this.measure();this.trims.set(this.selection,trim);}
    }
    this.trim=trim;if(selected)this.applied=trim;
  }
  /** The gain that brings the loudest reference note to TARGET_LUFS, from the stereo output before master volume and limiter. */
  private measure(){
    const {route,bypass}=this.rack,frames=Math.round(REFERENCE_SECONDS*this.rate),[l,r]=this.buses;
    const left=new Float32Array(frames),right=new Float32Array(frames);let loudest=-Infinity;
    for(const key of REFERENCE_KEYS){
      this.reset();this.rack=new EffectRack(route,this.rate);this.noteOn(key,REFERENCE_VELOCITY,this.receiveChannel);
      for(let i=0;i<frames;i+=256){
        const n=Math.min(256,frames-i);this.core.render(n);this.rack.process(this.buses,n);
        left.set(l.subarray(0,n),i);right.set(r.subarray(0,n),i);
      }
      loudest=Math.max(loudest,momentaryLoudness([left,right],this.rate));
    }
    this.reset();this.rack=new EffectRack(route,this.rate);this.rack.bypass=bypass;
    return Number.isFinite(loudest)?clamp(10**((TARGET_LUFS-loudest)/20),1/TRIM_LIMIT,TRIM_LIMIT):1;
  }
  noteOn(key:number,velocity:number,ch=0){
    if(!Number.isInteger(key)||!Number.isInteger(ch)||ch<0||ch>15||key<0||key>127)return;
    if(velocity<=0){this.noteOff(key,ch);return;}
    const vel=clamp(Math.round(velocity),1,127),tag=++this.tag;
    const voiceKey=ch*128+key;const tags=this.held.get(voiceKey)??[];
    tags.push(tag);this.held.set(voiceKey,tags);
    for(const part of this.parts){
      if(part.channel!==ch||key<part.lo||key>part.hi||vel<part.minVel||vel>part.maxVel)continue;
      const global=this.global??part.global, raw=part.raw;
      const tuning=this.global??(part.card?this.systemGlobal:part.global);
      const note=clamp(key+part.transpose+(tuning?signed(tuning[1]):0),0,127);
      const drum=raw[10]===2?drumHit(global,raw[12],note):undefined;
      if(raw[10]===2&&!drum)continue;
      if(raw[11]&1)this.core.silence_group(part.group);
      for(let osc=0;osc<(raw[10]===1?2:1);osc++){
        const wave=soundFor(raw,osc,part.card);
        const sound=part.capture??drum?.sound??(part.i3&&wave>=161&&wave<=249?'drum:'+(wave-160):String(wave));
        const zones=this.pack.meta.sounds[sound];
        if(!zones){this.lastMissingSound=sound;continue;}
        const pitched=clamp(note+12*signed(raw[13+2*osc])+osc*signed(raw[16]),0,127);
        const z=zones.find((r:Region)=>pitched>=r.lo&&pitched<=r.hi&&vel>=(r.velLo??1)&&vel<=(r.velHi??127));
        if(!z)continue;
        const s=this.pack.meta.samples[z.sample], pan=drum&&part.instrumentPan?drum.pan:part.pan;
        const p=voiceParams(raw,osc,z,s,this.rate,note,vel,pan,part.volume*(drum?.gain??1),
          part.fine+(tuning?signed(tuning[0]):0)+scaleCents(tuning,note,tag),drum?.semitones??0,drum?.decay);
        p[35]+=this.cutoffOffset;p[16]*=this.releaseScale;
        this.params.set(p);this.params[56]=part.capture?1:0;this.params[57]=part.filter;
        this.core.trigger(this.samplesBase+2*s.offset,s.frames,s.channels,tag,ch,part.group);
      }
    }
  }
  noteOff(key:number,ch=0){
    const k=ch*128+key,t=this.held.get(k);if(!t?.length)return;
    this.core.note_off(t.shift()!);if(!t.length)this.held.delete(k);
  }
  midi(msg:ArrayLike<number>){
    const status=msg[0]??0,ch=status&15,a=msg[1]??0,b=msg[2]??0,op=status>>4,c=this.core;
    if(op<8||op>14||msg.length<(op===12||op===13?2:3)||a<0||a>127||b<0||b>127)return;
    if(op===9){if(b)this.noteOn(a,b,ch);else this.noteOff(a,ch);}
    else if(op===8)this.noteOff(a,ch);
    else if(op===14){const v=a+128*b-8192;c.controller(ch,0,v/(v<0?8192:8191));}
    else if(op===13)c.controller(ch,3,a/127);
    else if(op===12&&a<100&&this.bank){
      if(this.mode==='combi'&&ch===this.receiveChannel){if(this.bank.combis[a])this.selectCombi(this.bank.id,a,undefined,undefined,ch);}
      else{
        const bank=this.bankMsb[ch]===1&&this.card?this.card:this.bank;
        if(!bank.programs[a])return;
        if(this.mode==='program'&&this.parts[0]?.channel===ch)this.selectProgram(bank.id,a,ch);
        if(this.mode==='multi'||this.mode==='combi')for(const p of this.parts)if(p.channel===ch&&(p.filter&1))Object.assign(p,this.part(bank,a,p));
      }
    }else if(op===11){
      if(a===0)this.bankMsb[ch]=b;
      else if(a===1)c.controller(ch,1,b/127);
      else if(a===2||a===74)c.controller(ch,2,a===2?b/127:(b-64)/63);
      else if(a===7||a===11){(a===7?this.vol:this.expression)[ch]=b/127;c.controller(ch,4,this.vol[ch]*this.expression[ch]);}
      else if(a===10)c.controller(ch,5,(b-64)/(b<64?64:63));
      else if(a===64)c.controller(ch,6,b>=64?1:0);
      else if(a===120||a===123){
        if(a===120)c.silence_channel(ch);
        for(const [k,t] of this.held)if((k>>7)===ch){if(a===123)for(const id of t)c.note_off(id);this.held.delete(k);}
      }else if(a===121){this.expression[ch]=1;for(const k of [0,1,2,3,5,6])c.controller(ch,k,0);c.controller(ch,4,this.vol[ch]);}
    }
  }
  render(left:Float32Array,right:Float32Array,offset=0,count=left.length-offset,aux?:[Float32Array,Float32Array]){
    if(!Number.isInteger(offset)||!Number.isInteger(count)||offset<0||count<0||
       offset+count>Math.min(left.length,right.length,aux?.[0].length??Infinity,aux?.[1].length??Infinity))throw Error('Invalid render range');
    for(let i=0;i<count;i+=256){
      const n=Math.min(256,count-i);this.core.render(n);this.rack.process(this.buses,n);
      const [b0,b1,b2,b3]=this.buses,o=this.frame;
      for(let j=0;j<n;j++){
        if(this.applied!==this.trim)this.applied=Math.abs(this.trim-this.applied)<1e-6?this.trim:this.applied+(this.trim-this.applied)*this.smooth;
        const m=this.master*this.applied,x=this.last,g=this.gap;
        let l=b0[j]*m,r=b1[j]*m,al=aux?b2[j]*m:0,ar=aux?b3[j]*m:0;
        if(this.joining===0){g[0]=x[0]-l;g[1]=x[1]-r;g[2]=x[2]-al;g[3]=x[3]-ar;this.join=Math.max(1,Math.round(this.rate*.005));}
        if(this.joining>=0){
          const k=(1-this.joining/this.join)**2;l+=g[0]*k;r+=g[1]*k;al+=g[2]*k;ar+=g[3]*k;
          if(++this.joining>=this.join)this.joining=-1;
        }
        x[0]=l;x[1]=r;x[2]=al;x[3]=ar;
        // VERIFIED: chords peaked at 2.16x full scale, which the audio destination hard-clips into a crackle. The look-ahead
        // limiter keeps peaks under the ceiling with ramped gain; below the ceiling the gain stays exactly 1.
        this.limiter.push(l,r,al,ar,o);
        const at=offset+i+j;left[at]=o[0];right[at]=o[1];
        if(aux){aux[0][at]=o[2];aux[1][at]=o[3];}
      }
    }
  }
}
