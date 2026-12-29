// The directory is data, never a list of arbitrary request destinations.
// Both phone bridges restrict public GETs to these same hosts and paths.
import { AREAS,KLINOVEC } from './atlas.js';
import { matchReports } from './report-match.js';
import { euroReport,reportWindow } from './euro-report.js';
import { inHubRegion,hubURL,hubReport } from './czech-hub.js';

const countries=new Set('AD AL AT BA BE BG CH CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV ME MK NL NO PL PT RO RS SE SI SK UA XK'.split(' '));
export const europeanArea=a=>!!a&&a.id!==KLINOVEC&&countries.has(a.iso);
export const radarIndex='https://liftradar.eu/json/index.json';
export const hour=3600000;
const prefix='openslopes.public.discovery.';
const memory=new Map(), pending=new Map();
let directory,matched;

export function detailURL(row){
  if(!/^[a-z]{2}$/.test(row?.country)||typeof row.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(row.id))return null;
  const path='json/'+row.country+'/'+row.id+'.details.json';
  return row.details===path?'https://liftradar.eu/'+path:null;
}

// Keep the directory out of the private logbook and the offline service worker.
// Entries are shared across visits and tabs. A blocked or full browser store
// still permits a single, coalesced read per file in this session.
function saved(key){
  try{return JSON.parse(localStorage.getItem(key));}catch{return null;}
}
function remember(key,record){
  const now=Date.now();
  for(const [id,item] of memory)if(item.until<=now)memory.delete(id);
  memory.set(key,record);
  try{
    for(let i=localStorage.length-1;i>=0;i--){
      const k=localStorage.key(i);
      if(k?.startsWith(prefix)&&!memory.has(k)&&saved(k)?.until<=now)localStorage.removeItem(k);
    }
    localStorage.setItem(key,JSON.stringify(record));
  }catch{}
}
function file(url,read,ttl,limit){
  const key=prefix+url;
  if(pending.has(key))return pending.get(key);
  const load=async()=>{
    const now=Date.now();
    let record=memory.get(key);
    if(!record||record.until<=now)record=saved(key);
    if(record?.until>now&&record.until<=now+ttl){
      memory.set(key,record);
      if(!record.data)throw Error('Report unavailable');
      return record;
    }
    try{
      const data=await read(url,limit);
      record={data,until:Date.now()+ttl};
      remember(key,record);
      return record;
    }catch(error){
      // Respect each file's polling interval even on an upstream error.
      if(globalThis.navigator?.onLine!==false){
        remember(key,{until:Date.now()+ttl});
      }
      throw error;
    }
  };
  const locks=globalThis.navigator?.locks;
  const task=(locks?locks.request(key,load):load()).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}

// Always resolve against the complete atlas, before applying UI filters.
// Matching a subset could hide ambiguity between two nearby ski areas.
export const readHub=read=>file(hubURL,read,5*60000,600000);
export async function readRadar(read){
  const {data,until}=await file(radarIndex,read,hour,3200000);
  if(!Array.isArray(data?.resorts)||data.resorts.length>12000)throw Error('Invalid directory');
  if(directory!==data){
    matched=matchReports(AREAS.values(),data.resorts);
    directory=data;
  }
  return {matched,until};
}

export async function resolveRadar(id,row,read,until){
  reportWindow(row);
  const url=detailURL(row);
  let report;
  if(url){
    try{
      const details=await file(url,read,hour,1200000);
      report=euroReport(id,row,details.data);
    }catch(error){
      // The check may have expired while the optional file was in flight.
      // Otherwise the checked totals still stand on their own.
      if(error.code==='report-expired')throw error;
    }
  }
  report??=euroReport(id,row);
  return {...report,reportName:row.name,refreshAt:Math.min(until,report.expires)};
}

// A switch between resorts must not abort the shared directory download.
export async function discoverReport(a,read,signal,explain=false){
  if(!europeanArea(a))return null;
  if(inHubRegion(a)){
    try{
      const {data,until}=await readHub(read);
      const report=hubReport(a,data);
      if(report)return {...report,refreshAt:Math.min(until,report.expires)};
    }catch{/* Independent directory fallback. */}
  }
  if(signal?.aborted)return null;
  const {matched,until}=await readRadar(read);
  if(signal?.aborted)return null;
  const row=matched.get(a.id);
  if(!row)return null;
  if(row.status==='no_report'){
    if(explain)throw Object.assign(Error('No report'),{code:'no-report',provider:'LiftRadar'});
    return null;
  }
  return resolveRadar(a.id,row,read,until);
}

export function reportCount(feed,lift){
  const total=feed.totals?.[lift?'lifts':'trails'];
  if(total?.open!=null&&total.total>0)return total;
  const lines=feed.lines.filter(x=>x.lift===lift);
  return lines.some(x=>x.state!=='unknown')?
    {open:lines.filter(x=>x.state==='open').length,total:lines.length}:null;
}
