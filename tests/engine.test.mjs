import test from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {open,contents,select} from '../scripts/render.mjs';
import {readPack,nameOf,readMidi,framesFromTicks,renderEvents,encodeWav,EffectRack,dry,effects,effectNames,pianoPhrase,timbres,normalizeI3,Workstation,voiceParams,CUTOFF_PER_SEMITONE,momentaryLoudness,Limiter} from '../dist/index.js';
import {renderTrack} from '../integration/defuss-daw/track.mjs';
const sr=32000, path=new URL('../assets/libre.dmw',import.meta.url), wasm=new WebAssembly.Module(contents(new URL('../engines/lm1.wasm',import.meta.url)));
const pack=readPack(contents(path));
const engine=(rate=sr)=>new Workstation(wasm,pack,rate);
const energy=a=>Math.sqrt(a.reduce((v,x)=>v+x*x,0)/a.length);
const max=a=>a.reduce((v,x)=>Math.max(v,Math.abs(x)),0);
const note=(d,n=60,v=96,frames=8192)=>{const a=new Float32Array(frames),b=new Float32Array(frames);d.noteOn(n,v);d.render(a,b);return a;};
test('real PCM, program modes, offline stereo and encoded WAV header',()=>{
  const d=engine(),b=pack.meta.banks[0];assert.equal(nameOf(b.programs[0]),'Hammer 8ft');
  assert.equal(pack.meta.sounds['0'].length,45);
  for(const z of pack.meta.sounds['0'])assert.ok(pack.meta.samples[z.sample].frames>12000);
  for(let i=0;i<b.programs.length;i++){d.selectProgram('studio',i);const y=note(d,i===10?38:60);assert.ok(energy(y)>1e-4,nameOf(b.programs[i]));}
  d.selectCombi('studio',0);d.noteOn(65,100);assert.equal(d.activeVoices,2);
  d.selectSound('0');const y=note(d);const buf=encodeWav(y,y,sr);
  assert.equal(new DataView(buf.buffer).getUint32(40,true),4*y.length);assert.ok(max(y)<1);
  assert.throws(()=>readPack(new ArrayBuffer(6)));assert.throws(()=>d.selectSound('missing'));assert.throws(()=>d.selectProgram('studio',123));
});
test('pitch, 3 velocity layers, release and damper',()=>{
  const levels=[];for(const v of [30,70,118]){const d=engine();d.rack.bypass=true;levels.push(energy(note(d,69,v)));}
  assert.ok(levels[2]>levels[1]*1.25&&levels[1]>levels[0]*1.25,levels);
  const d=engine();d.selectSound('99');const x=note(d,69,100,8000);
  let crossings=0;for(let i=1001;i<7401;i++)if(x[i-1]<0&&x[i]>=0)crossings++;assert.ok(Math.abs(crossings*sr/6400-440)<5);
  d.midi([176,64,127]);d.noteOff(69);d.render(x,x.slice());assert.equal(d.activeVoices,1);
  d.midi([176,64,0]);const a=new Float32Array(sr*2);d.render(a,a.slice());assert.equal(d.activeVoices,0);
  assert.equal(energy(a.subarray(-1024)),0);
});
test('voice budget, repeated notes, sample-frame ordering, deterministic partitioning',()=>{
  const d=engine();d.selectProgram('studio',8);for(let n=40;n<58;n++)d.noteOn(n,90);assert.equal(d.activeVoices,16);
  d.rack.bypass=true;d.panic();assert.equal(d.activeVoices,0);assert.equal(d.rack.bypass,true);
  d.selectSound('99');d.noteOn(64,80);d.noteOn(64,90);d.noteOff(64);const x=new Float32Array(sr);d.render(x,x.slice());
  assert.equal(d.activeVoices,1);d.midi([176,120,0]);assert.equal(d.activeVoices,0);
  const d1=engine(),d2=engine();d1.noteOn(60,100);d2.noteOn(60,100);
  const y=new Float32Array(3017),z=y.slice(),a=y.slice(),b=y.slice();d1.render(y,z);for(let j=0;j<a.length;j+=67)d2.render(a,b,j,Math.min(67,a.length-j));
  assert.deepEqual(y,a);assert.deepEqual(z,b);
  const r=renderEvents(engine(),[{frame:271,data:[144,60,100]}],3000);assert.equal(max(r.left.subarray(0,271)),0);assert.ok(max(r.left)>0);
});
test('DAW clip adapter, MIDI channels, multi program change, panic and pitch bend',()=>{
  const ev=pianoPhrase(sr),r=renderTrack({wasm,pack,rate:sr,bank:'studio',events:ev,frames:sr});assert.ok(energy(r.left)>.001);
  const d=engine();d.setMulti('studio',[0,5],[0,3]);d.midi([147,45,100]);assert.equal(d.activeVoices,1);
  for(const msg of [[227,127,127],[211,55],[179,1,88],[179,74,55],[179,7,80],[179,10,26],[179,11,65],[179,121,0],[195,2],[179,123,0],[179,120,0]])d.midi(msg);
  assert.equal(d.activeVoices,0);assert.throws(()=>d.setMulti('studio',[120]));assert.throws(()=>d.setMulti('studio',[]));
  d.selectProgram('studio',1);d.midi([192,5]);assert.equal(d.selected,5);d.midi([144,61,0]);assert.equal(d.activeVoices,0);
});
test('real effect implementations, routes, XY modulation, dual algorithms and finite tails',()=>{
  for(let id=0;id<=33;id++){
    const route=dry(),p=route.slots[0];p.id=id;p.mix=[.6,.8];p.data.set([25,45,14,45,28,0,4,3]);if(id===10||id>=26)p.data[1]=0;
    route.serial=!!(id%2);route.returns=[50,80];
    const fx=new EffectRack(route,sr),b=Array.from({length:4},()=>new Float32Array(8000));for(const c of b)c[0]=.3;
    fx.process(b,8000);for(const c of b)assert.ok(Number.isFinite(energy(c))&&max(c)<10);
    if([1,4,7,10,26].includes(id))assert.ok(max(b[0].subarray(2))>0,'tail '+id);
  }
});
test('effect delay lines stay finite when a tap lands on the buffer edge',()=>{
  // VERIFIED: the factory Piano 16' route (Early reflections 3 into Hall 1) turned its right channel to NaN at 48 kHz
  // after 5,480 frames, where a tap's delay put the read position a rounding error below zero.
  const noise=n=>{const a=new Float32Array(n);let s=7;for(let i=0;i<n;i++){s=Math.imul(s,1103515245)+12345|0;a[i]=(s>>>16)/65536-.5;}return a;};
  for(const rate of [44100,48000])for(let id=1;id<=33;id++)for(const time of [0,10,37,70]){
    const route=dry(),p=route.slots[0];p.id=id;p.mix=[1,1];p.data.set([time,0,48,14,5,0,3,4]);
    route.slots[1].id=1;route.slots[1].mix=[.19,.19];route.slots[1].data.set([26,0,40,30,46,0,0,253]);route.serial=true;
    const n=rate,fx=new EffectRack(route,rate),b=[noise(n),noise(n),new Float32Array(n),new Float32Array(n)];
    fx.process(b,n);
    for(const c of b.slice(0,2))assert.ok(c.every(Number.isFinite),`effect ${id} time ${time} at ${rate} Hz`);
  }
});
test('a stolen voice fades out instead of stopping at once',()=>{
  // The 17th note steals the oldest of 16 sounding voices. held + alone - both isolates what the steal removed.
  const rate=48000,at=4800,after=2400,keys=Array.from({length:16},(_,i)=>40+i);
  // A low master volume keeps the output limiter idle, so the renders add up linearly.
  const run=(held,extra)=>{const d=engine(rate);d.master=.05;d.selectSound('0');for(const k of held)d.noteOn(k,100);
    const l=new Float32Array(at+after),r=l.slice();d.render(l,r,0,at);if(extra)d.noteOn(70,100);d.render(l,r,at,after);return l;};
  const both=run(keys,true),held=run(keys,false),alone=run([],true),oldest=run([keys[0]],false);
  const removed=Array.from({length:after},(_,i)=>held[at+i]+alone[at+i]-both[at+i]);
  // An instant cut removes the oldest voice's whole signal at once (ratio 1); a fade removes a small part at first.
  const own=max(oldest.subarray(at,at+16)),cut=max(removed.slice(0,16));
  assert.ok(own>1e-3,'the stolen voice was audible');
  assert.ok(cut<.3*own,`the stolen voice stopped within 16 frames: ${cut} of ${own}`);
  // After the fade, exactly the oldest voice is missing and nothing else changed.
  assert.ok(removed.slice(960).every((v,i)=>Math.abs(v-oldest[at+960+i])<1e-5),'only the oldest voice was removed');
});
test('output peaks stay under full scale and quieter output is unchanged',()=>{
  // VERIFIED: six-note chords on 16 factory programs peaked up to 2.16 full scale, which the audio destination hard-clips.
  const chord=master=>{const d=engine();d.master=master;const l=new Float32Array(16000),r=l.slice();
    for(const k of [48,52,55,60,64,67])d.noteOn(k,127);d.render(l,r);return [l,r];};
  const [l,r]=chord(12),peak=Math.max(max(l),max(r));
  assert.ok(peak<=.98+1e-6&&peak>.9,'limited peak '+peak);
  const [a,b]=chord(.1),[c,e]=chord(.2);
  assert.ok(Math.max(max(c),max(e))<.98);
  assert.ok(a.every((v,i)=>2*v===c[i])&&b.every((v,i)=>2*v===e[i]),'gain below the ceiling is exactly the master volume');
});
test('effect type bytes follow the LM-1 MIDI implementation: 00-20 hex are effects 1-33, 21 hex is Thru',()=>{
  // VERIFIED: the original owner's manual, effect parameter table *11. Its Cross Delay example (L180 R360 F+80 HD10) is
  // stored in factory banks under type byte 10, so byte n is effect n+1.
  const record=(a,b)=>{const r=new Uint8Array(25);r[0]=a;r[1]=b;return r;};
  assert.deepEqual(effects(record(0,10),0).slots.map(s=>effectNames[s.id]),['Hall 1','Cross delay']);
  assert.deepEqual(effects(record(32,33),0).slots.map(s=>s.id),[33,0]);
  assert.deepEqual(dry().slots.map(s=>s.id),[0,0]);
  // The cross delay echoes the left input after 180 ms, as the manual's record specifies.
  const r=record(10,33);r[8]=1;r[2]=100;r.set([180,0,80,10,104,1,0,0],9);
  const fx=new EffectRack(effects(r,0),sr),n=sr/2,b=Array.from({length:4},()=>new Float32Array(n));b[0][0]=1;
  fx.process(b,n);const echo=b[0].slice(1).reduce((best,v,i,a)=>Math.abs(v)>Math.abs(a[best])?i:best,0)+1;
  assert.ok(Math.abs(echo/sr-.18)<.002,'first echo at '+echo/sr+' s');
});
test('cross delay feedback stays stable with the EQ at its limits',()=>{
  // VERIFIED: factory programs Faehrleid and D-Techno x (1 and 3 ms taps, feedback 99 and 60, EQ high +12 dB) grew to
  // Infinity because the cross-feedback carried the other channel's equalized output.
  for(const feedback of [99,157,60])for(const eq of [12,244]){
    const r=new Uint8Array(25);r[0]=10;r[1]=0x21;r[2]=r[3]=100;r[8]=3;r.set([1,0,feedback,0,3,0,eq,eq],9);
    const n=sr*2,fx=new EffectRack(effects(r,0),sr),b=[new Float32Array(n),new Float32Array(n),new Float32Array(n),new Float32Array(n)];
    for(let i=0;i<n;i+=97){b[0][i]=.5;b[1][i]=-.5;}
    fx.process(b,n);
    assert.ok(max(b[0])<40&&max(b[1])<40&&b[0].every(Number.isFinite),`feedback ${feedback} eq ${eq}: ${max(b[0])}`);
  }
});
test('MIDI format 0 with running status and tempo change',()=>{
  const tr=[0,0xff,81,3,7,161,32,0,144,60,99,96,60,0,0,0xff,81,3,15,66,64,96,144,62,100,0,255,47,0];
  const h=[77,84,104,100,0,0,0,6,0,0,0,1,0,96,77,84,114,107,0,0,0,tr.length];
  assert.deepEqual(readMidi(Uint8Array.from([...h,...tr]).buffer,sr).map(x=>x.frame),[0,sr/2,sr*1.5]);
  assert.throws(()=>readMidi(Uint8Array.from([...h,...tr.slice(0,-2)]).buffer,sr));
  assert.deepEqual(framesFromTicks([{tick:48,data:[1]}],48,sr),[{frame:sr/2,data:[1]}]);
});
test('distinct i3 wave indices, LM-1 table bounds and malformed loops',()=>{
  const r=new Uint8Array(164);r[12]=74;r[13]=1;r[15]=75;r[16]=1;
  const t=normalizeI3(r,{330:91,331:89});assert.equal(t[12],91);assert.equal(t[14],89);
  const bad=contents(path),u=new Uint8Array(bad);u[0]=0;assert.throws(()=>readPack(bad),/DMW1/);
  const d=engine();assert.throws(()=>d.render(new Float32Array(4),new Float32Array(5),0,5));assert.throws(()=>new Workstation(wasm,pack,0));
});
test('native LM-1 single and bank dump bytes round-trip through the seven-bit wire format',async()=>{
 const {encodeLM1Dump,bytes}=await import('../dist/index.js'),b=pack.meta.banks[0];
 for(const kind of ['program','combi']){
   const wire=encodeLM1Dump(b,kind,0,5);assert.equal(wire[2],0x35);assert.equal(wire[4],kind==='program'?0x40:0x49);
   const raw=[];for(let i=5;i<wire.length-1;i+=8)for(let j=1;j<=7&&i+j<wire.length-1;j++)raw.push(wire[i+j]|((wire[i]>>(j-1)&1)<<7));
   assert.deepEqual(Uint8Array.from(raw),bytes((kind==='program'?b.programs:b.combis)[0]));
 }
 const bank={...b,programs:Array(50).fill(b.programs[0])};assert.equal(encodeLM1Dump(bank,'program')[5],2);
 assert.throws(()=>encodeLM1Dump({...b,programs:b.programs.slice(0,11)},'program'));assert.throws(()=>encodeLM1Dump({...b,model:'i3'},'program',0));
});
test('PCM-free overlay preserves sample bytes and replaces bank IDs',async()=>{
 const {layerPatches}=await import('../dist/index.js');
 const base=contents(path),m={...pack.meta,banks:[{...pack.meta.banks[0],label:'Renamed studio'}],samples:[],sounds:{},soundNames:{},foreign:[]};
 const json=new TextEncoder().encode(JSON.stringify(m)),p=new ArrayBuffer(8+4*Math.ceil(json.length/4)),v=new DataView(p);
 v.setUint32(0,0x444d5731);v.setUint32(4,json.length,true);new Uint8Array(p,8,json.length).set(json);
 const merged=readPack(layerPatches(base,p));assert.equal(merged.meta.banks.length,1);assert.equal(merged.meta.banks[0].label,'Renamed studio');
 assert.equal(merged.pcm.length,pack.pcm.length);assert.equal(merged.pcm[3737],pack.pcm[3737]);assert.throws(()=>layerPatches(base,base));
});
test('LM-1 global scales and i3 drum IDs use independent parameter fields',async()=>{
  const {scaleCents}=await import('../dist/index.js');const g=new Uint8Array(861);
  g[5]=4;g[7+1]=256-23;assert.equal(scaleCents(g,61,4),-23);
  g[5]=2;g[6]=2;assert.ok(Math.abs(scaleCents(g,66,1)+13.6863)<.001);
  g[5]=1;assert.ok(Math.abs(scaleCents(g,61,4))<=5);assert.notEqual(scaleCents(g,61,4),scaleCents(g,61,5));
  const i=new Uint8Array(164);i[10]=2;i[12]=1;assert.equal(normalizeI3(i,{1:0})[12],1);
});
test('cutoff key tracking follows the original owner\'s manual: 0 tracks the pitch one to one, "+" more, "-" less',()=>{
  const raw=new Uint8Array(143),z={sample:0,lo:0,hi:127,root:60},s={rate:sr,frames:1,channels:1,offset:0};
  raw[71]=40;raw[72]=60;raw[86]=99;
  const octave=t=>{raw[73]=t&255;return voiceParams(raw,0,z,s,sr,72,100,5,1,0,0)[35]-voiceParams(raw,0,z,s,sr,60,100,5,1,0,0)[35];};
  assert.ok(Math.abs(CUTOFF_PER_SEMITONE*12-9.9)<1e-12);
  assert.ok(Math.abs(octave(0)-9.9)<1e-4,'0 follows the pitch: one octave of the ten-octave cutoff table per octave played');
  assert.ok(octave(50)>octave(0)&&octave(-50)<octave(0)&&octave(-99)<octave(-50),[octave(50),octave(-50),octave(-99)]);
});
test('key-tracked oscillator level stays within the 0-99 range of the original owner\'s manual',()=>{
  const raw=new Uint8Array(143),z={sample:0,lo:0,hi:127,root:60},s={rate:sr,frames:1,channels:1,offset:0};
  raw[86]=99;raw[87]=36;raw[88]=99;
  const level=key=>voiceParams(raw,0,z,s,sr,key,127,5,1,0,0)[4];
  assert.equal(level(84),level(36));assert.ok(level(12)<level(36));
});
test('gain compensation gives every sound the same loudness: -14.5 LUFS for its loudest reference note',()=>{
  const reference=(d,mode,slot)=>{
    if(mode==='sound')d.selectSound(slot);else if(mode==='combi')d.selectCombi('studio',slot);else d.selectProgram('studio',slot);
    let loudest=-Infinity;
    for(const key of [36,48,60,72,84]){
      d.panic();const a=new Float32Array(sr/2+32),b=a.slice();d.noteOn(key,100);d.render(a,b);
      loudest=Math.max(loudest,momentaryLoudness([a.subarray(31),b.subarray(31)],sr));
    }
    return loudest;
  };
  // A quarter of full volume keeps every reference under the limiter, so the measured level is the compensated one.
  const sounds=[['program',7],['program',10],['combi',0],['sound','drum:30'],['sound','99']],master=.25;
  const off=engine(),on=engine();off.master=on.master=master;on.setCompensation(true);
  const raw=sounds.map(([m,s])=>reference(off,m,s)),levels=sounds.map(([m,s])=>reference(on,m,s));
  assert.ok(Math.max(...raw)-Math.min(...raw)>3,'the sounds differ before compensation: '+raw);
  for(const l of levels)assert.ok(Math.abs(l-(-14.5+20*Math.log10(master)))<0.1,'compensated loudness '+levels);
  on.setCompensation(false);assert.equal(reference(on,'program',10),raw[1]);
  // Turning compensation on measures the current sound; COMPARE's effect bypass survives that.
  on.selectProgram('studio',2);on.rack.bypass=true;on.setCompensation(true);assert.equal(on.rack.bypass,true);
});
test('a gain measured elsewhere ramps in without a step, so the AudioWorklet never measures on its own thread',()=>{
  const d=engine();d.measureInline=false;d.master=.25;d.setCompensation(true);d.selectProgram('studio',3);
  assert.equal(d.gainTrim,1,'no measurement in the selecting engine');
  const ref=engine();ref.setCompensation(true);ref.selectProgram('studio',3);
  assert.equal(ref.selectionKey,d.selectionKey);assert.ok(ref.gainTrim!==1);
  const a=new Float32Array(sr),b=a.slice(),x=new Float32Array(sr),y=x.slice();
  const plain=engine();plain.master=.25;plain.selectProgram('studio',3);
  d.noteOn(60,100);plain.noteOn(60,100);d.render(a,b,0,sr/4);plain.render(x,y,0,sr/4);
  d.applyTrim(d.selectionKey,ref.gainTrim);d.render(a,b,sr/4);plain.render(x,y,sr/4);
  let step=0;for(let i=sr/4+1;i<sr;i++)if(Math.abs(x[i])>.01&&Math.abs(x[i-1])>.01)step=Math.max(step,Math.abs(a[i]/x[i]-a[i-1]/x[i-1]));
  assert.ok(step<.01,'gain step '+step);
  const end=a.length-100;assert.ok(Math.abs(a[end]/x[end]-ref.gainTrim)<1e-3,'reaches the measured gain');
});
test('the limiter ramps its gain instead of stepping it and leaves quieter audio unchanged',()=>{
  const lim=new Limiter(48000),out=new Float64Array(4),n=9600,x=new Float64Array(n),y=new Float64Array(n);
  // A 220 Hz tone at 0.5 that jumps to 2.0, four times over the 0.98 ceiling, for 50 ms.
  for(let i=0;i<n;i++)x[i]=(i>=4800&&i<7200?2:.5)*Math.sin(2*Math.PI*220*i/48000);
  for(let i=0;i<n;i++){lim.push(x[i],x[i],0,0,out);y[i]=out[0];}
  const d=lim.latency;let step=0,peak=0;
  for(let i=d+1;i<n;i++){
    peak=Math.max(peak,Math.abs(y[i]));
    if(Math.abs(x[i-d])>.05&&Math.abs(x[i-d-1])>.05)step=Math.max(step,Math.abs(y[i]/x[i-d]-y[i-1]/x[i-d-1]));
  }
  assert.ok(peak<=.98+1e-9,'peak '+peak);
  // The gain falls by about 0.51 in all; over the 48-frame ramp no frame moves it by more than a forty-eighth of that.
  assert.ok(step<.52/48+1e-3,'largest gain step '+step);
  for(let i=d;i<4800;i++)assert.equal(y[i],x[i-d]);
});
test('alias-check counts only loop content above the fold frequency',()=>{
  // A 250 Hz sine looped over whole periods at 8 kHz, zone top 120 plus 7 semitones over root 60: the fold frequency is
  // 24 kHz / 2^(67/12) = 501 Hz, so nothing folds. The filter skirt must not count the sine itself.
  const {mkdtempSync,writeFileSync}=process.getBuiltinModule('node:fs'),dir=mkdtempSync(process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:os').tmpdir(),'alias-'));
  const P=3200,pcm=new Int16Array(P);for(let i=0;i<P;i++)pcm[i]=Math.round(16000*Math.sin(2*Math.PI*i/32));
  const meta=JSON.stringify({version:1,label:'probe',provenance:'test',samples:[{offset:0,frames:P,channels:1,rate:8000,sha256:''}],
    sounds:{'0':[{sample:0,root:60,lo:61,hi:120,loopStart:0,loopEnd:P}]},soundNames:{'0':'sine'},banks:[],foreign:[],sources:[]});
  const head=Buffer.from(meta),pad=(4-head.length%4)%4,file=dir+'/sine.dmw',size=Buffer.alloc(4);size.writeUInt32LE(head.length);
  writeFileSync(file,Buffer.concat([Buffer.from('DMW1'),size,head,Buffer.alloc(pad),Buffer.from(pcm.buffer)]));
  const report=JSON.parse(execFileSync(process.execPath,[new URL('../scripts/alias-check.mjs',import.meta.url).pathname,file,'--limit','-60'],{encoding:'utf8'}));
  assert.equal(report.over,0,JSON.stringify(report.worst));
});
test('no libre loop holds energy that would fold back above 24 kHz at its zone top plus 7 semitones of modulation',()=>{
  // VERIFIED: before band-limiting, 101 of 208 looped zones exceeded -60 dB, up to -1 dB (scripts/alias-check.mjs).
  const report=JSON.parse(execFileSync(process.execPath,[new URL('../scripts/alias-check.mjs',import.meta.url).pathname,
    new URL('../assets/libre.dmw',import.meta.url).pathname,'--limit','-60'],{encoding:'utf8'}));
  assert.ok(report.zones>=800,'zones '+report.zones);assert.equal(report.over,0,JSON.stringify(report.worst));
});

// The public Community samples collection, read as the page reads it: the Brotli file and listing in docs/lm1/assets.
const community=(()=>{let cached;return ()=>cached??=(()=>{
  const {readFileSync,writeFileSync,mkdtempSync}=process.getBuiltinModule('node:fs'),{brotliDecompressSync}=process.getBuiltinModule('node:zlib');
  const assets=new URL('../docs/lm1/assets/',import.meta.url).pathname,listing=JSON.parse(readFileSync(assets+'collections.json','utf8'));
  const entry=listing.find(c=>c.label==='Community samples'),raw=brotliDecompressSync(readFileSync(assets+entry.url.replace(/^assets\//,'')));
  const file=mkdtempSync(process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:os').tmpdir(),'community-'))+'/community.dmw';writeFileSync(file,raw);
  return {entry,raw,file,manifest:JSON.parse(readFileSync(assets+'community/manifest.json','utf8')),
    license:readFileSync(assets+'community/LICENSE.md','utf8')};})();})();
test('Community samples fill all 146 multisounds and 89 drum sounds, each source named with its license',()=>{
  const {entry,raw,manifest,license}=community(),{createHash}=process.getBuiltinModule('node:crypto');
  assert.equal(createHash('sha256').update(raw).digest('hex'),entry.sha256);assert.equal(raw.length,entry.size);
  const keys=[...Array.from({length:146},(_,i)=>String(i)),...Array.from({length:89},(_,i)=>'drum:'+(i+1))];
  assert.deepEqual(Object.keys(readPack(Uint8Array.from(raw).buffer).meta.sounds).sort(),keys.toSorted());
  assert.deepEqual(manifest.slots.map(s=>String(s.slot)).sort(),keys.toSorted());
  for(const [key,src] of Object.entries(manifest.sources)){
    assert.ok(['CC0-1.0','MIT'].includes(src.license),key);
    assert.ok(license.includes('## '+src.title)&&license.includes('- Authors: '+src.author),key);
  }
  for(const s of manifest.slots){
    if(s.source==='alias'){assert.ok(manifest.slots.some(t=>t.slot===s.of&&t.source!=='alias'),String(s.slot));continue;}
    assert.ok(s.source in manifest.sources,String(s.slot));
    if(s.source!=='libre')assert.ok(s.files.length&&s.files.every(f=>/^https:\/\//.test(f.url)&&/^[0-9a-f]{64}$/.test(f.sha256)),String(s.slot));
  }
});
test('every Community sound plays at keys 36, 60 and 84, and its loops hold nothing that folds back above 24 kHz',()=>{
  const {file}=community(),d=open(file);
  for(const key of Object.keys(d.pack.meta.sounds))for(const note of [36,60,84]){
    select(d,undefined,'sound',key);d.rack.bypass=true;
    const {left}=renderEvents(d,[{frame:0,data:[144,note,100]},{frame:9600,data:[128,note,0]}],9600);
    let peak=0;for(const v of left){assert.ok(Number.isFinite(v),key);peak=Math.max(peak,Math.abs(v));}
    assert.ok(peak>1e-3,`sound ${key} silent at ${note}`);
  }
  const report=JSON.parse(execFileSync(process.execPath,[new URL('../scripts/alias-check.mjs',import.meta.url).pathname,file,'--limit','-60'],{encoding:'utf8'}));
  assert.equal(report.over,0,JSON.stringify(report.worst));
});
test('every Community sound is a preset: one program per multisound in banks of 100, and kits for all 89 drum sounds',()=>{
  // Human decision (2026-12-13): one preset per sound, so PROG UP and DOWN reach every Community sound.
  const {file}=community(),d=open(file),banks=d.pack.meta.banks.filter(b=>b.id.startsWith('community-'));
  const programs=banks.flatMap(b=>b.programs.map((p,slot)=>({bank:b,slot,raw:Buffer.from(p,'base64')})));
  assert.ok(banks.length&&banks.every(b=>b.programs.length<=100));
  assert.deepEqual(programs.filter(p=>p.raw[10]!==2).map(p=>p.raw[12]),Array.from({length:146},(_,i)=>i));
  const drums=programs.filter(p=>p.raw[10]===2).flatMap(p=>{const g=Buffer.from(p.bank.globalData,'base64'),at=21+(p.raw[12]%4)*210;
    return Array.from({length:30},(_,i)=>g[at+i*7]).filter(Boolean);});
  assert.deepEqual(drums.toSorted((a,b)=>a-b),Array.from({length:89},(_,i)=>i+1));
  for(const p of programs){
    select(d,p.bank.id,'program',p.slot);d.rack.bypass=true;
    const {left}=renderEvents(d,[{frame:0,data:[144,60,100]},{frame:9600,data:[128,60,0]}],9600);
    assert.ok(left.some(v=>Math.abs(v)>1e-3),`${p.bank.label} ${p.slot} is silent`);
  }
});
test('the Community sounds reported as twins differ, and the sustained ones play as loud as the rest from C3 to C5',()=>{
  // Human report (2026-12-14): each of these pairs sounded the same (their outputs correlated at 0.98 to 1.00), and flute
  // to ocarina and violins to oboe were far too quiet: middle C of the flute lay 13 dB under the median instrument.
  const {file}=community(),d=open(file),R=d.rate,preset=n=>d.selectProgram(n<100?'community-a':'community-b',n%100);
  const play=(n,key)=>{preset(n);const a=new Float32Array(R/2),b=a.slice();d.noteOn(key,100);d.render(a,b);return [a,b];};
  for(const [a,b] of [[15,16],[42,43],[46,47],[48,49],[61,62],[67,68],[41,143],[41,145],[143,145],[139,140],[139,141],[140,141]]){
    d.setCompensation(false);const [x]=play(a,60),[y]=play(b,60);let xy=0,xx=0,yy=0;
    for(let i=0;i<x.length;i++){xy+=x[i]*y[i];xx+=x[i]*x[i];yy+=y[i]*y[i];}
    assert.ok(Math.abs(xy)/Math.sqrt(xx*yy)<.9,`sounds ${a} and ${b} are the same: ${xy/Math.sqrt(xx*yy)}`);
  }
  d.setCompensation(true);
  for(const n of [26,27,28,31,32,33,34,35,36,37,38,114,115])for(const key of [48,60,72]){
    const lufs=momentaryLoudness(play(n,key),R);assert.ok(lufs>-23,`sound ${n} at key ${key}: ${lufs.toFixed(1)} LUFS`);
  }
});
test('Libre Studio holds 100 differently named programs, three kits for all 89 drum sounds and 25 combinations, all audible',()=>{
  // Human request (2026-12-14): a big, genuinely new bank in place of 11 programs and one combination.
  const d=open('assets/libre.dmw'),[b]=d.pack.meta.banks,R=d.rate,name=p=>Buffer.from(p,'base64').subarray(0,10).toString();
  assert.equal(new Set(b.programs.map(name)).size,100);assert.equal(new Set(b.combis.map(name)).size,25);
  const g=Buffer.from(b.globalData,'base64'),kits=b.programs.map(p=>Buffer.from(p,'base64')).filter(r=>r[10]===2).map(r=>r[12]);
  assert.deepEqual(kits.flatMap(k=>Array.from({length:30},(_,i)=>g[21+k*210+i*7])).filter(Boolean),Array.from({length:89},(_,i)=>i+1));
  d.setCompensation(true);
  for(const [mode,list] of [['program',b.programs],['combi',b.combis]])for(let i=0;i<list.length;i++){
    if(mode==='combi')d.selectCombi(b.id,i);else d.selectProgram(b.id,i);
    const l=new Float32Array(R/2),r=l.slice();for(const k of [52,60,64])d.noteOn(k,100);d.render(l,r);
    assert.equal(d.lastMissingSound,'');const lufs=momentaryLoudness([l,r],R);assert.ok(lufs>-30&&l.every(Number.isFinite),`${mode} ${i} ${name(list[i])}: ${lufs} LUFS`);
  }
});
test('pitched Community sounds play the key they are struck on',()=>{
  // YIN on the engine's output (de Cheveigne and Kawahara 2002); slots of harmonic instruments, octave folded only for
  // the organs, whose 16-foot registration or full stops sound off the key by design.
  const {file}=community(),d=open(file),R=d.rate;
  const yin=x=>{const maxlag=Math.floor(R/25),W=x.length-maxlag,c=new Float64Array(maxlag);let cum=0;c[0]=1;
    for(let t=1;t<maxlag;t++){let s=0;for(let j=0;j<W;j+=2){const v=x[j]-x[j+t];s+=v*v;}cum+=s;c[t]=s*t/(cum||1);}
    let t=Math.floor(R/4000);while(t<maxlag-1&&c[t]>=.15)t++;if(t>=maxlag-1)return null;
    while(t+1<maxlag-1&&c[t+1]<c[t])t++;const a=c[t-1],b=c[t],e=c[t+1];return R/(t+(a-2*b+e?.5*(a-e)/(a-2*b+e):0));};
  for(const key of ['0','1','2','4','5','6','8','9','11','12','13','17','26','31','32','33','34','35','36','37','38','69',
    '100','102','103','104','108','109','115'])
    for(const note of [48,60,72]){
      select(d,undefined,'sound',key);d.rack.bypass=true;
      const {left}=renderEvents(d,[{frame:0,data:[144,note,100]},{frame:R,data:[128,note,0]}],R);
      const f=yin(left.subarray(Math.round(R*.15),Math.round(R*.15)+Math.floor(R/25)+4096));assert.ok(f,`no pitch in ${key} at ${note}`);
      let cents=1200*Math.log2(f/(440*2**((note-69)/12)));if(['5','6','102','103'].includes(key))cents-=1200*Math.round(cents/1200);
      assert.ok(Math.abs(cents)<=30,`sound ${key} at ${note}: ${cents.toFixed(0)} cents`);
    }
});

// The rendered collections (scripts/rendered.py): programs and combinations of the supplied banks, rendered over Libre
// Studio PCM, published on GitHub Pages, which refuses files over 100 MB and sites over 1 GB.
test('every published pack stays under GitHub limits, and the rendered collections are listed with a start program',()=>{
  const {readFileSync,statSync}=process.getBuiltinModule('node:fs'),assets=new URL('../docs/lm1/assets/',import.meta.url).pathname;
  const listing=JSON.parse(readFileSync(assets+'collections.json','utf8')),rendered=listing.filter(c=>c.url.startsWith('assets/rendered/'));
  // Human decision (2026-12-14): repeats go, and with them the General MIDI collection, whose sounds were all in others.
  assert.equal(rendered.length,9);
  let total=0;
  for(const c of listing){const size=statSync(assets+c.url.replace(/^assets\//,'')).size;assert.equal(size,c.compressed,c.label);assert.ok(size<100e6,c.label);total+=size;}
  assert.ok(total<1e9,`${total} bytes`);
  for(const c of rendered)assert.ok(typeof c.bank==='string'&&c.program===0,c.label);
  // VERIFIED defect (2026-12-13): a reused pack kept its listing's old title after the collections were renamed.
  const index=JSON.parse(readFileSync(assets+'rendered/index.json','utf8'));
  assert.deepEqual(rendered.map(c=>[c.label,c.bank,c.program]),index.map(e=>[e.label,e.bank,e.program]));
});
test('every program and combination of a rendered collection plays, and no loop folds back above 24 kHz',()=>{
  const {readFileSync,writeFileSync,mkdtempSync}=process.getBuiltinModule('node:fs'),{brotliDecompressSync}=process.getBuiltinModule('node:zlib');
  const assets=new URL('../docs/lm1/assets/',import.meta.url).pathname,listing=JSON.parse(readFileSync(assets+'collections.json','utf8'));
  // This pack has combinations, some of them on programs the panel does not list.
  const gm=listing.find(c=>c.label==='Libre Studio GM');
  const file=mkdtempSync(process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:os').tmpdir(),'rendered-'))+'/pack.dmw';
  writeFileSync(file,brotliDecompressSync(readFileSync(assets+gm.url.replace(/^assets\//,''))));
  const d=open(file);
  for(const bank of d.pack.meta.banks)for(const [mode,records] of [['program',bank.programs],['combi',bank.combis]])
    for(let slot=0;slot<records.length;slot++){
      select(d,bank.id,mode,slot);d.rack.bypass=true;d.lastMissingSound='';
      const {left}=renderEvents(d,[{frame:0,data:[144,60,100]}],4800);
      let peak=0;for(const v of left){assert.ok(Number.isFinite(v));peak=Math.max(peak,Math.abs(v));}
      assert.ok(peak>1e-4&&!d.lastMissingSound,`${bank.label} ${mode} ${slot} ${nameOf(records[slot])}`);
    }
  const report=JSON.parse(execFileSync(process.execPath,[new URL('../scripts/alias-check.mjs',import.meta.url).pathname,file,'--limit','-60'],{encoding:'utf8'}));
  assert.equal(report.over,0,JSON.stringify(report.worst));
});

// VERIFIED defect (human report 2026-12-13): programs with a release of 0 to 2 (A.Bass, Slap Bass, Organ 1 and 23 more
// across the rendered collections) clicked on every note-off and when playing fast; the engine cut the note in one sample.
test('a release of 0 still fades a note over a few milliseconds instead of cutting it',()=>{
  const d=open('assets/libre.dmw'),bank=d.pack.meta.banks[0],R=d.rate;
  const raw=Buffer.from(bank.programs[3],'base64');raw[98]=0;bank.programs[3]=raw.toString('base64');  // Reed Wheel, sustained
  select(d,bank.id,'program',3);d.rack.bypass=true;
  const off=Math.round(R*.5),{left}=renderEvents(d,[{frame:0,data:[144,48,100]},{frame:off,data:[128,48,0]}],R);
  const rms=(a,b)=>Math.sqrt(left.subarray(a,b).reduce((s,v)=>s+v*v,0)/(b-a)),at=off+d.latency,ms=R/1000;
  assert.ok(rms(at-ms,at)>.01);
  assert.ok(rms(at,at+ms)>.3*rms(at-ms,at),`the first millisecond after note-off kept ${(rms(at,at+ms)/rms(at-ms,at)).toFixed(2)}`);
  assert.ok(rms(at+10*ms,at+11*ms)<.01*rms(at-ms,at),'the note still sounds 10 ms after its release');
});
// VERIFIED defect (human report 2026-12-13): switching presets while a sound plays crackled; selection cut the voices
// and the effects in one sample.
test('switching programs while a note sounds joins the output without a step',()=>{
  const d=open('assets/libre.dmw'),bank=d.pack.meta.banks[0],R=d.rate,ev=[{frame:0,data:[144,36,127]}];
  select(d,bank.id,'program',3);const {left:plain}=renderEvents(d,ev,R);
  // The output lags the engine by the limiter's look-ahead; the switch is placed where the output is near a peak.
  const L=d.latency;let at=Math.round(R*.5);for(let i=at;i<at+R/50;i++)if(Math.abs(plain[i+L])>Math.abs(plain[at+L]))at=i;
  select(d,bank.id,'program',3);const {left}=renderEvents(d,[...ev,{frame:at,data:[192,0,0]}],R);
  const step=(a,b)=>{let m=0;for(let i=a+1;i<b;i++)m=Math.max(m,Math.abs(left[i]-left[i-1]));return m;};
  const steady=step(at+L-R/20,at+L-1),joined=step(at+L-1,at+L+R/50);
  assert.ok(Math.abs(plain[at+L])>.05,'the switch lands near a peak of the waveform');
  assert.ok(joined<=1.5*steady,`largest step after the switch ${joined.toFixed(4)}, while sounding ${steady.toFixed(4)}`);
});
// VERIFIED defect (human report 2026-12-13, Tartarus and other Symphonic ensemble programs crackled "in the middle"): the
// ensemble's second tap followed 1.61 times a phase that wraps every 1.39 s, so its delay jumped by about 4 ms there.
test('the Symphonic ensemble modulates its delays without a jump when its LFO wraps',()=>{
  const R=48000,raw=new Uint8Array(143);raw.set([23,0x21,99,99,0,0,0,0,31],38);
  const rack=new EffectRack(effects(raw,38),R),buses=[0,1,2,3].map(()=>new Float32Array(256)),out=[];
  for(let n=0;n<R*3;n+=256){
    for(let j=0;j<256;j++){const v=.5*Math.sin(2*Math.PI*220*(n+j)/R);buses[0][j]=buses[1][j]=v;buses[2][j]=buses[3][j]=0;}
    rack.process(buses,256);out.push(...buses[0]);
  }
  const step=(a,b)=>{let m=0;for(let i=a+1;i<b;i++)m=Math.max(m,Math.abs(out[i]-out[i-1]));return m;};
  const steady=step(R*.2,R*1.3),wrap=step(R*1.3,R*1.5);
  assert.ok(wrap<=1.2*steady,`largest step around the wrap ${wrap.toFixed(4)}, otherwise ${steady.toFixed(4)}`);
});
