import {writeFileSync} from 'node:fs';
import {layerPatches} from '../dist/index.js';
import {contents} from './render.mjs';
const [base,patch,out]=process.argv.slice(2);
if(!base||!patch||!out)throw Error('Usage: node scripts/layer-patches.mjs BASE.dmw PATCHES.dmw OUT.dmw');
writeFileSync(out,new Uint8Array(layerPatches(contents(base),contents(patch))));
