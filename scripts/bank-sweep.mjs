/** Render a short MIDI probe through every imported patch, plus validate program links and sequence addresses. */
import {writeFileSync} from 'node:fs';
import {open} from './render.mjs';
import {nameOf,readSong,programData,timbres,bytes} from '../dist/index.js';
const [file,out]=process.argv.slice(2);if(!file||!out)throw Error('Usage: node scripts/bank-sweep.mjs FILE.dmw REPORT.json');
const d=open(file,32000),result={rate:d.rate,framesPerProbe:4096,keys:[36,48,60,72,84],additionalFramesIfNamedSilent:96000,banks:[],missing:[],silent:[],errors:[],songs:[]};
for(const bank of d.pack.meta.banks){
  const row={name:bank.label,model:bank.model,programs:bank.programs.length,combis:bank.combis.length,audible:0};
  result.banks.push(row);
  for(const [kind,records] of [['program',bank.programs],['combi',bank.combis]]){
    for(let i=0;i<records.length;i++){
      const id={bank:bank.label,kind,slot:i,name:nameOf(records[i])};
      try{
        if(kind==='program')d.selectProgram(bank.id,i);else d.selectCombi(bank.id,i);
        d.lastMissingSound='';d.master=.25;d.rack.bypass=true;
        const cs=kind==='program'?[0]:[...new Set(timbres(bytes(records[i]),0).map(t=>t.channel))];
        for(const ch of cs)for(const key of result.keys)d.noteOn(key,100,ch);
        const x=new Float32Array(4096),y=x.slice(),a=x.slice(),b=x.slice();d.render(x,y,0,x.length,[a,b]);
        let peak=0;for(const ar of [x,y,a,b])for(const s of ar){if(!Number.isFinite(s))throw Error('non-finite output');peak=Math.max(peak,Math.abs(s));}
        if(peak<=1e-8&&id.name&&id.name!=='Init Sound'){
          const l=new Float32Array(96000),r=l.slice(),c=l.slice(),dOut=l.slice();d.render(l,r,0,l.length,[c,dOut]);
          for(const ar of [l,r,c,dOut])for(const sample of ar){if(!Number.isFinite(sample))throw Error('non-finite long probe');peak=Math.max(peak,Math.abs(sample));}
        }
        if(peak>1e-8)row.audible++;else result.silent.push(id);
        if(d.lastMissingSound)result.missing.push({...id,sound:d.lastMissingSound});
      }catch(e){result.errors.push({...id,error:String(e.message)});}
    }
  }
  if(bank.sequence)for(let i=0;i<10;i++){
    try{const s=readSong(bank,i,d.rate);d.setMulti(bank.id,s.slots,s.channels,s.levels,s.pans,s.transpose,s.detune);
      result.songs.push({bank:bank.label,slot:i,name:s.name,events:s.events.length,lastFrame:s.events.at(-1)?.frame??0});}
    catch(e){result.errors.push({bank:bank.label,song:i,error:String(e.message)});}
  }
}
result.foreignAuditions=[];
for(const object of d.pack.meta.foreign.flatMap(f=>f.objects??[])){
  const ref=object.audition;if(!ref)continue;
  const bank=d.pack.meta.banks.find(b=>b.label===ref.bank);
  let peak=0;
  if(bank){
    if(ref.mode==='combi')d.selectCombi(bank.id,ref.slot);else d.selectProgram(bank.id,ref.slot);
    d.master=.25;d.rack.bypass=true;d.noteOn(60,100);
    const l=new Float32Array(8192),r=l.slice();d.render(l,r);
    for(const c of [l,r])for(const v of c)peak=Math.max(peak,Math.abs(v));
  }
  result.foreignAuditions.push({name:object.name,object:object.sha256,reference:ref,peak});
}
writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({audible:result.banks.reduce((n,b)=>n+b.audible,0),silent:result.silent.length,missing:result.missing.length,errors:result.errors.length,songs:result.songs.length}));
