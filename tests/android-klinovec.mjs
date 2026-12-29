// Android test for recovery at a specific map location, locked notification,
// health duplicate detection and recording controls. Use the disposable AVD.
import {connect,app} from './android-device.mjs';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {parezovka,KLINOVEC,simulatorTrack,knots} from './piste.mjs';

const serial=process.argv[2];
const trail=await parezovka();
let c=await connect(serial);
const cached=process.argv.includes('--cached-fix');
const position=p=>c.adb('emu','geo','fix',String(p.lon),String(p.lat),String(p.z),'9',String(knots));
async function descend(vertices){
  const route=simulatorTrack(vertices);
  const started=performance.now();
  for(const [index,p] of route.entries()){
    if(index)await wait(Math.max(0,started+index*1000-performance.now()));
    position(p);
  }
  await wait(2250);
}
try{
  const {shell}=c;
  c.allow('ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS');
  if(!process.argv.includes('--resume')){
    if(await c.page.locator('#sheet[open]').count())await c.click('close');
    await c.click('map');await c.click('areas');
    await c.page.fill('#areaQuery','klinovec');await c.click('choose',KLINOVEC);
    await c.seen('Klínovec','.panel');await c.shot('piste-map');
    position(trail[6]);await wait(1500);
    await c.click('start');await c.seen('Recording','.status');
    await descend(trail.slice(6,14));
    await c.seen('Klínovec','#signal');await c.shot('piste-live');
    shell('cmd','statusbar','expand-notifications');await wait(1200);await c.shot('piste-notification');
    const info=shell('dumpsys','notification','--noredact');
    assert.match(info,/OpenSlopes is recording/);
    assert.match(info,/Runs 1/);
    shell('cmd','statusbar','collapse');
    await c.close();
    shell('am','force-stop',app);await wait(2100);
    shell('am','start','-n',app+'/.MainActivity');await wait(5200);
    c=await connect(serial);
  }
  await c.seen('Paused','.status');await c.seen('interrupted','#signal');
  await c.shot('piste-recovered');
  // In the cached case the provider initially repeats the pre-pause
  // location. This must not be joined to the first real post-pause fix.
  if(!cached){position(trail[14]);await wait(1500);}
  await c.click('resume');await c.seen('Recording','.status');
  if(cached)await wait(4500);
  await descend(trail.slice(14,24));
  await c.click('finish');
  const title=await c.page.locator('#editDay [name=title]').inputValue();
  assert.match(title,/Klínovec/);
  await c.page.locator('#editDay [type=submit]').click();
  await c.seen('Klínovec','.detail-body');await c.seen('Pařezovka','#timeline');
  await c.shot('piste-saved');await c.click('runTable');await c.seen('Pařezovka');await c.shot('piste-runs');
  assert.equal(await c.page.locator('#runTable tbody tr').count(),2);
  const peaks=await c.page.locator('#runTable tbody tr td:last-child').allTextContents();
  for(const peak of peaks)assert.ok(Math.abs(Number(peak)-knots*1.852)<6,'Steady 15-knot descent, reported '+peak+' km/h');
  if(cached)await c.seen('discarded fix');
  console.log('Peaks in km/h',peaks,'Repeated last fix',cached);
  await c.click('jumpMax');await c.seen('Replay run','#play');
  assert.equal(await c.page.locator('#velocity').textContent(),Math.max(...peaks.map(Number)).toFixed(1)+' km/h');
  if(process.argv.includes('--health')){
    for(const text of ['Workout saved','already saved']){
      await c.click('dayMore');await c.click('fitness');await c.click('saveWorkout');
      await c.page.locator('#osForm [type=submit]').click();await c.seen(text,'#toast');
    }
    await c.click('settings');await c.click('fitnessSettings');await c.click('healthHistory');await c.seen('Already recorded');
  }
  assert.deepEqual(c.errors,[]);
  console.log('Klínovec · Pařezovka on Android. Notification, process death, split track, correct saved title and two sections passed.');
}finally{await c.close();}
