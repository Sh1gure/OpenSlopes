// Real tracker and bundled maps, with an asynchronous Android bridge fixture.
import assert from 'node:assert/strict';
import { exercise } from './harness.mjs';

const source='https://klinovec.cz/aktualne-z-klinovce/';
const report='<table>'+[
  ['C','LD Přemostěná','v provozu'],
  ['2','Dámská','Zavřená'],
  ['3','Pařezovka','Otevřená']
].map(([ref,name,state])=>'<tr>'+[ref,name,1500,state,1100,2200,'ne']
  .map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('')+'</table>';

await exercise('auto-ops',async({page,root,click,seen})=>{
  const unexpected=[];
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===new URL(root).origin&&!/^\/(mountain|v1|v2)\//.test(url.pathname))return route.continue();
    unexpected.push(url.origin+url.pathname);
    return route.abort();
  });
  await page.addInitScript(()=>{
    // Keep a record across reloads while the app uses its own IndexedDB cache.
    window.calls=JSON.parse(sessionStorage.getItem('test.calls')||'[]');
    window.OpenSlopes={postMessage:s=>{
      const m=JSON.parse(s);
      if(['resource','api','relayExchange','locate'].includes(m.op)){
        calls.push(m);
        sessionStorage.setItem('test.calls',JSON.stringify(calls));
      }
      if(m.op==='resource')return; // Deliver after the map and conditions open.
      const result=m.op==='status'?{meta:null,points:[]}:null;
      setTimeout(()=>window.onSlopesResponse(m.id,result,null),0);
    }};
  });

  await page.goto(root+'?resort=klinovec');
  await seen('Klínovec','.panel');
  await page.waitForFunction(()=>window.calls.some(m=>m.op==='resource'));
  const [request]=await page.evaluate(()=>window.calls);
  assert.equal(request.url,source);
  assert.deepEqual(Object.keys(request).sort(),['id','maximum','op','url']);
  await click('guide');await click('conditions');
  await seen('Klínovec','#sheetTitle');
  await page.evaluate(([id,value])=>window.onSlopesResponse(id,value,null),
    [request.id,Buffer.from(report).toString('base64')]);
  await seen('Skiareál Klínovec','#conditionsHome');
  await click('ops');
  await seen('Pařezovka','#statusRows');
  const rows=page.locator('#statusRows > *');
  assert.equal(await rows.count(),3);
  assert.match(await rows.filter({hasText:'Pařezovka'}).innerText(),/Trail · Open/);
  assert.match(await rows.filter({hasText:'Dámská'}).innerText(),/Trail · Closed/);
  await click('close');
  await page.locator('#conditionKey').waitFor();

  await page.reload();
  await seen('Klínovec','.panel');
  await page.locator('#conditionKey').click();
  await seen('Pařezovka','#statusRows');
  assert.deepEqual(await page.evaluate(()=>window.calls),[request]);
  await click('close');
  await click('settings');await click('autoTrailStatus');
  assert.equal(await page.locator('[data-act=autoTrailStatus]').getAttribute('aria-checked'),'false');
  await click('close');
  const open=id=>page.evaluate(area=>window.onSlopesCommand({action:'conditions',area}),id);
  const keystone='7d855b81e1',niseko='7467b4b92b';
  await open(keystone);
  await seen('No current report loaded');
  assert.equal(await page.evaluate(()=>calls.length),1);
  await click('close');await click('settings');await click('autoTrailStatus');await click('close');
  await page.waitForFunction(()=>calls.length===2);
  const other=await page.evaluate(()=>calls[1]);
  assert.equal(new URL(other.url).hostname,'www.keystoneresort.com');
  // An unsupported resort must never receive the delayed result or
  // initiate a generic scrape or a private request.
  await open(niseko);await seen('Map only · no live report');
  const feed='FR.TerrainStatusFeed = '+JSON.stringify({
    IsSuccessful:true,Date:'/Date('+Date.now()+')/',GroomingAreas:[{Trails:[{Name:'Upper Bowl',IsOpen:true}]}]
  })+';</script>';
  await page.evaluate(([id,value])=>onSlopesResponse(id,value,null),[other.id,Buffer.from(feed).toString('base64')]);
  await page.waitForFunction(async()=>{
    const db=await new Promise(ok=>{const r=indexedDB.open('openslopes');r.onsuccess=()=>ok(r.result);});
    const result=await new Promise(ok=>{const r=db.transaction('settings').objectStore('settings').get('conditions');r.onsuccess=()=>ok(r.result);});
    db.close();return !!result?.['7d855b81e1']?.ops;
  });
  await seen('Map only · no live report');
  assert.equal(await page.locator('#sheet [data-act=getOps]').count(),0);
  await open(keystone);await seen('1 of 1 trails open');await click('ops');await seen('Upper Bowl');
  assert.equal(await page.evaluate(()=>calls.length),2);
  await open('bcdeff232b');await seen('Skiareál Klínovec');
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:false});
    const initial=Date.now.bind(Date);Date.now=()=>initial()+31*60000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await seen('Status expired');
  assert.equal(await page.evaluate(()=>calls.length),2);
  await page.evaluate(()=>{
    delete navigator.onLine;
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('openslopesresume'));
  });
  await page.waitForFunction(()=>calls.length===3);
  await page.evaluate(()=>onSlopesResponse(calls[2].id,null,'Public data unavailable. Try again later.'));
  await click('ops');
  await seen('Expired · refresh to see statuses');
  assert.equal(await page.locator('#statusRows').count(),0);
  assert.deepEqual(await page.evaluate(()=>calls.map(r=>r.url)),[source,other.url,source]);
  // The phone's public data bridge gets the same successful recheck as
  // the website. A previous day's change must keep individual trails live.
  await open('6d58238a76');
  const checked=await page.evaluate(()=>Date.now());
  const row={id:'fichtelberg-oberwiesenthal',country:'de',name:'Fichtelberg - Oberwiesenthal',
    location:{lat:50.4291,lon:12.9547},status:'open',checked_at:new Date(checked).toISOString(),
    details:'json/de/fichtelberg-oberwiesenthal.details.json',slopes:{open:4,total:11},lifts:{open:6,total:7}};
  async function reply(index,path,body){
    await page.waitForFunction(i=>window.calls.length>i,index);
    const request=await page.evaluate(i=>window.calls[i],index);
    assert.equal(request.url,'https://liftradar.eu/'+path);
    await page.evaluate(([id,value])=>onSlopesResponse(id,value,null),[request.id,Buffer.from(JSON.stringify(body)).toString('base64')]);
  }
  await reply(3,'json/index.json',{resorts:[row]});
  await reply(4,row.details,{id:row.id,country:row.country,fetched_at:row.checked_at,
    updated_at:new Date(checked-86400000).toISOString(),slopes:[{name:'Kurvenlift',status:'open'}]});
  await seen('4 of 11 trails open');
  await click('ops');
  await seen('Kurvenlift','#statusRows');
  assert.match(await page.innerText('#operationList'),/Table checked .*Last change .*Refresh by /);
  assert.doesNotMatch(await page.innerText('#operationList'),/No individual update time supplied/);
  assert.equal(await page.evaluate(()=>calls.length),5);
  assert.deepEqual(unexpected,[]);
  console.log('Automatic status, rechecked European reports, cache, settings, phone-only reports, resort switching, offline expiry and anonymous retry passed.');
},{context:{locale:'en-GB',viewport:{width:393,height:852}}});
