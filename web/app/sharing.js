import { tr } from './locale.js';
// Public parts of opt-in friend data. Explicit field lists on both sides.
// The logbook schema is private and can grow without expanding these lists.
import {summaries,validSummaries,DAY,shareRows,tempActive,parseId} from './mesh.js';
import {geometry} from './geo.js';
import {seasonOf,totals,distance} from './analysis.js';
import {AREAS,nearby,getLines,KLINOVEC} from './atlas.js';
import {corridor} from './snowday.js';
const validDay=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const catalog=s=>typeof s==='string'&&/^[a-f0-9]{10}$/.test(s);
export const uuid=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s);
export function requireValid(value){if(!value)throw new Error(tr('Unrecognized shared item. Ask your friend to check their copy.'));}
export function assertPeer(id){parseId(id);return id;}
const integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=1e10;
export const dateOf=t=>new Date(t).toISOString().slice(0,10);
export function tripPlan(raw,withMembers=false){
  requireValid(raw&&uuid(raw.id)&&typeof raw.name==='string'&&raw.name.trim()&&raw.name.length<=70&&
    validDay(raw.start)&&validDay(raw.end)&&raw.start<=raw.end&&Array.isArray(raw.areas)&&
    raw.areas.length>=1&&raw.areas.length<=20&&raw.areas.every(catalog));
  const result={id:raw.id,name:raw.name.trim(),start:raw.start,end:raw.end,areas:[...new Set(raw.areas)]};
  if(withMembers){
    requireValid(Array.isArray(raw.members)&&raw.members.length<=12);
    result.members=raw.members.map(m=>{
      requireValid(typeof m.name==='string'&&m.name.trim()&&m.name.length<=36);
      return {id:assertPeer(m.id),name:m.name};
    });
  }
  return result;
}
export function tripScope(t){
  // Use the advertised dates, with the local device's calendar day boundary.
  return {id:t.id,start:t.start,end:t.end,areas:t.areas,
    begins:new Date(t.start+'T00:00:00').getTime(),expires:new Date(t.end+'T23:59:59.999').getTime()+1};
}
export function onTrip(t,d){
  if(t.days?.length)return t.days.includes(d.id);
  return t.start<=d.date&&d.date<=t.end&&t.areas.some(id=>id===d.areaId||d.areaIds?.includes(id));
}
export function combined(rows,day){
  const values=rows.filter(v=>v[0]===day);
  return values.length?{date:day,areas:[...new Set(values.map(v=>v[1]).filter(Boolean))],
    runs:values.reduce((s,v)=>s+v[3],0),distance:values.reduce((s,v)=>s+v[4],0),vertical:values.reduce((s,v)=>s+v[5],0),
    moving:values.reduce((s,v)=>s+v[7],0),top:Math.max(...values.map(v=>v[6]))/10}:null;
}
export function dailyRows(days,peer,now=Date.now()){
  const items=peer.temp?days.filter(d=>onTrip(peer.temp,d)):days;
  // Merge splits at the same resort and sport before limiting to three
  // entries. Always exclude notes, coordinates, partners and clock times.
  const groups=new Map();
  for(const d of items){
    const key=[d.date,d.areaId,d.sport].join(':');
    if(!groups.has(key)){
      if(groups.size===3)continue;
      groups.set(key,{date:d.date,areaId:d.areaId,sport:d.sport,summary:{...d.summary}});continue;
    }
    const s=groups.get(key).summary;
    for(const k of ['runs','distance','vertical','moving'])s[k]=(s[k]||0)+(d.summary[k]||0);
    s.top=Math.max(s.top||0,d.summary.top||0);
  }
  return shareRows(peer,summaries([...groups.values()]),now);
}
export function seasonRows(days,startMonth=7,speed=false){
  const byYear=new Map();
  for(const day of days){
    const year=seasonOf(day.date,startMonth);
    if(!byYear.has(year))byYear.set(year,[]);
    byYear.get(year).push(day);
  }
  return [...byYear].sort(([a],[b])=>b-a).slice(0,60).map(([year,items])=>{
    const v=totals(items);
    return {startMonth,year,days:v.days,areas:v.areas,runs:v.runs,lifts:v.lifts,
      distance:Math.round(v.distance),vertical:Math.round(v.vertical),moving:Math.round(v.moving),
      ...(speed?{top:Math.round(v.top*10)}:{})};
  });
}
export function ladder(people,key,year,month){
  const sorted=people.flatMap(p=>{
    const stats=p.years.filter(d=>d.startMonth===month);
    const current=stats.find(d=>d.year===year)?.[key],last=stats.find(d=>d.year===year-1)?.[key];
    return current==null?[]:[{...p,current,last,delta:last==null?null:current-last}];
  }).sort((a,b)=>b.current-a.current||a.name.localeCompare(b.name));
  let prev=null,rank=0;
  return sorted.map((p,i)=>{
    if(prev!==p.current){rank=i+1;prev=p.current;}
    return {...p,rank};
  });
}
export function placePayload(p,includeNotes=false){
  requireValid(uuid(p?.id));
  const {name,points,type,color,symbol,notes,collection}=geometry(p);
  return {id:p.id,name,points,type,color,symbol,collection,notes:includeNotes?notes:'',updated:Number.isSafeInteger(p.updated)?p.updated:0};
}
export function trackPayload(id,day,points,now=Date.now()){
  requireValid(uuid(id)&&validDay(day.date)&&points.length>=2&&points.length<=45000);
  const output={id,date:day.date,area:catalog(day.areaId)?day.areaId:'',until:now+7*DAY,
    positions:points.map(p=>[p.t,+p.lat.toFixed(5),+p.lon.toFixed(5),Number.isFinite(p.z)?Math.round(p.z):null,p.break?1:0])};
  readTrack(output,now);
  return output;
}
export function readTrack(track,now=Date.now()){
  requireValid(track&&uuid(track.id)&&validDay(track.date)&&(!track.area||catalog(track.area))&&Number.isSafeInteger(track.until)&&
    track.until>now&&track.until<=now+7*DAY+60000&&Array.isArray(track.positions)&&track.positions.length>=2&&track.positions.length<=45000);
  let last=0;
  return track.positions.map(row=>{
    requireValid(Array.isArray(row)&&row.length===5);
    const [t,lat,lon,z,gap]=row;
    requireValid(Number.isSafeInteger(t)&&t>last&&t<9e13&&Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lon)&&
      Math.abs(lon)<=180&&(z===null||Number.isFinite(z)&&z>=-600&&z<10000)&&(gap===0||gap===1));
    last=t;
    return {t,lat,lon,z,...(gap?{break:true}:{})};
  });
}
export function cleanPicture(value){
  requireValid(typeof value==='string'&&value.length<=70000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value));
  return value;
}
export function sharePayload(friend,grant,days,library,picture,month,now=Date.now()){
  const data={};
  if(!grant||!tempActive(friend,now))return data;
  if(grant.days)data.days=dailyRows(days,friend,now);
  if(friend.temp)return data;
  if(grant.days&&grant.cards)data.cards=true;
  if(grant.scores)data.years=seasonRows(days,month,grant.speed);
  if(grant.picture&&picture)data.picture=cleanPicture(picture);
  if(grant.places?.length){
    const picked=grant.places.flatMap(p=>{
      const value=p.sync?library.find(x=>x.id===p.id&&!x.owner):p.value;
      return value?[placePayload(value,p.notes)]:[];
    });
    if(picked.length)data.places=picked;
  }
  if(grant.tracks?.length){
    const tracks=grant.tracks.filter(t=>t.until>now);
    if(tracks.length)data.tracks=tracks;
  }
  return data;
}
export function receivedData(payload,now=Date.now()){
  const data={};
  if(payload.days){requireValid(validSummaries(payload.days)&&payload.days.every(v=>validDay(v[0])));data.days=payload.days;}
  if(payload.cards===true&&data.days)data.cards=true;
  if(payload.years){
    requireValid(Array.isArray(payload.years)&&payload.years.length<=60);
    data.years=payload.years.map(r=>{
      requireValid(r&&Number.isInteger(r.year)&&r.year>=1&&r.year<=9999&&Number.isInteger(r.startMonth)&&r.startMonth>=1&&r.startMonth<=12);
      const result={year:r.year,startMonth:r.startMonth};
      for(const k of ['days','areas','vertical','distance','moving','lifts','runs',...(r.top!=null?['top']:[])]){
        requireValid(integer(r[k]));result[k]=r[k];
      }
      return result;
    });
  }
  if(payload.picture)data.picture=cleanPicture(payload.picture);
  if(payload.places){
    requireValid(Array.isArray(payload.places)&&payload.places.length<=100);
    data.places=payload.places.map(p=>placePayload(p,true));
    requireValid(data.places.reduce((s,x)=>s+x.points.length,0)<=75000);
  }
  if(payload.tracks){
    requireValid(Array.isArray(payload.tracks)&&payload.tracks.length<=8);
    data.tracks=payload.tracks.filter(t=>t.until>now).map(t=>{
      readTrack(t,now);
      return {id:t.id,date:t.date,area:t.area||'',until:t.until,positions:t.positions};
    });
  }
  return data;
}

// Resolve a resort using distance to actual mapped lines, not whichever
// resort is selected. Connected Klínovec sectors count as one ski area.
export function canonical(id){
  return ['3cc92c542d','75cec6f46c'].includes(id)?KLINOVEC:id;
}
export async function locateLine(point,preferred=null){
  const candidates=nearby(point,14000).slice(0,5).map(x=>canonical(x.area.id));
  if(preferred&&AREAS.has(preferred)&&distance(AREAS.get(preferred),point)<20000)candidates.unshift(canonical(preferred));
  let best=null;
  for(const key of new Set(candidates)){
    const a=AREAS.get(key);if(!a||a.custom)continue;
    const lines=await getLines(a),match=corridor(lines)(point,85)[0];
    if(match&&(!best||match.distance<best.distance))best={a,...match};
    if(best?.distance<6)break;
  }
  return best;
}
