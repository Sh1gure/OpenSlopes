import { localCountry,tr } from './locale.js';
import { distance, DEG, METRES, deltaLon } from './analysis.js';
import ore from './ore-geometry.json' with {type:'json'};
import grids from '../maps/terrain.json' with { type: 'json' };
import terrainOptions from './terrain-options.json' with { type: 'json' };

export const HOME = 'fc76f378a2';
export const KLINOVEC='bcdeff232b';
export const DISCOVER = [KLINOVEC, HOME, '19291bc', '3ab7375', '7467b4b', 'fa9477e', '88a22ba',
  'c2fba99', '180faee', '1eeb56a', 'd5ff708', '3dad9d6', 'eeb0667'];
export const AREAS = new Map();
let areaGrids={};
const regionKeys=Object.keys(grids).sort((a,b)=>grids[a][4]-grids[b][4]);
const aliases = {
  bcdeff2:'Klínovec', '6d58238':'Fichtelberg · Oberwiesenthal',
  fc76f37: 'Zermatt', '7467b4b': 'Niseko United', fa9477e: 'Verbier · 4 Vallées',
  c2fba99: 'Chamonix · Brévent / Flégère', '180faee': 'Saalbach Hinterglemm',
  '9e8a091': 'Zugspitze', '1eeb56a': 'Kitzbühel · KitzSki', '2720674': 'Breckenridge',
  '3dad9d6': 'Park City', '3ab7375': 'Val Thorens · Orelle'
};
export const normalize = s => s.normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .toLowerCase().replace(/ß/g, 'ss').replace(/ø/g, 'o').replace(/['’\-–]/g, ' ');

export async function bytes(name) {
  let input;
  if (globalThis.localFiles || globalThis.readBundledMap) {
    const binary = atob(globalThis.localFiles?globalThis.localFiles[name]:await globalThis.readBundledMap(name));
    const data = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
    input = new Blob([data]).stream();
  } else {
    const response = await fetch('./maps/' + name + '.gz');
    if (!response.ok) throw new Error(tr('Offline map data is unavailable.'));
    // Some hosts set Content-Encoding for .gz resources. In that case the
    // browser has already expanded the bytes by the time fetch returns.
    const data = new Uint8Array(await response.arrayBuffer());
    if (data[0]!==0x1f || data[1]!==0x8b) return new Response(data);
    input = new Blob([data]).stream();
  }
  return new Response(input.pipeThrough(new DecompressionStream('gzip')));
}

export async function loadCatalog(read=bytes) {
  const [values,index] = await Promise.all([
    read('catalog').then(r=>r.json()),
    read('local-index').then(r=>r.json()).catch(()=>({}))
  ]);
  areaGrids=index;
  AREAS.clear();
  for (const item of values) {
    item.title = aliases[item.id.slice(0, 7)] || item.name;
    if(item.id===KLINOVEC){
      item.locality='Loučná pod Klínovcem';
      item.region='Krušné hory';
      item.center=[12.96797,50.3962];
      item.aliases='Boží Dar Neklid Jáchymov Keilberg Karlovy Vary Karlovarský kraj Ústecký kraj Ore Mountains Erzgebirge Česká republika Česko Czech Republic';
    }
    item.search = normalize([item.title, item.name, item.locality, item.region, item.country, item.iso,item.aliases,localCountry(item,'cs')].join(' '));
    item.lon = item.center[0];
    item.lat = item.center[1];
    AREAS.set(item.id, item);
  }
  return AREAS;
}

export function searchAreas(input, favorites = []) {
  const q = normalize(input.trim());
  const areas = [...AREAS.values()];
  if (!q) {
    const picked = [...favorites, ...DISCOVER].map(id => areas.find(a => a.id.startsWith(id))).filter(Boolean);
    return [...new Set(picked)];
  }
  const keywords = q.split(/\s+/);
  const score = a => normalize(a.title) === q ? 0 : a.search.startsWith(q) ? 1 :
    normalize(a.title).includes(q) ? 2 : 3;
  return areas.filter(a => keywords.every(k => a.search.includes(k))).sort((a,b) => score(a) - score(b));
}

export function nearby(point, maxMeters = 20000) {
  return [...AREAS.values()].map(area => ({ area, d: distance(point, area) }))
    .filter(x => x.d < maxMeters).sort((a,b) => a.d - b.d);
}

export function decode(s, hasElevation=true) {
  const result = [];
  let i = 0;
  function read() {
    let v = 0, shift = 0, c;
    do {
      c = s.charCodeAt(i++) - 63;
      v |= (c & 31) << shift;
      shift += 5;
    } while (c >= 32);
    return (v >>> 1) ^ -(v & 1);
  }
  let lon = 0, lat = 0, z = 0;
  while (i < s.length) {
    lon += read();
    lat += read();
    if(hasElevation) z += read();
    result.push({ lon: lon / 100000, lat: lat / 100000, z:hasElevation?z:undefined });
  }
  return result;
}

const logical = new Map();
export async function getLines(area) {
  if (!area||area.custom) return [];
  if (logical.has(area.id)) return logical.get(area.id);
  const group = await (await bytes('pistes-' + area.id[0])).json();
  let network=group[area.id];
  if(area.id===KLINOVEC){
    // Separate Boží Dar source features belong to the same operator.
    const extra=(await (await bytes('pistes-3')).json())['3cc92c542d'];
    network=network.concat(extra,ore.lifts);
  }
  const lines = network.map(([isLift, name, ref, grade, path], id) => {
    const former=name;
    if(area.id===KLINOVEC){
      if(isLift)name=({C:'Přemostěná',E:'U Zabitého',F:'MiniAreál'})[ref]||name;
      else name=({'4':'U Zabitého','6':'Funpark','3a':'Lyžařská cesta'})[ref]||name;
    }
    const points = typeof path==='string'?decode(path):path.map(p=>({...p}));
    let length = 0, high = -Infinity, low = Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i) length += Math.hypot(distance(p, points[i-1]), p.z - points[i-1].z);
      high = Math.max(high, p.z);
      low = Math.min(low, p.z);
    }
    const lift = !!isLift;
    const fallback = lift ? 'Lift' : 'Piste';
    return { id, lift, name, get label(){return name || tr(fallback)+(ref?' '+ref:'')}, ref, grade, points, length, high, low,former:former&&former!==name?former:null,
      color: lineColor(grade, area.scheme, lift) };
  }).filter(line => line.points.length > 1).sort((a, b) => b.length - a.length);
  if (logical.size >= 3) logical.delete(logical.keys().next().value);
  logical.set(area.id, lines);
  return lines;
}

