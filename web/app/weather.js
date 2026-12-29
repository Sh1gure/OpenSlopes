import { tr } from './locale.js';
import { parseKlinovec } from './klinovec.js';
import { normalize,KLINOVEC } from './atlas.js';
export const HOUR=3600000,DAY=24*HOUR;
export function localDay(timestamp,timezone){
  const values=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(timestamp)).map(x=>[x.type,x.value]));
  return [values.year,values.month,values.day].join('-');
}
export const addDays=(d,n)=>new Date(Date.parse(d+'T12:00Z')+n*DAY).toISOString().slice(0,10);
export const forecastURL=a=>'https://api.open-meteo.com/v1/forecast?latitude='+a.lat.toFixed(3)+'&longitude='+a.lon.toFixed(3)+
  '&hourly=temperature_2m,snowfall,wind_speed_10m,wind_gusts_10m,wind_direction_10m,freezing_level_height&past_days=31&forecast_days=6&timezone=auto&timeformat=unixtime';
const numeric=a=>a.filter(Number.isFinite);
const sum=a=>a.length&&a.every(Number.isFinite)?a.reduce((s,v)=>s+v,0):null;
const low=a=>numeric(a).length?Math.min(...numeric(a)):null;
const high=a=>numeric(a).length?Math.max(...numeric(a)):null;
export function forecast(data,time=Date.now()){
  const raw=data?.hourly;
  const invalid=()=>new Error(tr('Unsupported hourly weather data.'));
  if(!Array.isArray(raw?.time)||raw.time.length>1300||typeof data.timezone!=='string'||
    data.hourly_units?.snowfall!=='cm'||data.hourly_units?.wind_speed_10m!=='km/h'||data.hourly_units?.temperature_2m!=='°C')throw invalid();
  const today=localDay(time,data.timezone);
  // Snowfall is the previous hour's sum. Use the actual sequence of UTC
  // intervals. Civil time can skip 02:00 or contain two 02:00 readings.
  const formatter=new Intl.DateTimeFormat('sv-SE',{timeZone:data.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
  const dates=new Map();
  let midnight=null;
  for(let i=0;i<raw.time.length;i++){
    const unix=raw.time[i];
    if(!Number.isSafeInteger(unix)||i>0&&unix!==raw.time[i-1]+3600)throw invalid();
    const parts=Object.fromEntries(formatter.formatToParts(unix*1000-1).map(p=>[p.type,p.value]));
    const date=parts.year+'-'+parts.month+'-'+parts.day,hour=Number(parts.hour);
    const dateHours=dates.get(date)||[];
    dateHours.push({i,hour});
    dates.set(date,dateHours);
    if(date===today&&hour===23)midnight=unix*1000;
  }
  function period(date,start,end){
    const list=(dates.get(date)||[]).filter(v=>v.hour>=start&&v.hour<end);
    // Never present a truncated period at either edge as a complete sum.
    if(list.length<end-start-1||list.length>end-start+1||list[0]?.hour>start+1||list.at(-1)?.hour!==end-1)return [];
    return list.map(v=>v.i);
  }
  const span=(indices,field)=>indices.map(i=>Number.isFinite(raw[field]?.[i])?raw[field][i]:null);
  const snow=indices=>sum(span(indices,'snowfall').map(v=>v<0?null:v));
  const history=Array.from({length:30},(_,i)=>{
    const date=addDays(today,i-30);
    return {date,snow:snow(period(date,0,24))};
  });
  const days=Array.from({length:5},(_,i)=>{
    const day=addDays(today,i);
    const evening=period(addDays(day,-1),18,24),morning=period(day,0,6),daytime=period(day,6,18);
    const night=evening.length&&morning.length?snow([...evening,...morning]):null;
    const daylight=snow(daytime),hours=[...evening,...morning,...daytime];
    const temperatures=span(hours,'temperature_2m');
    const wind=span(hours,'wind_speed_10m');
    const gusts=span(hours,'wind_gusts_10m');
    const freezing=span(hours,'freezing_level_height');
    const min=low(temperatures),max=high(temperatures),peak=high(gusts);
    const flags=[];
    if(min!=null&&max!=null){
      if(min<=0&&max>0)flags.push('Freeze / thaw');
      else flags.push(max<=0?'Below freezing':'Above freezing');
    }
    if(peak>=50)flags.push('Gusts ≥50 km/h');
    const direction=peak==null?null:raw.wind_direction_10m?.[hours[gusts.indexOf(peak)]];
    return {date:day,night,day:daylight,snow:sum([night,daylight]),min,max,
      wind:[low(wind),high(wind)],gusts:peak,direction:Number.isFinite(direction)?direction:null,
      freezing:[low(freezing),high(freezing)],flags};
  });
  if(!days.some(d=>d.snow!=null)&&!history.some(h=>h.snow!=null))throw new Error(tr('No current weather for these dates.'));
  return {time,today,expires:Math.min(time+12*HOUR,midnight??time+12*HOUR),
    timezone:data.timezone,elevation:data.elevation,days,history,
    recent:sum(history.slice(-3).map(d=>d.snow)),next:sum(days.map(d=>d.snow))};
}
export const currentForecast=(data,now=Date.now())=>!!data&&now>=data.time-60000&&now<(data.expires??data.time+12*HOUR)&&
  data.today===localDay(now,data.timezone);
export function rankSnow(rows,field='next',now=Date.now()){
  return rows.map(({a,data})=>({a,data,value:currentForecast(data,now)?data[field]:null}))
    .sort((a,b)=>(b.value??-1)-(a.value??-1)||a.a.title.localeCompare(b.a.title));
}

import { operationsURL,additionalOperatorURLs,surfaceList } from '../../relay/sources.mjs';
export { operationsURL,surfaceList };
export const phoneOperationsURL={...operationsURL,...additionalOperatorURLs};
export const labels={open:'Open',hold:'On hold',scheduled:'Scheduled',closed:'Closed',unknown:'Unreported'};
export function statusFeed(raw,area,time=Date.now()){
  if(!raw||area!==raw.area||!Array.isArray(raw.lines)||raw.lines.length>4500)throw new Error(tr('Select the correct resort and a matching conditions file.'));
  const asTime=n=>typeof n==='number'?n:Date.parse(n);
  const issued=asTime(raw.issued);
  if(!Number.isFinite(issued)||issued<0||issued>time+120000)throw new Error(tr('Check the publisher timestamp.'));
  const expires=Math.min(asTime(raw.expires??(issued+2*HOUR)),issued+2*HOUR);
  if(!Number.isFinite(expires)||expires<=issued)throw new Error(tr('Check the validity interval.'));
  const lines=raw.lines.filter(x=>x&&typeof x.name==='string'&&x.name.trim()&&typeof x.lift==='boolean').map(x=>({
    name:x.name.trim().slice(0,160),lift:x.lift,ref:String(x.ref||'').trim().slice(0,20),
    state:Object.hasOwn(labels,x.state)?x.state:'unknown',groomed:!x.lift&&x.groomed===true,
    hours:typeof x.hours==='string'?x.hours.slice(0,40):''}));
  if(!lines.length)throw new Error(tr('No published statuses for this resort.'));
  return {area,issued,expires,source:String(raw.source||'Imported file').slice(0,100),lines};
}
// Parse the public page's JSON, never evaluating a publisher script. Unknown
// codes and duplicate names with conflicting states remain unreported.
export function operatorPage(text,area,time=Date.now()){
  if(area===KLINOVEC)return parseKlinovec(text,time);
  const block=/\bFR\.TerrainStatusFeed\s*=\s*(\{[^\n\r]+?\})\s*;(?=\s*(?:<|\r|\n|FR\.))/.exec(text);
  if(!block||!Object.hasOwn(phoneOperationsURL,area))throw new Error(tr('Could not read the public operations report. Check the operator website.'));
  const parsed=JSON.parse(block[1]);
  if(!parsed.IsSuccessful||!parsed.GroomingAreas)throw new Error(tr('Resort feed unavailable.'));
  const issued=Number(String(parsed.Date).match(/Date\((\d+)/)?.[1]);
  const lines=(parsed.Lifts||[]).map(l=>({name:l.Name,lift:true,state:['closed','open','hold','scheduled'][l.Status]||'unknown',
    hours:l.OpenTime&&l.CloseTime?l.OpenTime+' – '+l.CloseTime:''}));
  for(const g of parsed.GroomingAreas)for(const l of g.Trails||[]){
    lines.push({name:l.Name,lift:false,state:l.IsOpen===true?'open':l.IsOpen===false?'closed':'unknown',groomed:l.IsGroomed===true});
  }
  return statusFeed({area,issued,lines,source:new URL(phoneOperationsURL[area]).hostname},area,time);
}
const key=(name,lift)=>Number(lift)+':'+normalize(String(name||'')).replace(/[^a-z0-9\p{Letter}]+/gu,' ').trim();
// European operators often put the piste number in the name, and the atlas
// often puts it in ref. Compare the complete remaining name, never a substring.
function reportIndex(lines){
  const names=new Map(),refs=new Map();
  function add(index,id,item){
    if(!id)return;
    if(!index.has(id))index.set(id,[]);
    index.get(id).push(item);
  }
  const items=lines.map(line=>{
    const source=line.original||line,lift=source.lift;
    const prefix=lift?'l:':'p:';
    let ref=String(source.ref??'').trim().toLowerCase();
    // Some atlas lift names list the local label followed by translations.
    const raw=String(source.name||'');
    let name=key(lift?raw.split(', ')[0]:raw,lift).slice(2),type='';
    if(lift){
      const start=name.match(/^(?:(ld|lanova draha|lv|vlek) |(\d{1,2})(?:er\s*| eub ))(.+)$/);
      if(start&&/\p{L}{3}/u.test(start[3])){
        type=start[2]||(['ld','lanova draha'].includes(start[1])?'ld':'lv');
        name=start[3];
      }
      name=name.replace(/ (i|ii|iii|iv)$/,(s,n)=>' '+['','i','ii','iii','iv'].indexOf(n));
    }
    const number=name.match(/^([a-z]?\d{1,3}[a-z]?)(?: (.+))?$/);
    if(number&&(!ref||number[1]===ref)){
      ref=number[1];name=number[2]||'';
    }else if(!lift&&!ref){
      const suffix=name.match(/^(.+) (\d{1,2}[a-e])$/);
      if(suffix){name=suffix[1];ref=suffix[2];}
    }
    const item={line,name:name&&prefix+name,ref:ref&&prefix+ref,type};
    add(names,item.name,item);
    add(refs,item.ref,item);
    return item;
  });
  return {names,refs,items};
}
function matchEuropeanLines(rows,lines){
  const report=reportIndex(rows),map=reportIndex(lines),output={};
  const distinct=(group,field)=>new Set(group.map(x=>x[field]).filter(Boolean)).size;
  for(const item of map.items){
    const {name,ref,type}=item;
    let candidates=(report.names.get(name)||[]).filter(r=>
      (!ref||!r.ref||r.ref===ref)&&(!type||!r.type||type===r.type));
    if(!candidates.length&&ref&&report.refs.has(ref)){
      // Only trust a number alone if one side lacks a name and neither
      // catalogue reuses that number for different lines.
      const byRef=report.refs.get(ref),features=map.refs.get(ref);
      if(byRef.length===1&&(!name||!byRef[0].name)&&distinct(features,'name')<=1&&
        !features.some(f=>f.name&&byRef[0].name&&f.name!==byRef[0].name))candidates=byRef;
    }
    if(!candidates.length)continue;
    if(!ref&&distinct(candidates,'ref')>1||!type&&distinct(candidates,'type')>1)continue;
    const sameName=map.names.get(name)||[];
    if(distinct(sameName,'ref')>1&&(!ref||candidates.some(r=>!r.ref)))continue;
    if(distinct(sameName,'type')>1&&(!type||candidates.some(r=>!r.type)))continue;
    const first=candidates[0].line;
    if(candidates.every(r=>r.line.state===first.state&&r.line.groomed===first.groomed))output[item.line.id]=first;
  }
  return output;
}
export function mapOps(feed,lines){
  const byName=new Map(),output={};
  if(!feed)return output;
  if(feed.credits?.length&&feed.area!==KLINOVEC)return matchEuropeanLines(feed.lines,lines);
  for(const row of feed.lines){
    const name=key(row.name,row.lift),list=byName.get(name)||[];
    list.push(row);byName.set(name,list);
  }
  for(const l of lines){
    const source=l.original||l;
    const matches=feed.area===KLINOVEC&&source.ref?
      feed.lines.filter(r=>r.lift===source.lift&&r.ref===String(source.ref)):
      byName.get(key(source.name||source.label,source.lift))?.filter(r=>!r.ref||r.ref===String(source.ref));
    if(matches?.length&&matches.every(x=>x.state===matches[0].state&&x.groomed===matches[0].groomed))output[l.id]=matches[0];
  }
  return output;
}
export function currentOps(feed,now=Date.now()){return !!feed&&now>=feed.issued-120000&&now<feed.expires;}
export const operationLabel=x=>x?tr(labels[x.state])+(x.groomed?' · '+tr('Groomed'):'')+(x.hours?' · '+(x.hours==='Night skiing available'?tr('Night skiing · check times'):x.hours):''):'';
export function recentReports(rows,now=Date.now()){
  return rows.filter(r=>Number.isSafeInteger(r.time)&&r.time<=now&&now-r.time<DAY&&surfaceList.includes(r.surface)).sort((a,b)=>b.time-a.time);
}
