// Read-only public data. This module is shared by the resort website and
// tracker, and deliberately has no knowledge of invitations or personal data.
import { tr } from './locale.js';
import { sourceURL, maxPublic, operationsURL } from '../../relay/sources.mjs';
import { operatorPage } from './weather.js';

const unavailable=(message,status)=>Object.assign(new Error(tr(message)),{code:'feed-unavailable',status});
export function sourceTime(reported){
  const now=Date.now(),fetchedAt=reported==null?now:Number(reported);
  if(!Number.isSafeInteger(fetchedAt)||fetchedAt<=0||fetchedAt>now+120000)throw unavailable('Check the publisher timestamp.');
  return fetchedAt;
}

function feedOrigin(){
  const configured=document.querySelector('meta[name="openslopes-feed-origin"]')?.content?.trim();
  if(!configured){
    if(location.protocol==='https:'||location.protocol==='http:')return location.origin;
    throw unavailable('Public data is unavailable in this offline copy.');
  }
  let url;
  try{url=new URL(configured);}catch{}
  // Accept an origin, never an invitation, path, token or URL from a search parameter.
  if(url&&!url.username&&!url.password&&url.href===url.origin+'/'&&
    (url.protocol==='https:'||(url.protocol==='http:'&&['127.0.0.1','[::1]','localhost'].includes(url.hostname))))return url.origin;
  throw unavailable('Invalid public data address.');
}

export async function fetchPublicBytes(url,maximum,signal,cache='no-store'){
  if(signal?.aborted)throw new Error(tr('Download cancelled.'));
  const controller=new AbortController(),cancel=()=>controller.abort();
  const timeout=setTimeout(cancel,24000);
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    const reply=await fetch(url,{method:'GET',mode:'cors',credentials:'omit',cache,referrerPolicy:'no-referrer',redirect:'error',signal:controller.signal});
    if(!reply.ok||!reply.body){
      cancel();
      throw Object.assign(new Error(tr('Source unavailable · HTTP ')+reply.status),{status:reply.status});
    }
    const reader=reply.body.getReader(),pieces=[];
    let size=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      size+=value.length;
      if(size>maximum){cancel();throw new Error(tr('Source data exceeded the size limit.'));}
      pieces.push(value);
    }
    const bytes=new Uint8Array(size);let offset=0;
    for(const chunk of pieces){bytes.set(chunk,offset);offset+=chunk.length;}
    return {bytes,headers:reply.headers};
  }finally{clearTimeout(timeout);signal?.removeEventListener('abort',cancel);}
}

// Let the browser use the public directory's ETag on hourly reads.
export async function readDirectoryJSON(url,limit){
  const {bytes}=await fetchPublicBytes(url,limit,undefined,'no-cache');
  return JSON.parse(new TextDecoder().decode(bytes));
}

export async function fetchPublicSource(key,signal){
  if(!sourceURL(key))throw unavailable('No supported source for this area.');
  const url=feedOrigin()+'/mountain/'+key;
  let response;
  try{
    response=await fetchPublicBytes(url,maxPublic(key),signal);
  }catch(error){
    if(error.status===404)throw unavailable('This website does not carry this feed.',404);
    if(error.status===429)throw unavailable('Try again in a minute.',429);
    if(error.status>=500)throw unavailable('Resort feed unavailable.',error.status);
    if(!signal?.aborted&&['AbortError','TypeError'].includes(error.name))throw unavailable('Update failed. Check your connection.');
    throw error;
  }
  const {headers,bytes}=response;
  const text=new TextDecoder().decode(bytes);
  // Static hosting sometimes returns the site's index.html with HTTP 200.
  // Klínovec's legitimate upstream is also HTML, so inspect the document.
  if(!text.trim()||/<title[^>]*>[^<]*OpenSlopes|<meta[^>]+name=['"]openslopes-feed-origin['"]/i.test(text))
    throw unavailable('This website does not carry this feed.',404);
  return {text,fetchedAt:sourceTime(headers.get('X-OpenSlopes-Fetched-At'))};
}

export async function fetchPublicOps(id,signal){
  if(!Object.hasOwn(operationsURL,id))throw unavailable('No supported source for this area.');
  const {text,fetchedAt}=await fetchPublicSource(id,signal);
  return operatorPage(text,id,fetchedAt);
}
