import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPublicSource, fetchPublicOps, fetchPublicBytes } from '../web/app/public-source.js';
import { currentOps } from '../web/app/weather.js';

const key='bcdeff232b';
const table='<table>'+['C','D','F'].map(ref=>'<tr><td>'+ref+'</td><td>LD '+ref+'</td><td></td><td>v provozu</td><td>840</td><td>2300</td></tr>').join('')+'</table>';

function browser(t,content,respond){
  // Simulate an existing tracker session that must have no bearing on the
  // anonymous website, even if an invitation fragment is in the address bar.
  const calls=[];
  globalThis.document={querySelector(q){assert.equal(q,'meta[name="openslopes-feed-origin"]');return {content};}};
  globalThis.location=new URL('https://info.example/?feed-origin=https://example.com/#dummy-token');
  const restore=globalThis.fetch;
  globalThis.fetch=async (url,options)=>{
    calls.push(url);
    assert.equal(options.method,'GET');
    assert.equal(options.credentials,'omit');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.redirect,'error');
    assert.equal(options.headers,undefined);
    assert.equal(options.body,undefined);
    return respond();
  };
  t.after(()=>{globalThis.fetch=restore;delete globalThis.location;delete globalThis.document;});
  return calls;
}

test('operator report uses same origin by default and counts freshness from upstream check',async t=>{
  const checked=Date.now()-29*60000;
  const calls=browser(t,'',()=>new Response(table,{headers:{'X-OpenSlopes-Fetched-At':String(checked)}}));
  const result=await fetchPublicOps(key);
  assert.deepEqual(calls,['https://info.example/mountain/'+key]);
  assert.equal(result.issued,checked);
  assert.equal(result.lines.length,3);
  assert.ok(currentOps(result));
  assert.ok(!currentOps(result,checked+30*60000));
});

test('separate HTTPS data origin gets an anonymous request for a fixed source only',async t=>{
  const calls=browser(t,'https://data.example/',()=>new Response(table));
  const result=await fetchPublicOps(key);
  assert.equal(result.lines[0].state,'open');
  for(const path of ['usAvalanche','/v1/sync','../v2/source','__proto__',key+'?token=a'])
    await assert.rejects(fetchPublicSource(path));
  await assert.rejects(fetchPublicOps('imis'));
  assert.deepEqual(calls,['https://data.example/mountain/'+key]);
});

test('private invites, arbitrary paths and insecure cross-origin hosts are rejected before fetching',async t=>{
  const calls=browser(t,'https://data.example/#not-an-origin',()=>new Response(table));
  const config=document.querySelector('meta[name="openslopes-feed-origin"]');
  document.querySelector=()=>config;
  for(config.content of ['https://data.example/#secret','https://user:pw@host.example',
    'http://data.example/','https://other.example/endpoint','https://data.example/?token=foo','/v2/source','null']){
    await assert.rejects(fetchPublicSource(key),/Invalid public data address/);
  }
  assert.equal(calls.length,0);
});

test('route missing, SPA fallback, stale clock, feed error and cancellation remain distinct',async t=>{
  let reply;
  const calls=browser(t,'http://127.0.0.1:8098',()=>reply);
  reply=new Response('Not found',{status:404});
  await assert.rejects(fetchPublicOps(key),{code:'feed-unavailable',status:404});
  reply=new Response('<html><title>OpenSlopes</title></html>',{headers:{'Content-Type':'text/html'}});
  await assert.rejects(fetchPublicOps(key),{code:'feed-unavailable',status:404});
  reply=new Response(table,{headers:{'X-OpenSlopes-Fetched-At':String(Date.now()+3600000)}});
  await assert.rejects(fetchPublicOps(key),/publisher timestamp/);
  reply=new Response('Unavailable',{status:502});
  await assert.rejects(fetchPublicOps(key),{code:'feed-unavailable',status:502});
  const controller=new AbortController();
  controller.abort();
  await assert.rejects(fetchPublicOps(key,controller.signal),/cancelled/);
  assert.equal(calls.length,4);
  reply=new Response('ab');
  await assert.rejects(fetchPublicBytes('https://data.example/',1),/size limit/);
});

