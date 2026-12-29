// Read and validate all bundled layers, including rarely selected ski areas.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { AREAS,KLINOVEC,bestGrid,decode,gridAt,getGrid,getLines,loadCatalog,terrainSpacing } from '../web/app/atlas.js';
import { terrainOptions } from '../tools/terrain-options.mjs';
import { decodeLayer } from '../web/app/mountains.js';
const directory=new URL('../web/maps/',import.meta.url);
const file=name=>readFile(new URL(name,directory));
const unzip=async name=>gunzipSync(await file(name+'.gz'));
const json=async name=>JSON.parse(await unzip(name));
const data=new Map(),unavailable=new Set();
globalThis.fetch=async path=>{
  const name=path.split('/').at(-1);
  if(unavailable.has(name))return new Response(null,{status:404});
  if (!data.has(name)) data.set(name,await file(name));
  return new Response(data.get(name));
};
await loadCatalog();
const lookup=async filename=>JSON.parse(await file('../app/'+filename+'.json'));
const zones=await lookup('resort-zones'),centers=Object.values(zones).flat();
assert.deepEqual(centers.sort(),[...AREAS.keys()].sort());
assert.ok(zones['Europe/Prague'].includes('bcdeff232b'));
for(const zone of Object.keys(zones))assert.doesNotThrow(()=>new Intl.DateTimeFormat('en',{timeZone:zone}),zone);
const local=await json('local-index');
assert.equal(Object.keys(local).length,AREAS.size);
assert.equal(gridAt(AREAS.get('fc76f378a2')),'matterhorn');
assert.equal(gridAt(AREAS.get('19291bcc85')),'whistler');
const regions=JSON.parse(await file('terrain.json'));
const choices=await lookup('terrain-options');
assert.deepEqual(choices,terrainOptions(),'Run npm run build to refresh terrain choices');
const ficht=AREAS.get('6d58238a76'),klinovec=AREAS.get(KLINOVEC);
assert.equal(gridAt(ficht),'ore');
assert.equal(gridAt(klinovec),'klinovec');
const edge=AREAS.get('0031b3ac44');
const edgeGrid=await bestGrid(edge);
assert.equal(edgeGrid.elevation(edgeGrid.east,edgeGrid.north),edgeGrid.z[edgeGrid.w-1]);
assert.equal(edgeGrid.elevation(edgeGrid.west,edgeGrid.south),edgeGrid.z[(edgeGrid.h-1)*edgeGrid.w]);
assert.equal(edgeGrid.elevation(edgeGrid.east+edgeGrid.dx,edgeGrid.north),null);
unavailable.add('dem-ore.gz');
unavailable.add('local-6.gz');
assert.equal(await bestGrid(ficht),null);
unavailable.delete('local-6.gz');
assert.equal((await bestGrid(ficht)).key,'~6d58238a76');
unavailable.clear();
assert.equal((await bestGrid(ficht)).key,'ore');
unavailable.add('dem-klinovec.gz');
assert.equal((await bestGrid(klinovec)).key,'ore');
unavailable.clear();
const regional=[];
for(const key of Object.keys(regions)){
  const {w,h,west,south,east,north}=await getGrid(key);
  regional.push({key,w,h,west,south,east,north});
}
const features=await json('features'),landmarks=await json('landmarks'),search=await json('search');
assert.deepEqual(Object.keys(features).sort(),Object.keys(landmarks).sort());
const blocks=new Set(Object.entries(features).map(([id,k])=>k+'-'+id[0]));
let poi=0,ways=0,trees=0;
const found=new Set();
for(const key of blocks){
  const block=await json('vector-'+key);
  for(const [id,shape] of Object.entries(block)){
    assert.equal(features[id]+'-'+id[0],key);
    assert.ok(AREAS.has(id)&&!found.has(id));found.add(id);
    assert.deepEqual(shape[0],landmarks[id]);
    const d=decodeLayer(shape);
    for(const p of d.poi)assert.ok(Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180,'Point '+id);
    poi+=d.poi.length;ways+=d.ways.length;trees+=d.trees.length;
    for(const r of d.ways.concat(d.trees)){
      assert.ok(r.points.length>=2&&r.north<=90&&r.south>=-90&&r.west>=-180&&r.east<=180,'Path '+id);
    }
  }
}
assert.equal(found.size,Object.keys(features).length);
assert.ok(features['bcdeff232b']==='cz'&&landmarks['bcdeff232b'].length>10);
console.log(found.size,'detailed local maps,',poi,'landmarks,',ways,'paths and',trees,'woodland features including overlaps.');
const checked=new Set();
let runs=0,lifts=0,coords=0,heights=0;
for(const key of '0123456789abcdef') {
  const block=await json('pistes-'+key);
  const relief=await unzip('local-'+key);
  const localItems=Object.keys(local).filter(id=>id.startsWith(key) && Array.isArray(local[id]));
  const totals=localItems.reduce((sum,id)=>sum+local[id][5],0);
  assert.equal(totals,relief.length);
  for(const id of localItems) {
    const [w,s,e,n,pos,count]=local[id];
    assert.ok(AREAS.has(id) && w<e && s<n && pos>=0 && pos+count<=relief.length,'Invalid local index for '+id);
    const cols=relief.readUInt16LE(pos),rows=relief.readUInt16LE(pos+2);
    assert.ok(cols>=2 && rows>=2 && count===cols*rows*2+4);
    let z=0;
    for(let i=0;i<cols*rows;i++) {
      if(i%cols===0) z=0;
      z+=2*(relief[pos+4+i]+256*relief.readInt8(pos+4+cols*rows+i));
      if(z < -1200 || z>9600) throw Error('Height outside range in '+id);
    }
    heights+=cols*rows;
  }
  for(const [id,lines] of Object.entries(block)) {
    assert.ok(!checked.has(id) && id.startsWith(key));
    checked.add(id);
    const area=AREAS.get(id);
    assert.ok(Array.isArray(search[id]),'Missing search index '+id);
    for(const [i,lift,name,ref,grade] of search[id]){
      const raw=lines[i];
      if(!raw||raw[0]!==lift||raw[1]!==name||raw[2]!==ref||raw[3]!==grade)throw Error('Search index mismatch '+id+' '+i);
    }
    assert.ok(area && area.name && area.runs && area.lifts);
    const keyGrid=gridAt(area);
    assert.ok(keyGrid,'No grid for '+area.title);
    const [w,s,e,n]=regions[keyGrid]||local[id];
    let minX=area.lon,maxX=area.lon,minY=area.lat,maxY=area.lat;
    let nr=0,nl=0;
    for (const [lift,,, ,path] of lines) {
      const points=decode(path);
      assert.ok(points.length>=2,'Degenerate path for '+id);
      for(const {lon,lat,z} of points) {
        if(!(Number.isFinite(lon) && lon>=-180 && lon<=180 && lat>=-90 && lat<=90 && z>-800 && z<10000))
          throw Error('Invalid map coordinates in '+area.title);
        if(lon<w-1e-6||lon>e+1e-6||lat<s-1e-6||lat>n+1e-6) throw Error('Trail outside relief coverage at '+area.title);
        minX=Math.min(minX,lon);maxX=Math.max(maxX,lon);
        minY=Math.min(minY,lat);maxY=Math.max(maxY,lat);
      }
      coords+=points.length;
      if(lift) nl++;else nr++;
    }
    assert.equal(nr,area.runs);assert.equal(nl,area.lifts);
    // Independently check all complete grids against the resort envelope,
    // including crops for resorts outside every regional coverage.
    const candidates=regional.slice();
    if(Array.isArray(local[id])){
      const [west,south,east,north,pos]=local[id];
      candidates.push({key:'~'+id,west,south,east,north,w:relief.readUInt16LE(pos),h:relief.readUInt16LE(pos+2)});
    }
    const ranked=candidates.filter(g=>g.west<=minX&&g.east>=maxX&&g.south<=minY&&g.north>=maxY)
      .sort((a,b)=>terrainSpacing(a,area.lat)-terrainSpacing(b,area.lat)).map(g=>g.key);
    assert.deepEqual(choices[id]||[keyGrid],ranked,area.title);
    assert.equal(keyGrid,ranked[0],area.title);
    runs+=nr;lifts+=nl;
  }
  const sample=AREAS.get(localItems[0]);
  const grid=await getGrid(gridAt(sample));
  const lines=await getLines(sample);
  assert.ok(lines.length>0 && Number.isFinite(grid.elevation(sample.lon,sample.lat)));
}
for(const [id,[w,s,e,n]] of Object.entries(regions)) {
  const grid=await getGrid(id);
  assert.ok(Number.isFinite(grid.elevation((w+e)/2,(s+n)/2)));
  heights+=grid.w*grid.h;
}
assert.equal(checked.size,AREAS.size);
const ore=await getGrid('klinovec');
assert.ok(ore.dy*111320<5.2&&Math.abs(1244-ore.elevation(12.96797,50.3962))<1);
const kl=await getLines(AREAS.get('bcdeff232b'));
assert.ok(kl.some(l=>l.lift&&l.ref==='C'&&l.name==='Přemostěná')&&kl.some(l=>l.ref==='S'&&l.lift));
const tile=await lookup('ortho-info');
const jpeg=await unzip('ortho-klinovec');
assert.ok(jpeg.length>100000&&jpeg.readUInt16BE()===0xffd8&&jpeg.readUInt16BE(jpeg.length-2)===0xffd9);
assert.ok(tile.w>3000&&tile.h>2800&&Number(tile.year)>=2025);
assert.equal(kl.length,73);
for(const line of kl)for(const {lat,lon} of line.points)assert.ok(
  lon>=tile.west&&lon<=tile.east&&lat>=tile.south&&lat<=tile.north,'Outside survey '+line.name+' '+lat+' '+lon);
console.log(kl.length,'local map lines in survey bounds,',centers.length,'resort clocks and',Object.keys(zones).length,'zones.');
console.log('Verified',checked.size,'ski areas in',new Set([...AREAS.values()].map(a=>a.iso).filter(Boolean)).size,
  'countries or territories,',runs,'run segments,',lifts,'lift lines,',coords,'points and',heights,'terrain samples.');
