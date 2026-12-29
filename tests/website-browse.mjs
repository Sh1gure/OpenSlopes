// A real atlas with small synthetic reports. No requests to live providers.
import assert from 'node:assert/strict';
import {engine} from './review-browser.mjs';
import {publicServer} from '../relay/public.mjs';
import {operationsURL} from '../relay/sources.mjs';
import {instant,minute,weather,ski,report,vailReport} from './website-sample.mjs';

const index='https://liftradar.eu/json/index.json';
const hub='https://data.skiresort.cz/api/v2/status?lang=cs';
const stamp=minutes=>new Date(instant+minutes*minute).toISOString();
const jested='834f960448',harrachov='fa60f5cf50',pec='ee641621de',hintertux='fd2502303c';
const benecko='297ba73553';
const resorts=[
  {id:'jested',name:'Ještěd',location:{lat:50.7328,lon:14.9839},slopes:{open:2,total:15},
    details:'json/cz/jested.details.json'},
  {id:'harrachov',name:'Harrachov',location:{lat:50.764,lon:15.438},status:'closed',checked_at:stamp(-359),
    slopes:{open:0,total:7},lifts:{open:0,total:6}},
  {id:'spindleruv-mlyn',name:'Špindlerův Mlýn',location:{lat:50.724,lon:15.604},
    slopes:{open:8,total:12},checked_at:stamp(-361)},
  {id:'benecko',name:'Benecko',location:{lat:50.663,lon:15.550},slopes:{open:6,total:9},
    lifts:{open:4,total:12},details:'json/cz/benecko.details.json'},
  {id:'plesivec',name:'Plešivec',location:{lat:50.357,lon:12.831},status:'no_report',slopes:{open:null,total:8}},
  {id:'kouty',name:'Kouty',location:{lat:50.077,lon:17.145},slopes:null,details:'json/cz/kouty.details.json'},
  {id:'bozi-dar',name:'Boží Dar',location:{lat:50.409,lon:12.925},slopes:null,lifts:null,details:'json/cz/bozi-dar.details.json'},
  {id:'hintertux',name:'Hintertuxer Gletscher',country:'at',location:{lat:47.082,lon:11.664},
    slopes:{open:4,total:6},lifts:{open:8,total:22}}
].map(r=>({country:'cz',status:'open',checked_at:stamp(-10),lifts:{open:2,total:6},...r}));
const details={id:'jested',country:'cz',fetched_at:stamp(-10),slopes:[
  {name:'Skalka',status:'open'},{name:'Liberecká',status:'open'},{name:'Test',status:'closed'}
]};
const regional={meta:{snapshotAt:stamp(-1)},data:[{areaId:'area:pec',name:'Pec pod Sněžkou',
  seasonPhase:'in-season',items:['open','closed'].map((status,i)=>({
    entityId:'slope:pec:'+(i+1)+'b',entityType:'slope',name:'Javor '+(i+1),
    session:'day',status,validUntil:stamp(15)}))}]};

