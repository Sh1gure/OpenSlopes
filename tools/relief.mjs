// Supplement the large, detailed Skadi regions with smaller, lower resolution
// elevation grids for other ski areas. Each Terrarium PNG is an array of
// heights, not a rendered map. The phone needs no network to use the result.
//
// node tools/relief.mjs /path/to/elevation-cache --plan
// node tools/relief.mjs /path/to/elevation-cache --download
import { PNG } from 'pngjs';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { bounds,decode } from '../web/app/atlas.js';
import { DEG,METRES } from '../web/app/analysis.js';

if (!process.argv[2]) throw new Error('Provide a cache folder for raw elevation data.');
const root=fileURLToPath(new URL('../web/maps/',import.meta.url));
const cache=join(resolve(process.argv[2]),'terrarium');
const unpack=name=>JSON.parse(gunzipSync(readFileSync(join(root,name+'.gz'))));
const catalog=new Map(unpack('catalog').map(a=>[a.id,a]));
const regions=Object.entries(JSON.parse(readFileSync(join(root,'terrain.json'))))
  // Klínovec's detailed survey is built on top of the original local
  // crop. Keep the crop reproducible when refreshing the global atlas.
  .filter(([id])=>id!=='ore'&&id!=='klinovec')
  .sort((a,b)=>a[1][4]-b[1][4]);
const index={};
const digits='0123456789abcdef';
const all=new Map();
const crops=[];
const run=promisify(execFile);

const worldX=(lon,n)=>n*(lon+180)/360-0.5;
const worldY=(lat,n)=>n*(1-Math.asinh(Math.tan(lat*DEG))/Math.PI)/2-0.5;
const tileName=(level,x,y)=>level+'-'+x+'-'+y;

for (const k of digits) {
  for (const [id,lines] of Object.entries(unpack('pistes-'+k))) {
    const b=bounds(lines.flatMap(l=>decode(l[4])));
    const [lon,lat]=catalog.get(id).center;
    if (!b || !Number.isFinite(b.w) || Math.max(b.w,b.h)>300000) throw Error('Check area '+id);
    // Choose the highest-resolution region that contains the full set of
    // trails plus a small margin. A centre can fall inside overlapping grids.
    const halfLon=b.w/(2*METRES*Math.cos(b.lat*DEG)),halfLat=b.h/(2*METRES);
    const best=regions.find(([, [w,s,e,n]])=>
      Math.min(lon,b.lon-halfLon)>=w+.002 && Math.max(lon,b.lon+halfLon)<=e-.002 &&
      Math.min(lat,b.lat-halfLat)>=s+.002 && Math.max(lat,b.lat+halfLat)<=n-.002);
    if (best) {index[id]=best[0];continue;}
    const width=Math.max(3000,Math.min(7000,b.w*.25+2100))+b.w/2;
    const height=Math.max(3000,Math.min(7000,b.h*.25+2100))+b.h/2;
    const dx=width/(METRES*Math.cos(b.lat*DEG)),dy=height/METRES;
    const west=Math.min(b.lon-dx,lon),south=Math.min(b.lat-dy,lat),east=Math.max(b.lon+dx,lon),north=Math.max(b.lat+dy,lat);
    const zoom=10, n=256*(2**zoom);
    const x0=worldX(west,n),x1=worldX(east,n),y0=worldY(north,n),y1=worldY(south,n);
    const stride=Math.max(1,(x1-x0)/520,(y1-y0)/520);
    const cols=Math.ceil((x1-x0)/stride)+1,rows=Math.ceil((y1-y0)/stride)+1;
    const required=[];
    for (let x=Math.floor(x0/256);x<=Math.floor((x1+1)/256);x++) {
      for (let y=Math.floor(y0/256);y<=Math.floor((y1+1)/256);y++) {
        const name=tileName(zoom,x,y);
        all.set(name,[zoom,x,y]);
        required.push(name);
      }
    }
    crops.push({id,west,east,north,south,cols,rows,n,zoom,required});
  }
}
mkdirSync(cache,{recursive:true});
const file=name=>join(cache,name+'.png');
const missing=[...all.keys()].filter(name=>!existsSync(file(name)));
console.log(crops.length,'local grids,',all.size,'source tiles,',missing.length,'not cached,',
  crops.reduce((n,c)=>n+c.rows*c.cols,0),'samples');
