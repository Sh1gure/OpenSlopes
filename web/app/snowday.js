import { tr,counted } from './locale.js';
// Activities are measured from the track. Mapped features supply hints, never replacement fixes.
import { DEG, METRES, distance, deltaLon } from './analysis.js';
import { nearby, getLines, AREAS } from './atlas.js';

const indexes = new WeakMap();
const cell = 100;
export function corridor(lines) {
  if (indexes.has(lines)) return indexes.get(lines);
  const center=lines[0]?.points[0] || {lat:0,lon:0};
  const scale=METRES*Math.cos(center.lat*DEG);
  const project=p=>[deltaLon(p.lon,center.lon)*scale,(p.lat-center.lat)*METRES];
  const cells=new Map();
  const key=(x,y)=>Math.floor(x/cell)*1e6+Math.floor(y/cell);
  for(const line of lines) {
    for(let i=1;i<line.points.length;i++) {
      const [x,y]=project(line.points[i-1]),[u,v]=project(line.points[i]);
      const dx=u-x,dy=v-y,len=Math.hypot(dx,dy);
      if (len<.1||len>30000) continue;
      const edge={x,y,dx,dy,len,line};
      const count=Math.ceil(2*len/cell);
      let prev;
      for(let j=0;j<=count;j++) {
        const k=key(x+dx*j/count,y+dy*j/count);
        if(k===prev) continue;
        if(!cells.has(k)) cells.set(k,[]);
        cells.get(k).push(edge);prev=k;
      }
    }
  }
  function lookup(p,radius=45,lift=null,from=null) {
    const [x,y]=project(p),[a,b]=from?project(from):[x,y];
    const d=Math.hypot(x-a,y-b);
    const matches=new Map();
    const base=key(x,y);
    for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) {
      for(const s of cells.get(base+i*1e6+j)||[]) {
        if(lift!=null && s.line.lift!==lift)continue;
        const t=Math.max(0,Math.min(1,((x-s.x)*s.dx+(y-s.y)*s.dy)/s.len**2));
        const dd=Math.hypot(x-s.x-s.dx*t,y-s.y-s.dy*t);
        if(dd>radius || matches.get(s.line)?.distance<=dd)continue;
        const align=d?Math.abs(((x-a)*s.dx+(y-b)*s.dy)/(d*s.len)):1;
        matches.set(s.line,{line:s.line,distance:dd,align});
      }
    }
    return [...matches.values()].sort((a,b)=>a.distance-b.distance);
  }
  indexes.set(lines,lookup);return lookup;
}

// A sufficiently long ride down a gondola or across a flat traverse can be
// identified even with no elevation. Do not infer this from a single crossing.
const incremental=new WeakMap();
export function liftHints(points,lines,live=false) {
  if (!lines.length) return [];
  const near=corridor(lines),saved=live&&incremental.get(points);
  const resume=saved&&saved.lines===lines&&points[saved.index-1]===saved.last&&points[0]===saved.first;
  const out=resume?saved.out.slice():[];
  let run=resume&&saved.run?{...saved.run}:null;
  function finish() {
    if(run && run.length>=95 && run.last-run.first>=23000 &&
      run.good/run.length>=.82 && run.fast/run.length<.08 && run.count>=4 &&
      (run.peak-run.low<25 || run.endZ<=run.startZ+10)) out.push([run.first,run.last]);
    run=null;
  }
  for(let i=resume?saved.index:1;i<points.length;i++){
    const p=points[i],a=points[i-1],dt=(p.t-a.t)/1000;
    if(p.break||dt>55||dt<=0){finish();continue;}
    const d=distance(a,p);
    if(d<1.6){if(run && p.t-run.last>16000)finish();continue;}
    const m=near(p,16,true,a).find(m=>m.align>.92);
    if(!m || d/dt>13 || (run && run.line!==m.line)) finish();
    if(!m || d/dt>13)continue;
    run??={first:a.t,startZ:a.z||0,line:m.line,peak:-Infinity,low:Infinity,count:0,good:0,length:0,fast:0};
    run.count++;run.length+=d;run.last=p.t;run.endZ=p.z||0;
    run.peak=Math.max(run.peak,p.z||0);run.low=Math.min(run.low,p.z||0);
    if(m.distance<=10)run.good+=d;
    if(d/dt>9)run.fast+=d;
  }
  // The recorder appends fixes. Keep the unfinalized ride so the next
  // update tests only the newly added edges, including any pause boundary.
  if(live&&points.length)incremental.set(points,{lines,run,index:points.length,last:points.at(-1),first:points[0],out:out.slice()});
  finish();return out;
}

