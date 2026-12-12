#!/usr/bin/env node
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Workstation,readPack,nameOf,pianoPhrase,readMidi,readSong,renderEvents,encodeWav,EffectRack} from '../dist/index.js';
const root=fileURLToPath(new URL('../',import.meta.url));
export const contents=p=>Uint8Array.from(readFileSync(p)).buffer;
export function open(file,rate=48000){return new Workstation(new WebAssembly.Module(contents(resolve(root,'engines/lm1.wasm'))),
  readPack(contents(file??resolve(root,'assets/libre.dmw'))),rate);}
export function select(d,bank,mode,slot){
  const b=d.pack.meta.banks.find(b=>b.id===bank||b.label.toLowerCase()===bank?.toLowerCase())??(bank?undefined:d.bank);
  if(mode==='sound'){d.selectSound(String(slot));return;}
  if(!b)throw Error('Unknown bank '+bank);
  if(mode==='song'){
    const s=readSong(b,Number(slot),d.rate);
    d.setMulti(b.id,s.slots,s.channels,s.levels,s.pans,s.transpose,s.detune);d.rack=new EffectRack(s.route,d.rate);
    return s.events;
  }
  if(mode==='combi')d.selectCombi(b.id,Number(slot));else d.selectProgram(b.id,Number(slot));
}
export function main(args){
  const options={};const flags=new Set(['dry','list','help']);
  const allowed=new Set(['pack','bank','program','combi','sound','song','midi','note','velocity','hold','seconds','rate','out',...flags]);
  while(args.length){const key=args.shift().replace(/^--/,'');if(!allowed.has(key))throw Error('Unknown option '+key);
    if(flags.has(key))options[key]=true;else {if(!args.length)throw Error('Missing value for '+key);options[key]=args.shift();}}
  if(options.help){console.log('node scripts/render.mjs [--pack FILE] [--list] [--bank NAME] [--program N | --combi N | --song N | --sound ID] [--note MIDI --velocity 1..127 --hold SEC | --midi FILE] [--dry] [--rate HZ] [--seconds SEC] --out FILE');return;}
  const d=open(options.pack,Number(options.rate??48000));
  if(options.list){console.log(JSON.stringify({banks:d.pack.meta.banks.map(b=>({id:b.id,name:b.label,model:b.model,
    programs:b.programs.map(nameOf),combis:b.combis.map(nameOf)})),sounds:d.pack.meta.soundNames},null,2));return;}
  const modes=['combi','sound','song','program'].filter(k=>k in options);
  if(modes.length>1)throw Error('Select one render mode');
  const mode=modes[0]??(d.bank?'program':'sound'),slot=options[mode]??(mode==='sound'?Object.keys(d.pack.meta.sounds)[0]:0);
  let events=select(d,options.bank,mode,slot);
  if(options.midi)events=readMidi(contents(options.midi),d.rate);
  if(options.note!==undefined){
    const note=Number(options.note),vel=Number(options.velocity??100),hold=Number(options.hold??1.2);
    if(!Number.isInteger(note)||note<0||note>127||!Number.isInteger(vel)||vel<1||vel>127||!Number.isFinite(hold)||hold<=0)throw Error('Invalid note, velocity or duration');
    events=[{frame:0,data:[144,note,vel]},{frame:Math.round(d.rate*hold),data:[128,note,0]}];
  }
  events??=pianoPhrase(d.rate);d.rack.bypass=!!options.dry;
  const frames=options.seconds!==undefined?Math.round(Number(options.seconds)*d.rate):(events.at(-1)?.frame??0)+d.rate*2;
  if(!Number.isSafeInteger(frames)||frames<=0||frames>d.rate*3600)throw Error('Expected duration within one hour');
  if(!options.out)throw Error('Specify --out FILE');
  const {left,right}=renderEvents(d,events,frames);let peak=0,sum=0,clipped=0;
  for(const a of [left,right])for(const x of a){peak=Math.max(peak,Math.abs(x));sum+=x*x;if(Math.abs(x)>=1)clipped++;}
  mkdirSync(dirname(options.out),{recursive:true});writeFileSync(options.out,encodeWav(left,right,d.rate));
  console.log(JSON.stringify({frames,rate:d.rate,peak,rms:Math.sqrt(sum/(2*frames)),clipped,missingSound:d.lastMissingSound,file:options.out}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
}
