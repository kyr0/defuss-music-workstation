/** The LM-1 as a defuss-audio-processors producer: a multisound player (requested 2026-12-12, "the smallest change;
 * multisound only", its collection through DAP's recording input). `lm1Spec` is the processor description a DAP host
 * turns into a processor with its own `defineProcessor`; `lm1Recording` turns a collection (a DMW1 pack) into the
 * recording the host loads, and `lm1Capacity` gives the capacity that recording needs. This module imports nothing of
 * defuss-audio-processors, so the host's single copy runs it, as defuss-drum-machine's `dap` entry does.
 *
 * The module (engines/lm1-dap.wasm, native/lm1/dap.c) plays one multisound of the collection at a time, 16 voices.
 * Parameters set the sound and its envelope, filter, tuning and pan for the next note; level, bend and the damper act at
 * once. Notes arrive as parameter writes: `key`, then `noteOn` with a velocity (1 to 127; a write of 0 does nothing, as
 * with the drum machines' triggers) or `noteOff` 1. The MIDI map writes them from note messages on any channel; a program
 * change selects the sound, CC 7 sets the level, CC 64 the damper, CC 120 and 123 release every note.
 * Programs and effects stay in the workstation: a DAP rack puts its own effects after a producer.
 * VERIFIED: tests/dap.test.mjs renders it through defuss-audio-processors 0.2.1. */
import type {SoundPack} from './pack';

/** One parameter, as defuss-audio-processors' ParamSpec has it. */
export interface DapParam {readonly name:string; readonly default:number; readonly min:number; readonly max:number; readonly unit?:string}
/** A parameter change one MIDI message makes (defuss-audio-processors' MidiChange). */
export interface DapMidiChange {readonly param:string; readonly value:number}
/** A processor description (defuss-audio-processors' ProcessorSpec) for its `defineProcessor`. */
export interface DapSpec {
  readonly name:string; readonly wasm:URL; readonly inputs:0; readonly outputs:2; readonly params:readonly DapParam[];
  readonly capacity:{readonly name:string; readonly default:number; readonly max:number};
  readonly midi:(data:ArrayLike<number>)=>readonly DapMidiChange[];
}
/** A recording as defuss-audio-processors takes one: planar float32 channels at a sample rate. */
export interface DapRecording {readonly sampleRate:number; readonly channels:readonly Float32Array[]}

const param=(name:string,value:number,min:number,max:number,unit?:string):DapParam=>({name,default:value,min,max,...(unit?{unit}:{})});
/** In the order of native/lm1/dap.c, whose ranges and defaults these repeat. */
const PARAMS:DapParam[]=[param('sound',0,0,255),param('level',.7,0,1),param('attack',0,0,10,'s'),param('decay',0,0,20,'s'),
  param('sustain',1,0,1),param('release',.3,0,10,'s'),param('cutoff',99,0,99),param('transpose',0,-24,24,'st'),
  param('tune',0,-100,100,'ct'),param('sensitivity',.66,0,1),param('bendRange',2,0,12,'st'),param('pan',0,-1,1),
  param('key',60,0,127),param('noteOn',0,0,127),param('noteOff',0,0,1),param('bend',0,-1,1),param('damper',0,0,1),
  param('allOff',0,0,1)];

function midi(data:ArrayLike<number>):DapMidiChange[]{
  const status=data[0]??0,type=status&0xf0,a=data[1]??-1,b=data[2]??0;
  if(!(a>=0&&a<128)||!(b>=0&&b<128))return [];
  if(type===0x90&&b>0)return [{param:'key',value:a},{param:'noteOn',value:b}];
  if(type===0x80||type===0x90)return [{param:'key',value:a},{param:'noteOff',value:1}];
  if(type===0xe0){const v=a+128*b-8192;return [{param:'bend',value:v/(v<0?8192:8191)}];}
  if(type===0xc0)return [{param:'sound',value:a}];
  if(type===0xb0){
    if(a===7)return [{param:'level',value:b/127}];
    if(a===64)return [{param:'damper',value:b>=64?1:0}];
    if(a===120||a===123)return [{param:'allOff',value:1}];
  }
  return [];
}

export const lm1Spec:DapSpec={name:'lm1',wasm:new URL('../engines/lm1-dap.wasm',import.meta.url),inputs:0,outputs:2,
  params:PARAMS,capacity:{name:'collection',default:0,max:7200},midi};

/** The collection's multisounds in the order the `sound` parameter counts them: numbered ones, then drums, then others. */
export function lm1Sounds(pack:SoundPack):{key:string;name:string}[]{
  const rank=(k:string)=>/^\d+$/.test(k)?[0,Number(k)]:/^drum:\d+$/.test(k)?[1,Number(k.slice(5))]:[2,0];
  return Object.keys(pack.meta.sounds).sort((x,y)=>{const a=rank(x),b=rank(y);return a[0]-b[0]||a[1]-b[1]||(x<y?-1:x>y?1:0);})
    .map(key=>({key,name:pack.meta.soundNames[key]??key}));
}

const MAGIC=1213, HEADER=8, ZONE=16, EXACT=2**24;
/** The recording that carries a collection into the module: a header, the zone table and the PCM, one float channel. */
export function lm1Recording(pack:SoundPack,sampleRate=48000):DapRecording{
  const sounds=lm1Sounds(pack);
  if(!sounds.length||sounds.length>256)throw RangeError('lm1Recording: a collection of 1 to 256 multisounds');
  const zones=sounds.flatMap(s=>pack.meta.sounds[s.key]!);
  if(zones.length>8192)throw RangeError('lm1Recording: more than 8192 zones');
  const table=HEADER+2*sounds.length+ZONE*zones.length,out=new Float32Array(table+pack.pcm.length);
  out.set([MAGIC,1,sounds.length,zones.length]);
  let at=HEADER,first=0;
  for(const s of sounds){const n=pack.meta.sounds[s.key]!.length;out[at++]=first;out[at++]=n;first+=n;}
  for(const z of zones){
    const s=pack.meta.samples[z.sample]!;
    const row=[Math.floor(s.offset/4096),s.offset%4096,s.frames,s.channels,s.rate,z.root,z.lo,z.hi,z.velLo??1,z.velHi??127,
      z.start??0,z.loopStart??0,z.loopEnd??0,z.fixed?1:0,z.tune??0,z.gain??1];
    // float32 holds whole numbers exactly up to 2^24; the PCM offset, the one value past that, is split in two.
    if(row.slice(2,13).some(v=>v>=EXACT))throw RangeError('lm1Recording: a sample longer than 2^24 frames');
    out.set(row,at);at+=ZONE;
  }
  for(let i=0;i<pack.pcm.length;i++)out[table+i]=pack.pcm[i]!/32768;
  return {sampleRate,channels:[out]};
}

/** Seconds of capacity the module needs for `recording` at `sampleRate`: the smallest float32 number of seconds whose
 * frames, ceil(seconds * sampleRate), hold the recording, as defuss-audio-processors' sampleCapacity computes it. */
export function lm1Capacity(recording:DapRecording,sampleRate:number):number{
  const frames=recording.channels[0]?.length??0,rate=Math.fround(sampleRate);
  let seconds=Math.fround(frames/rate);
  if(seconds*rate<frames)seconds=Math.fround(seconds*(1+2**-23));
  return seconds;
}
