import {open} from './render.mjs';
import {performance} from 'node:perf_hooks';
const d=open(undefined,48000);
d.selectProgram('studio',8);for(const k of [43,48,55,60,64,67,72,76])d.noteOn(k,96);
const block=new Float32Array(128),right=block.slice(),n=750,started=performance.now();
for(let i=0;i<n;i++)d.render(block,right);
const seconds=(performance.now()-started)/1000;
console.log(JSON.stringify({engine:'LM-1',frames:n*128,seconds,realtimeFactor:n*128/48000/seconds}));
