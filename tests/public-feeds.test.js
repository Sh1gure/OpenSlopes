import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publicServer } from '../relay/public.mjs';
import { relayServer } from '../relay/server.mjs';
import { operationsURL,maxPublic,sourceURL } from '../relay/sources.mjs';

const area='bcdeff232b',path='/mountain/'+area;
const body='<table><tr><td>Pařezovka</td></tr></table>';
const secret=()=>randomBytes(32).toString('base64url');
async function local(t,server){
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  return (key,options)=>fetch(origin+key,options);
}
test('public GET coalesces requests, omits incoming credentials and preserves the retrieval time on cache hits',async t=>{
  let now=Date.now(),calls=0;
  const request=await local(t,publicServer({feedsOnly:true,clock:()=>now,fetcher:async(url,options)=>{
    assert.equal(url,operationsURL[area]);
    assert.deepEqual(Object.keys(options.headers),['User-Agent']);
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.ok(options.signal);
    calls++;
    await new Promise(resolve=>setTimeout(resolve,30));
    return new Response(body,{headers:{'Set-Cookie':'should-not-leak','Content-Type':'text/html'}});
  }}));
  const headers={Cookie:'private',Origin:'https://ski.example.org',Referer:'https://ski.example.org/?name=secret'};
  const replies=await Promise.all([request(path,{headers}),request(path),request(path)]);
  assert.equal(calls,1);
  for(const res of replies){
    assert.equal(res.status,200);
    assert.equal(res.headers.get('access-control-allow-origin'),'*');
    assert.match(res.headers.get('access-control-expose-headers'),/X-OpenSlopes-Fetched-At/);
    assert.equal(res.headers.get('x-openslopes-fetched-at'),String(now));
    assert.equal(res.headers.get('cache-control'),'no-store');
    assert.equal(res.headers.get('set-cookie'),null);
    assert.equal(res.headers.get('x-content-type-options'),'nosniff');
    assert.match(res.headers.get('content-type'),/^text\/plain/);
    assert.match(res.headers.get('content-security-policy'),/sandbox/);
    assert.equal(await res.text(),body);
  }
  now+=59999;
  const hit=await request(path,{method:'HEAD'});
  assert.equal(hit.headers.get('x-openslopes-fetched-at'),String(now-59999));
  assert.equal(await hit.text(),'');
  assert.equal(calls,1);
  now++;
  assert.equal((await request(path)).headers.get('x-openslopes-fetched-at'),String(now));
  assert.equal(calls,2);
});
test('anonymous reader supports operator and station keys only on read methods and never serves private resources',async t=>{
  const old=process.env.AVALANCHE_ORG_PERMISSION;
  t.after(()=>{if(old==null)delete process.env.AVALANCHE_ORG_PERMISSION;else process.env.AVALANCHE_ORG_PERMISSION=old;});
  process.env.AVALANCHE_ORG_PERMISSION='1';
  const urls=[];
  const request=await local(t,publicServer({feedsOnly:true,fetcher:async url=>{
    urls.push(url);return new Response('ok');
  }}));
  for(const p of ['/','/v1/sync','/v2/source','/v2/account','/v2/reports','/mountain/usAvalanche',
    '/mountain/constructor','/mountain/https://example.org','/mountain/cz-11420-202613',
    path+'?auth=bad',path+'%2Fmore',path+'/','/mountain/unknown']){
    assert.equal((await request(p)).status,404,p);
  }
  assert.equal((await request(path,{method:'OPTIONS'})).status,204);
  assert.equal((await request(path,{method:'POST',body:'private'})).status,405);
  assert.equal((await request(path,{headers:{Authorization:'Bearer '+secret()}})).status,400);
  assert.deepEqual(urls,[]);
  for(const key of [...Object.keys(operationsURL),'cz-11420-202612','bc-2A52P','imisDaily']){
    assert.equal((await request('/mountain/'+key)).status,200);
    assert.equal(urls.at(-1),sourceURL(key));
  }
});
test('public failures have no stale timestamp, no provider error details and short negative caching',async t=>{
  let now=Date.now(),calls=0;
  const request=await local(t,publicServer({feedsOnly:true,clock:()=>now,fetcher:async()=>{
    if(++calls===1)return new Response('provider access details',{status:503});
    if(calls===2)return new Response(Buffer.alloc(maxPublic(area)+1));
    return new Response(body);
  }}));
  const check=async()=>{
    const r=await request(path);
    assert.equal(r.status,502);
    assert.equal(r.headers.get('x-openslopes-fetched-at'),null);
    assert.equal(await r.text(),'Feed temporarily unavailable');
  };
  await check();await check();assert.equal(calls,1);
  now+=10000;await check();assert.equal(calls,2);
  now+=10000;assert.equal((await request(path)).status,200);assert.equal(calls,3);
});
test('the public rate limit also applies to cache hits and resets on the minute',async t=>{
  let now=Date.now();
  const request=await local(t,publicServer({feedsOnly:true,clock:()=>now,limit:1,fetcher:async()=>new Response(body)}));
  assert.equal((await request(path)).status,200);
  const busy=await request(path);
  assert.equal(busy.status,429);
  assert.equal(busy.headers.get('Retry-After'),'60');
  now+=60000;
  assert.equal((await request(path)).status,200);
});
test('an optional anonymous feed never opens a private route or draws from its request budget',async t=>{
  let calls=0;
  const options={token:secret(),fetcher:async()=>{calls++;return new Response(body);}};
  const off=await local(t,relayServer(options));
  const backups=await local(t,relayServer({...options,feeds:true,backupOnly:true}));
  for(const read of [off,backups])assert.equal((await read(path)).status,404);
  assert.equal(calls,0);
  const fetchedAt=Date.now();
  let now=fetchedAt;
  const request=await local(t,relayServer({...options,clock:()=>now,feeds:true,limit:2,accounts:{}}));
  assert.equal(await (await request(path)).text(),body);
  assert.equal(calls,1);
  for(const p of ['/v1/sync','/v2/mail','/v2/source','/v2/reports','/v2/account','/v2/vault']){
    assert.equal((await request(p,{method:'POST'})).status,401,p);
  }
  const auth={method:'POST',headers:{Authorization:'Bearer '+options.token,'Content-Type':'application/json'},
    body:JSON.stringify({key:area})};
  assert.deepEqual(await (await request('/v2/source',auth)).json(),{text:body,fetchedAt});
  now+=12000;
  assert.deepEqual(await (await request('/v2/source',auth)).json(),{text:body,fetchedAt});
  assert.equal(calls,2,'separate caches');
  assert.equal((await request('/v2/source',auth)).status,429);
  assert.equal((await request(path)).status,200);
});
test('public web host serves only approved website files, without exposing neighboring private or linked files',async t=>{
  const tmp=await mkdtemp(join(tmpdir(),'os-public-'));
  t.after(()=>rm(tmp,{recursive:true,force:true}));
  const dir=join(tmp,'site');
  await mkdir(dir);
  const pages=['index.html','privacy.html','tracker.html','mountain.css','style.css','sw.js','app/main.js','app/resort.js',
    'manifest.webmanifest','maps/terrain.json','maps/dem-klinovec.gz','assets/icon-192.png'];
  const privateFiles=['.env','relay/public.mjs','data/token','assets/notes.html','app/source.js','app/original.js.map'];
  for(const folder of ['app','assets','maps','relay','data'])await mkdir(join(dir,folder));
  for(const name of [...pages,...privateFiles])await writeFile(join(dir,name),name);
  await symlink(join(dir,'data/token'),join(dir,'assets/hidden.txt'));
  const request=await local(t,publicServer({dir,fetcher:async()=>new Response(body)}));
  for(const name of pages){
    const r=await request('/'+name);
    assert.equal(r.status,200,name);
    assert.equal(await r.text(),name);
    assert.ok(r.headers.get('content-security-policy'));
  }
  assert.equal(await (await request('/?resort=klinovec')).text(),'index.html');
  assert.equal(await (await request(path)).text(),body);
  assert.equal((await request('/',{method:'POST'})).status,405);
  for(const name of [...privateFiles,'assets/hidden.txt','assets/%2e%2e/data/token','v1/sync','v2/source']){
    assert.equal((await request('/'+name)).status,404,name);
  }
});
