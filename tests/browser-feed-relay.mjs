// Real HTTP, separate origins, a local relay with synthetic operator rows.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { relayServer } from '../relay/server.mjs';
import { exercise } from './harness.mjs';

const key='bcdeff232b';
const table='<table>'+['C','D','F'].map(ref=>'<tr><td>'+ref+'</td><td>LD '+ref+'</td><td></td><td>v provozu</td><td>840</td><td>2300</td></tr>').join('')+'</table>';
const token=randomBytes(32).toString('base64url');
const relay=relayServer({token,feeds:true,fetcher:async()=>new Response(table)});
const origin=await new Promise(resolve=>relay.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+relay.address().port)));
const observed=[];
relay.on('request',req=>{
  if(req.method!=='OPTIONS'&&(req.url==='/v2/source'||req.url.startsWith('/mountain/')))
    observed.push([req.method,req.url,req.headers.authorization,req.headers.cookie,req.headers.referer]);
});
try{
  await exercise('tracker-source',async({root,page,click,seen,submit})=>{
    const report=async()=>{await click('guide');await click('conditions');};
    const ready=async()=>{await page.locator('#statusRows').waitFor();await seen('3 of 3');};
    const prefs=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('openslopes.prefs')).groupFeeds);
    await page.route(new URL(root).origin+'/mountain/*',route=>route.fulfill({body:'<html><title>OpenSlopes</title></html>'}));
    await page.goto(root+'?resort=klinovec');
    await seen('Klínovec','.panel');
    await report();await click('getOps');await seen('This website does not carry this feed.');
    assert.equal(await page.locator('#sheet').getByText(/requires?.*server/i).count(),0);
    await click('close');
    await click('friends');await click('internet');
    await page.fill('#invite',origin+'#'+token);
    await page.locator('#connectRelay [type=submit]').click();
    await seen('Last sync','.relay-state');
    await click('map');await report();
    await seen('The relay sees which resort you check.');
    assert.equal(observed.length,0);
    await click('getRelayOps');await ready();
    assert.deepEqual(observed,[['POST','/v2/source','Bearer '+token,undefined,undefined]]);
    assert.equal(await prefs(),undefined);
    await click('close');await page.reload();await seen('Klínovec','.panel');await report();
    await click('ops');await click('getRelayOps');await ready();
    await page.waitForFunction(()=>!document.querySelector('.sheet-head + [role=status]'));
    assert.equal(observed.length,2);
    await click('close');await report();await click('groupFeeds');
    await page.locator('#viaGroup').uncheck();await submit();
    assert.equal(await prefs(),false);
    assert.equal(await page.locator('[data-act=getRelayOps]').count(),0);
    await page.evaluate(origin=>{
      let meta=document.querySelector('meta[name=openslopes-feed-origin]');
      if(!meta){meta=document.createElement('meta');meta.name='openslopes-feed-origin';document.head.append(meta);}
      meta.content=origin;
    },origin);
    await click('getOps');await ready();
    assert.deepEqual(observed.slice(2),[['GET','/mountain/'+key,undefined,undefined,undefined]]);
    await click('close');await report();await click('groupFeeds');
    await page.locator('#viaGroup').check();await submit();
    await click('getRelayOps');await ready();
    assert.equal(await prefs(),true);
    assert.deepEqual(observed.slice(3),[['POST','/v2/source','Bearer '+token,undefined,undefined]]);
    // A group server can handle pins while lacking public feed support.
    // The tracker should let the user retry through the site without
    // transmitting any private token to that endpoint.
    await page.route('**/v2/source',route=>route.fulfill({json:{},headers:{'Access-Control-Allow-Origin':'*'}}));
    await click('getRelayOps');await seen('Check website feed');
    assert.equal(observed.length,4);
    await click('getOps');await ready();
    await page.waitForFunction(()=>!document.querySelector('.sheet-head + [role=status]'));
    assert.deepEqual(observed.slice(4),[['GET','/mountain/'+key,undefined,undefined,undefined]]);
    const reply=json=>page.route('**/v2/source',route=>route.fulfill({json,headers:{'Access-Control-Allow-Origin':'*'}}));
    await reply({text:table,fetchedAt:Date.now()-31*60000});
    await click('getRelayOps');await seen('Expired · refresh to see statuses');
    assert.equal(await page.locator('#statusRows').count(),0);
    // Older relays send the page without a checked-at header.
    await reply({text:table});
    await click('getRelayOps');await ready();
    console.log('Anonymous public data, connected tracker, one-off relay check and explicit preferences passed.');
  },{context:{viewport:{width:375,height:812}}});
}finally{relay.close();}

