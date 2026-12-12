import {Workstation} from '../device';
import {readPack} from '../pack';
import {readSong} from '../sequence';
import {EffectRack} from '../lm1/effects';
declare const sampleRate:number, currentFrame:number;
declare class AudioWorkletProcessor{port:MessagePort}
declare function registerProcessor(name:string,c:typeof AudioWorkletProcessor):void;
interface Scheduled{frame:number;data:number[]}
class Player extends AudioWorkletProcessor{
  device?:Workstation; events:Scheduled[]=[]; seq=0;
  constructor(options?:AudioWorkletNodeOptions){
    super();
    const boot=options?.processorOptions;
    if(boot?.wasm){
      this.device=new Workstation(boot.wasm instanceof WebAssembly.Module?boot.wasm:new WebAssembly.Module(boot.wasm),boot.pack,sampleRate);
      this.device.measureInline=false;
      this.events=boot.events??[];
    }
    this.port.onmessage=({data:m})=>{
      try{
        if(m.type==='load'){
          const pack=m.pack instanceof ArrayBuffer?readPack(m.pack):m.pack;
          this.device=new Workstation(m.wasm instanceof WebAssembly.Module?m.wasm:new WebAssembly.Module(m.wasm),pack,sampleRate);
          // Gain compensation is measured by the page's measure worker and arrives as 'trim' messages.
          this.device.measureInline=false;
          this.events=[];this.port.postMessage({type:'ready',id:m.id});
        }else if(this.device){
          const d=this.device;
          if(m.type==='midi'||m.type==='events'){
            const events:Scheduled[]=m.type==='midi'?[{frame:m.frame??currentFrame,data:m.data}]:m.events;
            this.events.push(...events);this.events.sort((a,b)=>a.frame-b.frame);
          }else if(m.type==='select'){
            this.events=[];
            if(m.mode==='sound')d.selectSound(m.key);
            else if(m.mode==='combi')d.selectCombi(m.bank,m.slot);
            else d.selectProgram(m.bank,m.slot);
          }else if(m.type==='song'){
            const b=d.pack.meta.banks.find(b=>b.id===m.bank);
            if(!b)throw Error('Unknown song bank');
            const song=readSong(b,m.slot,sampleRate);
            d.setMulti(b.id,song.slots,song.channels,song.levels,song.pans,song.transpose,song.detune);
            d.rack=new EffectRack(song.route,sampleRate);
            this.events=song.events.map(e=>({frame:currentFrame+e.frame,data:e.data}));
          }else if(m.type==='controls'){
            d.rack.bypass=m.dry;d.master=m.master;d.cutoffOffset=m.cutoff;d.releaseScale=m.release;
            if(m.compensate!==undefined&&!!m.compensate!==d.compensation)d.setCompensation(!!m.compensate);
          }else if(m.type==='trim'){d.applyTrim(m.selection,m.trim);
          }else if(m.type==='panic'){this.events=[];d.panic();}
        }
      }catch(e){this.port.postMessage({type:'error',id:m.id,message:String(e)});}
    };
  }
  process(_inputs:Float32Array[][],outputs:Float32Array[][]){
    const d=this.device, out=outputs[0];if(!d||!out?.[1])return true;
    const end=currentFrame+out[0].length;let cursor=0;
    while(this.events.length&&this.events[0].frame<end){
      const e=this.events.shift()!,i=Math.max(cursor,e.frame-currentFrame);
      d.render(out[0],out[1],cursor,i-cursor);d.midi(e.data);cursor=i;
    }
    d.render(out[0],out[1],cursor);
    if((++this.seq&31)===0)this.port.postMessage({type:'meter',voices:d.activeVoices,gain:d.appliedGain});
    return true;
  }
}
registerProcessor('defuss-lm1',Player);
