// Heart readings stay in their own store. Day data never embeds a pulse.
// Values are presentation inputs, not exercise targets or medical guidance.
export const exampleZones=[100,120,140,160];
export const validZones=v=>Array.isArray(v)&&v.length===4&&v.every((b,i)=>Number.isInteger(b)&&b>=25&&b<=250&&(!i||b>v[i-1]));
export const zoneFor=(bpm,levels)=>levels.filter(v=>bpm>=v).length;
export const validBpm=n=>Number.isFinite(n)&&n>=20&&n<=250;

export function decodeHeart(view){
  if(view?.byteLength<2||!view)return null;
  const flags=view.getUint8(0);
  // HRS 1.0, Heart Rate Measurement. Unsupported contact detection
  // is different from a supported sensor reporting no body contact.
  if((flags&6)===4)return null;
  if((flags&1)&&view.byteLength<3)return null;
  const bpm=flags&1?view.getUint16(1,true):view.getUint8(1);
  return validBpm(bpm)?bpm:null;
}
export function normalizeReadings(values,from,to){
  const unique=new Map();
  for(const sample of values||[]){
    if(!sample||!validBpm(sample.bpm)||!Number.isSafeInteger(sample.t)||sample.t<from||sample.t>to)continue;
    unique.set(sample.t,{t:sample.t,bpm:Math.round(sample.bpm)});
  }
  return [...unique.values()].sort((a,b)=>a.t-b.t);
}
export function samplePulse(a){
  const values=[];
  let bpm=98,n=0;
  for(const l of a.legs){
    for(let t=a.points[l.from].t;t<a.points[l.to].t;t+=5000){
      const target=l.kind==='run'?146+4*Math.sin(n/30):l.kind==='lift'?106:92;
      bpm+=(target-bpm)*.16+1.6*Math.sin(++n*.32);
      values.push({t,bpm:Math.round(bpm)});
    }
  }
  return values;
}
const metrics=()=>({time:[0,0,0,0,0],count:0,sum:0,peak:0,seconds:0,weighted:0});
function add(m,v,duration,zone){
  m.time[zone]+=duration;
  m.count++;m.sum+=v;m.peak=Math.max(m.peak,v);
  m.seconds+=duration;m.weighted+=v*duration;
}
function result(m){
  const average=m.seconds?m.weighted/m.seconds:m.count?m.sum/m.count:null;
  return {time:m.time,average:average==null?null:Math.round(average),peak:m.peak||null,
    seconds:m.seconds,count:m.count,high:m.time[3]+m.time[4]};
}
// Limit each reading to the next reading or 15 s. Skip signal gaps,
// pauses and time outside the actual track, including any removed drive.
// The day includes rests. The per-leg rows never double count a boundary.
export function matchHeart(a,raw,levels){
  if(!validZones(levels))throw new RangeError('Expected four increasing thresholds.');
  const p=a.points,samples=normalizeReadings(raw,p[0].t,p.at(-1).t);
  const daily=metrics(),segments=a.legs.map(metrics),series=[];
  let k=0;
  for(let i=0;i<samples.length;i++){
    const {t,bpm}=samples[i];
    while(k<a.legs.length-1&&p[a.legs[k].to].t<=t)k++;
    const l=a.legs[k];
    if(!l||t<p[l.from].t||t>p[l.to].t)continue;
    const zone=zoneFor(bpm,levels);
    const stop=Math.min(samples[i+1]?.t??t,t+15000,p[l.to].t);
    const seconds=Math.max(0,stop-t)/1000;
    add(daily,bpm,seconds,zone);add(segments[k],bpm,seconds,zone);
    series.push({t,bpm,zone,k});
  }
  return {day:result(daily),legs:segments.map(result),series};
}
export function workout(a,day,uphill=-1){
  if(day.manual||day.sample||!a?.points?.length)return null;
  const leg=uphill<0?null:a.legs[uphill],p=a.points;
  if(uphill>=0&&(!leg||leg.cat||leg.kind!=='lift'||leg.vertical<8))return null;
  const from=p[leg?.from??0].t,to=p[leg?.to??(p.length-1)].t;
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from>=to||to-from>86400000)return null;
  const downhill=leg?[]:a.legs.filter(l=>l.kind==='run'||l.kind==='track');
  const sections=(leg?[leg]:downhill).map(l=>({from:p[l.from].t,to:p[l.to].t,distance:Math.round(l.length)}));
  if(!sections.length)return null;
  const train=leg?'uphill':day.sport==='snowboard'?'snowboard':'ski';
  return {id:'os-'+train+'-'+from,from,to,sport:train,sections,distance:sections.reduce((s,v)=>s+v.distance,0),
    vertical:Math.round(leg?leg.vertical:a.summary.vertical),active:Math.round(leg?leg.moving:a.summary.moving)};
}

// Compare instants from a sensor or system workout with existing intervals.
// Titles and date strings aren't stable across locale changes and time zones.
export function cleanWorkouts(items,from,to){
  const found=new Map();
  for(const item of items||[]){
    if(!['ski','snowboard','uphill'].includes(item?.sport)||!Number.isSafeInteger(item.start)||!Number.isSafeInteger(item.end)
      ||item.start<from||item.end>to||item.end<=item.start||item.end-item.start>86400000)continue;
    found.set(item.start,{start:item.start,end:item.end,sport:item.sport,own:item.own===true,
      distance:Number.isFinite(item.distance)&&item.distance>0&&item.distance<1000000?item.distance:0});
  }
  return [...found.values()].sort((a,b)=>b.start-a.start);
}
export function importedAlready(record,items){
  return record.own||items.some(d=>d.id==='hc-'+record.start||(!d.manual&&
    record.start<d.start+d.summary.elapsed*1000&&record.end>d.start));
}