export function lineColor(grade, scheme, lift = false) {
  if (lift) return '#435267';
  const blue = '#177bde', green = '#08a67c', red = '#ee4c55', black = '#223144';
  if (grade === 'freeride') return '#e0961f';
  if (grade === 'novice') return green;
  if (grade === 'easy') return scheme === 'europe' ? blue : green;
  if (grade === 'intermediate') return scheme === 'north_america' ? blue : red;
  return grade ? black : '#6a8195';
}

export function bounds(points) {
  if (!points.length) return null;
  let west = Infinity, east = -Infinity, north = -Infinity, south = Infinity;
  for (const p of points) {
    const lon = points[0].lon + deltaLon(p.lon, points[0].lon);
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    north = Math.max(north, p.lat);
    south = Math.min(south, p.lat);
  }
  const lat = (north + south) / 2;
  const lon = (west + east) / 2;
  return { lat, lon, w: (east - west) * METRES * Math.cos(lat * DEG), h: (north - south) * METRES };
}

// Compare the largest sample spacing at the resort latitude. Regional
// rasters are sampled in degrees and downloaded tiles use Mercator.
export function terrainSpacing({west,south,east,north,w,h},lat) {
  return METRES*Math.max((east-west)*Math.cos(lat*DEG)/(w-1),(north-south)/(h-1));
}

