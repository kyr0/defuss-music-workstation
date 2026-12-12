import {Workstation} from './device';
import type {Event} from './sequence';
export function renderEvents(device:Workstation,events:Event[],frames:number){
  if(!Number.isSafeInteger(frames)||frames<0)throw Error('Invalid render duration');
  const left=new Float32Array(frames),right=new Float32Array(frames);let at=0;
  for(const e of [...events].sort((a,b)=>a.frame-b.frame)){
    if(!Number.isSafeInteger(e.frame)||e.frame<0)throw Error('Invalid MIDI event frame');
    if(e.frame>=frames)break;
    device.render(left,right,at,e.frame-at);at=e.frame;device.midi(e.data);
  }
  device.render(left,right,at);return {left,right,rate:device.rate};
}
export function encodeWav(left:Float32Array,right:Float32Array,rate:number){
  if(left.length!==right.length)throw Error('Stereo lengths differ');
  const size=left.length*4, buf=new ArrayBuffer(44+size),v=new DataView(buf);
  const text=(i:number,s:string)=>{for(const c of s)v.setUint8(i++,c.charCodeAt(0));};
  text(0,'RIFF');v.setUint32(4,36+size,true);text(8,'WAVEfmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);
  v.setUint16(32,4,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,size,true);
  for(let i=0;i<left.length;i++)for(let c=0;c<2;c++){
    const x=c?right[i]:left[i];if(!Number.isFinite(x))throw Error('Non-finite PCM');
    v.setInt16(44+4*i+2*c,Math.min(32767,Math.max(-32768,Math.round(x*32768))),true);
  }
  return new Uint8Array(buf);
}
