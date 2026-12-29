// Optional data rebuild. Install geo-tz 8.1.11 in a separate directory and
// pass its directory here. Only the resort-to-timezone lookup is shipped.
import { createRequire } from 'node:module';
import { readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { loadCatalog,AREAS } from '../web/app/atlas.js';

const require=createRequire(resolve(process.argv[2]||'.','package.json'));
const {find}=require('geo-tz/dist/find-all');
await loadCatalog(async name=>new Response(gunzipSync(await readFile(new URL('../web/maps/'+name+'.gz',import.meta.url)))));
const zones={};
for(const a of AREAS.values()){
  const names=find(a.lat,a.lon);
  const name=names.includes('Asia/Shanghai')?'Asia/Shanghai':names.find(n=>!n.startsWith('Etc/'))||names[0];
  if(!name)throw Error('Missing zone for '+a.id);
  if(names.length>1)console.log(a.id,a.title,names);
  (zones[name]??=[]).push(a.id);
}
const result=Object.fromEntries(Object.keys(zones).sort().map(k=>[k,zones[k].sort()]));
console.log(AREAS.size,'centers',Object.keys(result).length,'time zones');
await writeFile(new URL('../web/app/resort-zones.json',import.meta.url),JSON.stringify(result)+'\n');
