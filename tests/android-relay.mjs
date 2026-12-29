// Called by android-pair.mjs with mode "internet". Use two clean, disposable
// emulators without Bluetooth permissions. For handoff use a Bluetooth pair.
// No external traffic or real GPS.
import { randomBytes } from 'node:crypto';
import { relayServer } from '../relay/server.mjs';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';

export async function testInternet({A,B,adb,open,app,handoff=false}) {
  const token=randomBytes(32).toString('base64url');
  const service=relayServer({token});
  await new Promise((ok,fail)=>service.once('error',fail).listen(0,'127.0.0.1',ok));
  const port=service.address().port;
  const endpoint='tcp:'+port;
  const invite='http://127.0.0.1:'+port+'#'+token;
  const identity=async p=>{
    if(!handoff) assert.doesNotMatch(adb(p.serial,'shell','dumpsys','package',app),/BLUETOOTH_(ADVERTISE|SCAN|CONNECT): granted=true/);
    adb(p.serial,'reverse',endpoint,endpoint);
    await p.click('friends');await p.click('myId');
    const id=await p.page.locator('#publicId').inputValue();
    await p.click('close');
    return id;
  };
  const connect=async(p,id,name)=>{
    if(!await p.page.locator('.contact').count()) {
      await p.click('addFriend');
      await p.page.fill('[name=name]',name);await p.page.fill('#friendCode',id);
      await p.page.locator('#newFriend [type=submit]').click();
      await p.shown('.contact');
    }
    if(await p.page.locator('.internet .relay-state').count()) {
      await p.click('internet');await p.click('disconnect');
      await p.page.locator('.internet .relay-state').waitFor({state:'hidden'});
    }
    await p.click('internet');
    await p.page.fill('#invite',invite);
    await p.page.locator('#connectRelay [type=submit]').click();
    await p.page.locator('.internet .relay-state').filter({hasText:'Last sync'}).waitFor();
    assert.equal(await p.page.locator('.outgoing').count(),0);
    await p.shot('relay-configured');
  };
  const fix=async i=>{
    adb(A.serial,'emu','geo','fix',String(12.957+i*.00015),String(50.398+i*.00012),String(1200-8*i),'9','15');
    await wait(2400);
  };
  const latest=async p=>Date.parse(await p.page.locator('.pin-badge').getAttribute('datetime'));
  const check=async(p,time,timeout=50000)=>{
    const start=Date.now();
    do {
      await p.click('syncOnline');
      await p.page.locator('[data-act=syncOnline]:enabled').waitFor();
      if(await p.page.locator('.pin-badge').count() && (await latest(p))>time) return;
      await wait(2200);
    } while(Date.now()-start<timeout);
    throw Error('New position did not arrive.');
  };
  const wake=()=>{
    adb(A.serial,'shell','input','keyevent','224');
    adb(A.serial,'shell','wm','dismiss-keyguard');
  };
  try {
    for(const perm of ['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS'])
      adb(A.serial,'shell','pm','grant',app,'android.permission.'+perm);
    if(!handoff) assert.doesNotMatch(adb(B.serial,'shell','dumpsys','package',app),/ACCESS_(FINE|COARSE)_LOCATION: granted=true/);
    const [ia,ib]=await Promise.all([identity(A),identity(B)]);
    assert.notEqual(ia,ib);
    await Promise.all([connect(A,ib,'Blair'),connect(B,ia,'Alex')]);
    if(handoff) {
      for (const p of [A,B]) {
        await p.page.getByText('Stop sync',{exact:true}).waitFor();
        await p.shown('.friend-totals');
      }
      if(await A.page.locator('[data-act=lockedSync]').getAttribute('aria-checked')==='false') await A.click('lockedSync');
      await A.shown('[data-act=lockedSync][aria-checked=true]');
      adb(A.serial,'reverse','--remove',endpoint);
      service.closeAllConnections();
      await A.click('syncOnline');
      await A.page.locator('.internet .relay-state').filter({hasText:'unreachable'}).waitFor();
    }
    await A.click('map');await A.click('start');await A.shown('#clock');
    await fix(0);await fix(1);
    await A.page.locator('#signal').filter({hasText:'GPS ±'}).waitFor();
    await A.click('friends');await A.click('peer');
    assert.equal(await A.page.locator('[data-act=sharePin]').getAttribute('aria-checked'),'false');
    await A.click('sharePin');await A.page.locator('[data-act=sharePin][aria-checked=true]').waitFor();
    await A.click('close');await A.click('map');await A.shown('#shareStatus');
    if(handoff) await B.page.locator('.pin-badge').waitFor({timeout:110000});
    else await check(B,0);
    const first=await latest(B);
    await B.shot('internet-pin');
    if(handoff) {
      console.log('Direct Bluetooth delivered the pin while the sender could not reach the relay.');
      await B.click('nearby');
      await B.page.getByText('Start nearby sync',{exact:true}).waitFor();
      assert.equal(await latest(B),first);
      adb(A.serial,'reverse',endpoint,endpoint);
    } else console.log('Opt-in relay pin reached the receiver without Bluetooth or receiver GPS access.');
    const locked=await A.page.evaluate(()=>Date.now());
    adb(A.serial,'shell','input','keyevent','223');
    try {
      await fix(2);await fix(3);await fix(4);await fix(5);
      await check(B,Math.max(first,locked+2000));
      assert.match(adb(A.serial,'shell','dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
      assert.match(adb(A.serial,'shell','dumpsys','activity','services',app),/TrackService/);
      if(handoff) {
        await B.page.getByText('Start nearby sync',{exact:true}).waitFor();
        console.log('The relay continued the same grant while the sender was locked and receiver Bluetooth sync was off.');
      } else console.log('A newer encrypted fix arrived while the sender was locked.');
      const second=await latest(B);
      // A receiver without connectivity should still have its last fix.
      adb(B.serial,'reverse','--remove',endpoint);
      await B.browser.close();
      adb(B.serial,'shell','am','force-stop',app);
      adb(B.serial,'shell','am','start','-n',app+'/.MainActivity');
      await wait(3500);
      B=await open(B.serial);
      await B.page.locator('[data-act=friends]:visible').first().dispatchEvent('click');
      await B.shown('.pin-badge');
      assert.equal(await latest(B),second);
      await B.page.locator('.internet .relay-state').filter({hasText:'unreachable'}).waitFor();
      await B.shot('internet-restarted');
      console.log('The disconnected receiver retained the original GPS time after a cold start.');
      adb(B.serial,'reverse',endpoint,endpoint);
    } finally {wake();}
    await wait(2000);await A.click('pause');await A.shown('[data-act=resume]');
    await wait(1000);await B.click('syncOnline');
    await B.page.locator('.pin-badge').waitFor({state:'hidden',timeout:33000});
    console.log('Pausing cleared the remote pin.');
    await A.click('finish');await A.shown('#editDay');
    await A.click('discard');await A.click('confirmDiscard');await A.shown('.hero-title');
    for (const p of [A,B]) {
      await p.click('friends');await p.click('internet');await p.click('disconnect');
      await p.page.locator('.internet .relay-state').waitFor({state:'hidden'});
      await p.click('peer');await p.click('forget');await p.click('doForget');
      await p.shown('.no-peers');
    }
    console.log('No active sender, saved relay or friends after cleanup.');
  } finally {
    for(const p of [A,B]) {
      try {adb(p.serial,'reverse','--remove',endpoint);} catch { /* Already removed. */ }
    }
    service.close();
  }
}
