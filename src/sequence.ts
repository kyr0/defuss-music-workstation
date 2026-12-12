import {bytes,recordName, type Bank} from './pack';
import {signed,effects} from './lm1/program';
export interface Event {frame:number;data:number[]}
export interface Tick {tick:number; data:number[];tempo?:number}
export function framesFromTicks(events:Tick[],ppq:number,rate:number,bpm=120):Event[]{
  let t=0,seconds=0,us=60e6/bpm;
  const result:Event[]=[];
  for(const e of [...events].sort((a,b)=>a.tick-b.tick)){
    seconds+=(e.tick-t)*us/(ppq*1e6);t=e.tick;
    if(e.tempo){us=e.tempo;continue;}
    result.push({frame:Math.round(seconds*rate),data:e.data});
  }
  return result;
}
export function readMidi(buffer:ArrayBuffer,rate:number){
  const u=new Uint8Array(buffer), v=new DataView(buffer);
  if(u.length<14||v.getUint32(0)!==0x4d546864||v.getUint32(4)<6||v.getUint16(8)>1)throw Error('Expected type 0 or 1 SMF');
  const ppq=v.getUint16(12);if(!ppq||ppq&32768)throw Error('Expected metrical PPQN timing');
  const out:Tick[]=[];let p=8+v.getUint32(4);
  for(let track=0;track<v.getUint16(10);track++){
    if(p+8>u.length||v.getUint32(p)!==0x4d54726b)throw Error('Invalid MIDI track');
    const end=p+8+v.getUint32(p+4);p+=8;
    if(end>u.length)throw Error('Truncated MIDI track');
    const take=()=>{if(p>=end)throw Error('Truncated MIDI event');return u[p++];};
    const vlq=()=>{let x=0;for(let i=0;i<4;i++){const b=take();x=x*128+(b&127);if(b<128)return x;}throw Error('Invalid VLQ');};
    let tick=0,running=0;
    while(p<end){
      tick+=vlq();let status=u[p];
      if(status>=128)p++;else status=running;
      if(status===255||status===240||status===247){
        running=0;const type=status===255?take():-1,len=vlq();
        if(p+len>end)throw Error('Truncated meta event');
        if(type===81&&len===3){const tempo=u[p]*65536+u[p+1]*256+u[p+2];if(tempo)out.push({tick,data:[],tempo});}
        p+=len;
      }else if(status>=128&&status<240){
        running=status;const a=take(),count=(status>>4)===12||(status>>4)===13?1:2;
        const data=count===1?[status,a]:[status,a,take()];
        if(data.slice(1).some(n=>n>127))throw Error('Invalid SMF channel data');
        out.push({tick,data});
      }else throw Error('Invalid SMF running status');
    }
  }
  return framesFromTicks(out,ppq,rate);
}
export function readSong(bank:Bank,song:number,rate:number){
  if(!bank.sequence||song<0||song>=10||!Number.isInteger(song))throw Error('Unknown LM-1 song');
  const seq=bytes(bank.sequence), v=new DataView(seq.buffer), s=96*song, beats=seq[s+16]||4;
  if(seq.length<1522)throw Error('Truncated sequence controller data');
  const events:Tick[]=[], channels:number[]=[],slots:number[]=[],levels:number[]=[],pans:number[]=[],transpose:number[]=[],detune:number[]=[];
  const dataLength=seq.length-1522, address=(off:number)=>v.getUint16(off,true);
  function trackEvents(start:number,end:number,ch:number,barTicks:number,baseTick:number,expand:boolean){
    if(start>end||end>dataLength||start%4||end%4)throw Error('Invalid LM-1 sequence address');
    let bar=0;const tied=new Map<number,number>();
    for(let p=1522+start;p<1522+end;p+=4){
      const a=address(p),b=address(p+2),kind=a>>>12,t=baseTick+bar*barTicks+(a&511);
      if(kind>=8){
        const note=(b>>9)&127,len=b&511,velocity=(a>>9)&127;
        if(!tied.has(note))events.push({tick:t,data:[144+ch,note,velocity]});
        if(len>=510){tied.set(note,t);if(len===510){events.push({tick:baseTick+(bar+1)*barTicks,data:[128+ch,note,0]});tied.delete(note);}}
        else{events.push({tick:t+Math.max(1,len),data:[128+ch,note,0]});tied.delete(note);}
      }else if(kind===1)events.push({tick:t,data:[224+ch,b&127,(b>>8)&127]});
      else if(kind===2)events.push({tick:t,data:[208+ch,b&127]});
      else if(kind===3)events.push({tick:t,data:[192+ch,b&127]});
      else if(kind===4){
        const cc=b&127,value=(b>>8)&127;
        if(cc===107&&value)events.push({tick:t,tempo:60e6/value,data:[]});
        else events.push({tick:t,data:[176+ch,cc,value]});
      }else if(kind===6){
        bar=a&255;const index=b&127,mode=(b>>14)&3;
        if(expand&&mode===3&&index<100){
          const begin=address(1320+2*index),stop=address(1322+2*index);
          trackEvents(begin,stop,ch,(seq[960+index*2]||beats)*48,baseTick+bar*barTicks,false);
        }
      }else if(kind===7)break;
    }
    for(const [note,last] of tied)events.push({tick:Math.max(last+1,baseTick+(bar+1)*barTicks),data:[128+ch,note,0]});
  }
  for(let tr=0;tr<8;tr++){
    const ch=seq[s+tr]&15, state=seq[s+8+tr]&3, o=s+56+5*tr;
    channels.push(ch);slots.push(seq[o]);levels.push(state&1?seq[o+1]/99:0);pans.push(seq[o+4]&15);
    transpose.push(signed(seq[o+2]));detune.push(signed(seq[o+3]));
    if(state&1){
      const start=address(1160+2*(song*8+tr)),end=address(1162+2*(song*8+tr));
      trackEvents(start,end,ch,beats*48,0,true);
    }
  }
  return {name:recordName(seq.subarray(s+20,s+30)).trim(),channels,slots,levels,pans,transpose,detune,
    route:effects(seq,s+31),events:framesFromTicks(events,48,rate,Math.max(40,seq[s+17]))};
}
export function pianoPhrase(rate:number):Event[]{
  const notes:Tick[]=[];
  const hit=(beat:number,note:number,vel:number,len:number)=>{
    notes.push({tick:beat*96,data:[144,note,vel]},{tick:(beat+len)*96,data:[128,note,0]});
  };
  [[48,64],[55,80],[60,96],[66,108],[72,112],[78,88]].forEach(([n,v],i)=>hit(i*.55,n,v,.4));
  for(const [i,chord] of [[53,60,65,69],[48,55,60,64],[55,62,67,71],[50,57,62,65]].entries()){
    const b=4+i*2;
    for(const n of chord){hit(b,n,101,.62);hit(b+1,n,83,.27);hit(b+1.5,n,108,.38);}
  }
  return framesFromTicks(notes,96,rate,118);
}
