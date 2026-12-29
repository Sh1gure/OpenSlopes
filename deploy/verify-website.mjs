// From the project root: node deploy/verify-website.mjs [http://127.0.0.1:4183/]
// Fresh anonymous browser. Only GET the website, its public Klínovec feed,
// map assets and Open-Meteo forecast. Never send requests to a private relay.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { KLINOVEC } from '../web/app/atlas.js';
import { parseKlinovec } from '../web/app/klinovec.js';
import { currentOps,labels } from '../web/app/weather.js';
import { readWeather, freshWeather, condition } from '../web/app/outlook.js';

const domain='https://slopes.shigure.fyi/';
const site=new URL(process.argv[2]||domain);
const production=site.href===domain;
assert.ok(process.argv.length<=3 && (production||
  (['http:','https:'].includes(site.protocol)&&['127.0.0.1','localhost','[::1]'].includes(site.hostname)
   &&site.href===site.origin+'/')), 'Use the deployed site or a loopback origin');
const reportURL=site.origin+'/mountain/'+KLINOVEC;
const modelURL='https://api.open-meteo.com/v1/forecast';
const output=new URL('../test-results/',import.meta.url);
await mkdir(output,{recursive:true});
const browser=await chromium.launch();
const context=await browser.newContext({locale:'en-GB',timezoneId:'Europe/Prague',serviceWorkers:'block',
  viewport:{width:1440,height:940}});
const page=await context.newPage();
page.setDefaultTimeout(30000);
const errors=[],requests=[],responses=new Map();
const shot=async label=>{
  await page.mouse.move(0,0);
  await page.evaluate(()=>document.fonts.ready);
  const path=fileURLToPath(new URL('verify-'+(production?'public':'local')+'-klinovec-'+label+'.png',output));
  await page.screenshot({path,fullPage:true,animations:'disabled'});
  console.log(path);
};
const humanTime=t=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(t);
const round=x=>String(Math.round(x)||0);
const forecastRequest=url=>url.startsWith(modelURL+'?');
const text=sel=>page.locator(sel).innerText();

