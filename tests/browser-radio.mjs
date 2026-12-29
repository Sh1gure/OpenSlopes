import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
import {FriendMesh} from '../web/app/mesh.js';

await exercise('radio',async({page,click,root,seen})=>{
  const id=new FriendMesh().id;
  await page.addInitScript(()=>{
    window.attempts=0;
    window.OpenSlopes={postMessage:s=>{
      const m=JSON.parse(s);
      let value=null,error=null;
      if(m.op==='ready')value={action:'resort',area:'bcdeff232b'};
      if(m.op==='status')value={points:[]};
      if(m.op==='meshStart'){
        attempts++;
        if(attempts===1)error='Allow Nearby devices in Android settings to sync.';
        if(attempts===2)error='Bluetooth scanning is unavailable. Try starting sync again.';
      }
      setTimeout(()=>window.onSlopesResponse(m.id,value,error),1);
    }};
  });
  await page.goto(root);await seen('Klínovec','.panel');
  await click('friends');await click('addFriend');await page.fill('#friendCode',id);
  await page.fill('[name=name]','Sofie');await page.locator('#newFriend [type=submit]').click();
  await seen('Sofie','.contact');
  await click('nearby');await seen('Zařízení v okolí','.radio-block');await seen('Synchronizace vypnuta','.radio-block');
  const wake=()=>page.evaluate(()=>window.dispatchEvent(new Event('openslopesresume')));
  await wake();await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>attempts),1);
  await click('nearby');await seen('Další pokus v','.radio-block');await seen('Zastavit synchronizaci','.radio-block');
  await click('nearby');await seen('Synchronizace vypnuta','.radio-block');await wake();await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>attempts),2);
  await click('nearby');await seen('Synchronizace zapnuta','.radio-block');
  await page.evaluate(()=>window.onNearby({error:'Enable Bluetooth for OpenSlopes in Privacy & Security.'}));
  await seen('Soukromí a zabezpečení','.radio-block');await seen('Synchronizace vypnuta','.radio-block');
  await wake();await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>attempts),3);
  console.log('Czech Bluetooth permission denial, transient retry, manual stop and privacy change passed.');
},{context:{locale:'cs-CZ',timezoneId:'Europe/Prague',viewport:{width:393,height:852}}});
