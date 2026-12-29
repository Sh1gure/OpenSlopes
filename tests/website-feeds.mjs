// Public root, dev server, real browser. Synthetic operator and weather replies
// let us exercise outages, expiry and out-of-order requests without external I/O.
import { engine } from './review-browser.mjs';
import assert from 'node:assert/strict';
import { serve } from '../tools/server.mjs';

import {ski,vail,instant,minute,day,report,vailReport,weather} from './website-sample.mjs';
function gate(){
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  return {wait,release};
}
const site=serve('web');
const origin=await new Promise(resolve=>site.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+site.address().port)));
const browser=await engine.launch();
const bad=[];
async function scenario(run){
  const context=await browser.newContext({locale:'en-GB',timezoneId:'Pacific/Honolulu',serviceWorkers:'block'});
  const page=await context.newPage();
  page.setDefaultTimeout(10500);
  await page.clock.setFixedTime(new Date(instant));
  const meteo='https://api.open-meteo.com';
  await context.addCookies([origin,meteo].map(url=>({url,name:'private_test_cookie',value:'canary'})));
  page.on('pageerror',e=>bad.push(e.message));
  // Existing tracker data must have no effect on a public page visit.
  await page.addInitScript(()=>{
    localStorage.setItem('openslopes.prefs',JSON.stringify({areaId:'fc76f378a2',groupFeeds:true}));
    window.unexpected=[];
    const get=Storage.prototype.getItem;
    Storage.prototype.getItem=function(key){
      if(!key.startsWith('openslopes.public.'))unexpected.push('private storage '+key);
      return get.call(this,key);
    };
    for(const [obj,method] of [[indexedDB,'open'],[navigator.geolocation,'getCurrentPosition'],[navigator.geolocation,'watchPosition']]){
      obj[method]=()=>{unexpected.push(method);throw Error(method);};
    }
    const original=window.fetch;
    window.completed=[];
    window.fetch=async(url,options)=>{
      // Simulate a response that has already crossed the cancellation boundary.
      if(window.ignoreAbort&&options?.signal)options={...options,signal:undefined};
      const response=await original(url,options);
      if(String(url).includes('/mountain/')||String(url).startsWith('https://api.open-meteo.com/')){
        if(options.method!=='GET'||options.credentials!=='omit'||options.referrerPolicy!=='no-referrer'||options.headers||options.body)
          unexpected.push('non-anonymous request');
        completed.push(String(url));
      }
      return response;
    };
  });
  const state={now:instant,ops:'ok',weather:'ok',calls:[]};
  const releases=new Set();
  await context.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    const model=url.origin===meteo&&url.pathname==='/v1/forecast';
    const operator=url.origin===origin&&url.pathname.startsWith('/mountain/');
    if(!model&&!operator){
      if(url.href==='https://liftradar.eu/json/index.json')
        return route.fulfill({json:{resorts:[]},headers:{'Access-Control-Allow-Origin':'*'}});
      if(url.pathname==='/maps/pistes-b.gz'&&state.maps==='unavailable')return route.abort();
      if(url.origin===origin&&req.method()==='GET'&&!/^\/(v\d+\/|tracker\.html|app\/main\.js)/.test(url.pathname))return route.continue();
      bad.push('Unexpected request '+url.origin+url.pathname);
      return route.abort();
    }
    const headers=await req.allHeaders();
    if(headers.cookie||headers.authorization||headers.referer||req.postData()||req.method()!=='GET')bad.push('Credentials or payload on '+url.pathname);
    if(operator&&(![ski,vail].includes(url.pathname.split('/').at(-1))||url.search))bad.push('Unexpected operator route');
    const zone=url.searchParams.get('timezone');
    const mode=model?state.weather:state.ops;
    const at=state.now;
    state.calls.push(model?zone:url.pathname.split('/').at(-1));
    if(mode?.wait){releases.add(mode);await mode.wait;}
    const cors={'Access-Control-Allow-Origin':'*'};
    if(mode==='fail')return route.fulfill({status:model?503:404,headers:cors,body:'Unavailable'});
    if(mode==='spa')return route.fulfill({body:'<html><title>OpenSlopes</title></html>'});
    if(model){
      const temp=zone==='America/Denver'?-12:zone==='Europe/Prague'?-4:-7;
      const data=weather(at,zone,temp);
      if(mode==='old')data.current.time-=7200;
      if(mode==='near')data.current.time-=3590;
      if(mode==='prior'){data.current.time-=900;data.current.temperature_2m=-17;}
      return route.fulfill({json:data,headers:cors});
    }
    const stamp=at-({old:31*minute,near:29*minute+50000,prior:15*minute}[mode]||0);
    const table=mode==='prior'?report.replace('Otevřená','Zavřená'):report;
    return route.fulfill({body:url.pathname.endsWith(vail)?vailReport:table,
      headers:{...cors,'X-OpenSlopes-Fetched-At':String(stamp)}});
  });
  const seen=(sel,text)=>page.locator(sel).filter({hasText:text}).first().waitFor({state:'attached'});
  const click=sel=>page.locator(sel).first().evaluate(e=>e.click());
  const advance=async now=>{
    state.now=now;
    await page.clock.setFixedTime(new Date(now));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  };
  const nav=async()=>{
    await page.goto(origin+'/');
    await seen('h1','Klínovec');
    assert.equal(await page.locator('#connectRelay,#invite,[data-act=start]').count(),0);
  };
  try{
    await run({page,nav,state,seen,click,advance});
    assert.deepEqual(await page.evaluate(()=>unexpected),[]);
    assert.deepEqual(bad,[]);
  }catch(e){
    console.error('requests',state.calls,'page errors',bad);
    console.error((await page.locator('#content').textContent()).replace(/\s+/g,' ').slice(0,800));
    throw e;
  }finally{
    for(const p of releases)p.release();
    await context.close();
  }
}
try{
  await scenario(async({page,nav,state,seen})=>{
    const gateOps=gate();state.ops=gateOps;
    await nav();await seen('[data-row="3"]','Pařezovka');
    await page.fill('#query','Parezovka');
    const before=await page.locator('[data-hit="3"]').elementHandle();
    await page.keyboard.press('ArrowDown');
    gateOps.release();
    await seen('[data-hit="3"] .state','Open');
    assert.ok(await before.evaluate(el=>el.isConnected&&el.getAttribute('aria-selected')==='true'));
    await page.keyboard.press('Enter');
    await seen('#picked','Pařezovka');
    console.log('Search keeps the selected trail while its status arrives.');
  });
  await scenario(async({page,nav,state,seen})=>{
    state.maps='unavailable';await nav();
    await seen('#map-loading','Map unavailable');
    await seen('[data-row="3"] .state','Open');
    await seen('#now .actual','-4°C');
    state.maps='ok';await page.locator('#map-retry').click();
    await page.locator('#map-loading').waitFor({state:'hidden'});
    assert.equal(await page.locator('#rows .row').count(),31);
    console.log('Weather and status remain available during a map outage and recovery.');
  });
  await scenario(async({page,nav,state,seen,click,advance})=>{
    state.weather='fail';
    await nav();
    await seen('#current','Weather unavailable');
    await seen('[data-row="3"] .state','Open');
    await seen('[data-row="2"] .state','Closed');
    await seen('#now','72 cm');
    await seen('#now .actual','—');
    assert.equal(await page.locator('#outlook [data-day]').count(),0);
    assert.deepEqual([...state.calls].sort(),['Europe/Prague',ski]);
    state.weather='ok';
    await click('#weather-retry');
    await seen('#now .actual','-4°C');await seen('#now','12 cm');
    assert.equal(await page.locator('#outlook [data-day]').count(),7);
    // Previous good readings remain marked with their original time on failure.
    state.weather=state.ops='fail';
    await click('#weather-refresh');await click('#ops-refresh');
    await seen('#outlook','Refresh failed');
    await seen('#checked','Last check');
    await seen('[data-row="3"] .state','Open');
    await click('[data-row="3"]');
    await seen('#picked .state','Open');
    const pending=gate();state.weather=state.ops=pending;
    await advance(instant+30*minute);
    assert.equal(await page.locator('#picked .state,#rows .state,#outlook [data-day]').count(),0);
    assert.equal(await page.locator('#open-label').evaluate(e=>e.hidden),true);
    assert.doesNotMatch(await page.locator('#now').textContent(),/72 cm|12 cm/);
    pending.release();
    await seen('[data-row="3"] .state','Open');
    await seen('#now','12 cm');
    console.log('Anonymous root, weather outage, failed refresh, expiry and recovery passed.');
  });
  await scenario(async({page,nav,state,seen,click})=>{
    state.ops='fail';
    await nav();
    await seen('#now .actual','-4°C');
    await seen('#checked','Live status unavailable');
    assert.match(await page.locator('#checked a').getAttribute('href'),/^https:\/\/klinovec.cz\//);
    assert.equal(await page.locator('#rows .state').count(),0);
    await seen('[data-row="3"]','Pařezovka');
    assert.equal(await page.locator('#rows [data-row]').count(),31);
    assert.doesNotMatch(await page.locator('#report').textContent(),/connect|server|relay/i);
    state.ops='spa';
    await click('#ops-refresh');await seen('#checked','Live status unavailable');
    state.ops='old';
    await click('#ops-refresh');await seen('#checked','Report expired');
    assert.equal(await page.locator('#rows .state').count(),0);
    state.ops='ok';await click('#ops-refresh');await seen('[data-row="3"] .state','Open');
    await page.reload();
    await seen('#now .actual','-4°C');await seen('[data-row="3"] .state','Open');
    assert.equal(state.calls.length,5,'No duplicate requests after a fresh visit');
    console.log('Missing route, static HTML fallback, stale upstream time and reload passed.');
  });
  await scenario(async({page,state,nav,seen,click})=>{
    await page.addInitScript(()=>{window.ignoreAbort=true;});
    const old=gate();state.ops=state.weather=old;
    await Promise.all([page.waitForRequest('**/mountain/*'),page.waitForRequest('https://api.open-meteo.com/**'),nav()]);
    await page.waitForFunction(()=>document.querySelector('#weather-refresh')?.disabled&&document.querySelector('#ops-refresh')?.disabled);
    await page.locator('#query').fill('Vail');
    await page.locator('[data-area="'+vail+'"]').waitFor({state:'attached'});
    assert.deepEqual([...state.calls].sort(),['Europe/Prague',ski]);
    state.ops=state.weather='ok';
    await click('[data-area="'+vail+'"]');
    await seen('#now .actual','-12°C');
    await seen('#rows','Vail example');
    old.release();
    await page.waitForFunction(()=>completed.length===4);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.match(await page.title(),/Vail/);
    assert.equal(await page.locator('#now .actual').textContent(),'-12°C');
    assert.doesNotMatch(await page.locator('#rows').textContent(),/Pařezovka/);
    assert.deepEqual(await page.evaluate(()=>['forecasts','reports'].map(k=>JSON.parse(localStorage.getItem('openslopes.public.'+k)).map(x=>x.area))),[[vail],[vail]]);
    console.log('Late forecast and report for the previous resort cannot overwrite Vail.');
  });
  await scenario(async({page,state,nav,seen,click})=>{
    state.weather='old';
    await nav();
    await seen('#current','Weather unavailable');
    await seen('[data-row="3"] .state','Open');
    state.weather='ok';
    await page.locator('#query').fill('Zermatt');
    await click('[data-area="fc76f378a2"]');
    await seen('#checked','Map only');
    await seen('#now .actual','-7°C');
    assert.equal(await page.locator('#ops-refresh,#rows .state').count(),0);
    assert.deepEqual(state.calls.filter(x=>!x.includes('/')),[ski]);
    console.log('Out-of-date model and a resort with no supported report passed.');
  });
  await scenario(async({page,nav,seen,click})=>{
    await page.addInitScript(()=>{
      const get=Storage.prototype.getItem,put=Storage.prototype.setItem;
      Storage.prototype.getItem=function(k){
        if(k.startsWith('openslopes.public.'))throw new DOMException('Storage blocked','SecurityError');
        return get.call(this,k);
      };
      Storage.prototype.setItem=function(k,v){
        if(k.startsWith('openslopes.public.'))throw new DOMException('Storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    });
    await nav();await seen('#now .actual','-4°C');await seen('[data-row="3"] .state','Open');
    await click('[data-day="0"]');await seen('#hours','Resort time');
    console.log('Anonymous access with disabled or full persistent storage passed.');
  });
  await scenario(async({page,state,nav,seen,advance,click})=>{
    // The operator table expires in 10 s and the model turns one hour old.
    // Wait for simultaneous retries before simulating a suspended page returning.
    state.weather=state.ops='near';
    await nav();
    await seen('#now','12 cm');await seen('[data-row="3"] .state','Open');
    await click('#only-open');
    const pending=gate();state.weather=state.ops=pending;
    await Promise.all([page.waitForRequest('**/mountain/*'),page.waitForRequest('https://api.open-meteo.com/**'),
      click('#weather-refresh'),click('#ops-refresh')]);
    await advance(instant+30000);
    assert.equal(await page.locator('#rows .state,#outlook [data-day]').count(),0);
    assert.equal(await page.locator('#only-open').isChecked(),false);
    assert.doesNotMatch(await page.locator('#now').textContent(),/72 cm|12 cm/);
    pending.release();
    await seen('#now','12 cm');await seen('[data-row="3"] .state','Open');
    // A three-line report is not evidence that the whole resort has two
    // trails and a single lift. The directory preserves missing listings.
    assert.match(await page.locator('#openings [data-list=trails]').textContent(),/1\s*\/\s*31/);
    assert.match(await page.locator('#openings [data-list=lifts]').textContent(),/1\s*\/\s*18/);
    console.log('Expiry during pending refresh and incomplete operator tables passed.');
  });
  await scenario(async({page,state,nav,seen,click})=>{
    await nav();
    await seen('#now .actual','-4°C');await seen('[data-row="3"] .state','Open');
    const snapshot=()=>page.evaluate(()=>['forecasts','reports'].map(k=>localStorage.getItem('openslopes.public.'+k)));
    const saved=await snapshot();
    // Both an expired result and a still-valid but older run can arrive from
    // an upstream cache. Neither should replace the more recent snapshot.
    for(const mode of ['old','prior']){
      state.weather=state.ops=mode;
      await Promise.all([page.waitForRequest('**/mountain/*'),page.waitForRequest('https://api.open-meteo.com/**'),
        click('#weather-refresh'),click('#ops-refresh')]);
      await page.waitForFunction(()=>!document.querySelector('#weather-refresh').disabled&&!document.querySelector('#ops-refresh').disabled);
      assert.equal(await page.locator('#now .actual').textContent(),'-4°C');
      assert.deepEqual(await page.locator('[data-row="3"] .state').allTextContents(),['Open']);
      assert.deepEqual(await snapshot(),saved,'Older upstream data should leave the fresh device copy intact.');
    }
    console.log('Expired and out-of-order refreshes cannot replace newer cached data.');
  });
}finally{
  await browser.close();
  site.close();
}
