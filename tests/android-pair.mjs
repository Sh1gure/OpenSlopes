// Hardware-facing test, limited to two or three disposable Android emulators.
// Launch read-only AVDs with networking off as desired. Install a fresh debug
// build on both, open it, then set the two emulator serials on this command.
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import {parezovka,KLINOVEC} from './piste.mjs';
const piste=await parezovka();
const [a,b,mode='pair']=process.argv.slice(2);
const adb=(serial,...args)=>execFileSync(process.env.ADB || 'adb',['-s',serial,...args],{encoding:'utf8'}).trim();
const app='org.openslopes.app';
function fix(serial,index){
  const {lon,lat,z}=piste[index];
  adb(serial,'emu','geo','fix',String(lon),String(lat),String(z),'9','15');
}
async function mountain(p){
  await p.click('map');await p.shown('.hero-title');
  if((await p.page.locator('.hero-title').innerText()).includes('Klínovec'))return;
  await p.click('areas');
  await p.page.fill('#areaQuery','Klinovec');
  await p.page.locator('[data-act=choose][data-value="'+KLINOVEC+'"]').click();
  await p.page.locator('.hero-title').filter({hasText:'Klínovec'}).waitFor();
}
assert.match(a,/^emulator-\d+$/);assert.match(b,/^emulator-\d+$/);assert.notEqual(a,b);
await mkdir('test-results',{recursive:true});
const connected=[];
async function open(serial) {
  const pid=adb(serial,'shell','pidof',app);
  assert.match(pid,/^\d+$/);
  adb(serial,'shell','input','keyevent','224');
  adb(serial,'shell','wm','dismiss-keyguard');
  adb(serial,'shell','svc','power','stayon','true');
  const local=adb(serial,'forward','tcp:0','localabstract:webview_devtools_remote_'+pid);
  const item={serial,local}; connected.push(item);
  const browser=await chromium.connectOverCDP('http://127.0.0.1:'+local,{noDefaults:true});
  item.browser=browser;
  const page=browser.contexts()[0].pages().find(p=>p.url()==='https://app.openslopes.invalid/');
  assert.ok(page);
  page.setDefaultTimeout(40000);
  item.page=page;
  page.on('pageerror',err=>console.error('UI error',err.message));
  const click=key=>page.locator('[data-act="'+key+'"]:visible').first().click();
  const shown=async selector=>page.locator(selector+':visible').first().waitFor();
  const body=()=>page.locator('body').innerText();
  const shot=async label=>writeFile('test-results/android-'+serial+'-'+label+'.png',
    execFileSync(process.env.ADB || 'adb',['-s',serial,'exec-out','screencap','-p'],{maxBuffer:10e6}));
  Object.assign(item,{body,click,shown,shot});
  return item;
}

