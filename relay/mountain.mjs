import { sourceURL,maxPublic,surfaceList } from './sources.mjs';
import { createHash } from 'node:crypto';
async function download(key,url,fetcher){
  // Never reuse a visitor's headers. In particular, a private relay invite or
  // website cookie must never leave the service in a provider request.
  const res=await fetcher(url,{headers:{'User-Agent':'OpenSlopes/0.3 (official mountain report viewer)'},
    credentials:'omit',redirect:'error',signal:AbortSignal.timeout(22000)});
  if(!res.ok){
    await res.body?.cancel();
    throw new Error('Source unavailable.');
  }
  let size=0;const chunks=[];
  for await(const part of res.body){
    size+=part.length;
    if(size>maxPublic(key))throw new Error('Response limit exceeded.');
    chunks.push(part);
  }
  if(!size)throw new Error('Empty response.');
  return Buffer.concat(chunks);
}

class Busy extends Error {}

// Each audience has an independent cache, fetch budget and in-flight queue.
// Only the upstream retrieval time goes out, including on repeated reads.
function reportCache(clock,publicAccess){
  const cached=new Map(),loads=new Map();
  let bytes=0,windowStart=clock(),misses=0;
  const drop=key=>{
    bytes-=cached.get(key)?.body?.length||0;
    cached.delete(key);
  };
  const save=(key,entry)=>{
    const size=entry.body?.length||0;
    while(cached.size>=32||bytes+size>40*1024*1024)drop(cached.keys().next().value);
    bytes+=size;
    cached.set(key,entry);
  };
  return async (key,url,fetcher)=>{
    if(!url)throw new RangeError('Unknown source');
    const now=clock(),prev=cached.get(key);
    if(prev&&now>=prev.fetchedAt&&now<prev.until){
      if(!prev.body)throw new Error('Source unavailable.');
      return prev;
    }
    if(prev)drop(key);
    if(loads.has(key))return loads.get(key);
    if(now<windowStart||now-windowStart>=60000){windowStart=now;misses=0;}
    if(loads.size>=12||(publicAccess&&++misses>60))throw new Busy();
    const task=download(key,url,fetcher).then(body=>{
      const fetchedAt=clock();
      const entry={body,fetchedAt,until:fetchedAt+(key==='bcHistory'?86400000:60000)};
      save(key,entry);
      return entry;
    },error=>{
      // Avoid repeatedly contacting a failed provider on a busy public page.
      const fetchedAt=clock();
      if(publicAccess)save(key,{fetchedAt,until:fetchedAt+10000});
      throw error;
    }).finally(()=>loads.delete(key));
    loads.set(key,task);
    return task;
  };
}
export function privateFeeds(clock=Date.now){
  const reports=reportCache(clock,false);
  return async (key,fetcher=fetch)=>{
    // The operator enables this one destination only after arranging access.
    const url=key==='usAvalanche'&&process.env.AVALANCHE_ORG_PERMISSION==='1'
      ?'https://api.avalanche.org/v2/public/products/map-layer':sourceURL(key);
    const {body,fetchedAt}=await reports(key,url,fetcher);
    return {text:body.toString('utf8'),fetchedAt};
  };
}
const official=privateFeeds();
export async function officialData(key,fetcher=fetch){
  return (await official(key,fetcher)).text;
}

// Caller dispatches only /mountain/* here. Never use the permission-gated
// private report resolver for anonymous requests.
export function publicFeeds({clock=Date.now,fetcher=fetch,limit=600}={}){
  const reports=reportCache(clock,true);
  let windowStart=clock(),count=0,active=0;
  return async (req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers','X-OpenSlopes-Fetched-At, Retry-After');
    res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; sandbox");
    res.setHeader('Content-Type','text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    const end=(status,body='')=>{
      if(status===429)res.setHeader('Retry-After','60');
      res.statusCode=status;
      res.end(req.method==='HEAD'?undefined:body);
    };
    const key=/^\/mountain\/([A-Za-z0-9-]{1,32})$/.exec(req.url)?.[1];
    const url=sourceURL(key);
    if(!url)return end(404,'Unknown feed');
    if(req.method==='OPTIONS')return end(204);
    if(req.method!=='GET'&&req.method!=='HEAD'){
      res.setHeader('Allow','GET, HEAD, OPTIONS');
      return end(405);
    }
    if(req.headers.authorization||req.headers['transfer-encoding']||Number(req.headers['content-length']||0)!==0)return end(400);
    const now=clock();
    if(now<windowStart||now-windowStart>=60000){windowStart=now;count=0;}
    if(active>=64||++count>limit)return end(429,'Temporarily busy');
    active++;
    res.once('close',()=>{active--;});
    try{
      const {body,fetchedAt}=await reports(key,url,fetcher);
      if(res.destroyed)return;
      res.setHeader('X-OpenSlopes-Fetched-At',String(fetchedAt));
      res.setHeader('Content-Length',String(body.length));
      end(200,body);
    }catch(error){
      if(!res.destroyed)end(error instanceof Busy?429:502,'Feed temporarily unavailable');
    }
  };
}

export class SurfaceReports {
  rows=new Map();
  sweep(now){
    for(const [k,r] of this.rows)if(r.time<=now-86400000||r.time>now)this.rows.delete(k);
  }
  run(msg,now){
    this.sweep(now);
    const {area,key,surface}=msg;
    if(typeof area!=='string'||!/^[a-f0-9]{10}$/.test(area))throw new RangeError('Unknown area');
    if(key!==undefined){
      if(typeof key!=='string'||!/^[0-9a-f]{32}$/.test(key)||!(surface===null||surfaceList.includes(surface)))throw new RangeError('Invalid report');
      const id=createHash('sha256').update(area+key).digest('hex');
      if(surface===null)this.rows.delete(id);
      else {
        if(this.rows.size>=5000&&!this.rows.has(id))throw new Error('Report storage full.');
        this.rows.set(id,{area,surface,time:now});
      }
    }
    return {rows:[...this.rows.values()].filter(r=>r.area===area).slice(-200).map(({time,surface})=>({time,surface}))};
  }
}
