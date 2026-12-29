import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';

await exercise('pulse',async a=>{
  const {root,page,click,seen,shot,submit,receive}=a;
  await page.addInitScript(()=>{
    const real=Date.now.bind(Date);let extra=0,snapshot;
    Date.now=()=>snapshot??(real()+extra);
    let watcher,handler,subscribed;
    const sub={
      startNotifications:async()=>{subscribed=true;},stopNotifications:async()=>{subscribed=false;},
      addEventListener:(k,fn)=>{handler=fn;},removeEventListener:()=>{handler=null;}
    };
    Object.defineProperty(navigator,'bluetooth',{value:{requestDevice:async options=>{
      if(!options.filters[0].services.includes('heart_rate'))throw new Error('Mismatch');
      return {gatt:{connect:async()=>({getPrimaryService:async()=>({getCharacteristic:async()=>sub})}),disconnect(){}},
        addEventListener(){},removeEventListener(){}};
    }}});
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(fn){watcher=fn;return 1},clearWatch(){watcher=null}
    }});
    window.post=(i,bpm)=>{
      extra+=3000;snapshot=Date.now();
      watcher?.({timestamp:Date.now(),coords:{latitude:50.39950-i*.000113,longitude:12.95402+i*.000052,
        altitude:1140-i*4,accuracy:3,speed:5}});
      if(subscribed)handler?.({target:{value:new DataView(Uint8Array.of(0,bpm).buffer)}});
      snapshot=null;
    };
  });
  await page.goto(root+'?resort=klinovec');await seen('Klínovec','.panel');
  await click('sample');await click('dayMore');await click('fitness');await seen('Simulated heart rate');
  assert.equal(await page.locator('.pulse-zone').count(),5);
  assert.equal(await page.locator('[data-act=saveWorkout]').count(),0);
  await page.mouse.move(1,1);await shot('day');await page.setViewportSize({width:393,height:852});await shot('phone');
  await click('zoneSettings','day');await page.fill('#zone0','130');await page.fill('#zone1','100');await page.fill('#zone2','145');await page.fill('#zone3','165');
  await submit();await seen('Enter increasing values');
  await page.fill('#zone0','85');await page.fill('#energyRate','280');await submit();await seen('Estimated active energy');
  await click('heartLeg');await page.locator('.leg-row.current').waitFor();
  await click('back');await click('start');await seen('Waiting for GPS','#signal');await click('liveSensor');await click('pairHeart');
  const emit=(i,bpm)=>page.evaluate(([n,b])=>window.post(n,b),[i,bpm]);
  for(let i=0;i<18;i++)await emit(i,130+i);
  await seen('147 bpm','#liveHeart');await click('pause');
  await seen('Recording paused','#signal');await emit(18,239);await click('resume');
  await page.locator('[data-act=pause]:visible').first().waitFor();
  for(let i=19;i<38;i++)await emit(i,119+i);
  await seen('156 bpm','#liveHeart');await click('finish');
  await page.fill('#editDay [name=title]','Klínovec');await page.click('#editDay [type=submit]');
  await seen('Klínovec','.detail-body');await click('dayMore');await click('fitness');
  await seen('Bluetooth · Sensor readings');await seen('156 bpm');
  assert.doesNotMatch(await page.innerText('#sheet'),/239 bpm/);
  assert.equal(await page.locator('#sheet [data-act="heartLeg"]').count(),2);
  await click('close');
  const gpx=await receive(()=>click('export'));assert.doesNotMatch(gpx.data.toString(),/bpm|heart|pulse|vitals/i);
  assert.equal((gpx.data.toString().match(/<trkpt/g)||[]).length,37);
  assert.equal((gpx.data.toString().match(/<trkseg>/g)||[]).length,2);
  await click('settings');const backup=await receive(()=>click('backup'));
  assert.doesNotMatch(backup.data.toString(),/bpm|heart|pulse|vitals|local-fitness|zones|calories/i);
  await page.reload();await seen('Klínovec','.panel');await click('logbook');await click('day');await click('dayMore');await click('fitness');await seen('156 bpm');
  await click('erasePulse');await submit();await seen('No heart readings');
  console.log('Klínovec demo heart chart, editable zones, simulated HRS monitor, pause, persistence, isolated backups, GPX and erasure passed.');
},{context:{viewport:{width:1376,height:934},timezoneId:'Europe/Prague'}});