function gridChoices(point,area) {
  if (!point) return [];
  const contains=([w,s,e,n])=>point.lon>=w && point.lon<=e && point.lat>=s && point.lat<=n;
  const id=area?.id||point.id;
  const spec=areaGrids[id];
  // The build checks every trail, lift and resort centre against the
  // grids. A focus point may lie beyond that resort, e.g. on a tour.
  const choices=Array.isArray(terrainOptions[id])?terrainOptions[id]:(spec?[typeof spec==='string'?spec:'~'+id]:[]);
  const matching=choices.filter(key=>{
    const box=key.startsWith('~')?areaGrids[key.slice(1)]:grids[key];
    return Array.isArray(box)&&contains(box);
  });
  if(matching.length)return matching;
  const high=regionKeys.filter(key=>contains(grids[key]));
  if(high.length)return high;
  const local=Object.keys(areaGrids).find(key=>Array.isArray(areaGrids[key]) && contains(areaGrids[key]));
  return local?['~'+local]:[];
}

export function gridAt(point,area) {
  return gridChoices(point,area)[0]??null;
}

export async function bestGrid(point,area) {
  // Only request an alternate on failure. Even if every elevation file
  // is unavailable, the 2D trail network can still be displayed.
  for(const key of gridChoices(point,area)){
    const result=await getGrid(key).catch(()=>null);
    if(result)return result;
  }
  return null;
}

let lastGrid;
export async function getGrid(key) {
  if (!key) return null;
  if (lastGrid?.key === key) return lastGrid;
  const local=key.startsWith('~');
  const spec=local?areaGrids[key.slice(1)]:grids[key];
  if (!spec) return null;
  const data = await (await bytes(local?'local-'+key[1]:'dem-'+key)).arrayBuffer();
  const raw = local?data.slice(spec[4],spec[4]+spec[5]):data;
  const view = new DataView(raw);
  const w = view.getUint16(0,true), h = view.getUint16(2,true);
  if(w<2||h<2||raw.byteLength!==4+2*w*h)throw Error(tr('Offline map data is unavailable.'));
  const lo = new Uint8Array(raw, 4, w*h);
  const hi = new Int8Array(raw, 4 + w*h);
  const quarter=key==='klinovec';
  const z = quarter?new Float32Array(w*h):new Int16Array(w*h);
  for (let i = 0; i < z.length; i++) {
    z[i] = (i % w === 0 ? 0 : z[i-1]) + (quarter?.25:2) * (lo[i] + (hi[i] << 8));
  }
  const [west, south, east, north] = spec;
  const dx = (east - west) / (w-1), dy = (north - south) / (h-1);
  function elevation(lon, lat) {
    const x = deltaLon(lon, west) / dx, y = (north-lat) / dy;
    if (lon<west || lon>east || lat<south || lat>north) return null;
    // Some area centres are exactly on the last row or column.
    const i = Math.min(w-2,Math.floor(x)), j = Math.min(h-2,Math.floor(y));
    const a = x-i, b = y-j, k = j*w + i;
    return (1-b) * ((1-a)*z[k] + a*z[k+1]) + b*((1-a)*z[k+w]+a*z[k+w+1]);
  }
  // Coarser regional relief surrounds the detailed Czech survey. Preserve
  // a separate grid so near-resort slope calculations keep full resolution.
  const background=quarter?await getGrid('ore').catch(()=>null):null;
  lastGrid = { key, local,interval:quarter||key==='ore'?25:100, w,h, z, west,south,east,north,dx,dy,elevation,background };
  return lastGrid;
}

