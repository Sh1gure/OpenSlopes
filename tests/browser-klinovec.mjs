import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
import {localDay} from '../web/app/weather.js';

const live=process.env.LIVE_MOUNTAIN==='1';
const today=localDay(Date.now(),'Europe/Prague');
function sampleWeather(){
  const time=Array.from({length:37*24},(_,i)=>Date.parse(today+'T00:00Z')/1000+(i-31*24-1)*3600);
  return {elevation:1230,timezone:'Europe/Prague',hourly_units:{snowfall:'cm',temperature_2m:'°C',wind_speed_10m:'km/h'},
    hourly:{time,temperature_2m:time.map(()=>-2),snowfall:time.map(()=>.1),wind_speed_10m:time.map(()=>15),
      wind_gusts_10m:time.map(()=>23),wind_direction_10m:time.map(()=>31),freezing_level_height:time.map(()=>680)}};
}
async function fixture(route){
  const key=route.request().url().split('/').at(-1);
  if(key.startsWith('forecast'))return route.fulfill({json:sampleWeather(),headers:{'Access-Control-Allow-Origin':'*'}});
  if(key.startsWith('cz-')){
    const [,code,month]=key.split('-');
    const day=month.slice(0,4)+'-'+month.slice(4)+'-01';
    return route.fulfill({json:{data:{data:{values:['SCE','SVH'].map(k=>['0-203-0-'+code,k,'',day,21,''])}}}});
  }
  const lines=[['C','LD Přemostěná','v provozu'],['B','LD CineStar Express','v provozu'],['D','LD Dámská','mimo provoz'],
    ['2','Dámská','Zavřená'],['22','Hranice','Zavřená'],['3','Pařezovka','Otevřená']];
  // Give every reported line a fresh check time ending in 3, also a trail number.
  const minute=Math.floor(Date.now()/60000);
  const checked=(minute-(minute+7)%10)*60000;
  return route.fulfill({headers:{'X-OpenSlopes-Fetched-At':String(checked)},
    body:'<table>'+lines.map(([ref,name,status])=>'<tr>'+[ref,name,1120,status,1140,2200,'ne'].map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</table>'});
}
const desktop={width:1400,height:940};
await exercise('klinovec',async({page,click,seen,shot,root,create})=>{
  const sources=[];
  page.on('request',req=>{if(req.url().includes('/mountain/')||!req.url().startsWith(new URL(root).origin+'/'))sources.push(req.url());});
  if(!live){
    await page.route('https://api.open-meteo.com/**',fixture);
    await page.route('**/mountain/*',fixture);
  }
  const photo=async n=>{
    await page.mouse.move(1,1);await page.waitForTimeout(410);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,n+' page overflow');
    await shot(n);
  };
  await page.goto(root+'?resort=klinovec');
  await seen('Klínovec','.panel');
  await photo('desktop');
  assert.equal(sources.length,0);
  await page.setViewportSize({width:393,height:852});
  await photo('phone');
  await click('guide');await seen('Boží Dar');await photo('guide');
  await click('patrol');await seen('+420353542486');await seen('No GPS fix');await click('close');
  await click('areas');
  await page.fill('#areaQuery','klinovec premostena');await seen('Přemostěná','#areaResults');
  await page.fill('#areaQuery','Suzuki');await seen('Přemostěná','#areaResults');
  await page.fill('#areaQuery','Rozhledna Klinovec');await seen('Rozhledna Klínovec','#areaResults');
  await page.fill('#areaQuery','Hranice I.');await seen('Hranice I.','#areaResults');
  await page.fill('#areaQuery','Bozi Dar');await click('choose','bcdeff232b');
  await click('browse');
  await seen('31 / 31','#oreCount');
  assert.equal(await page.locator('#trails button').count(),31);
  await photo('directory');
  await click('sectionMode');await seen('Mapped lengths','#oreCount');
  assert.equal(await page.locator('#trails button').count(),53);
  await click('sectionMode');
  await page.locator('.filters summary').click();
  await page.selectOption('#klFeature','snowmaking');await seen('22 / 31','#oreCount');
  await page.selectOption('#klFeature','night');await seen('1 / 31','#oreCount');
  await page.locator('#filter button').last().click();await seen('1 / 18','#oreCount');
  await seen('Dámská','#trails');await page.locator('#filter button').first().click();
  await page.selectOption('#klFeature','');await page.selectOption('#grade',{label:'Advanced'});
  await seen('4 / 31','#oreCount');await seen('Freeride','#trails');
  await page.selectOption('#grade','');await page.locator('.filters summary').click();
  await page.fill('#trailQuery','Damska');await seen('Dámská');
  await click('line');await seen('Operator length · 1,450 m','.panel');await seen('Night skiing · check times','.panel');await photo('trail');await click('deselect');
  await click('browse');await page.locator('#filter button').last().click();await seen('18 / 18','#oreCount');
  await page.fill('#trailQuery','cinestar');await click('line');await seen('2400 riders/h','.panel');
  await photo('chairlift');await click('deselect');
  await click('areas');await page.fill('#areaQuery','Rondo Klinovec');
  await seen('24 · Rondo','#areaResults');
  await page.locator('[data-act=searchHit]').filter({hasText:'24 · Rondo'}).first().click();
  await seen('Full length','.panel');await seen('5.20','.panel');
  assert.equal(await page.locator('.panel .trail-extra [data-act=line]').count(),3);
  assert.equal(await page.locator('.panel svg.profile').count(),0);
  await photo('rondo');
  await click('line');await seen('Show all mapped sections','.panel');
  await click('oreLine','24');await seen('Full length','.panel');await click('deselect');
  await click('areas');await page.fill('#areaQuery','Hugo Klinovec');
  await page.locator('[data-act=searchHit]').filter({hasText:'I · Hugo I.'}).first().click();
  await seen('No verified map line');await seen('1200');await click('close');
  await click('browse');await click('oreLine','22');await click('boundary','22');
  await seen('Hranice');await click('close');
  await click('sample');await page.locator('#scrub').waitFor();
  await seen('Klínovec','.detail-body');
  assert.equal(await page.textContent('#stamp'),'09:13:00');
  const readTime=()=>page.locator('#scrub').evaluate(s=>({t:+s.value,end:+s.max,
    left:parseFloat(document.querySelector('#playhead').style.left),read:s.getAttribute('aria-valuetext')}));
  await page.locator('#scrub').press('ArrowRight');const tick=await readTime();
  assert.ok(tick.t>1&&tick.t<10000 && tick.read.includes('Europe/Prague'));
  assert.ok(Math.abs(tick.left-tick.t/tick.end*100)<.001);
  await page.locator('#scrub').press('ArrowLeft');assert.equal((await readTime()).t,0);
  await page.locator('#scrub').press('End');await page.locator('#scrub').blur();await photo('replay-phone');
  await click('runTable');await seen('Pařezovka');
  for(const i of [0,1,2]){
    await page.locator('#lapGroups button').nth(i).click();
    assert.equal(await page.locator('#runTable th:visible').count(),3);
    assert.ok(await page.locator('#runTable').evaluate(n=>n.scrollWidth===n.clientWidth));
    await page.locator('#runTable th:visible button').last().click();
    await page.locator('#runTable th[aria-sort=descending]:visible').waitFor();
    if(!i){await page.locator('#sheet').evaluate(d=>d.scrollTop=0);await photo('runs-phone');}
  }
  await click('close');
  await page.setViewportSize(desktop);await click('fit');
  await page.click('#heat');await page.click('[data-graph="1"]');await page.click('#findPeak');
  await photo('replay');await click('runTable');
  assert.equal(await page.locator('#runTable tbody tr').count(),6);
  await seen('Pařezovka');await photo('runs');await click('close');
  const peak=await page.textContent('.detail-stats .peak-stat b');
  await click('jumpMax');
  await page.locator('#timeline .leg-row.current').waitFor();
  assert.equal(await page.textContent('#velocity'),peak);
  assert.equal(await page.locator('[data-graph="1"]').getAttribute('aria-pressed'),'true');
  const moment=(await readTime()).t;
  await page.locator('#scrub').press('Home');await page.click('#findPeak');
  assert.equal((await readTime()).t,moment);
  await photo('peak');await click('back');
  await seen('Klínovec','.panel');
  console.log('Klínovec · local search, guide, map, patrol, six sample runs, replay and run table passed.');
  await click('guide');await click('conditions');
  await click('getOps');await page.locator('#statusRows').waitFor({timeout:26000});await seen('C Přemostěná');
  if(live)assert.ok(await page.locator('#statusRows>div,#statusRows>button').count()>30);
  await photo('status');await page.selectOption('#statusQuery','closed');
  assert.doesNotMatch(await page.innerText('#statusRows'),/· Open/);
  await click('close');await page.locator('#conditionKey').waitFor();await photo('operations');
  await page.locator('#conditionKey').click();await click('opsToggle');await click('close');
  assert.equal(await page.locator('#conditionKey').isVisible(),false);
  await click('guide');await click('conditions');await click('stationSheet');await click('fetchStation');
  await page.locator('#sheet h3').filter({hasText:'11420'}).waitFor({timeout:32000});
  await photo('stations');await click('close');
  await click('guide');await click('conditions');await click('getWeather');
  await page.locator('.history-bars').waitFor({timeout:26000});await photo('forecast');
  await page.setViewportSize({width:430,height:932});await photo('forecast-phone');
  await click('conditions');await photo('conditions');
  await page.setViewportSize(desktop);
  await click('warnings');await seen('No integrated rating for Klínovec');await click('close');
  await page.reload();await seen('Klínovec','.panel');await click('guide');await click('conditions');
  await seen('Overnight');await seen('Skiareál Klínovec');
  assert.ok(sources.length>=8);
  await click('close');await click('browse');
  if(!live){
    await page.fill('#trailQuery','3');await seen('Pařezovka','#trails');
    assert.deepEqual(await page.locator('#trails .badge').allTextContents(),['3','3a','3b','13','23']);
    await page.fill('#trailQuery','Skiareál');
    assert.equal(await page.locator('#trails button').count(),0);
    await page.fill('#trailQuery','3 open');
    assert.deepEqual(await page.locator('#trails button b').allTextContents(),['Pařezovka']);
    await page.fill('#trailQuery','');
  }
  await page.locator('#filter button').last().click();
  await page.locator('details.filters summary').click();await page.selectOption('#ops',live?'':'open');
  await seen('Table checked','#trails');
  if(!live)assert.equal(await page.locator('#trails button').count(),2);
  await page.evaluate(()=>{
    const real=Date.now.bind(Date);Date.now=()=>real()+31*60000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  if(!live)await seen('No matches with current data','#trails');
  await page.selectOption('#ops','');await seen('Status expired','#trails');
  assert.doesNotMatch(await page.innerText('#trails'),/Table checked/);
  console.log((live?'Public':'Simulated')+' operator, stations, forecast, closures and offline cache passed.');
  const cs=await create({locale:'cs-CZ',viewport:{width:360,height:800}});
  await cs.start();await cs.seen('Klínovec','.panel');await cs.context.close();
},{context:{viewport:desktop,timezoneId:'Europe/Prague'}});
