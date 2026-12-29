import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';

await exercise('help',async a=>{
  const {root,click,seen,page,shot,receive}=a;
  await page.addInitScript(()=>{
    let watch,previous;
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      if(window.simulateFullDisk&&this.name==='recording')throw new DOMException('Full','QuotaExceededError');
      return original.apply(this,args);
    };
    window.getGPS=()=>!!watch;
    window.lateGPS=()=>previous({timestamp:Date.now()+14000,coords:{latitude:50.398,longitude:12.97,accuracy:4,altitude:1234}});
    Object.defineProperty(navigator,'getBattery',{value:async()=>({level:.13,charging:false})});
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(ok){watch=ok;return 1;},clearWatch(){previous=watch;watch=null;},
      getCurrentPosition(ok){ok({timestamp:Date.now(),coords:{latitude:50.39632,longitude:12.96905,accuracy:3,altitude:1237}});}
    }});
    window.postTrail=acc=>{
      const at=Date.now();
      for(let i=0;i<5;i++)watch({timestamp:at+i*2000,coords:{latitude:50.39632+i*.000079,longitude:12.96905+i*.00006,accuracy:acc,altitude:1237-i*4,speed:5}});
    };
  });
  await page.setViewportSize({width:393,height:852});
  await page.goto(root+'?resort=klinovec');await seen('Klínovec','.panel');
  await click('settings');await click('support');await click('walkthrough');await seen('Explore Klínovec');await shot('walkthrough');
  await click('walkthrough','1');await click('tourDay');await seen('Sample','.panel');await click('back');
  await click('settings');await click('support');await click('deviceCheck');await seen('13%');await click('testLocation');await seen('GPS ±3 m');
  await click('diagnostic');await seen('Review diagnostic report');await shot('report');
  const report=await receive(()=>page.locator('#saveReport').click());const text=report.data.toString();
  for(const key of ['50.396','12.969','1237','Klínovec','OS1-','bcdeff232b','@','http'])assert.ok(!text.includes(key));
  assert.ok(text.includes('13%'));
  await click('close');await click('start');await seen('Waiting for GPS','#signal');await page.evaluate(()=>window.postTrail(35));
  await seen('Low battery','#recordHealth');await seen('Weak GPS','#signal');
  const draft=await receive(()=>click('copyDraft'));
  assert.equal((draft.data.toString().match(/<trkpt/g)||[]).length,5);
  await page.reload();await seen('Recording paused','#signal');await click('resume');await page.locator('[data-act=pause]').waitFor();
  await page.evaluate(()=>window.simulateFullDisk=true);
  await click('pause');await seen('Recording paused','#signal');
  await seen('Could not save recording state','#recordHealth');
  assert.equal(await page.evaluate(()=>getGPS()),false);
  await click('resume');await seen('Still paused','#toast');
  assert.equal(await page.evaluate(()=>getGPS()),false);
  await seen('Recording paused','#signal');
  await page.evaluate(()=>window.simulateFullDisk=false);
  await click('resume');await page.locator('[data-act=pause]').waitFor();
  assert.equal(await page.evaluate(()=>getGPS()),true);
  await page.evaluate(()=>lateGPS());
  const after=await receive(()=>click('copyDraft'));
  assert.equal((after.data.toString().match(/<trkpt/g)||[]).length,5);
  assert.doesNotMatch(await page.innerText('#recordHealth'),/Could not save/);
  console.log('Full-disk pause, failed resume, successful retry and stale GPS callback rejection passed.');
  console.log('Klínovec help, tour, permission check, diagnostic redaction, low battery, weak GPS, safety GPX and recovery passed.');
});
