// An optional map annotation. Never change GPS positions, run classification
// or measured distances in order to fit a trail on the map.
import { DEG, METRES, deltaLon } from './analysis.js';
const CELL=80;
const MATCH=28;
const cache=new WeakMap();

function buildIndex(lines) {
  const centre=lines[0].points[0];
  const slope=METRES*Math.cos(centre.lat*DEG);
  const x=p=>deltaLon(p.lon,centre.lon)*slope;
  const y=p=>(p.lat-centre.lat)*METRES;
  const cells=new Map();
  for (const l of lines) {
    const name=String(l.name || l.ref || '').trim();
    if (!name) continue;
    for (let i=1;i<l.points.length;i++) {
      const a=l.points[i-1],b=l.points[i];
      const ax=x(a),ay=y(a),dx=x(b)-ax,dy=y(b)-ay,d2=dx*dx+dy*dy;
      if (d2<.01 || d2>30000**2) continue;
      const segment={name,lift:l.lift,ax,ay,dx,dy,d2};
      // Walk long lift spans instead of filling the entire bounding rectangle.
      const steps=Math.ceil(Math.sqrt(d2)/(CELL/2));
      let last;
      for(let j=0;j<=steps;j++) {
        const key=Math.floor((ax+dx*j/steps)/CELL)*100000+Math.floor((ay+dy*j/steps)/CELL);
        if (key===last) continue;
        last=key;
        if(!cells.has(key)) cells.set(key,[]);
        cells.get(key).push(segment);
      }
    }
  }
  function nearest(px,py,vx,vy,lift) {
    const cx=Math.floor(px/CELL),cy=Math.floor(py/CELL);
    let best=MATCH**2, label='';
    for(let i=cx-1;i<=cx+1;i++) for(let j=cy-1;j<=cy+1;j++) {
      const entries=cells.get(i*100000+j);
      if(!entries) continue;
      for(const s of entries) {
        if (s.lift!==lift) continue;
        const x=px-s.ax,y=py-s.ay;
        const along=Math.max(0,Math.min(1,(x*s.dx+y*s.dy)/s.d2));
        const dd=(x-s.dx*along)**2+(y-s.dy*along)**2;
        if (dd>=best) continue;
        const alignment=(vx*s.dx+vy*s.dy)**2/s.d2;
        if (alignment<(lift?.63:.15)) continue;
        const score=dd+130*(1-Math.min(1,alignment));
        if (score<best) {best=score;label=s.name;}
      }
    }
    return label;
  }
  return {x,y,nearest};
}

export function matchTrails(analysis,lines) {
  if (!lines.length) return;
  if (!cache.has(lines)) cache.set(lines,buildIndex(lines));
  const {x,y,nearest}=cache.get(lines);
  for(const leg of analysis.legs) {
    if (!['run','lift'].includes(leg.kind) || leg.length<80) continue;
    const scores=new Map();
    const lift=leg.kind==='lift';
    let previous=analysis.points[leg.from],length=0;
    for(let i=leg.from+1;i<=leg.to;i++) {
      const p=analysis.points[i];
      const px=x(previous),py=y(previous),dx=x(p)-px,dy=y(p)-py,d=Math.hypot(dx,dy);
      if (d<15 && i!==leg.to) continue;
      previous=p;
      if (d<2) continue;
      length+=d;
      if(d>500) continue;
      const n=Math.ceil(d/40);
      for(let j=0;j<n;j++) {
        const ratio=(j+0.5)/n;
        const name=nearest(px+ratio*dx,py+ratio*dy,dx/d,dy/d,lift);
        if(name) scores.set(name,(scores.get(name)||0)+d/n);
      }
    }
    const names=[...scores.keys()].filter(name=>scores.get(name)>=Math.max(55,length*.12))
      .sort((a,b)=>scores.get(b)-scores.get(a));
    const overlap=names.reduce((sum,n)=>sum+scores.get(n),0);
    if(length && overlap>=length*.42) {
      leg.near=names.slice(0,3).join(' · ');
      leg.confidence=overlap/length;
      leg.ambiguous=leg.confidence<.72 || (names.length>1&&scores.get(names[1])>.55*scores.get(names[0]));
    }
  }
}
