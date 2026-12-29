// Pick terrain before bundling so phones and the site read just one grid
// on a normal visit. The original crop remains in the atlas for fallback.
import { readFileSync,writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decode, KLINOVEC, terrainSpacing } from '../web/app/atlas.js';
import regions from '../web/maps/terrain.json' with {type:'json'};
import ore from '../web/app/ore-geometry.json' with {type:'json'};

const raw=name=>gunzipSync(readFileSync(new URL('../web/maps/'+name+'.gz',import.meta.url)));
const json=name=>JSON.parse(raw(name));
function raster(box,data,offset=0){
  const [west,south,east,north]=box;
  const w=data.readUInt16LE(offset),h=data.readUInt16LE(offset+2);
  return {west,south,east,north,w,h};
}
const inside=({west,south,east,north},{lat,lon})=>lon>=west&&lon<=east&&lat>=south&&lat<=north;

export function terrainOptions(){
  const local=json('local-index'),catalog=json('catalog');
  const grids=Object.entries(regions).map(([key,box])=>[key,raster(box,raw('dem-'+key))]);
  const result={};
  let prefix,lines,block;
  for(const area of catalog.sort((a,b)=>a.id.localeCompare(b.id,'en'))){
    const {id,center:[lon,lat]}=area;
    const origin={lon,lat},crop=local[id],regional=grids.filter(([,grid])=>inside(grid,origin));
    // When the centre is outside all regional coverages, only the
    // resort's own Terrarium crop applies. All crops share one source zoom.
    if(!regional.length)continue;
    if(prefix!==id[0]){
      prefix=id[0];
      lines=json('pistes-'+prefix);
      block=raw('local-'+prefix);
    }
    const points=lines[id].flatMap(line=>decode(line[4]));
    if(id===KLINOVEC){
      points.push(...json('pistes-3')['3cc92c542d'].flatMap(line=>decode(line[4])),
        ...ore.lifts.flatMap(line=>line[4]),{lon:12.96797,lat:50.3962});
    }
    const candidates=regional.filter(([,grid])=>points.every(p=>inside(grid,p)));
    if(Array.isArray(crop)){
      const grid=raster(crop,block,crop[4]);
      if(points.every(p=>inside(grid,p)))candidates.push(['~'+id,grid]);
    }
    if(!candidates.length)throw Error('Missing complete terrain coverage for '+id);
    // Store only overrides and fallbacks. Avoid duplicating local-index.gz.
    const preferred=typeof crop==='string'?crop:'~'+id;
    candidates.sort(([,a],[,b])=>terrainSpacing(a,lat)-terrainSpacing(b,lat));
    if(candidates.length>1||candidates[0][0]!==preferred)result[id]=candidates.map(([key])=>key);
  }
  return result;
}

export function updateTerrainOptions(){
  const path=new URL('../web/app/terrain-options.json',import.meta.url);
  const next=JSON.stringify(terrainOptions(),null,2)+'\n';
  if(readFileSync(path,'utf8')!==next)writeFileSync(path,next);
}