async function setup(p,name,runs) {
  const {click,shown,page,serial}=p;
  const permissions=['BLUETOOTH_ADVERTISE','BLUETOOTH_SCAN','BLUETOOTH_CONNECT'];
  if(mode!=='summaries') permissions.push('ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS');
  for (const perm of permissions)
    adb(serial,'shell','pm','grant',app,'android.permission.'+perm);
  if(mode==='summaries') assert.doesNotMatch(adb(serial,'shell','dumpsys','package',app),/ACCESS_(FINE|COARSE)_LOCATION: granted=true/);
  await click('map');await shown('.hero-title');
  await page.waitForTimeout(500);await p.shot('home');
  const hero=await page.locator('.panel-top').evaluate(el=>getComputedStyle(el).backgroundImage);
  assert.match(hero.slice(0,55),(await page.locator('.hero-title').innerText()).includes('Klínovec')?/data:image\/svg\+xml;base64/:/blob:/);
  await click('logbook');await click('manual');
  await page.fill('input[name=title]',name+' private test');
  await page.fill('input[name=runs]',runs);
  await page.fill('input[name=distance]',runs+'.5');
  await page.locator('#editDay [type=submit]').click();
  await shown('.manual');await click('friends');await click('myId');
  const id=await page.locator('#publicId').inputValue();
  await click('close');
  return id;
}
async function add(p,name,id) {
  await p.click('addFriend');
  await p.page.fill('input[name=name]',name);await p.page.fill('#friendCode',id);
  await p.page.check('input[name=share]');
  await p.page.locator('#newFriend [type=submit]').click();
  await p.shown('.contact');
  await p.click('nearby');
  await p.page.getByText('Stop sync',{exact:true}).waitFor();
}
try {
  const [A,B]=await Promise.all([open(a),open(b)]);
  if (mode==='pair' || mode==='summaries') {
    const [ia,ib]=await Promise.all([setup(A,'A','7'),setup(B,'B','4')]);
    assert.notEqual(ia,ib);
    await add(A,'Blair',ib);await add(B,'Alex',ia);
    console.log('Both emulators have unique IDs. Mutual sharing is enabled.');
  }
  if(mode==='internet' || mode==='handoff') {
    const {testInternet}=await import('./android-relay.mjs');
    await testInternet({A,B,adb,open,app,handoff:mode==='handoff'});
  } else if(mode==='privacy') {
    // Run after bothLocked. A release update must preserve the mutual IDs.
    for (const p of [A,B]) {
      await p.click('friends');await p.shown('.contact');
      if (await p.page.getByText('Start nearby sync',{exact:true}).count()) await p.click('nearby');
      await p.page.getByText('Stop sync',{exact:true}).waitFor();
      assert.equal(await p.page.locator('.outgoing').count(),0);
    }
    await mountain(A);await mountain(B);await B.click('friends');await B.shown('.contact');
    await A.click('start');await A.shown('#clock');
    for (let i=0;i<3;i++) {
      fix(a,8+i);
      await A.page.waitForTimeout(2100);
    }
    await A.click('friends');await A.click('peer');
    await A.shown('[data-act=shareDays][aria-checked=true]');
    await A.shown('[data-act=sharePin][aria-checked=false]');
    await A.click('sharePin');await A.shown('[data-act=sharePin][aria-checked=true]');await A.click('close');
    await A.shown('.outgoing');await A.click('map');await A.shown('#shareStatus');
    assert.match(await A.page.locator('#shareStatus').textContent(),/Blair/);
    await A.page.waitForTimeout(900);await A.shot('sharing');
    await B.page.locator('.pin-badge').waitFor({timeout:100000});
    await B.click('peer');await B.shown('[data-act=friendMap]');
    await B.click('friendMap');await B.page.waitForTimeout(1200);await B.shot('friend-location');
    await B.click('friends');await B.shown('.pin-badge');
    const stopped=Date.now();
    await A.click('stopSharing');await A.page.locator('#shareStatus').waitFor({state:'hidden'});
    await A.shown('[data-act=pause]');
    await B.page.locator('.pin-badge').waitFor({state:'hidden',timeout:85000});
    await B.shown('.friend-totals');
    console.log('Stop sharing removed the receiving pin after',Math.round((Date.now()-stopped)/1000),'seconds. Recording and summaries remained active.');
    await A.click('friends');await A.click('peer');
    await A.shown('[data-act=shareDays][aria-checked=true]');
    await A.shown('[data-act=sharePin][aria-checked=false]');await A.click('close');
    await A.click('map');await A.shown('#clock');
    await A.click('finish');await A.click('discard');await A.click('confirmDiscard');await A.shown('.hero-title');
    for (const p of [A,B]) {
      await p.click('friends');await p.click('nearby');
      await p.page.getByText('Start nearby sync',{exact:true}).waitFor();
    }
  } else if(mode==='bothLocked') {
    const peers=[A,B];
    const gps=async (p,k,index)=>{
      fix(p.serial,6+index+2*k);
    };
    for (const p of peers) {
      await p.click('friends');await p.shown('.contact');
      if (await p.page.locator('[data-act=relay]').getAttribute('aria-checked')==='true') await p.click('relay');
      if (await p.page.locator('[data-act=lockedSync]').getAttribute('aria-checked')==='false') await p.click('lockedSync');
      if (await p.page.getByText('Start nearby sync',{exact:true}).count()) await p.click('nearby');
      await p.page.getByText('Stop sync',{exact:true}).waitFor();
      await mountain(p);
      await p.click('start');await p.shown('#clock');
      await gps(p,peers.indexOf(p),0);
    }
    for(const p of peers) {
      await p.click('friends');await p.click('peer');await p.click('sharePin');
      await p.page.locator('[data-act=sharePin][aria-checked=true]').waitFor();await p.click('close');
    }
    const lockedAt=await A.page.evaluate(()=>Date.now());
    for(const p of peers) adb(p.serial,'shell','input','keyevent','223');
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    try {
      // Neither WebView is driven while the screens are off.
      for (let i=1;i<=16;i++) {
        await wait(4800);
        for(const [k,p] of peers.entries()) await gps(p,k,i);
      }
      for(const p of peers) assert.match(adb(p.serial,'shell','dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
      console.log('Both phones asleep for the simulated descent.');
    } finally {
      // Stop any further contact by waking directly to the inbox and
      // comparing its native GPS timestamps against the lock interval.
      for (const p of peers) {adb(p.serial,'shell','input','keyevent','224');adb(p.serial,'shell','wm','dismiss-keyguard');}
    }
    const unlockedAt=await A.page.evaluate(()=>Date.now());
    for(const p of peers) {
      await p.page.waitForTimeout(1200);
      const received=await p.page.locator('.pin-badge').first().getAttribute('datetime');
      assert.ok(Date.parse(received)>lockedAt+3000 && Date.parse(received)<unlockedAt,received);
      console.log(p.serial,'received a fresh peer location',Math.round((Date.parse(received)-lockedAt)/1000),'seconds into the screen lock.');
    }
    for(const p of peers) {
      await p.click('map');await p.shown('#clock');
      await p.click('finish');await p.shown('#editDay');
      await p.click('discard');await p.click('confirmDiscard');await p.shown('.hero-title');
      await p.click('friends');await p.click('nearby');
      await p.page.getByText('Start nearby sync',{exact:true}).waitFor();
    }
  } else if(mode==='relay' || mode==='lockedRelay') {
    const c=process.argv[5];
    assert.match(c,/^emulator-\d+$/);assert.notEqual(c,a);assert.notEqual(c,b);
    const C=await open(c);
    for(const perm of ['BLUETOOTH_ADVERTISE','BLUETOOTH_SCAN','BLUETOOTH_CONNECT',
      ...(mode==='lockedRelay'?['ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS']:[])]){
      adb(c,'shell','pm','grant',app,'android.permission.'+perm);
    }
    async function radio(p,on) {
      await p.click('friends');await p.shown('[data-act=nearby]');
      if((await p.page.locator('[data-act=nearby]').textContent()).includes('Stop')!==on) await p.click('nearby');
      await p.page.getByText(on?'Stop sync':'Start nearby sync',{exact:true}).waitFor();
    }
    const id=async p=>{
      await p.click('myId');
      const code=await p.page.locator('#publicId').inputValue();
      await p.click('close');return code;
    };
    const contact=async(p,name,code)=>{
      if (await p.page.locator('.contact').filter({hasText:name}).count()) return;
      await p.click('addFriend');
      await p.page.fill('input[name=name]',name);await p.page.fill('#friendCode',code);
      await p.page.uncheck('input[name=share]');
      await p.page.locator('#newFriend [type=submit]').click();
      await p.page.locator('.contact').filter({hasText:name}).waitFor();
    };
    await radio(A,false);await radio(B,false);await radio(C,false);
    const [ia,ib,ic]=await Promise.all([id(A),id(B),id(C)]);
    await contact(A,'Casey',ic);await contact(B,'Casey',ic);
    await contact(C,'Alex',ia);await contact(C,'Blair',ib);
    for(const p of [A,C]) if(await p.page.locator('[data-act=relay]').getAttribute('aria-checked')==='false') await p.click('relay');
    const count=String(20+Math.floor(Math.random()*60));
    await A.click('logbook');await A.click('manual');
    await A.page.fill('[name=title]','Private relay route');
    await A.page.fill('[name=runs]',count);await A.page.fill('[name=distance]','99.2');
    await A.page.fill('[name=date]','2028-01-03');
    await A.page.locator('#editDay [type=submit]').click();
    await A.shown('.manual');
    await radio(C,true);
    if (mode==='lockedRelay') {
      if(await C.page.locator('[data-act=lockedSync]').getAttribute('aria-checked')==='false') await C.click('lockedSync');
      await C.page.locator('[data-act=lockedSync][aria-checked=true]').waitFor();
      await mountain(C);
      await C.click('start');await C.shown('#clock');
      fix(c,13);
      await C.page.waitForTimeout(1400);
      adb(c,'shell','input','keyevent','223');
      await C.page.waitForTimeout(2500);
    }
    try {
      await radio(A,true);
      console.log('Recipient offline. Sending encrypted mail to the relay.');
      if(mode==='lockedRelay') {
        await A.page.locator('.contact').filter({hasText:'Casey'}).filter({hasText:'just now'}).waitFor({timeout:115000});
        assert.match(adb(c,'shell','dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
        await A.page.waitForTimeout(4500);
      } else {
        await C.page.locator('.contact').filter({hasText:'Alex'}).filter({hasText:'just now'}).waitFor({timeout:85000});
        assert.ok(!(await C.body()).includes(count+' runs'));
      }
      await radio(A,false);
      console.log('Sender is now offline. Starting the recipient.');
      await radio(B,true);
      await B.page.locator('.contact').filter({hasText:'via Casey'}).filter({hasText:count+' runs'}).waitFor({timeout:130000});
      if (mode==='lockedRelay') assert.match(adb(c,'shell','dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
      await B.page.waitForTimeout(4100);
      await B.shot('relay');
      console.log('Success. Received',count,'runs via Casey with sender offline. Relay mode',mode);
    } finally {
      if (mode==='lockedRelay') {
        adb(c,'shell','input','keyevent','224');adb(c,'shell','wm','dismiss-keyguard');
        await C.page.waitForTimeout(1600);
      }
    }
    if(mode==='lockedRelay') {
      await C.click('friends');await C.shown('.contact');
      assert.equal(await C.page.locator('.contact').filter({hasText:'Waiting for first sync'}).count(),0);
      assert.equal(await C.page.locator('.friend-totals').count(),0);
      assert.equal(await C.page.locator('.pin-badge').count(),0);
      console.log('Relay woke with both direct sync times and no private summaries or positions.');
      await C.click('map');await C.shown('#clock');await C.click('finish');
      await C.click('discard');await C.click('confirmDiscard');await C.shown('.hero-title');
    }
    await radio(B,false);await radio(C,false);
  } else if(mode==='location' || mode==='locked') {
    if(mode==='locked') {
      await A.click('friends');await A.shown('[data-act=lockedSync]');
      if(await A.page.locator('[data-act=lockedSync]').getAttribute('aria-checked')==='false') await A.click('lockedSync');
      await A.page.locator('[data-act=lockedSync][aria-checked=true]').waitFor();
    }
    await A.click('map');await A.shown('.hero-title');
    await A.page.waitForTimeout(600);await A.shot('ready');
    await A.click('start');await A.shown('#clock');
    const gps=async(i,z)=>{
      adb(a,'emu','geo','fix',String(12.957+i*.00022),String(50.398+i*.00014),String(z-1110),'9','15');
      await A.page.waitForTimeout(2200);
    };
    await gps(0,2310);
    await gps(1,2290);
    await A.page.waitForFunction(()=>document.querySelector('#signal')?.textContent.includes('GPS ±'),null,{timeout:16000});
    console.log('Android GPS recording has current fixes.');
    await A.page.waitForTimeout(500);await A.shot('recording');
    await A.click('friends');await A.click('peer');await A.click('sharePin');
    await A.page.locator('[data-act=sharePin][aria-checked=true]').waitFor();await A.click('close');
    await B.click('friends');
    await B.page.locator('.pin-badge').waitFor({timeout:95000});
    const firstPin=await B.page.locator('.pin-badge').getAttribute('datetime');
    await B.click('peer');await B.click('friendMap');await B.page.waitForTimeout(900);await B.shot('friend-location');
    console.log('Opt-in precise location arrived on the other phone.');
    await A.click('map');await A.shown('#clock');
    const lockedAt=await A.page.evaluate(()=>Date.now());
    adb(a,'shell','input','keyevent','223');
    try {
      await gps(2,2270);await gps(3,2250);await gps(4,2240);await gps(5,2210);
      assert.match(adb(a,'shell','dumpsys','activity','services',app),/TrackService/);
      console.log('Location foreground service remained running with the screen off.');
      if (mode==='locked') {
        await B.click('friends');await B.shown('.contact');
        const fresh=await B.page.waitForFunction(t=>{
          const value=document.querySelector('.pin-badge')?.dateTime;
          return Date.parse(value)>t+2000?value:null;
        },lockedAt,{timeout:105000});
        assert.match(adb(a,'shell','dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
        console.log('A newer position arrived over Bluetooth with the sender locked.',firstPin,'→',await fresh.jsonValue());
        await B.shot('locked-pin');
      }
    } finally {adb(a,'shell','input','keyevent','224');adb(a,'shell','wm','dismiss-keyguard');}
    await A.page.waitForTimeout(2200);
    await A.shot('resumed');
    await A.click('pause');await A.shown('[data-act=resume]');
    if (mode==='locked') {
      await A.click('friends');await A.page.locator('[data-act=lockedSync][aria-checked=true]').waitFor();
      await A.click('peer');await A.page.locator('[data-act=sharePin][aria-checked=false]').waitFor();
      await A.click('close');await A.click('map');await A.shown('[data-act=resume]');
    }
    await B.click('friends');
    await B.page.locator('.pin-badge').waitFor({state:'hidden',timeout:85000});
    console.log('Pause cleared the position from the receiving phone.');
    await A.click('finish');await A.shown('#editDay');
    await A.page.locator('#editDay [type=submit]').click();
    await A.shown('#timeline');await A.shot('saved');
    const saved=await A.body();
    assert.match(saved,/Vertical\s+([7-9]\d|1\d\d)\s*m/);
    console.log('Saved day:',saved.slice(0,280));
  } else if(mode==='status') {
    for(const p of [A,B]) console.log(p.serial,(await p.body()).slice(0,800));
  } else {
    if(mode==='sync') for (const p of [A,B]) {
      await p.click('friends');await p.shown('.contact');
      if(await p.page.getByText('Start nearby sync',{exact:true}).count()) await p.click('nearby');
    }
    await Promise.all([[A,'4 runs'],[B,'7 runs']].map(async([p,match])=>{
      await p.page.locator('.contact').filter({hasText:match}).waitFor({timeout:80000});
      assert.ok(!(await p.body()).includes('private test'));
      if (mode==='summaries') {
        assert.doesNotMatch(adb(p.serial,'shell','dumpsys','package',app),/ACCESS_(FINE|COARSE)_LOCATION: granted=true/);
        assert.equal(await p.page.locator('.pin-badge').count(),0);
        console.log(p.serial,'has no location permission and received no position.');
      }
      console.log(p.serial,'received',match,'over Bluetooth.');
      await p.shot('friends');
    }));
  }
} catch(error) {
  for (const p of connected) if (p.page && !p.page.isClosed()) console.error((await p.body()).slice(0,700));
  throw error;
} finally {
  for (const p of connected) {
    await p.browser?.close();
    adb(p.serial,'forward','--remove','tcp:'+p.local);
  }
}
