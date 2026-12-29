import { tr } from './locale.js';

// https://liftradar.eu/api — checked_at tracks the actual report, including
// when a newer index has carried forward an older report after a failed read.
const HOUR=3600000;
const clocks=new Map();
function check(ok){
  if(!ok)throw new Error(tr('Resort feed unavailable.'));
}
function instant(value){
  check(typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value));
  // LiftRadar reports microseconds. Use milliseconds on all WebViews.
  const time=Date.parse(value.replace(/(\.\d{3})\d+/,'$1'));
  check(Number.isFinite(time));
  return time;
}
function expiry(time,country){
  // The provider writes CET/CEST even for resorts in other European zones.
  const zone=country==='gb'?'Europe/London':['fi','bg','gr','ro'].includes(country)?'Europe/Helsinki':'Europe/Prague';
  if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('en-GB',{
    timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
  }));
  const [h,m,s]=clocks.get(zone).format(time).split(':').map(Number);
  // A report close enough to midnight for this cap is past any DST change.
  const midnight=time-time%1000+((24-h)*3600-m*60-s)*1000;
  return Math.min(time+6*HOUR,midnight);
}
export function reportWindow(row,now=Date.now()){
  const issued=instant(row.checked_at);
  const expires=expiry(issued,row.country);
  if(!(issued<=now&&now<expires))throw Object.assign(new Error(tr('Status expired')),
    {code:'report-expired',provider:'LiftRadar',checkedAt:issued});
  return {issued,expires};
}
// A successful check can confirm the same conditions for days. The optional
// last change is display metadata. It cannot shorten or extend the window.
function lastChange(value,issued){
  if(value==null)return null;
  try{
    const changed=instant(value);
    return changed<=issued?changed:null;
  }catch{return null;}
}
function counts(raw){
  const open=raw?.open??null,total=raw?.total??null;
  check(total===null||Number.isSafeInteger(total)&&total>0&&total<=4500);
  check(open===null||Number.isSafeInteger(open)&&open>=0&&open<=(total??4500));
  return {open,total};
}
function credits(row,details){
  const links=[
    {name:'LiftRadar (liftradar.eu)',url:'https://liftradar.eu/'},
    {name:'CC BY 4.0',url:'https://creativecommons.org/licenses/by/4.0/'}
  ];
  function add(raw){
    if(typeof raw!=='string'||raw.length>1024||!/^https:\/\//i.test(raw.trim()))return;
    let url;
    try{url=new URL(raw.trim());}catch{return;}
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.search||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname))return;
    if(!links.some(link=>link.url===url.href))links.push({name:url.hostname.replace(/^www\./,''),url:url.href});
  }
  for(const list of [row.source_details?.conditions,row.source_details?.resort_info]){
    if(Array.isArray(list))for(const item of list.slice(0,20))if(item?.attribution_required!==false)add(item?.url);
  }
  add(details?.source);
  return links;
}
function namedLines(rows,lift,totals,closed){
  if(rows==null)return [];
  check(Array.isArray(rows)&&rows.length<=4500);
  const result=[],seen=new Set();
  for(const line of rows){
    if(typeof line?.name!=='string')continue;
    const name=line.name.trim().replace(/\s+/g,' ');
    if(!name||name.length>160)continue;
    if(line.id!=null){
      check(!seen.has(line.id));
      seen.add(line.id);
    }
    const ref=typeof line.ref==='string'||Number.isSafeInteger(line.ref)?String(line.ref).trim():'';
    if(ref.length>20)continue;
    // “preparation” gives no opening time. Never infer one or use map lengths
    // or other map-derived fields as evidence for live conditions.
    const state=['open','closed'].includes(line.status)?line.status:'unknown';
    check(!(state==='open'&&(closed||totals.open===0)));
    check(!(state==='closed'&&totals.open!=null&&totals.open===totals.total));
    const length=Number.isFinite(line.length_m)&&line.length_m>0&&line.length_m<=100000?line.length_m:null;
    result.push({name,ref,lift,state,length,groomed:false,hours:''});
  }
  return result;
}

// The stable index is sufficient for totals. Only join an optional details
// file for this same resort and run. The caller can retry with the index alone.
export function euroReport(areaId,row,details=null,now=Date.now()){
  check(typeof areaId==='string'&&areaId&&typeof row?.id==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(row.id)&&
    typeof row.country==='string'&&/^[a-z]{2}$/.test(row.country)&&['open','closed'].includes(row.status));
  const {issued,expires}=reportWindow(row,now);
  const totals={trails:counts(row.slopes),lifts:counts(row.lifts)};
  const closed=row.status==='closed';
  check(closed?!(totals.trails.open>0||totals.lifts.open>0):!(totals.trails.open===0&&totals.lifts.open===0));
  const lines=[];
  if(details!=null){
    check(details.id===row.id&&details.country===row.country&&instant(details.fetched_at)===issued);
    if(!details.lifts_from_map)lines.push(...namedLines(details.lifts,true,totals.lifts,closed));
    lines.push(...namedLines(details.slopes,false,totals.trails,closed));
    check(lines.length<=4500);
  }
  check(totals.trails.open!=null||totals.lifts.open!=null||lines.some(r=>r.state!=='unknown'));
  const updatedAt=lastChange(details?.updated_at,issued);
  return {area:areaId,issued,expires,updatedAt,retrievedOnly:true,source:'LiftRadar',totals,credits:credits(row,details),lines};
}
