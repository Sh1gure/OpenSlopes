// Distances in metres, instants in milliseconds UTC, speed in m/s.
// A point with 'break' starts a new continuous track. Never bridge a pause.
export const DEG = Math.PI / 180;
export const METRES = 6371008.8 * DEG;
const TURN = 17;           // minimum sustained altitude reversal in metres
const REVERSAL = 42;       // reject minor rollers and lift station approaches
export const MAX_GAP = 90_000;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const deltaLon = (x, y) => ((x - y + 540) % 360) - 180;

export function distance(a, b) {
  const x = deltaLon(a.lon, b.lon) * Math.cos((a.lat + b.lat) * DEG / 2);
  return Math.hypot(x, a.lat - b.lat) * METRES;
}

export function validPoint(p) {
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180 &&
    Number.isSafeInteger(p.t) && p.t >= 0 && p.t < 253402300800000 &&
    (p.z == null || (Number.isFinite(p.z) && p.z >= -600 && p.z <= 10000)) &&
    (p.acc == null || (Number.isFinite(p.acc) && p.acc >= 0));
}

export function accepts(prev, p) {
  if (!validPoint(p) || p.acc > 60) return false;
  if (!prev) return true;
  const dt = p.t - prev.t;
  if (dt <= 0) return false;
  return !!p.break || dt > MAX_GAP || distance(p, prev) <= 0.065 * dt + 4;
}

function middle(a, b, c) {
  return Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
}

// Isolated altitude errors shouldn't add vertical. Interpolate through missing
// readings within a continuous block only. Keep an entirely unknown block null.
function smooth(points, start, end, heights) {
  let prev = -1;
  for (let i = start; i <= end; i++) {
    const z = points[i].z;
    if (z == null) continue;
    const a = prev < start ? start : prev;
    for (let j = a; j < i; j++) {
      const t = (points[j].t - points[a].t) / (points[i].t - points[a].t);
      heights[j] = prev < start ? z : points[a].z + (z - points[a].z) * t;
    }
    heights[i] = z;
    prev = i;
  }
  if (prev < start) return false;
  for (let j = prev + 1; j <= end; j++) heights[j] = heights[prev];
  let z = heights[start];
  for (let i = start + 1; i < end; i++) {
    const cur = heights[i];
    const median = middle(z, cur, heights[i + 1]);
    const deviation = Math.abs(median - cur);
    // Keep plausible extrema at a valley or summit. A full median filter
    // flattens every turn when the source has sparse samples.
    const span = (points[i+1].t - points[i-1].t) / 2000;
    if (deviation < 6 || deviation > Math.max(32, 18 * span)) heights[i] = median;
    z = cur;
  }
  return true;
}

// Confirm a new leg only after the direction change is sustained. Backdate
// the boundary to the extremum, keeping short uphill traverses in their run.
function splitLegs(z, start, end, emit, station) {
  let from = start, high = from, low = from, sign = 0;
  for (let i = start + 1; i <= end; i++) {
    if (z[i] > z[high]) high = i;
    if (z[i] < z[low]) low = i;
    if (!sign && z[high] - z[low] >= TURN) sign = high > low ? 1 : -1;
    if (sign > 0 && z[high] - z[i] >= REVERSAL) {
      const turn=station(high,from,i,true);
      emit(from, turn, 'lift');
      from = turn;
      low = i;
      sign = -1;
    } else if (sign < 0 && z[i] - z[low] >= REVERSAL) {
      const turn=station(low,from,i,false);
      emit(from, turn, 'run');
      from = turn;
      high = i;
      sign = 1;
    }
  }
  if (end > from) emit(from, end, sign > 0 ? 'lift' : sign < 0 ? 'run' : 'track');
}