if(process.argv.includes('--plan')) process.exit(0);

function read(name) {
  const tile=PNG.sync.read(readFileSync(file(name)));
  if(tile.width!==256 || tile.height!==256) throw Error('Invalid terrain tile '+name);
  return tile.data;
}
if (missing.length && process.argv.includes('--download')) {
  let index=0,downloads=0,failures=0;
  async function fetchNext() {
    while(index<missing.length) {
      const name=missing[index++];
      const [z,x,y]=all.get(name);
      const url=`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
      try {
        await run('curl',['-L','-fsS','--connect-timeout','12','--max-time','55','--retry','2',
          '--user-agent','OpenSlopes/0.1.0 offline-elevation-build',url,'-o',file(name)+'.partial']);
        const pic=PNG.sync.read(readFileSync(file(name)+'.partial'));
        if(pic.width!==256 || pic.height!==256) throw Error('Unexpected dimensions');
        renameSync(file(name)+'.partial',file(name));
        downloads++;
        if(downloads%150===0 || downloads===missing.length) console.log('Cached',downloads,'of',missing.length);
      } catch(e) {
        console.warn('Skipped',name,String(e.message).slice(-180));
        failures++;
        if(failures>=8) throw Error('Download paused. Re-run to continue from this cache.');
      }
      await delay(120);
    }
  }
  await Promise.all(Array.from({length:4},fetchNext));
}
const unavailable=[...all.keys()].filter(name=>!existsSync(file(name)));
if(unavailable.length) throw Error('Missing '+unavailable.length+' source tiles. Use --download to complete the cache.');
// Process nearby regions together to reuse decoded source blocks.
crops.sort((a,b)=>a.required[0].localeCompare(b.required[0]));
const recent=new Map();
function crop({west,south,east,north,n,zoom,cols,rows,required}) {
  const tiles=new Map();
  for(const name of required) {
    if(!recent.has(name)) recent.set(name,read(name));
    const [,x,y]=all.get(name);
    tiles.set(x*65536+y,recent.get(name));
    while(recent.size>40) recent.delete(recent.keys().next().value);
  }
  const altitude=(x,y)=>{
    const data=tiles.get((x>>8)*65536+(y>>8));
    const i=4*((y&255)*256+(x&255));
    return data[i]*256+data[i+1]+data[i+2]/256-32768;
  };
  const out=Buffer.alloc(4+cols*rows*2);
  out.writeUInt16LE(cols,0);out.writeUInt16LE(rows,2);
  for(let j=0;j<rows;j++) {
    const y=worldY(north-(north-south)*j/(rows-1),n), iy=Math.floor(y), fy=y-iy;
    let previous=0;
    for(let i=0;i<cols;i++) {
      const x=worldX(west+(east-west)*i/(cols-1),n), ix=Math.floor(x), fx=x-ix;
      const top=altitude(ix,iy)*(1-fx)+altitude(ix+1,iy)*fx;
      const bottom=altitude(ix,iy+1)*(1-fx)+altitude(ix+1,iy+1)*fx;
      let z=Math.round((top*(1-fy)+bottom*fy)/2);
      if(z < -600 || z>4850) z=previous;
      const delta=z-previous, idx=j*cols+i;
      out[4+idx]=delta&255;out[4+idx+cols*rows]=(delta>>8)&255;
      previous=z;
    }
  }
  return out;
}
const groups=Object.fromEntries([...digits].map(d=>[d,{blocks:[],size:0}]));
for(const c of crops){
  const packed=crop(c);
  const group=groups[c.id[0]];
  index[c.id]=[c.west,c.south,c.east,c.north].map(n=>Number(n.toFixed(7))).concat(group.size,packed.length);
  group.blocks.push(packed);
  group.size+=packed.length;
}
let total=0;
for(const [d,group] of Object.entries(groups)){
  const compressed=gzipSync(Buffer.concat(group.blocks),{level:8});
  total+=compressed.length;writeFileSync(join(root,'local-'+d+'.gz'),compressed);
}
writeFileSync(join(root,'local-index.gz'),gzipSync(JSON.stringify(index),{level:8}));
console.log('Packed',crops.length,'local terrain grids,',total,'compressed bytes.');
