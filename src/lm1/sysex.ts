import {bytes,type Bank} from '../pack';
/** Encode the LM-1 native current-program/current-combi and 50/100-slot bank dumps. */
export function encodeLM1Dump(bank:Bank,kind:'program'|'combi',slot?:number,channel=0):Uint8Array{
  if(bank.model==='i3')throw Error('This encoder expects native LM-1 records');
  if(!Number.isInteger(channel)||channel<0||channel>15)throw Error('Expected zero-based MIDI channel');
  const records=kind==='combi'?bank.combis:bank.programs;
  if(slot!==undefined&&(!Number.isInteger(slot)||!records[slot]))throw Error('Unknown bank slot');
  if(slot===undefined&&![50,100].includes(records.length))throw Error('Expected 50 or 100 records for a native bank dump');
  const raw=slot!==undefined?bytes(records[slot]):Uint8Array.from(records.flatMap(record=>Array.from(bytes(record))));
  const fn=slot===undefined?(kind==='combi'?0x4d:0x4c):(kind==='combi'?0x49:0x40);
  const head=[0xf0,0x42,0x30|channel,0x19,fn];
  if(slot===undefined)head.push(records.length===50?2:0);
  const out=[...head];
  for(let i=0;i<raw.length;i+=7){
    const n=Math.min(7,raw.length-i);
    let mask=0;for(let j=0;j<n;j++)mask|=(raw[i+j]>>7)<<j;
    out.push(mask);
    for(let j=0;j<n;j++)out.push(raw[i+j]&127);
  }
  out.push(0xf7);return Uint8Array.from(out);
}
