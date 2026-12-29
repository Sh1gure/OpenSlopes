import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
const live=process.env.LIVE_MOUNTAIN==='1';
const headers={'Access-Control-Allow-Origin':'*'};
const zone={properties:{id:'CZ-04'},geometry:{type:'Polygon',coordinates:[[
  [15.4,50.6],[15.8,50.6],[15.8,50.85],[15.4,50.85],[15.4,50.6]
]]}};
const mock=`<h1>Krkonoše</h1>
<div class="avalancheForecastPanel"><h2>Lavinová předpověď 24. 12. 2026, 07:25</h2>
<div class="avalancheDayPart"><img alt="2. stupeň lavinového nebezpečí - mírné"><a href="#level_2"></a>
<table><tr><td><img class="warningCaptionIcon" alt="Navátý sníh"><img alt="Nebezpečná expozice SV, V">nad 1200 m n. m.</td></tr></table></div></div>
<div class="avalancheWeatherPanel">`;
await exercise('bulletins',async({root,page,click,seen,shot})=>{
  const urls=[];
  page.on('request',req=>{if(req.url().includes('/mountain/')||!req.url().startsWith(new URL(root).origin+'/'))urls.push(req.url());});
  if(!live){
    await page.clock.setFixedTime(new Date('2026-12-24T11:00:00Z'));
    await page.route('https://regions.avalanches.org/**',r=>r.fulfill({json:{features:[zone]},headers}));
    await page.route('**/mountain/*',r=>r.fulfill({body:r.request().url().endsWith('czGiants')?mock:'No report.'}));
  }
  await page.goto(root+'?resort=klinovec');
  await seen('Klínovec','.panel');
  const enter=async()=>{await click('guide');await click('conditions');await click('warnings');};
  await enter();await seen('No integrated rating for Klínovec');
  assert.equal(await page.inputValue('#warningSource'),'cz');
  assert.equal(await page.locator('#sheet [data-value$="/krusne-hory"]').count(),1);
  await page.selectOption('#warningSource','us');await seen('authorized relay');
  assert.equal(await page.locator('#sheet [data-act="updateWarnings"]').count(),0);
  await page.selectOption('#warningSource','ca');
  assert.equal(await page.locator('#sheet [data-value="https://avalanche.ca/map"]').count(),1);
  assert.equal(urls.length,0);
  await page.selectOption('#warningSource','cz');await click('updateWarnings');
  await page.locator('#sheet [data-act="drawZones"]').waitFor({timeout:26000});
  await seen('No zone at these points');assert.equal(await page.locator('#sheet .risk').count(),0);
  assert.equal(urls.length,3);
  await page.mouse.move(1,1);await page.waitForTimeout(300);await shot('klinovec');
  await click('close');await click('areas');
  await page.fill('#areaQuery','Spindleruv Mlyn');await click('choose','85023d86ac');
  await seen('Špindlerův Mlýn','.panel');
  await enter();await seen('CZ-04');await seen('No end time supplied');
  if(!live){
    await seen('Navátý sníh');await seen('2 · mírné');
    await click('close');await page.locator('#conditionKey').waitFor();
    await page.goto(root);await seen('Špindlerův Mlýn','.panel');await enter();
    await seen('Navátý sníh');assert.equal(urls.length,3);
    await page.clock.setFixedTime(new Date('2026-12-24T14:25:00Z'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await seen('Expired, unavailable');assert.equal(await page.locator('#sheet .risk').count(),0);
    assert.doesNotMatch(await page.innerText('#sheet'),/Navátý sníh/);
  }
  console.log((live?'Public':'Simulated')+' Czech bulletins, Klínovec service boundary, optional US and Canadian links passed.');
},{context:{viewport:{width:393,height:873},timezoneId:'Europe/Prague'}});
