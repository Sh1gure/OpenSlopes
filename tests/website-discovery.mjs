// Offline end-to-end checks for the built information site. Never contact
// the live providers, even when a new URL is added to the application.
import assert from 'node:assert/strict';
import {engine} from './review-browser.mjs';
import {publicServer} from '../relay/public.mjs';
import {instant,minute,weather} from './website-sample.mjs';

const index='https://liftradar.eu/json/index.json';
const detail='https://liftradar.eu/json/cz/jested.details.json';
const hub='https://data.skiresort.cz/api/v2/status?lang=cs';
const stamp=offset=>new Date(instant+offset*minute).toISOString();
const jested={id:'jested',country:'cz',name:'Ještěd',location:{lat:50.7328,lon:14.9839},
  status:'open',checked_at:stamp(-12),details:'json/cz/jested.details.json',
  slopes:{open:1,total:2},lifts:{open:1,total:4},
  source_details:{conditions:[{url:'https://www.skijested.cz/',attribution_required:true}]}};
const details={id:'jested',country:'cz',fetched_at:jested.checked_at,
  slopes:[{name:'North',ref:'1',status:'open'},{name:'South',ref:'2',status:'closed'}],
  lifts:[{name:'Staré Pláně',ref:'H',status:'open'}]};
const fichtelberg={...jested,id:'fichtelberg-oberwiesenthal',country:'de',name:'Fichtelberg - Oberwiesenthal',
  location:{lat:50.4291,lon:12.9547},details:'json/de/fichtelberg-oberwiesenthal.details.json',
  slopes:{open:4,total:11},lifts:{open:6,total:7},source_details:{}};
const germanDetail='https://liftradar.eu/'+fichtelberg.details;
const pec={meta:{snapshotAt:stamp(-1)},data:[{areaId:'area:pec',name:'Pec pod Sněžkou',
  seasonPhase:'in-season',items:[{entityId:'slope:pec:1b',entityType:'slope',name:'Javor 1',
    session:'day',status:'open',validUntil:stamp(15)}]}]};
