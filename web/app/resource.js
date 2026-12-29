import { tr } from './locale.js';
import { native,call } from './recorder.js';
import { toByteArray } from 'base64-js';
import { fetchPublicBytes,fetchPublicSource,sourceTime } from './public-source.js';

// Public data only. No cookie, credentials, recorded points or relay tokens.
export async function resource(url,maximum=4000000,signal){
  if(signal?.aborted)throw new Error(tr('Download cancelled.'));
  if(native){
    const value=await call('resource',{url,maximum});
    if(!value||value.length>Math.ceil(maximum/3)*4)throw new Error(tr('Unexpected public data response.'));
    return toByteArray(value);
  }
  return (await fetchPublicBytes(url,maximum,signal)).bytes;
}
export const publicText=async(url,max,signal)=>new TextDecoder().decode(await resource(url,max,signal));
export const publicJSON=async(url,max,signal)=>JSON.parse(await publicText(url,max,signal));

import { parseInvite } from './internet.js';
import { sourceURL,maxPublic,additionalOperatorURLs } from '../../relay/sources.mjs';

export async function serverCall(config,route,body,max=12582912){
  if(!config)throw new Error(tr('Connect a private relay in Friends first.'));
  const checked=parseInvite(config.origin+'#'+config.token);
  if(!/^[a-z]{3,18}$/.test(route))throw new Error(tr('Unknown group command.'));
  let response;
  try{
    if(native)response=await call('api',{config:checked,route,body:JSON.stringify(body),max});
    else{
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
      try{
        const res=await fetch(checked.origin+'/v2/'+route,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
          referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+checked.token,'Content-Type':'application/json'},
          signal:controller.signal,body:JSON.stringify(body)});
        const chunks=[],decoder=new TextDecoder();let size=0;
        const reader=res.body.getReader();
        for(;;){
          const {value,done}=await reader.read();if(done)break;
          if((size+=value.length)>max){controller.abort();throw new Error(tr('Oversized reply.'));}
          chunks.push(decoder.decode(value,{stream:true}));
        }
        response={status:res.status,raw:chunks.join('')+decoder.decode()};
      }finally{clearTimeout(timer);}
    }
  }catch{throw new Error(tr('Relay unreachable. Check the connection and try again.'));}
  const parsed=(()=>{try{return JSON.parse(response.raw)}catch{return null}})();
  if(response.status!==200||!parsed){
    const reason={401:tr('Check the relay invitation or account credentials.'),
      404:route==='source'?tr('This relay does not provide mountain reports.'):tr('Use an OpenSlopes 0.3 relay.'),
      409:tr('The server has newer changes.'),413:tr('The message is too large.'),429:tr('Try again in a minute.')}[response.status]||tr('Relay could not complete this request.');
    throw Object.assign(new Error(reason),{status:response.status,reason:parsed?.code});
  }
  return parsed;
}

export async function readFeed(c,key,viaGroup=c.prefs.groupFeeds===true){
  const url=native&&Object.hasOwn(additionalOperatorURLs,key)?additionalOperatorURLs[key]:sourceURL(key);
  if(!url&&key!=='usAvalanche')throw new Error(tr('No supported source for this area.'));
  const direct=['chAvalanche','chAreas','czZones','AT-07','AT-02','IT-32-BZ','IT-32-TN'].includes(key);
  if(key!=='usAvalanche'&&(native||direct))return {text:await publicText(url,maxPublic(key)),fetchedAt:Date.now()};
  const config=c.friends.link?.config;
  if(key==='usAvalanche'&&!config)throw new Error(tr('US map data needs an authorized relay. Open Avalanche.org for the current forecast.'));
  if(key!=='usAvalanche'&&!(config&&viaGroup))return fetchPublicSource(key);
  const {text,fetchedAt}=await serverCall(config,'source',{key},11000000);
  if(typeof text!=='string'||text.length>maxPublic(key))throw new Error(tr('Data unavailable.'));
  return {text,fetchedAt:sourceTime(fetchedAt)};
}

export async function readSource(c,key,json=true){
  const {text}=await readFeed(c,key);
  if(json)try{return JSON.parse(text);}catch{throw new Error(tr('The service did not return valid data. Check the website.'));}
  return text;
}
