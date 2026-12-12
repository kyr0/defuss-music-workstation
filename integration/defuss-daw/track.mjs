/** Semantic DAW adapter. A clip uses absolute MIDI keys and 0-based MIDI channels. */
import {Workstation,renderEvents} from '../../dist/index.js';
export function renderTrack({wasm,pack,rate,bank,slot=0,mode='program',events,frames}){
  const device=new Workstation(wasm,pack,rate);
  if(mode==='combi')device.selectCombi(bank,slot);
  else if(mode==='program')device.selectProgram(bank,slot);
  else if(mode==='sound')device.selectSound(String(slot));
  else throw Error('Unknown workstation track mode');
  return renderEvents(device,events,frames);
}
export function scheduleTrack(node,events,startFrame){
  if(!Number.isSafeInteger(startFrame)||startFrame<0)throw Error('Expected a nonnegative audio frame');
  node.port.postMessage({type:'events',events:events.map(({frame,data})=>({frame:startFrame+frame,data}))});
}
