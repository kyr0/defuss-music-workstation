import {copyFile,mkdir,readFile,writeFile} from 'node:fs/promises';
import {existsSync,statSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {init,compressParallel} from 'defuss-brotli/compressor';
await mkdir('dist',{recursive:true});
for(const [entry,name] of [['src/index.ts','index'],['src/offline.ts','offline'],['src/transport/live.ts','live'],
  ['src/transport/worklet.ts','worklet']]){
  const result=await Bun.build({entrypoints:[entry],outdir:'dist',naming:name+'.js',target:'browser',format:'esm',minify:false});
  if(!result.success)throw Error(result.logs.join('\n'));
}
// The LM-1 page (docs/lm1): the panel with its stylesheet (app.js, app.css), the pack worker it starts, the AudioWorklet
// and, in assets/, the engine and the public pack. Everything the page loads lies inside docs/, so a static host that
// publishes only docs/ (GitHub Pages) serves a working instrument.
await mkdir('docs/lm1/assets',{recursive:true});
await copyFile('engines/lm1.wasm','docs/lm1/assets/lm1.wasm');
for(const [entry,name] of [['docs/lm1/src/main.tsx','app'],['docs/lm1/src/pack-worker.ts','pack-worker'],
  ['docs/lm1/src/measure-worker.ts','measure-worker'],['src/transport/worklet.ts','worklet']]){
  const result=await Bun.build({entrypoints:[entry],outdir:'docs/lm1',naming:{entry:name+'.[ext]',asset:'[name].[ext]'},
    target:'browser',format:'esm',minify:true});
  if(!result.success)throw Error(result.logs.join('\n'));
}
// The public collections, Brotli-compressed for the page, which decodes and caches them: Libre Studio from assets/libre.dmw
// and Community samples from output/community.dmw (scripts/community.py downloads its sources, so a fresh clone keeps
// the compressed file already in docs/ and its listing). A pack in the gitignored output/ that is older than the
// published file is a leftover of an earlier build, so the published one stays; assets/libre.dmw is committed and wins.
// VERIFIED: (2026-12-11) quality 11 on workers keeps 58.5 % of the pack and the whole build takes 18 s; quality 5
// keeps 71.6 %. Packs change rarely, so one is compressed only when its SHA-256 differs from the listed one.
const listed:{label:string,url:string,sha256:string}[]=await readFile('docs/lm1/assets/collections.json','utf8').then(JSON.parse,()=>[]);
const collections=[];
for(const [label,source,url] of [['Libre Studio','assets/libre.dmw','assets/libre.dmw.br'],
  ['Community samples','output/community.dmw','assets/community/community.dmw.br']]){
  const known=listed.find(c=>c.url===url),target='docs/lm1/'+url;
  if(!existsSync(source)){
    if(known&&existsSync(target))collections.push(known);
    continue;
  }
  const raw=await readFile(source),sha256=createHash('sha256').update(raw).digest('hex');
  if(known&&existsSync(target)&&(known.sha256===sha256||source.startsWith('output/')&&statSync(source).mtimeMs<statSync(target).mtimeMs)){collections.push(known);continue;}
  await init();
  const packed=await compressParallel(raw,{quality:11});
  await mkdir(target.slice(0,target.lastIndexOf('/')),{recursive:true});
  await writeFile(target,packed);
  collections.push({label,url,size:raw.length,sha256,compressed:packed.length});
}
await writeFile('docs/lm1/assets/collections.json',JSON.stringify(collections,null,2)+'\n');
