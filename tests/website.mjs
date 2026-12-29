// Production website and map, no network or private service required.
// Set LIVE_SITE=1 for a manual check against current public data.
import assert from 'node:assert/strict';
import { engine,suffix } from './review-browser.mjs';
import { publicServer } from '../relay/public.mjs';
import { report,instant,weather } from './website-sample.mjs';
import { mkdir } from 'node:fs/promises';

const live=process.env.LIVE_SITE==='1';
const server=publicServer({dir:process.env.SITE_DIR, ...(!live?{
  clock:()=>instant,fetcher:async()=>new Response(report)
}:{})});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const root='http://127.0.0.1:'+server.address().port+'/';
const browser=await engine.launch();
const context=await browser.newContext({locale:'en-GB',timezoneId:'America/New_York',viewport:{width:1440,height:940}});
const page=await context.newPage();
const errors=[],requests=[];
page.setDefaultTimeout(live?35000:12000);
page.on('pageerror',err=>errors.push(err.message));
page.on('request',req=>requests.push(req.url()));
if(!live){
  await page.clock.setFixedTime(new Date(instant));
  await page.route('https://liftradar.eu/json/index.json',r=>r.fulfill({json:{resorts:[]},headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.route('https://api.open-meteo.com/**',r=>r.fulfill({json:weather(instant,'Europe/Prague',-4),
    headers:{'Access-Control-Allow-Origin':'*'}}));
}
const one=sel=>page.locator(sel).first();
const ready=sel=>one(sel).waitFor({state:'visible'});
const click=sel=>one(sel).click();
const text=sel=>one(sel).textContent();
const expect=async(sel,s)=>page.locator(sel).filter({hasText:s}).first().waitFor();
const shot=async label=>{
  if(!live)return;
  await page.mouse.move(0,0);
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForTimeout(300);
  await page.screenshot({fullPage:true,animations:'disabled',path:'test-results/website-'+suffix+label+'.png'});
};
const clean=async()=>{
  await page.waitForFunction(()=>document.querySelector('#map-loading').hidden);
  assert.deepEqual(errors,[]);
  const overflow=await page.evaluate(()=>{
    const all=['body','#bar','#cover','#now','#openings','.reading','#report','#trails','#footer','#options',
      '.opening','#map-titlebar','#status-head','#tabs','.filters','.row','#picked','#plan'];
    return Array.from(document.querySelectorAll(all.join(','))).filter(n=>n.scrollWidth>n.clientWidth+1)
      .map(n=>n.id||n.className);
  });
  assert.deepEqual(overflow,[],String(page.viewportSize().width));
};
try{
  await mkdir('test-results',{recursive:true});
  await page.goto(root);
  await expect('h1','Klínovec');await ready('.valid');await ready('.week');
  await ready('[data-row="3"] .state');await clean();
  await shot('desktop');
  const project=page.locator('#footer a[href="https://github.com/Sh1gure/OpenSlopes"]');
  assert.match(await project.innerText(),/Source on GitHub/);
  assert.equal(await project.getAttribute('target'),'_blank');
  assert.match(await project.getAttribute('rel'),/noopener noreferrer/);
  assert.ok(requests.every(url=>!url.includes('github.com')),'The source link loads only on click');
  assert.equal(await page.locator('[data-day]').count(),7);
  assert.equal(await page.locator('.row').count(),31);
  assert.match(await text('.actual'),/°C/);
  assert.doesNotMatch(await text('body'),/Start recording|Sign in|group token/i);
  assert.ok(requests.every(url=>!url.includes('app/main.js')&&!url.includes('/v2/')&&!url.includes('sw.js')));
  assert.ok(requests.filter(url=>url.includes('/maps/')).length<12,'Only selected map blocks should load');
  assert.equal((await page.locator('#openings').boundingBox()).y<480,true);
  const layer=key=>page.locator('#layer-panel [data-layer="'+key+'"]');
  await click('#layers');await ready('#layer-panel');
  assert.ok(await layer('details').isChecked());
  await layer('details').uncheck();await layer('details').check();
  await layer('relief').uncheck();assert.ok(await layer('contours').isDisabled());
  await layer('relief').check();assert.ok(await layer('contours').isEnabled());
  if(!live){
    await ready('#picked .marker-key.open');
    await layer('status').uncheck();
    assert.equal(await page.locator('#picked .marker-key').count(),0);
    await layer('status').check();await ready('#picked .marker-key.open');
  }
  await layer('runs').uncheck();
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#layer-panel').isHidden());
  await click('[data-list="lifts"]');
  assert.equal(await page.locator('.row').count(),18);
  await click('[data-tab="trails"]');
  if(!live){
    await click('#only-open');
    assert.equal(await page.locator('.row').count(),1);
    await click('#only-open');
  }
  await page.fill('#filter','Parez');
  assert.equal(await page.locator('.row').count(),1);
  await click('[data-row="3"]');
  await expect('#picked','Pařezovka');
  assert.ok(await layer('runs').isChecked(),'Choosing a trail reveals its layer');
  await click('#aerial');await ready('#aerial[aria-pressed=true]');
  await shot('trail');
  await click('#full');await ready('.large-map');
  await click('#tilt');await ready('#tilt[aria-pressed=true]');
  await click('#layers');assert.ok(await layer('details').isDisabled());
  await page.keyboard.press('Escape');await ready('.large-map');
  await click('#plus');await click('#minus');await page.keyboard.press('Escape');
  assert.equal(await page.locator('.large-map').count(),0);
  await click('#tilt');await click('#aerial');await click('#fit');
  await page.fill('#filter','');
  await click('[data-row="22"]');await expect('#picked','Area outline');
  await click('[data-row="7"]');await expect('#picked','Route not mapped');
  await click('#clear-line');
  await click('#hourly-toggle');await ready('.hours');await click('#hourly-toggle');
  assert.equal(await one('#hours').isVisible(),false);
  await click('[data-day="0"]');await ready('.hours');await expect('.hours','Freezing level');
  assert.ok(await page.locator('.hours thead th').count()>=24);
  await shot('hourly');
  await click('#hide-hours');
  await click('#units');assert.match(await text('.actual'),/°F/);
  await click('#units');await click('#heart');
  await click('#saved');await expect('#matches','Klínovec');
  await page.keyboard.press('Escape');
  await page.locator('#query').fill('parezovka');await ready('[data-hit="3"] .state');
  await page.keyboard.press('Enter');await expect('#picked','Pařezovka');
  await click('#clear-line');
  await page.evaluate(()=>document.querySelector('#rows').scrollTop=0);
  await page.fill('#query','damska');
  await ready('[data-hit="D"]');
  await shot('search');
  await click('[data-hit="D"]');await expect('#picked','Dámská');
  await click('#clear-line');await click('[data-tab="trails"]');
  await page.evaluate(()=>scrollTo(0,0));
  for(const [width,height] of [[320,600],[375,780],[390,844],[768,960],[820,1000],[990,800],[1024,840],[1181,860],[1440,940]]){
    await page.setViewportSize({width,height});
    await clean();
    const area=await one('#openings').boundingBox();
    assert.ok(area.y+area.height<=height,'Open counts visible, '+width);
    if(width===390)await shot('phone');
  }
  await click('#language');await expect('#outlook-title','Předpověď');
  await shot('desktop-cs');
  assert.match(await project.innerText(),/Zdrojový kód na GitHubu/);
  for(const [width,height] of [[1280,800],[1100,900],[985,740],[781,1024],[680,900],[390,844],[320,640]]){
    await page.setViewportSize({width,height});await clean();
    if(width===390)await shot('phone-cs');
  }
  await click('#layers');await ready('#layer-panel');
  assert.ok(await page.locator('#layer-panel').evaluate(el=>el.getBoundingClientRect().right<=innerWidth&&el.getBoundingClientRect().left>=0));
  await page.keyboard.press('Escape');
  await page.fill('#query','Parezovka');await ready('[data-hit="3"]');
  await click('[data-hit="3"]');
  await expect('#picked','Pařezovka');
  await click('#aerial');await ready('#aerial[aria-pressed=true]');await clean();
  await page.reload();await ready('#heart[aria-pressed=true]');
  await expect('#outlook-title','Předpověď');
  if(!live){
    await page.fill('#query','Zermatt');await ready('[data-area="fc76f378a2"]');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Enter');
    await expect('h1','Zermatt');await ready('#rows .row');await clean();
    assert.equal(await page.locator('.row .state').count(),0);
    await page.goBack();await expect('h1','Klínovec');await clean();
  }
  assert.deepEqual(errors,[]);
  console.log('Resort page, 7-day forecast and hourly view, 31 trails, 18 lifts, search, map, saved resorts, units and Czech checks passed at 16 viewport and language combinations.');
} catch(e){
  console.log(errors,(await text('body')).replace(/\s+/g,' ').slice(0,820));
  await page.screenshot({path:'test-results/website-'+suffix+'issue.png',fullPage:true});
  throw e;
}finally{await browser.close();server.close();}