// A stationary phone can report altitude changes larger than a short descent.
// Establish dwell intervals using horizontal accuracy before classifying turns.
function settle(points,z,start,end,stops,holds) {
  for(let i=start;i<end;){
    let j=i;
    while(j<end && distance(points[i],points[j+1])<=clamp((points[i].acc||4)*1.25,5,13))j++;
    if(points[j].t-points[i].t>=18000) {
      const sorted=z.slice(i,j+1).sort((a,b)=>a-b);
      z.fill(sorted[Math.floor(sorted.length/2)],i,j+1);
      stops.fill(1,i+1,j+1);
      holds.push([i,j]);
    }
    i=Math.max(i+1,j+1);
  }
}

// A queue or a stop at the summit may be a short traverse away from
// the raw altitude extremum. Prefer the actual departure from a summit
// and arrival at a base. Retain any earlier manual correction or label
// keyed to the old extremum, and never search across a recording break.
function stationTurn(points,z,holds,corrections,labels) {
  return (turn,from,end,summit)=>{
    const at=points[turn];
    if(!holds.length||corrections[at.t]||labels?.[at.t])return turn;
    let lo=0,hi=holds.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(points[holds[mid][1]].t<at.t-30000)lo=mid+1;else hi=mid;
    }
    let chosen=turn,score=Infinity;
    for(let i=lo;i<holds.length;i++){
      const [a,b]=holds[i];
      if(points[a].t>at.t+30000)break;
      if(a<=from||b>=end)continue;
      const rise=Math.abs(z[a]-z[turn]);
      const meters=distance(points[a],at);
      if(rise>9||meters>105)continue;
      const cost=meters+rise*4;
      if(cost<score){score=cost;chosen=summit?b:a;}
    }
    return chosen;
  };
}

// Speeds belong to the time interval ending at each fix. Limit short
// spikes using adjacent movement and a three-second window weighted by
// elapsed time. Only look inside this leg. A window spanning a pause or
// a neighbouring lift would invent evidence for (or against) a peak.
function speedsForLeg(points,raw,out,from,to) {
  const width=Math.min(3000,points[to].t-points[from].t);
  let lo=from+1,hi=from,integral=0,top=0,peakAt=from,limited=false,sparse=false;
  for(let i=from+1;i<=to;i++){
    const current=raw[i];
    if(!current)continue;
    const start=points[i-1].t,end=points[i].t;
    const a=clamp((start+end-width)/2,points[from].t,points[to].t-width),b=a+width;
    while(hi<to && points[hi].t<b){
      hi++;
      integral+=raw[hi]*(points[hi].t-points[hi-1].t);
    }
    while(lo<hi && points[lo].t<=a){
      integral-=raw[lo]*(points[lo].t-points[lo-1].t);
      lo++;
    }
    const mean=(integral-raw[lo]*(a-points[lo-1].t)-raw[hi]*(points[hi].t-b))/width;
    const neighbor=Math.max(i>from+1?raw[i-1]:0,i<to?raw[i+1]:0);
    // Keep an interval that already contains sustained travel. Sparse
    // tracks cannot support an instantaneous estimate, so flag them.
    const short=end-start<3000;
    const cap=short&&neighbor>0?neighbor*1.15:current;
    out[i]=Math.max(0,Math.min(current,cap,mean*1.1));
    if(current>out[i]*1.4 && current-out[i]>4 && neighbor>0 && current>neighbor*1.35)limited=true;
    if(end-start>=15000 || width<3000)sparse=true;
    if(out[i]>top){top=out[i];peakAt=i;}
  }
  return {top,peakAt,limited,sparse};
}

// Some providers replay the exact pre-pause position with a fresh clock
// while reacquiring GPS. Only drop this short prefix when the next fix
// would require a jump inconsistent with both measured speed and accuracy.
// A genuine stationary restart followed by a normal departure stays intact.
function repeatedAtResume(raw,start,last) {
  const first=raw[start];
  if(!last||!first?.break||!accepts(last,first)||distance(last,first)>.25)return start;
  for(let i=start+1;i<raw.length && i<=start+64;i++){
    const a=raw[i-1],p=raw[i];
    if(!p||p.break||!validPoint(p)||p.acc>60||p.t-first.t>12000||p.t<=a.t)return start;
    if(distance(first,p)<=.25)continue;
    const dt=(p.t-a.t)/1000;
    if(dt>6||!Number.isFinite(p.v)||p.v<0)return start;
    const ceiling=Math.max(32,(a.acc||0)+(p.acc||0)+12,2*Math.max(p.v,a.v||0)*dt+8);
    return distance(a,p)>ceiling?i:start;
  }
  return start;
}