const server=publicServer({dir:process.env.SITE_DIR,fetcher:async()=>{throw Error('Unexpected public feed');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root='http://127.0.0.1:'+server.address().port+'/';
const browser=await engine.launch();
const headers={'Access-Control-Allow-Origin':'*'};

async function visit(path,width,check,{directoryDown=false}={}){
  const context=await browser.newContext({locale:'en-GB',timezoneId:'Pacific/Honolulu',serviceWorkers:'block',viewport:{width,height:820}});
  const page=await context.newPage(),errors=[],requested=[];
  page.setDefaultTimeout(9000);
  page.on('pageerror',err=>errors.push(err.message));
  await page.clock.setFixedTime(new Date(instant));
  await context.addCookies([index,hub].map(url=>({url,name:'private',value:'test-only',secure:true,sameSite:'None'})));
  await context.route('**/*',async route=>{
    const req=route.request(),url=req.url(),u=new URL(url);
    if(url.startsWith(root)&&/^\/(?:$|index\.html$|mountain\.css$|app\/resort\.js$|maps\/|assets\/|favicon\.ico$)/.test(u.pathname))
      return route.continue();
    const h=await req.allHeaders();
    if(req.method()!=='GET'||req.postData()||h.cookie||h.authorization||h.referer||url.includes('test-only'))
      errors.push('Non-anonymous report request');
    requested.push(url);
    if(url===index&&directoryDown)return route.fulfill({headers,status:503,body:'Unavailable'});
    if(url===index)return route.fulfill({headers,json:{generated_at:stamp(-10),resorts}});
    if(url===hub)return route.fulfill({headers,json:regional});
    if(url==='https://liftradar.eu/json/cz/jested.details.json')return route.fulfill({headers,json:details});
    if(url==='https://liftradar.eu/json/cz/kouty.details.json')
      return route.fulfill({headers,json:{...details,id:'kouty',slopes:[]}});
    if(url==='https://liftradar.eu/json/cz/bozi-dar.details.json')
      return route.fulfill({headers,json:{...details,id:'bozi-dar'}});
    if(url==='https://liftradar.eu/json/cz/benecko.details.json')
      return route.fulfill({headers,json:{...details,id:'benecko',updated_at:stamp(-1440)}});
    if(url.startsWith('https://api.open-meteo.com/v1/forecast?'))
      return route.fulfill({headers,json:weather(instant,u.searchParams.get('timezone'),-3)});
    if(url.startsWith(root+'mountain/')&&!u.search&&Object.hasOwn(operationsURL,u.pathname.slice(10)))
      return route.fulfill({body:url.endsWith(ski)?report:vailReport});
    errors.push('Unexpected request '+url);
    return route.abort();
  });
  const row=id=>page.locator('#browse-list a[data-resort="'+id+'"]');
  const count=(id,pattern)=>row(id).locator('.trail-count').filter({hasText:pattern}).waitFor();
  const country=page.locator('#browse-country'),live=page.locator('#browse-live'),search=page.locator('#browse-query');
  try{
    await page.goto(root+path);
    await check({page,row,count,country,live,search});
    assert.deepEqual(errors,[]);
    assert.equal(requested.filter(url=>url===index).length,1,'Directory should be shared across filters and detail navigation');
  }finally{await context.close();}
}

try{
  await visit('?resort=klinovec',1280,async({page,row,count,country,live,search})=>{
    await page.locator('#checked .valid').waitFor();
    await page.click('#browse');
    await country.waitFor();
    assert.ok(await page.locator('#footer a[href="https://github.com/Sh1gure/OpenSlopes"]').isVisible());
    assert.equal(await country.inputValue(),'');
    assert.equal(await live.isChecked(),false);
    await country.selectOption('CZ');
    await live.check();
    await count(jested,/2\s*\/\s*15/);
    await count(harrachov,/0\s*\/\s*7/);
    await count(pec,/1\s*\/\s*2/);
    await count(ski,/1\s*\/\s*31/);
    assert.ok(await row(hintertux).isHidden());
    // The operator last changed this status yesterday. A successful check
    // today still qualifies it for the live-only filter.
    await count(benecko,/6\s*\/\s*9/);
    await row(benecko).getByText(/Last change/).first().waitFor();
    assert.match(await row(benecko).innerText(),/10:05/);
    assert.match(await row(benecko).innerText(),/Last change.*13 Feb.*10:15/s);
    // Expired checks, missing reports and lift-only reports stay off this list.
    for(const [id,name] of [['85023d86ac','spindleruv mlyn'],
      ['f4b4eeca4c','plesivec'],['e7c8a2a533','kouty']]){
      await live.uncheck();
      await search.fill(name);
      await row(id).waitFor();
      await live.check();
      await row(id).waitFor({state:'hidden'});
    }
    await search.fill('bozi dar');
    await count('3cc92c542d',/2\s*\/\s*3/);
    await search.fill('jested');
    await count(jested,/2\s*\/\s*15/);
    assert.ok(await row(harrachov).isHidden());
    const url=new URL(page.url());
    assert.equal(url.searchParams.get('country'),'CZ');
    assert.equal(url.searchParams.get('live'),'1');
    assert.ok(!url.search.includes('jested'),'Search terms must stay in local history');
    await row(jested).click();
    await page.locator('#rows .state.open').first().waitFor();
    assert.match(await page.textContent('#cover h1'),/Ještěd/);
    await page.goBack();
    await count(jested,/2\s*\/\s*15/);
    assert.equal(await country.inputValue(),'CZ');
    assert.equal(await live.isChecked(),true);
    assert.equal(await search.inputValue(),'jested');
    await search.fill('');
    await country.selectOption('AT');
    await count(hintertux,/4\s*\/\s*6/);
    assert.ok(await row(jested).isHidden());
    await search.fill('no matching resort');
    await page.click('#browse-reset');
    assert.equal(await country.inputValue(),'');
    assert.equal(await live.isChecked(),false);
    assert.equal(await search.inputValue(),'');
    await page.selectOption('#browse-sort','name');
    await page.waitForFunction(()=>{
      const {compare}=new Intl.Collator('en-GB',{sensitivity:'base',numeric:true});
      const names=[...document.querySelectorAll('#browse-list strong')].map(n=>n.textContent.trim());
      return names.length>1&&names.every((n,i)=>i===0||compare(names[i-1],n)<=0);
    });
    const first=page.locator('#browse-list a[data-resort]').first();
    const id=await first.getAttribute('data-resort');
    await page.click('#browse-next');
    assert.notEqual(await first.getAttribute('data-resort'),id);
    await page.click('#browse-prev');
    assert.equal(await first.getAttribute('data-resort'),id);
  });
  await visit('?browse=1&country=CZ&live=1&lang=cs',360,async({page,row,count,country,live})=>{
    await count(benecko,/6\s*\/\s*9/);
    await row(benecko).getByText(/Poslední změna/).first().waitFor();
    assert.match(await row(benecko).innerText(),/10:05/);
    assert.match(await row(benecko).innerText(),/Poslední změna.*13\.\s*2\..*10:15/s);
    await count(jested,/2\s*\/\s*15/);
    await count(harrachov,/0\s*\/\s*7/);
    assert.equal(await page.locator('html').getAttribute('lang'),'cs');
    assert.equal(await country.inputValue(),'CZ');
    assert.equal(await live.isChecked(),true);
    assert.ok(await row(hintertux).isHidden());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    // Returning after a report expires must remove just that report.
    await page.clock.setFixedTime(new Date(instant+2*minute));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await row(harrachov).waitFor({state:'hidden'});
    await count(jested,/2\s*\/\s*15/);
  });
  await visit('?browse=1&country=CZ&live=1',390,async({page,count,live,row,search})=>{
    await page.locator('#browse-warning').waitFor();
    await count(pec,/1\s*\/\s*2/);
    await count(ski,/1\s*\/\s*31/);
    assert.ok(await row(jested).isHidden());
    await live.uncheck();
    await search.fill('jested');
    await row(jested).waitFor();
    assert.doesNotMatch(await row(jested).locator('.trail-count').textContent(),/\d/);
  },{directoryDown:true});
  console.log('Resort browsing, live counts, expiry, provider outage, country filters, search, Back and Czech mobile links passed.');
}finally{await browser.close();server.close();}