// Score coverage rather than proximity to the village or the first GPS fix.
// Composite ski areas often contain the same pistes as constituent resorts.
export async function inspectTrack(points,preferred=null) {
  const anchors=[], candidates=new Map();
  for(let i=0;i<points.length;i+=Math.max(1,Math.floor(points.length/70))) {
    const p=points[i];anchors.push(p);
    if(anchors.length>1 && distance(anchors.at(-2),p)<100 && i%5)continue;
    for(const {area,d} of nearby(p,19000).slice(0,8))
      candidates.set(area.id,Math.min(d,candidates.get(area.id)??Infinity));
  }
  if(AREAS.has(preferred)&&anchors.some(p=>distance(AREAS.get(preferred),p)<30000))candidates.set(preferred,0);
  const selected=[...candidates].sort((a,b)=>a[1]-b[1]).slice(0,8);
  const options=[];
  for(const [id] of selected){
    const lines=await getLines(AREAS.get(id)), near=corridor(lines);
    const hits=anchors.map(p=>near(p,70).length>0);
    const count=hits.filter(Boolean).length;
    if(count>=Math.min(3,anchors.length))options.push({id,count,hits,lines});
  }
  options.sort((a,b)=>b.count-a.count || Number(b.id===preferred)-Number(a.id===preferred));
  const covered=new Set(),ids=[],rides=[];
  for(const o of options) {
    const fresh=o.hits.filter((hit,i)=>hit&&!covered.has(i)).length;
    if(fresh<Math.max(1,anchors.length*.09))continue;
    o.hits.forEach((v,i)=>{if(v)covered.add(i)});
    ids.push(o.id);rides.push(...liftHints(points,o.lines));
  }
  return {areaId:ids[0]||null,areaIds:ids,rides:rides.sort((a,b)=>a[0]-b[0])};
}

// Conservative suggestion only. A long fast, nearly level or gently climbing
// tail must follow slows/stops and move away from the mapped ski area.
export function driveStart(points,lines=[]) {
  if(points.length<10)return null;
  let end=points.length-1, i=end, fast=0, metres=0, vertical=0,off=0;
  const near=lines.length?corridor(lines):null;
  while(i>1){
    const p=points[i],a=points[i-1],seconds=(p.t-a.t)/1000;
    if(seconds<=0||p.break||seconds>30)break;
    const d=distance(a,p),speed=d/seconds;
    if(speed<2 || speed>60)break;
    if(speed>=13)fast+=d;
    metres+=d;
    if(!near||!near(p,60).length)off+=d;
    if(a.z!=null && p.z!=null)vertical+=Math.max(-15,Math.min(15,a.z-p.z));
    i--;
  }
  if(i<3||metres<1000||fast<.73*metres||off<.85*metres||points[end].t-points[i].t<60000||
    distance(points[i],points[end])<800 || Math.abs(vertical)>.065*metres)return null;
  const before=points[i-1],origin=points[i];
  if(!origin.break && distance(before,origin)/Math.max(.5,(origin.t-before.t)/1000)>2)return null;
  if(!near && !points.slice(0,i).some(p=>p.z!=null && p.z>(origin.z??Infinity)+50))return null;
  return origin.t;
}

export function grades(points,heights=points.map(p=>p.z)) {
  const out=new Array(points.length).fill(null);
  let start=0;
  for(let i=1;i<points.length;i++){
    if(points[i].break){start=i;continue;}
    while(start<i-1 && distance(points[start+1],points[i])>=20)start++;
    const d=distance(points[start],points[i]);
    if(d>=3 && heights[i]!=null && heights[start]!=null)out[i]=100*(heights[i]-heights[start])/d;
  }
  return out;
}

export function qualityFlags(data) {
  const flags=[];
  if(data.rejected)flags.push(counted(data.rejected,'discarded fix'));
  const gaps=data.points.slice(1).filter(p=>p.break).length;
  if(gaps)flags.push(counted(gaps,'recording break'));
  if(data.summary.unclassified)flags.push(tr('unclassified movement'));
  if(data.points.some(p=>p.acc>35))flags.push(tr('weak GPS'));
  if(data.legs.some(l=>l.sparse))flags.push(tr('limited speed samples'));
  if(data.legs.some(l=>l.limited))flags.push(tr('speed spikes reduced'));
  if(data.heights.includes(null))flags.push(tr('missing elevation'));
  return flags;
}