export function analyze(raw, corrections = {}, options = {}) {
  const points = [];
  let boundary = false;
  let omitted=0;
  for (let index=0;index<raw.length;index++) {
    if(raw[index]?.break){
      const first=repeatedAtResume(raw,index,points.at(-1));
      if(first!==index){boundary=true;index=first;}
    }
    const p=raw[index];
    if(options.driveCut && p?.t>options.driveCut){omitted++;continue;}
    boundary ||= !!p?.break;
    const prev = points.at(-1);
    const item = boundary && p && !p.break ? { ...p, break: true } : p;
    if (!accepts(prev, item)) continue;
    // Reject a jump that immediately returns. Never look through a pause.
    const next=raw[index+1];
    if(prev && !item.break && next && !next.break && next.t>item.t &&
        next.t-prev.t<8000 && validPoint(next) && !(next.acc>60)) {
      const span=distance(prev,next),d=distance(prev,item);
      if(d>Math.max(32,span*1.65) && distance(item,next)>d*.68 &&
        d>0.017*(item.t-prev.t))continue;
    }
    points.push(prev && item.t - prev.t > MAX_GAP ? { ...item, break: true } : item);
    boundary = false;
  }
  const heights = new Array(points.length).fill(null);
  const speeds = new Float32Array(points.length);
  const rawSpeeds = new Float32Array(points.length);
  const stops = new Uint8Array(points.length);
  const legs = [];
  const summary = { runs: 0, lifts: 0, distance: 0, ascent: 0, vertical: 0, top: 0,
    moving: 0, riding: 0, idle: 0, elapsed: 0, total: 0, high: null, low: null, unclassified: 0 };

  function emit(from, to, detected) {
    const key = String(points[from].t);
    let kind = ['run', 'lift', 'track', 'rest'].includes(corrections[key]) ? corrections[key] : detected==='mapped'?'lift':detected;
    let length = 0, moving = 0, high = null, low = null;
    let anchor = from;
    for (let i = from; i <= to; i++) {
      const z = heights[i];
      if (z != null) {
        high = Math.max(high ?? z, z);
        low = Math.min(low ?? z, z);
      }
      if (i === from) continue;
      if(stops[i]) {anchor=i;continue;}
      const a = points[anchor], b = points[i];
      const dt = (b.t - a.t) / 1000;
      const d = distance(a, b);
      const measured = Number.isFinite(b.v) && b.v >= 0 && b.v <= 65 ? b.v : null;
      const noise = clamp((a.acc || 0) * 0.32 + (b.acc || 0) * 0.32, 1.6, 14);
      // Accumulate short steps until outside the uncertainty radius. Capping the
      // window prevents counting a ski lodge's worth of drift as movement.
      if (d <= .25) {anchor=i;continue;}
      if (d < noise && dt < 6 && i !== to) continue;
      if (d >= noise && d / dt >= 0.75 && !(measured != null && measured < 0.55 && d < noise * 2)) {
        const rise = (heights[i] ?? 0) - (heights[anchor] ?? 0);
        const length3d = Math.hypot(d, clamp(rise, -d, d));
        const computed=length3d/dt;
        // Device speed is horizontal. Project it onto the same slope as
        // the distance estimate, and ignore stale zeros during travel.
        const horizontal=d/dt;
        const speed = measured>=.55 && Math.abs(measured-horizontal)<Math.max(3,horizontal*.45)
          ? measured*length3d/d : computed;
        length += length3d;
        moving += dt;
        rawSpeeds.fill(Math.min(speed, 65), anchor + 1, i + 1);
      }
      anchor = i;
    }
    const {top,peakAt,limited,sparse}=speedsForLeg(points,rawSpeeds,speeds,from,to);
    if (!corrections[key] && length < 20 && kind !== 'track') kind = 'track';
    if (!corrections[key] && options.cat && kind==='track' && length>=65 &&
        high!=null && heights[to]-heights[from]>8 && length/Math.max(1,moving)<13) kind='lift';
    const seconds = (points[to].t - points[from].t) / 1000;
    const vertical = high == null ? 0 : high - low;
    const cat=kind==='lift' && options.cat && detected!=='mapped';
    const leg = { key, kind, detected:detected==='mapped'?'lift':detected, from, to,
      length, moving, seconds, high, low, vertical, top, peakAt, limited, sparse, average:moving?length/moving:0,
      idle:Math.max(0,seconds-moving), cat };
    summary.elapsed += seconds;
    if (kind !== 'rest') {
      summary.total += length;
      if (high != null) {
        summary.high = Math.max(summary.high ?? high, high);
        summary.low = Math.min(summary.low ?? low, low);
      }
    }
    if (kind === 'lift') {
      leg.number = ++summary.lifts;
      if(cat) summary.cats=(summary.cats||0)+1;
      summary.ascent += vertical;
      summary.riding += moving;
    } else if (kind === 'run' || kind === 'track') {
      if (kind === 'run') {
        leg.number = ++summary.runs;
        summary.vertical += vertical;
      } else {
        summary.unclassified++;
      }
      summary.moving += moving;
      summary.distance += length;
      summary.top = Math.max(summary.top, top);
    }
    legs.push(leg);
  }

  let rideIndex=0;
  const hints=options.rides||[];
  for (let start = 0; start < points.length;) {
    let end = start;
    while (end + 1 < points.length && !points[end + 1].break) end++;
    if (end > start) {
      const known=smooth(points,start,end,heights);
      const holds=[];
      settle(points,heights,start,end,stops,holds);
      const station=stationTurn(points,heights,holds,corrections,options.labels);
      const normal=(a,b)=>{
        if(b>a) known ? splitLegs(heights,a,b,emit,station) : emit(a,b,'track');
      };
      let cursor=start;
      while(rideIndex<hints.length && hints[rideIndex][0]<points[end].t) {
        const [from,to]=hints[rideIndex++];
        if(from<points[cursor].t || to>points[end].t)continue;
        let a=cursor;
        while(a<end && points[a].t<from)a++;
        let b=a;
        while(b<end && points[b].t<to)b++;
        if(b>a){normal(cursor,a);emit(a,b,'mapped');cursor=b;}
      }
      normal(cursor,end);
    }
    start = end + 1;
  }
  summary.idle = Math.max(0, summary.elapsed - summary.riding - summary.moving);
  summary.average = summary.moving ? summary.distance / summary.moving : 0;
  const rejected=raw.length-points.length-omitted+(options.discardedFixes||0);
  return { points, heights, speeds, stops, legs, summary, rejected };
}

// Small per-session index for comparing individual runs. Keep these out
// of the day summaries exchanged with friends.
export function bestRuns(legs) {
  const best={vertical:0,length:0,average:0,top:0};
  for(const leg of legs)if(leg.kind==='run'){
    for(const k of Object.keys(best))best[k]=Math.max(best[k],leg[k]);
  }
  return best;
}

export function seasonOf(date, startMonth = 7) {
  const [year, month] = date.split('-').map(Number);
  return year - (month < startMonth ? 1 : 0);
}

export function totals(sessions) {
  const days = new Set(), areas = new Set();
  const sum = { distance: 0, vertical: 0, runs: 0, moving: 0, riding: 0, elapsed: 0, top: 0, lifts: 0 };
  for (const { date, areaId, summary } of sessions) {
    days.add(date);
    if (areaId) areas.add(areaId);
    for (const field of ['distance', 'vertical', 'runs', 'moving', 'riding', 'elapsed', 'lifts'])
      sum[field] += summary[field] || 0;
    sum.top = Math.max(sum.top, summary.top || 0);
  }
  return { ...sum, days: days.size, areas: areas.size, average: sum.moving ? sum.distance / sum.moving : 0 };
}