try{
  // Keep copies of the real responses. Chromium can discard the network
  // log entry before Playwright has time to read a streamed report.
  await page.addInitScript(({reportURL,modelURL})=>{
    const fetch=window.fetch.bind(window);
    window.checkBodies={};
    window.fetch=async(...args)=>{
      const response=await fetch(...args);
      if(response.url===reportURL||response.url.startsWith(modelURL+'?')){
        window.checkBodies[response.url]=response.clone().text();
      }
      return response;
    };
  },{reportURL,modelURL});
  const body=response=>page.evaluate(url=>window.checkBodies[url],response.url());
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),headers=await req.allHeaders();
    const publicFile=u.origin===site.origin&&(/^\/(?:assets|maps)\/[a-zA-Z0-9._-]+$/.test(u.pathname)||
      ['/','/app/resort.js','/mountain.css','/favicon.ico'].includes(u.pathname));
    if(req.method()!=='GET'||(!publicFile&&!forecastRequest(u.href)&&u.href!==reportURL)||
       headers.authorization||headers.cookie||u.username||u.password){
      errors.push('Blocked unexpected request on '+u.origin+' '+req.method());
      return route.abort();
    }
    requests.push(u.pathname);
    await route.continue();
  });
  await context.routeWebSocket('**/*',ws=>{errors.push('Blocked unexpected WebSocket');ws.close();});
  page.on('pageerror',err=>errors.push(err.message));
  page.on('response',response=>{
    const url=response.url();
    if(url===reportURL||forecastRequest(url)){
      const key=url===reportURL?'operator':'weather';
      responses.set(key,{response,at:Date.now()});
      console.log(key,'HTTP',response.status());
    }
  });
  const doc=await page.goto(site.href,{waitUntil:'domcontentloaded'});
  assert.equal(doc.status(),200);
  assert.equal(await page.locator('#summit').count(),1,'Expected the resort website at the root');
  await page.waitForFunction(()=>document.querySelector('h1')?.textContent==='Klínovec'
    &&!document.querySelector('#weather-refresh')?.disabled&&!document.querySelector('#ops-refresh')?.disabled);
  assert.deepEqual(errors,[]);
  for(const key of ['operator','weather']){
    assert.equal(responses.get(key)?.response.status(),200,key+' response missing or unsuccessful');
  }
  const {response:meteo,at}=responses.get('weather');
  const q=new URL(meteo.url()).searchParams;
  assert.equal(q.get('timezone'),'Europe/Prague');
  assert.equal(q.get('latitude'),'50.3962');
  assert.equal(q.get('longitude'),'12.9680');
  const raw=JSON.parse(await body(meteo)),area={id:KLINOVEC};
  const w=readWeather(raw,area,at);
  assert.ok(freshWeather(w,area));
  assert.equal(await text('.actual'),round(raw.current.temperature_2m)+'°C');
  assert.equal(await text('#current b'),condition(w.code,false));
  const readings=await page.locator('#now .reading strong').allInnerTexts();
  assert.equal(readings[0],round(raw.current.wind_speed_10m)+' km/h');
  assert.ok((await text('#outlook .byline')).includes(humanTime(w.model)));
  const daily=await page.locator('.week .range').allInnerTexts();
  assert.equal(daily.length,7);
  for(const [index,d] of w.days.entries()){
    assert.equal(daily[index].trim(),round(d.max)+'° '+round(d.min)+'°');
  }
  const {response:table,at:received}=responses.get('operator');
  const stamp=Number(table.headers()['x-openslopes-fetched-at']??received);
  const report=parseKlinovec(await body(table),stamp);
  assert.ok(currentOps(report),'Operator table expired');
  assert.ok((await text('#checked .valid')).includes(humanTime(stamp)));
  assert.equal(report.lines.length,49);
  if(report.reportedDepth!=null)assert.equal(readings[2],report.reportedDepth+' cm');
  const parez=report.lines.find(row=>!row.lift&&row.ref==='3');
  assert.equal(parez?.name,'Pařezovka');
  assert.notEqual(parez.state,'unknown');
  await page.locator('#map-loading').waitFor({state:'hidden'});
  assert.ok(await page.locator('#map').isVisible());
  console.log('Model',new Date(w.model).toISOString(),await text('.actual'),readings.join(', '));
  console.log('Operator table checked',new Date(stamp).toISOString(),'Pařezovka',labels[parez.state]);
  await shot('desktop');
  for(const [kind,lift,total] of [['trails',false,31],['lifts',true,18]]){
    const rowData=report.lines.filter(line=>line.lift===lift);
    assert.equal(rowData.length,total);
    const open=rowData.filter(line=>line.state==='open').length;
    const prefix='[data-list="'+kind+'"]';
    assert.equal(await text(prefix+' strong'),String(open));
    assert.equal(await text(prefix+' .value b'),'/ '+total);
    if(lift)await page.locator(prefix).click();
    const displayed=await page.locator('#rows .row').evaluateAll(nodes=>nodes.map(node=>
      [node.dataset.row,node.querySelector('.state')?.textContent]));
    assert.equal(displayed.length,total);
    assert.deepEqual(new Map(displayed),new Map(rowData.map(row=>[row.ref,labels[row.state]])));
    console.log(kind,open,'open of',total,'· all statuses match');
  }
  await page.fill('#query','Parezovka');
  assert.equal(await text('[data-hit="3"] .state'),labels[parez.state]);
  await page.click('[data-hit="3"]');
  assert.equal(await text('#picked .state'),labels[parez.state]);
  await shot('trail');
  await page.click('#clear-line');
  await page.setViewportSize({width:390,height:844});
  await page.click('#language');
  await page.evaluate(()=>scrollTo(0,0));
  assert.equal(await page.locator('html').getAttribute('lang'),'cs');
  assert.ok(await page.locator('#openings').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  await shot('phone-cs');
  assert.deepEqual(errors,[]);
  assert.equal(requests.filter(path=>path.startsWith('/mountain/')).length,1);
  console.log('PASS',site.href,'anonymous public GET requests only. No private relay or tracker requests.');
}catch(error){
  console.error('Verification failed at',site.origin,'·',errors);
  await shot('failure').catch(()=>{});
  throw error;
}finally{await browser.close();}
