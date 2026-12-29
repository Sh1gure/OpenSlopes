import { tr } from './locale.js';
import { analyze, validPoint, MAX_GAP, bestRuns } from './analysis.js';
import { gridAt, getGrid, AREAS, nearby } from './atlas.js';
import { dateKey, esc } from './ui.js';
import { uid } from './storage.js';
import { inspectTrack } from './snowday.js';

const MAX_POINTS=180000;
const dateValid=s=>typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) &&
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
export const fields = ['runs','lifts','distance','vertical','top','moving','elapsed'];
const number = n=>typeof n==='number' && n>=0 && Number.isFinite(n);

export function prepare(input) {
  if (!input || typeof input.title!=='string' || !input.title.trim() || !dateValid(input.date))
    throw new Error(tr('Each day needs a title and a valid date.'));
  if (typeof input.id !== 'string' || !/^[a-zA-Z0-9_-]{8,80}$/.test(input.id))
    throw new Error(tr('Invalid day ID.'));
  const manual = !!input.manual;
  const day = {
    id:input.id, title:input.title.trim().slice(0,90), date:input.date, sport:input.sport==='snowboard'?'snowboard':'ski',
    areaId:AREAS.has(input.areaId)?input.areaId:null, notes:String(input.notes||'').trim().slice(0,3000),
    manual, estimated:!!input.estimated, corrections:{}, points:[],
    source:String(input.source||(manual?'Manual':'Phone')).slice(0,32),
    condition:String(input.condition||'').slice(0,48),
    cat:input.cat===true, favorite:input.favorite===true,
    riders:Array.isArray(input.riders)?input.riders.filter(x=>typeof x==='string'&& x.length<=100).slice(0,30):[],
    labels:Object.fromEntries(Object.entries(input.labels||{}).filter(([k,v])=>/^\d+$/.test(k)&&typeof v==='string'&&v.length<=120)),
    updated:Number.isSafeInteger(input.updated)?input.updated:0
  };
  day.areaIds=[...new Set([day.areaId,...(Array.isArray(input.areaIds)?input.areaIds:[])].filter(x=>AREAS.has(x)))].slice(0,10);
  if (manual) {
    day.summary={};
    for (const key of fields) {
      const n=input.summary?.[key]??0;
      if (!number(n) || n>10000000) throw new Error(tr('Check the values for your ski day.'));
      day.summary[key]=n;
    }
    const s=day.summary;
    if (s.top>100 || !Number.isInteger(s.runs) || !Number.isInteger(s.lifts) || s.moving>s.elapsed)
      throw new Error(tr('Check the speed, run count and duration.'));
    day.summary.average=s.moving?s.distance/s.moving:0;
    day.start=Date.parse(day.date+'T12:00:00Z');
    return day;
  }
  if (!Array.isArray(input.points) || input.points.length>MAX_POINTS || input.points.length<2)
    throw new Error(tr('A GPS recording needs at least two fixes and at most 180,000.'));
  for (const [k,v] of Object.entries(input.corrections||{})) {
    if (/^\d+$/.test(k) && ['run','lift','rest','track'].includes(v)) day.corrections[k]=v;
  }
  const raw=input.points.map(p=>{
    if (!validPoint(p)) throw new Error(tr('This track contains an invalid GPS fix.'));
    return { t:p.t,lat:p.lat,lon:p.lon,z:p.z??null,...(p.break?{break:true}:{}),
      ...(number(p.acc)?{acc:p.acc}:{}),...(number(p.v)?{v:p.v}:{}) };
  });
  day.rides=Array.isArray(input.rides)?input.rides.filter(r=>Array.isArray(r)&&r.length===2&&r.every(Number.isSafeInteger)&&r[1]>r[0]).slice(0,4000):[];
  if(Number.isSafeInteger(input.driveCut)&&raw[1].t<=input.driveCut&&input.driveCut<raw.at(-1).t)day.driveCut=input.driveCut;
  const result=analyze(raw,day.corrections,day);
  if (!result.legs.length) throw new Error(tr('No continuous GPS section was found. Check the timestamps and GPS accuracy.'));
  day.points=day.driveCut?raw:result.points;
  day.start=day.points[0].t;
  day.runBests=bestRuns(result.legs);
  const previous=Number.isSafeInteger(input.discardedFixes)&&input.discardedFixes>0?input.discardedFixes:0;
  const rejected=previous+(day.driveCut?0:result.rejected);
  if(rejected)day.discardedFixes=Math.min(MAX_POINTS,rejected);
  day.summary=result.summary;
  return day;
}

function element(parent, name) {
  return [...parent.children].find(child=>child.localName===name)?.textContent?.trim() || '';
}