const server=publicServer({dir:process.env.SITE_DIR,fetcher:async()=>{throw Error('Unexpected public feed');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root='http://127.0.0.1:'+server.address().port+'/';
const browser=await engine.launch();
const headers={'Access-Control-Allow-Origin':'*'};

async function visit(mode,check){
  const context=await browser.newContext({locale:'en-GB',timezoneId:'Pacific/Honolulu',serviceWorkers:'block'});
  const page=await context.newPage(),errors=[],requested=[],assets=[];
  page.on('response',response=>{
    if(response.ok()&&response.url().startsWith(root+'maps/'))assets.push(new URL(response.url()).pathname);
  });
  page.setDefaultTimeout(9000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.clock.setFixedTime(new Date(instant));
  await context.addCookies([{url:index,name:'private',value:'test-only',secure:true,sameSite:'None'}]);
  await page.route('**/*',async route=>{
    const req=route.request(),url=req.url();
    if(url.startsWith(root)&&!url.includes('/mountain/')&&!url.includes('/v1/')&&!url.includes('/v2/'))return route.continue();
    const h=await req.allHeaders();
    if(req.method()!=='GET'||req.postData()||h.cookie||h.authorization||h.referer||url.includes('test-only'))errors.push('Non-anonymous request');
    if(url.startsWith('https://api.open-meteo.com/v1/forecast?'))return route.fulfill({headers,json:weather(instant,new URL(url).searchParams.get('timezone'),-4)});
    requested.push(url);
    if(url===hub)return route.fulfill({headers,json:pec});
    if(url===index){
      if(mode==='outage')return route.fulfill({headers,status:503,body:''});
      // The directory itself may be new even when an individual check expired.
      const resorts=mode==='unmatched'?[]:mode==='no-report'?[{...jested,status:'no_report'}]:
        mode==='stale'?[{...jested,checked_at:stamp(-361)}]:[jested,fichtelberg];
      return route.fulfill({headers,json:{generated_at:stamp(-10),resorts}});
    }
    if(url===germanDetail)return route.fulfill({headers,json:{id:fichtelberg.id,country:'de',
      fetched_at:fichtelberg.checked_at,updated_at:stamp(-24*60),
      slopes:[{name:'Nord',status:'open'},{name:'Süd',status:'closed'}],
      lifts:[{name:'Seilschwebebahn',status:'open'}]}});
    if(url===detail){
      if(mode==='missing')return route.fulfill({headers,status:404,body:''});
      return route.fulfill({headers,json:mode==='lifts'?{...details,slopes:[]}:details});
    }
    errors.push('Unexpected request '+url);
    return route.abort();
  });
  try{
    const area=mode==='pec'?'ee641621de':mode==='germany'?'6d58238a76':'834f960448';
    const indexOnly=['unmatched','outage','no-report','stale'].includes(mode);
    await page.goto(root+'?resort='+area+'#test-only');
    if(indexOnly)await page.locator('#report-notice').waitFor();
    else await page.locator('#checked .valid').waitFor();
    await page.locator('#map-loading').waitFor({state:'hidden'});
    await page.locator('.week').waitFor();
    await check(page,assets);
    assert.deepEqual(errors,[]);
    assert.deepEqual(requested,mode==='pec'?[hub]:indexOnly?[index]:[index,mode==='germany'?germanDetail:detail]);
  }finally{await context.close();}
}

try{
  await visit('full',async page=>{
    assert.match(await page.textContent('h1'),/Ještěd/);
    assert.doesNotMatch(await page.innerText('#checked'),/Last change/);
    assert.match(await page.textContent('#providers'),/LiftRadar.*CC BY 4.0.*skijested.cz/);
    assert.equal(await page.locator('#rows .state').count(),2);
    await page.check('#only-open');
    assert.equal(await page.locator('#rows .row').count(),1);
    assert.match(await page.textContent('#rows'),/North/);
    // Drop the rendered report so the reload must use cached directory files.
    await page.evaluate(()=>localStorage.removeItem('openslopes.public.reports'));
    await page.reload();
    await page.locator('#rows .state.closed').waitFor();
    assert.match(await page.textContent('#rows'),/South/);
  });
  for(const mode of ['missing','lifts'])await visit(mode,async page=>{
    assert.match(await page.textContent('[data-list="trails"] .value'),/1\s*\/\s*2/);
    assert.ok(await page.locator('#rows [data-row^=m]').count()>0);
    assert.equal(await page.locator('#rows .state').count(),0);
    assert.ok(await page.locator('#open-label').isHidden());
    await page.click('[data-tab="lifts"]');
    assert.equal(await page.locator('#open-label').isVisible(),mode==='lifts');
    assert.equal(await page.locator('#rows .state.open').count(),mode==='lifts'?1:0);
  });
  await visit('stale',async page=>{
    const notice=page.locator('#report-notice');
    assert.match(await notice.innerText(),/Report expired.*14 Feb 2026.*04:14.*six hours.*midnight/s);
    assert.doesNotMatch(await notice.innerText(),/Last change/);
    assert.equal(await page.locator('#rows .state').count(),0);
    assert.ok(await page.locator('#rows [data-row^=m]').count()>0);
    assert.ok(await page.locator('#open-label').isHidden());
    assert.deepEqual(await page.locator('#openings strong').allTextContents(),['—','—']);
    await page.setViewportSize({width:320,height:740});
    await page.click('#language');
    assert.match(await notice.innerText(),/Hlášení vypršelo.*04:14.*půlnoci/s);
    assert.ok(await notice.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().top<innerHeight));
  });
  await visit('germany',async (page,assets)=>{
    assert.ok(assets.includes('/maps/dem-ore.gz'),'Fichtelberg uses the finer regional elevation grid');
    assert.ok(!assets.includes('/maps/local-6.gz'),'The fallback tile is unnecessary');
    // Yesterday's last change is informative. Today's check keeps the
    // totals and individual statuses usable in the resort's own time zone.
    const checked=page.locator('#checked');
    assert.ok(await page.locator('#report-notice').isHidden());
    assert.match(await checked.locator('.valid').innerText(),/Checked.*10:03/);
    assert.match(await checked.innerText(),/Last change.*13 Feb.*10:15/s);
    assert.equal(await checked.locator('a').getAttribute('href'),'https://othal.de/winter/skigebiet/betriebszeiten/');
    assert.match(await page.textContent('[data-list="trails"] .value'),/4\s*\/\s*11/);
    assert.match(await page.textContent('[data-list="lifts"] .value'),/6\s*\/\s*7/);
    assert.equal(await page.locator('#rows .state.open').count(),1);
    assert.equal(await page.locator('#rows .state.closed').count(),1);
    await page.click('[data-tab="lifts"]');
    assert.equal(await page.locator('#rows .state.open').count(),1);
    await page.setViewportSize({width:320,height:740});
    await page.click('#language');
    assert.match(await checked.locator('.valid').innerText(),/Ověřeno.*10:03/);
    assert.match(await checked.innerText(),/Poslední změna.*13\.\s*2\..*10:15/s);
    assert.ok(await checked.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    // The old release rejected this detail but saved the raw provider files.
    // A returning visitor should see the fix without re-fetching either file.
    await page.evaluate(()=>localStorage.removeItem('openslopes.public.reports'));
    await page.reload();
    await checked.locator('.valid').waitFor();
    assert.match(await checked.innerText(),/Poslední změna.*13\.\s*2\..*10:15/s);
    assert.match(await page.textContent('[data-list="trails"] .value'),/4\s*\/\s*11/);
    assert.equal(await page.locator('#checked').count(),1);
  });
  for(const [mode,why] of [['no-report',/LiftRadar has no current report/],
    ['unmatched',/No matching report was found/],['outage',/internet access/]]){
    await visit(mode,async page=>{
      assert.match(await page.textContent('#report-notice'),why);
      assert.ok(await page.locator('#open-label').isHidden());
      assert.equal(await page.locator('#rows .state').count(),0);
    });
  }
  await visit('pec',async page=>{
    assert.match(await page.textContent('#providers'),/MEGA PLUS.*Sitour CZ/);
    assert.match(await page.textContent('#rows'),/Javor 1/);
    assert.equal(await page.locator('#rows .state.open').count(),1);
  });
  console.log('Anonymous discovery, cached reload, open filtering, totals-only, lift-only and Czech operator checks passed.');
}finally{await browser.close();server.close();}