// The sample follows mapped trails. The timestamps, stops and speeds are simulated.
// Selecting by name and endpoints keeps the itinerary independent of file order.
export async function sampleDay(id=HOME) {
  if(id===KLINOVEC)return sampleKlinovec();
  const area = AREAS.get(HOME), lines = await getLines(area);
  const path = [
    ['Zermatt–Sunnegga funicular', true], ['Sunnegga-Blauherd', true],
    ['Blauherd - Rothorn', true], ['Kumme', false], ['Tufternkumme', false],
    ['Kumme', true, true], ['Kumme', true],
    ['Rotweng', false], ['Standard', false], ['Easy Run', false],
    ['Findelbahn (Eja-Breitenboden)', true], ['Grünsee', false],
    ['Gant - Hohtälli', true], ['Hohtälli', false], ['Gornergrat', false],
    ['Riffelalp', false], ['Landtunnel', false], ['Schweigmatten', false],
    ['Matterhorn Express 2', true], ['Skiweg', false], ['Furgg - Furi', false],
    ['Blatten', false]
  ];
  const points = [];
  let t = new Date(2026, 1, 21, 9, 14).getTime();
  function add(p, dt) {
    t += Math.round(dt * 1000);
    points.push({ lat: p.lat, lon: p.lon, z: p.z, t, acc: 3 });
  }
  let seq = 0;
  for (const [name, lift, lower] of path) {
    const line = lines.find(l => l.name === name && l.lift === lift &&
      (name !== 'Kumme' || !lift || (lower ? l.low < 2500 : l.low >= 2500)));
    if (!line) continue;
    const pts = [...line.points];
    if ((pts[0].z > pts.at(-1).z) === lift) pts.reverse();
    if (points.length && (points.at(-1).z - points.at(-2).z > 0) !== lift) {
      for (let k=0; k<6; k++) add(points.at(-1), 12);
    }
    if (!points.length) add(pts[0],0);
    for (const p of pts) {
      const prev = points.at(-1);
      const d = distance(prev, p);
      if (d < 1) continue;
      const speed = lift ? 4.8 : 10.1 + 4.7 * Math.sin(seq * .052) + 1.8 * Math.cos(seq * .11);
      const count = Math.max(1, Math.ceil(d/30));
      for (let j = 1; j <= count; j++) {
        const f = j / count;
        add({ lon: prev.lon+(p.lon-prev.lon)*f, lat: prev.lat+(p.lat-prev.lat)*f,
          z: prev.z+(p.z-prev.z)*f }, d/speed/count);
        seq++;
      }
    }
  }
  return { id:'sample', title:'Zermatt', date:'2026-02-21', areaId:HOME, sport:'ski',
    sample:true, points, notes:tr('Sample day on mapped trails with simulated GPS times and speeds.') };
}

// A reproducible synthetic ski day on the mapped chairlifts. Every timestamp,
// pause, switch of chair and speed is invented and labeled as sample data.
async function sampleKlinovec(){
  const lines=await getLines(AREAS.get(KLINOVEC)),points=[];
  const path=['B','3','B','2','D','2','D','8','B','3','B','3'];
  let t=Date.parse('2026-02-14T08:13:00Z'),wave=0;
  function add(p,dt){t+=Math.round(dt*1000);points.push({lat:p.lat,lon:p.lon,z:p.z,t,acc:4});}
  for(const ref of path){
    const l=lines.find(l=>l.ref===ref);
    if(!l)throw new Error(tr('Sample route unavailable.'));
    if(points.length){
      for(let j=0;j<(l.lift?9:4);j++)add(points.at(-1),12);
    }
    for(const p of l.points){
      const a=points.at(-1);if(!a){add(p,0);continue;}
      const d=distance(a,p);if(d<.6)continue;
      const n=Math.ceil(d/22);
      for(let i=1;i<=n;i++){
        const f=i/n,speed=l.lift?4.7:8.6+3.1*Math.sin(wave++*.058);
        add({lon:a.lon+(p.lon-a.lon)*f,lat:a.lat+(p.lat-a.lat)*f,z:a.z+(p.z-a.z)*f},d/n/speed);
      }
    }
  }
  return {id:'sample',title:'Klínovec',areaId:KLINOVEC,sport:'ski',date:'2026-02-14',sample:true,points,
    notes:tr('Simulated GPS on the CineStar Express and Dámská lifts and the Pařezovka, Dámská and Přemostěná pistes.')};
}