// Do not splice ground elevations into a partially measured chairlift ride.
// A pause, a GPS interruption or a handoff starts an independent block.
function missingBlocks(raw) {
  const ranges=[];
  for(let start=0;start<raw.length;){
    let end=start,measured=false;
    do{
      if(raw[end].z!=null)measured=true;
      end++;
    }while(end<raw.length&&!raw[end].break&&raw[end].t-raw[end-1].t<=MAX_GAP);
    if(!measured)ranges.push([start,end]);
    start=end;
  }
  return ranges;
}
const derived=new WeakMap();
export function terrainAltitude(raw,grid,ranges=missingBlocks(raw)) {
  let points=raw;
  if(grid)for(const [start,end] of ranges)for(let i=start;i<end;i++){
    const p=raw[i];
    let entry=derived.get(p);
    if(!entry||entry.key!==grid.key){
      const z=grid.elevation(p.lon,p.lat)??grid.background?.elevation(p.lon,p.lat);
      entry={key:grid.key,point:z==null?null:{...p,z}};
      derived.set(p,entry);
    }
    if(entry.point){
      if(points===raw)points=raw.slice();
      points[i]=entry.point;
    }
  }
  return {points,estimated:points!==raw};
}
export async function estimateAltitude(raw) {
  const ranges=missingBlocks(raw);
  if(!ranges.length)return {points:raw,estimated:false};
  const grid=await getGrid(gridAt(raw[ranges[0][0]]));
  return terrainAltitude(raw,grid,ranges);
}

export async function readGpx(xml, name='Ski day', sport='ski') {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error(tr('Please use a plain GPX file without a document type or entities.'));
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if (doc.documentElement.localName!=='gpx' || doc.getElementsByTagName('parsererror').length)
    throw new Error(tr('This file does not look like a GPX track.'));
  const tracks = [...doc.getElementsByTagNameNS('*','trk')];
  const points=[];
  let title='', activity='', firstDate='', notes='';
  for (const track of tracks) {
    title ||= element(track,'name');
    notes ||= element(track,'desc');
    activity ||= element(track,'type').toLowerCase();
    for (const seg of track.getElementsByTagNameNS('*','trkseg')) {
      let gap=true;
      for (const node of seg.getElementsByTagNameNS('*','trkpt')) {
        const ele=element(node,'ele'), iso=element(node,'time');
        if (!iso || !Number.isFinite(Date.parse(iso))) throw new Error(tr('A ski recording needs a time on each GPX track point.'));
        firstDate ||= iso.slice(0,10);
        const point={ lat:parseFloat(node.getAttribute('lat')), lon:parseFloat(node.getAttribute('lon')),
          z:ele===''?null:Number(ele),t:Date.parse(iso) };
        if (!validPoint(point)) throw new Error(tr('This GPX has an invalid coordinate, altitude or time.'));
        if (gap && points.length) point.break=true;
        if (points.length && point.t<points.at(-1).t) throw new Error(tr('The GPX timestamps must be in chronological order.'));
        points.push(point);
        gap=false;
        if (points.length>MAX_POINTS) throw new Error(tr('Please split the GPX into smaller days.'));
      }
    }
  }
  if (points.length<2) throw new Error(tr('Select a recorded GPX track with at least two timed points.'));
  const area=nearby(points[0],11000)[0]?.area;
  const terrain=await estimateAltitude(points);
  const tags=await inspectTrack(points,area?.id);
  return prepare({
    id:uid(),title:title||area?.title||name.replace(/\.gpx$/i,'')||'Ski day',
    sport:activity.includes('snowboard')?'snowboard':activity.includes('ski')?'ski':sport,
    ...terrain,...tags,notes,source:'GPX',date:dateValid(firstDate)?firstDate:dateKey(new Date(points[0].t))
  });
}

export function asGpx(day) {
  const track=day.points.filter(p=>!day.driveCut||p.t<=day.driveCut).map((p,i,points)=>{
    const segment=i&&(p.break||p.t-points[i-1].t>MAX_GAP)?'</trkseg><trkseg>\n':'';
    const ele=p.z==null?'':`<ele>${p.z.toFixed(2)}</ele>`;
    return `${segment}<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}">${ele}<time>${new Date(p.t).toISOString()}</time></trkpt>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="OpenSlopes" xmlns="http://www.topografix.com/GPX/1/1">
<trk><name>${esc(day.title)}</name><type>${day.sport==='ski'?'AlpineSki':'Snowboard'}</type><trkseg>
${track}
</trkseg></trk></gpx>`;
}

export const archive = sessions => JSON.stringify({format:'OpenSlopes',version:1,sessions});
export function restore(text) {
  const data=typeof text==='string'?JSON.parse(text):text;
  if (data?.format!=='OpenSlopes' || data?.version!==1 || !Array.isArray(data.sessions))
    throw new Error(tr('Select an OpenSlopes JSON backup.'));
  return data.sessions.map(prepare);
}
export function distinct(before, incoming) {
  const known=new Set(before.map(d=>d.id));
  const starts=new Set(before.filter(d=>!d.manual).map(d=>d.start));
  return incoming.filter(day=>{
    if (known.has(day.id) || (!day.manual && starts.has(day.start))) return false;
    known.add(day.id);
    if (!day.manual) starts.add(day.start);
    return true;
  });
}
