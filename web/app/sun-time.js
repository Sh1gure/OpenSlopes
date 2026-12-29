// The camera's time zone follows a catalog resort. No position or search
// is sent to a service. Outside the catalog, fall back visibly to UTC.
import zones from './resort-zones.json' with {type:'json'};
import { distance } from './analysis.js';
import { nearby } from './atlas.js';
import { sunlight } from './mountain.js';
import { addDays } from './weather.js';

const byResort=new Map(Object.entries(zones).flatMap(([name,ids])=>ids.map(id=>[id,name])));
const formatters=new Map(),clocks=new Map();
const MIN=60000,pad=n=>String(Math.abs(n)).padStart(2,'0');
export const resortZone=id=>byResort.get(id)||'UTC';
export function clockZone(point,area,requested){
  const local=!requested||requested==='auto';
  const base=local&&point&&(!area||distance(area,point)>40000)?nearby(point,40000)[0]?.area:area;
  const name=local?resortZone(base?.id):requested;
  try{formatter(name);return name;}catch{return 'UTC';}
}
function formatter(zone){
  if(!formatters.has(zone))formatters.set(zone,new Intl.DateTimeFormat('sv-SE',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
  return formatters.get(zone);
}
export function localClock(t,zone){
  const q=Object.fromEntries(formatter(zone).formatToParts(t).map(part=>[part.type,part.value]));
  const date=q.year+'-'+q.month+'-'+q.day,time=q.hour+':'+q.minute;
  const offset=Math.round((Date.parse(date+'T'+time+'Z')-Math.floor(t/MIN)*MIN)/MIN);
  return {date,time,offset,suffix:'UTC'+(offset?(offset>0?'+':'−')+Math.trunc(Math.abs(offset)/60)+(offset%60?':'+pad(offset%60):''):'')};
}
function dayStart(date,zone){
  const center=Date.parse(date+'T00:00:00Z')/MIN;
  if(!Number.isInteger(center))throw new RangeError('Invalid day');
  let lo=center-1080,hi=center+1080;
  while(hi-lo>1){
    const t=Math.floor((hi+lo)/2);
    if(localClock(t*MIN,zone).date<date)lo=t;else hi=t;
  }
  return hi*MIN;
}
export function dayClock(date,zone){
  const key=date+' '+zone;
  if(clocks.has(key))return clocks.get(key);
  const from=dayStart(date,zone),until=dayStart(addDays(date,1),zone),ticks=[];
  for(let t=from;t<until;t+=15*MIN)ticks.push({instant:t,...localClock(t,zone)});
  const result={zone,date,from,until,ticks,
    at(time,preferred){
      const [h,m]=time.split(':').map(Number);
      if(!Number.isInteger(h)||!Number.isInteger(m)||h<0||m<0||h>=24||m>=60)return null;
      const slot=pad(h)+':'+pad(m-m%15);
      const possible=ticks.filter(t=>t.time===slot);
      const pick=possible.find(t=>t.instant+(m%15)*MIN===preferred)||possible[0];
      return pick?pick.instant+(m%15)*MIN:null;
    },
    schedule(p){
      return ticks.filter((_,i)=>!(i%2)).map(t=>({...sunlight(p.lat,p.lon,t.instant),stepHours:Math.min(.5,(until-t.instant)/3600000)}));
    }};
  if(clocks.size>16)clocks.delete(clocks.keys().next().value);
  clocks.set(key,result);
  return result;
}
export const clockLabel=(instant,zone)=>{
  const t=localClock(instant,zone);
  return t.time+' '+t.suffix;
};
