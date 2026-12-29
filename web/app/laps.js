import { DEG,METRES,deltaLon,distance } from './analysis.js';
import { bounds } from './atlas.js';

export function arcData(points) {
  const box=bounds(points);
  if(!box)return null;
  const scale=METRES*Math.cos(box.lat*DEG);
  return {...box,project:(p,x,y,w,h)=>{
    const ratio=Math.min(w/Math.max(1,box.w),h/Math.max(1,box.h));
    return [x+w/2+deltaLon(p.lon,box.lon)*scale*ratio,y+h/2-(p.lat-box.lat)*METRES*ratio];
  }};
}

// At the start and end of an individual run, wait for real movement.
// Retain every in-run stop. Group playback always keeps the original
// absolute clock, including the time spent waiting.
export function timedLeg(a,leg){
  let first=leg.from,last=leg.to;
  while(first<last-1 && !a.speeds[first+1])first++;
  while(last>first+1 && !a.speeds[last])last--;
  return a.points.slice(first,last+1).map((p,i)=>({
    ...p,z:a.heights[first+i],v:a.speeds[first+Math.max(1,i)]}));
}

export function progressPath(points) {
  const path=new Float64Array(points.length);
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],d=distance(a,b);
    const rise=a.z==null||b.z==null?0:Math.min(d,Math.abs(a.z-b.z));
    path[i]=path[i-1]+(b.break?0:Math.hypot(d,rise));
  }
  return path;
}

// Track coordinates are interpolated only between continuous fixes. Pins
// disappear on gaps and outside the approved section of a group replay.
export function racePosition(points,path,t,sync){
  const first=points[0],last=points.at(-1),before=t<first.t,after=t>last.t;
  let lo=0,hi=points.length-1;
  while(lo<hi){
    const mid=Math.ceil((lo+hi)/2);
    if(points[mid].t<=t)lo=mid;else hi=mid-1;
  }
  const a=points[lo],b=points[lo+1],gap=!!b?.break&&t>a.t;
  const ratio=!b||b.break||before||b.t<=a.t?0:(t-a.t)/(b.t-a.t);
  const mix=k=>!ratio?a[k]:a[k]==null||b[k]==null?null:a[k]+ratio*(b[k]-a[k]);
  return {before,after,gap,done:t>=last.t,visible:!gap&&!before&&(!after||!sync),
    lat:mix('lat'),lon:!ratio?a.lon:deltaLon(a.lon+ratio*deltaLon(b.lon,a.lon),0),z:mix('z'),v:mix('v'),
    length:path[lo]+(ratio?(path[lo+1]-path[lo])*ratio:0)};
}
