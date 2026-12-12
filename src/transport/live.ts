import {readPack} from '../pack';
export async function connectWorkstation(context:BaseAudioContext,workletUrl:string|URL,wasm:ArrayBuffer|WebAssembly.Module,pack:ArrayBuffer){
  if(wasm instanceof WebAssembly.Module&&!globalThis.crossOriginIsolated)
    throw Error('Pass the WASM ArrayBuffer on a non-isolated page');
  await context.audioWorklet.addModule(workletUrl);
  const node=new AudioWorkletNode(context,'defuss-lm1',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
  await new Promise<void>((ok,fail)=>{
    const timer=setTimeout(()=>{done();node.port.close();fail(Error('AudioWorklet did not acknowledge the sound pack'));},12000);
    function done(){clearTimeout(timer);node.port.removeEventListener('message',onMessage);node.removeEventListener('processorerror',onError);}
    function onError(){done();fail(Error('AudioWorklet initialization failed'));}
    function onMessage(e:MessageEvent){
      if(e.data.type==='ready'){done();ok();}
      else if(e.data.type==='error'){done();fail(Error(e.data.message));}
    }
    node.port.addEventListener('message',onMessage);node.addEventListener('processorerror',onError);node.port.start();
    node.port.postMessage({type:'load',wasm,pack:readPack(pack),id:1});
  });
  return node;
}

/** Initialize at the first render quantum, including on an OfflineAudioContext. */
export async function createScheduledWorklet(context:BaseAudioContext,workletUrl:string|URL,
    wasm:ArrayBuffer|WebAssembly.Module,buffer:ArrayBuffer,events:{frame:number;data:number[]}[]){
  if(wasm instanceof WebAssembly.Module&&!globalThis.crossOriginIsolated)
    throw Error('Pass the WASM ArrayBuffer on a non-isolated page');
  await context.audioWorklet.addModule(workletUrl);
  const ordered=[...events].sort((a,b)=>a.frame-b.frame);
  if(ordered.some(e=>!Number.isSafeInteger(e.frame)||e.frame<0))throw Error('Invalid scheduled frame');
  return new AudioWorkletNode(context,'defuss-lm1',{numberOfInputs:0,numberOfOutputs:1,
    outputChannelCount:[2],processorOptions:{wasm,pack:readPack(buffer),events:ordered}});
}
