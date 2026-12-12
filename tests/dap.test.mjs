// The LM-1 multisound producer driven by defuss-audio-processors, its real host (requested 2026-12-12: "make it easy for
// defuss-audio-processors to integrate this as a producer module"; multisounds only, through DAP's recording input).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defineProcessor} from 'defuss-audio-processors';
import {lm1Spec,lm1Recording,lm1Capacity,lm1Sounds} from '../dist/dap.js';
import {readPack} from '../dist/index.js';

const RATE=48000, pack=readPack(Uint8Array.from(readFileSync(new URL('../assets/libre.dmw',import.meta.url))).buffer);
const lm1=defineProcessor(lm1Spec), sample=lm1Recording(pack,RATE), capacity=lm1Capacity(sample,RATE);
const SINE=lm1Sounds(pack).findIndex(s=>s.key==='99');
/** MIDI messages at frames, as a DAP host applies the spec's map. */
const midi=(...messages)=>messages.flatMap(([frame,data])=>lm1Spec.midi(data).map(c=>({frame,...c})));
const play=(events,frames,params={})=>lm1.render({sampleRate:RATE,frames,sample,capacity,params,events});
/** Frequency from the positive zero crossings of a stretch, interpolated between samples. */
function frequency(x,from,to){
  const t=[];for(let i=from+1;i<to;i++)if(x[i-1]<0&&x[i]>=0)t.push(i-1+x[i-1]/(x[i-1]-x[i]));
  return (t.length-1)*RATE/(t.at(-1)-t[0]);
}
const peak=(x,from=0,to=x.length)=>{let p=0;for(let i=from;i<to;i++)p=Math.max(p,Math.abs(x[i]));return p;};

test('the producer module imports nothing and exports the processor ABI', async()=>{
  const m=await lm1.load();
  assert.deepEqual(WebAssembly.Module.imports(m),[]);
  const names=WebAssembly.Module.exports(m).map(e=>e.name);
  for(const n of ['dap_init','dap_set','dap_process','dap_sample_buffer','dap_sample_load'])assert.ok(names.includes(n),n);
});

test('MIDI notes play the selected multisound at their pitch, in stereo', async()=>{
  const [l,r]=await play(midi([0,[0xc0,SINE]],[0,[0x90,69,100]],[24000,[0x80,69,0]],[24000,[0x90,81,100]]),48000,{release:.05});
  assert.ok(Math.abs(frequency(l,4800,19200)-440)<.5,'A4 at 440 Hz');
  assert.ok(Math.abs(frequency(l,28800,43200)-880)<1,'A5 at 880 Hz');
  assert.ok(peak(l,4800,19200)>.1&&Math.abs(peak(l,4800,19200)-peak(r,4800,19200))<1e-6,'centred');
});

test('note-off releases over the release time, and all-notes-off silences', async()=>{
  const [l]=await play(midi([0,[0xc0,SINE]],[0,[0x90,60,100]],[9600,[0x80,60,0]]),48000,{release:.1});
  assert.ok(peak(l,4800,9600)>.1);assert.ok(peak(l,9600+4800+512)<1e-6,'silent after the release');
  const [x]=await play(midi([0,[0xc0,SINE]],[0,[0x90,60,100]],[0,[0x90,64,100]],[9600,[0xb0,123,0]]),48000,{release:.1});
  assert.ok(peak(x,9600+4800+512)<1e-6,'CC 123 releases every note');
});

test('a zero velocity strikes nothing', async()=>{
  const [l]=await play([{frame:0,param:'sound',value:SINE},{frame:0,param:'noteOn',value:0}],9600);
  assert.equal(peak(l),0);
});

test('a recording that is not a collection, or larger than the capacity, is refused', async()=>{
  const bad={sampleRate:RATE,channels:[new Float32Array(64)]};
  await assert.rejects(lm1.render({sampleRate:RATE,frames:256,sample:bad,capacity:1}),/rejected/);
  await assert.rejects(lm1.render({sampleRate:RATE,frames:256,sample,capacity:capacity*.99}),/capacity/);
});
