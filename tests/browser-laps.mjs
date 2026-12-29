import {exercise} from './harness.mjs';
import {parezovka,KLINOVEC,simulatorTrack} from './piste.mjs';
import assert from 'node:assert/strict';

const trail=await parezovka();
const day=(id,offset,pace,sport='ski')=>{
  const date='2026-02-'+String(14+offset).padStart(2,'0'),t=Date.parse(date+'T09:00:00Z');
  const points=simulatorTrack(trail,pace).map((p,i)=>({...p,t:t+i*1000,acc:3}));
  return {id,sport,date,points,areaId:KLINOVEC,title:'Klínovec · Pařezovka · '+offset};
};
const fast=day('parezovkaA',1,12),prior=day('parezovkaB',0,8),board=day('parezovkaC',2,14,'snowboard');
const desktop={width:1400,height:950},phone={width:393,height:852};
await exercise('laps',async({start,page,click,seen,shot,submit})=>{
  await start();
  await page.evaluate(async rows=>{
    const db=await import('./app/storage.js'),{prepare}=await import('./app/transfer.js');
    await (await import('./app/atlas.js')).loadCatalog();
    const data=rows.map(prepare);
    delete data[1].runBests; // simulate a session saved before lap indexing
    await db.putSessions(data);
  },[fast,prior,board]);
  await page.reload();await page.locator('.name').waitFor();
  await click('logbook');await click('day',fast.id);await seen('Pařezovka','#timeline');
  await click('runTable');await page.locator('#runTable td:last-child .record').first().waitFor();
  const peak=await page.locator('#runTable td:last-child button').first().textContent();
  await page.locator('#runTable td:last-child button').first().click();
  assert.equal(await page.textContent('#velocity'),peak+' km/h');
  assert.match(await page.textContent('.replay-leg'),/Pařezovka/);
  assert.match(await page.textContent('#stamp'),/^10:/);
  // Common phones, including a simulated system inset at the bottom.
  for(const size of [phone,{width:393,height:745},{width:402,height:764}]){
    await page.setViewportSize(size);await page.locator('#findPeak').click();
    await click('jumpMax');
    assert.ok(await page.locator('.panel').evaluate(d=>{
      const grip=d.querySelector('.grip').getBoundingClientRect();
      const nav=d.querySelector('.detail-body>.row').getBoundingClientRect();
      const stamp=d.querySelector('#stamp').getBoundingClientRect();
      return stamp.top>=grip.bottom&&stamp.bottom<=d.getBoundingClientRect().bottom+1&&
        (nav.top>=grip.bottom-2||nav.bottom<=grip.bottom+3);
    }),JSON.stringify(size));
  }
  await page.setViewportSize(desktop);
  await click('allLegs');await click('compareLaps');
  await page.selectOption('#compDay',prior.id);
  await page.waitForFunction(()=>document.querySelector('#lapB').options[0]?.textContent.includes('2 min')||
    document.querySelector('#lapB').options[0]?.textContent.includes('2m'));
  await submit();await page.locator('#raceMap').waitFor();await seen('Klínovec','#raceCredit');
  await page.locator('#raceTime').press('End');
  assert.equal(await page.locator('.lap-live').filter({hasText:/Dokončeno|V cíli|Finished/}).count(),2);
  await click('close');
  await click('back');await click('day',prior.id);await click('runTable');
  await page.locator('#recordKey:not([hidden])').waitFor();
  assert.equal(await page.locator('#runTable td:last-child .record').count(),0);
  await click('close');await click('map');await click('areas');
  await page.fill('#areaQuery','klinovec');await click('choose',KLINOVEC);
  await seen('Klínovec','.panel');await click('sample');await page.locator('#scrub').waitFor();
  await click('runTable');assert.equal(await page.locator('#runTable .record').count(),0);await click('close');
  await click('compareLaps');
  const laps=await page.locator('#lapB option').allTextContents();
  assert.match(laps[0],/Pařezovka/);assert.match(laps[1],/Dámská/);
  await submit();await seen('Klínovec','#raceCredit');await seen('Pařezovka','#raceStats');
  await page.locator('#raceTime').evaluate(s=>{s.value=String(+s.max*.46);s.dispatchEvent(new Event('input'));});
  const t=await page.inputValue('#raceTime');
  await page.locator('#raceTime').press('ArrowRight');assert.equal(+await page.inputValue('#raceTime'),+t+1000);
  await page.locator('#raceTime').blur();
  await page.setViewportSize(desktop);await shot('together');
  const toggle=page.locator('#raceViews button');
  await toggle.nth(1).click();await seen('Klínovec','#raceCredit');
  assert.equal(await toggle.nth(1).getAttribute('aria-pressed'),'true');
  await shot('split');
  await page.setViewportSize(phone);await shot('phone');
  await page.click('#racePlay');await page.waitForFunction(t=>+document.querySelector('#raceTime').value>t+1700,+t);
  await page.click('#racePlay');
  for(const size of [phone,{width:320,height:568},{width:844,height:390}]){
    await page.setViewportSize(size);
    assert.ok(await page.locator('#sheet').evaluate(d=>d.scrollWidth===d.clientWidth));
  }
  await click('close');console.log('Klínovec · ski records exclude snowboard and demo, legacy run comparison, peak jumps, local time, playback and separate maps passed.');
},{context:{viewport:desktop,timezoneId:'America/New_York',locale:'cs-CZ'}});
