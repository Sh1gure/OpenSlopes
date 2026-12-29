// npm run build && npm run test:ui  (after npx playwright install chromium)
import assert from 'node:assert/strict';
import { readFile,mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import { serve } from '../tools/server.mjs';
import { FriendMesh } from '../web/app/mesh.js';
import { SERVICE,DATA } from '../web/app/radio.js';

await mkdir('test-results',{recursive:true});
const server=serve('dist/site');
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const root='http://127.0.0.1:'+server.address().port+'/tracker.html';
const browser=await chromium.launch();
const errors=[];
const context=await browser.newContext({viewport:{width:1366,height:840},acceptDownloads:true});
const page=await context.newPage();
page.setDefaultTimeout(15000);
page.on('pageerror',err=>errors.push(err.message));
page.on('console',m=>{ if (m.type()==='error') errors.push(m.text()); });
const click = async a=>{
  const selector='[data-act="'+a+'"]:visible';
  const modal=page.locator('#sheet[open] '+selector);
  return (await modal.count()?modal:page.locator(selector)).first().click();
};
const text = selector=>page.locator(selector).textContent();
const expectText=(s,txt)=>page.locator(s).filter({hasText:txt}).first().waitFor();
const shot = async name=>{
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await page.screenshot({path:'test-results/'+name+'.png'});
};
const value=async(a,v)=>page.locator('[data-act="'+a+'"][data-value="'+v+'"]:visible').first().click();
const submit=()=>page.locator('#editDay [type=submit]').click();
const receive=async a=>{
  const [file]=await Promise.all([page.waitForEvent('download'),click(a)]);
  return readFile(await file.path(),'utf8');
};
const send=async (name,buffer)=>{
  await page.locator('#importFile').setInputFiles({name,buffer:Buffer.from(buffer),mimeType:name.endsWith('gpx')?'application/gpx+xml':'application/json'});
};
const fix=async(i,z,gap=0)=>page.evaluate(([i,z,gap])=>window.simulate(i,z,gap),[i,z,gap]);
await page.addInitScript(()=>{
  let cb,fail;
  let time=Date.now();
  const mocked={
    getCurrentPosition(ok){ok({timestamp:Date.now(),coords:{latitude:46.011,longitude:7.74,altitude:1700,accuracy:4}});},
    watchPosition(fn,onError){cb=fn;fail=onError;time=Math.max(time,Date.now());return 1;},
    clearWatch(){cb=null;}
  };
  Object.defineProperty(navigator,'geolocation',{value:mocked});
  window.simulate=(i,altitude,gap)=>{
    if (!cb) throw new Error('Location watch is off.');
    if (i===-1) return fail({code:1});
    time+=3000+gap;
    cb({timestamp:time,coords:{latitude:46.011-i*.00018,longitude:7.742+i*.00006,altitude,accuracy:5,speed:7}});
  };
});
try {
  await page.goto(root);
  await expectText('.name','Zermatt');
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expectText('.name','Zermatt');
  await page.waitForTimeout(100);
  await shot('map');
  await click('favorite');
  await click('settings');await expectText('#mapsReady','Available offline');
  await click('credits');await click('notices');
  await expectText('.notices','Open Database License');
  await click('close');
  await click('areas');
  await page.fill('#areaQuery','whistler');
  await expectText('#areaResults','Whistler Blackcomb');
  await click('choose');
  await expectText('.name','Whistler Blackcomb');
  await click('browse');await click('line');await expectText('.pad','Distance');
  await click('deselect');
  await click('areas');await page.fill('#areaQuery','Big Sky Resort');
  await expectText('#areaResults','Big Sky Resort');
  assert.equal(await text('#areaResults .eyebrow'),'1 ski area');
  await click('choose');
  await expectText('.name','Big Sky Resort');
  await page.setViewportSize({width:390,height:790});await page.waitForTimeout(300);await shot('big-sky-phone');
  await page.setViewportSize({width:1366,height:840});
  await click('tilt');await page.locator('[data-act=tilt]').filter({hasText:'2D'}).waitFor();
  await shot('big-sky-tilt');await click('tilt');
  await click('areas');await click('choose');
  await expectText('.name','Zermatt');
  await click('tilt');await page.locator('[data-act=tilt]').filter({hasText:'2D'}).waitFor();
  await click('tilt');
  await click('layers');await value('layer','contours');await click('close');
  await click('locate');await click('fit');
  console.log('Offline launch, favorites, resort search, terrain and map tools passed.');
  await click('sample');
  await expectText('#timeline','Run 5');await expectText('#timeline','Near Kumme');await shot('replay');
  await page.click('#play');await page.waitForFunction(()=>Number(document.querySelector('#scrub').value)>0);
  await page.click('#play');await page.click('#heat');await page.locator('#heatScale').waitFor();
  await value('leg','1');await expectText('#play','Replay run');
  await click('allLegs');await expectText('#play','Replay day');
  const gpx=await receive('export');
  assert.match(gpx,/<trkpt/);
  await click('back');
  await click('logbook');await expectText('.empty','first day');
  await send('test.gpx',gpx);
  await click('confirmImport');
  await expectText('#timeline','Run 5');
  await value('leg','1');await page.selectOption('#correct','rest');
  await page.waitForFunction(()=>document.querySelector('#correct')?.value==='rest' && document.querySelectorAll('.leg-row .run').length===4);
  await click('edit');
  await page.fill('[name=title]','My <test> ski day');
  await page.fill('[name=notes]','Snow & sunshine');
  await submit();
  await expectText('.notes','Snow & sunshine');
  await click('logbook');await page.locator('.day-row').first().waitFor();
  await click('manual');
  await page.fill('[name=title]','Sölden');
  await page.fill('[name=runs]','12');await page.fill('[name=distance]','27.4');
  await page.fill('[name=vertical]','1973');await page.fill('[name=top]','48.6');await page.fill('[name=minutes]','133');
  await page.selectOption('[name=sport]','snowboard');await submit();
  await expectText('.manual','Sölden');
  await click('logbook');await page.locator('.day-row').first().waitFor();assert.equal(await page.locator('.day-row').count(),2);await shot('logbook');
  await click('stats');await expectText('.summary-block','16');await shot('stats');
  await page.selectOption('#sportFilter','snowboard');assert.equal(await page.locator('.bars button').count(),1);
  await page.selectOption('#sportFilter','all');
  await click('settings');await value('units','imperial');
  const backup=await receive('backup');
  assert.equal(JSON.parse(backup).sessions.length,2);
  await click('close');await expectText('.summary-block','mph');
  await click('logbook');await click('day');await click('delete');await click('confirmDelete');await page.locator('#sheet').waitFor({state:'hidden'});
  await send('restore.json',backup);
  await expectText('#sheet','1 already');
  await click('confirmImport');await click('logbook');await page.locator('.day-row').first().waitFor();
  assert.equal(await page.locator('.day-row').count(),2);
  await send('duplicate.gpx',gpx);
  await expectText('#sheet','0 new');await click('close');
  console.log('Replay, GPX, corrections, manual entries, filters, stats, units and merge restore passed.');
  await click('map');await value('sport','snowboard');await click('start');
  await expectText('#signal','Waiting for GPS');
  for (const [i,z] of [2400,2380,2360,2320,2300,2330,2350,2400].entries()) await fix(i,z);
  await page.waitForFunction(()=>document.querySelector('#liveStats')?.textContent.includes('Vertical328'));
  await shot('recording');
  await click('pause');await expectText('#signal','paused');
  await page.reload();await expectText('#signal','paused');await click('resume');await page.locator('[data-act=pause]').waitFor();
  for (let i=0;i<5;i++) await fix(22+i,2600-i*22,i===0?30000:0);
  await click('finish');
  await expectText('#sheet','Finish recording');
  await page.fill('[name=title]','GPS field test');
  await submit();
  await expectText('.detail-body','GPS field test');
  assert.equal(await page.locator('.leg-row .run').count(),2);
  const own=await receive('export');
  assert.equal(own.match(/<trkseg>/g).length,2);
  await click('map');await click('start');await expectText('#signal','Waiting for GPS');await fix(-1,0);await expectText('#signal','Location access is off');
  await click('finish');await click('discard');await click('confirmDiscard');
  await expectText('.panel','Start recording');
  console.log('GPS recording, pause, recovery, resume, save, segmented export, denial and discard passed.');
  await click('start');
  await expectText('#signal','Waiting for GPS');
  for(let i=0;i<5;i++) await fix(i,null);
  await click('finish');
  await expectText('#sheet','estimated from the terrain grid');
  await click('discard');await click('confirmDiscard');await expectText('.panel','Start recording');
  const second=await browser.newContext({viewport:{width:375,height:812}});
  const other=await second.newPage();
  other.setDefaultTimeout(7500);
  other.on('pageerror',err=>errors.push(err.message));
  await other.goto(root);await other.locator('.hero-title').waitFor();
  await other.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
  await second.setOffline(true);
  let photo;
  const add=async(p,id,name,share)=>{
    await p.locator('[data-act=addFriend]').click();
    if (share) {
      await p.locator('#qrImage').setInputFiles({name:'friend.png',mimeType:'image/png',buffer:photo});
      await p.waitForFunction(id=>document.querySelector('#friendCode').value===id,id);
    } else await p.fill('#friendCode',id);
    await p.fill('#newFriend input[name=name]',name);
    assert.equal(await p.isChecked('[name=share]'),false);
    if (share) await p.check('[name=share]');
    await p.locator('#newFriend [type=submit]').click();
    await p.locator('.contact').waitFor();
  };
  const getId=async p=>{
    await p.locator('[data-act=friends]:visible').click();
    await p.locator('[data-act=myId]').click();
    const id=await p.inputValue('#publicId');
    const {w,h,data}=await p.locator('#qrCode').evaluate(c=>({
      w:c.width,h:c.height,data:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data)
    }));
    assert.equal(jsQR(new Uint8ClampedArray(data),w,h)?.data,id);
    photo=Buffer.from(await p.locator('#qrCode').evaluate(c=>c.toDataURL().split(',')[1]),'base64');
    await p.locator('[data-act=close]').click();
    return id;
  };
  const ownId=await getId(page), peerId=await getId(other);
  assert.notEqual(ownId,peerId);
  await add(page,peerId,'Jo',true);await add(other,ownId,'Robin',false);
  const sealed=await receive('meshFile');
  for(const s of ['Snow & sunshine','My <test> ski day','GPS field test',ownId,peerId,'46.011']) assert.ok(!sealed.includes(s));
  const receiveMesh=async text=>{
    await other.locator('#friendFile').setInputFiles({name:'OpenSlopes-sync.json',buffer:Buffer.from(text),mimeType:'application/json'});
  };
  await receiveMesh(sealed);
  await other.locator('.friend-totals').waitFor();
  await other.locator('.contact').click();
  assert.equal(await other.locator('.shared').count(),3);
  assert.equal(await other.locator('[data-act=shareDays]').getAttribute('aria-checked'),'false');
  assert.equal(await other.locator('[data-act=friendMap]').count(),0);
  await other.locator('[data-act=close]').click();
  await other.reload();assert.equal(await getId(other),peerId);
  await other.locator('.friend-totals').waitFor();
  await click('peer');await click('shareDays');await click('close');
  await receiveMesh(await receive('meshFile'));
  await other.locator('.friend-totals').waitFor({state:'hidden'});
  await receiveMesh(sealed);
  await other.locator('#toast').filter({hasText:'No new update'}).waitFor();
  await other.locator('.contact').click();
  assert.equal(await other.locator('.shared').count(),0);
  await other.locator('[data-act=forget]').click();await other.locator('[data-act=doForget]').click();
  await other.locator('.no-peers').waitFor();
  await second.close();
  await click('settings');
  const afterFriends=await receive('backup');
  for (const id of [ownId,peerId,'friends','secretKey']) assert.ok(!afterFriends.includes(id));
  await click('close');await click('map');await expectText('.panel','Start recording');
  console.log('GPS elevation fallback, two offline identities, scannable QR, encrypted file sharing, persistence and revocation passed.');
  // This peer acts as an advertising phone. The web client still uses its
  // real device picker, GATT framing and encrypted update code.
  const phone=new FriendMesh();
  phone.add(ownId,'Web');
  const results=[];
  await page.exposeFunction('deliverPacket',packet=>{
    const result=phone.accept(packet);
    assert.ok(result);
    results.push({position:result.friend.position,days:result.friend.days});
    return phone.build();
  });
  await page.evaluate(([service,data])=>{
    Object.defineProperty(navigator,'bluetooth',{value:{
      async requestDevice({filters}) {
        if (filters[0].services[0]!==service) throw Error('Wrong service filter');
        let input='',reply='',offset=0,size=0;
        const characteristic={
          async writeValueWithResponse(b) {
            if (b[0]===0x50) {
              offset=(b[1]<<8)|b[2];size=b[3];return;
            }
            if (b[0]&1) input='';
            input+=new TextDecoder().decode(b.subarray(1));
            if (b[0]&2) reply=await window.deliverPacket(input);
          },
          async readValue() {
            const part=reply.slice(offset,offset+size);
            return new DataView(new Uint8Array([+(offset+part.length===reply.length),...new TextEncoder().encode(part)]).buffer);
          }
        };
        return {gatt:{
          disconnect(){},
          async connect(){return {async getPrimaryService(uuid){
            if (uuid!==service) throw Error('Wrong service');
            return {async getCharacteristic(id) {
              if(id!==data) throw Error('Wrong characteristic');
              return characteristic;
            }};
          }};}
        }};
      }
    },configurable:true});
  },[SERVICE,DATA]);
  await click('friends');await click('addFriend');
  await page.fill('#friendCode',phone.id);await page.fill('[name=name]','Blair');
  await page.check('[name=share]');await page.locator('#newFriend [type=submit]').click();
  await expectText('.contact','Blair');
  await click('map');await click('start');await expectText('#signal','Waiting for GPS');
  await fix(3,2150);await fix(4,2140);
  await click('friends');await click('nearby');await expectText('#toast','Synced with Blair');
  assert.equal(results[0].position,null);assert.equal(results[0].days.length,3);
  await value('peer','1');await click('sharePin');
  await page.locator('[data-act=sharePin][aria-checked=true]').waitFor();await click('close');
  await expectText('.outgoing','Sharing position');
  await click('nearby');await page.waitForFunction(()=>!document.querySelector('#sheet').open);
  await click('map');await expectText('#shareStatus','Blair');
  assert.ok(results[1].position && results[1].position[3]===5);
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(140);await shot('sharing');
  await click('stopSharing');await page.locator('#shareStatus').waitFor({state:'hidden'});
  await expectText('#signal','GPS');
  await click('friends');await click('nearby');await click('map');await expectText('#signal','GPS');
  assert.equal(results[2].position,null);
  assert.deepEqual(results[2].days,results[0].days);
  await click('finish');await click('discard');await click('confirmDiscard');
  await expectText('.panel','Start recording');
  console.log('Web Bluetooth simulation, explicit position sharing, visible consent and immediate stop with summaries preserved passed.');
  for (const [width,height] of [[320,568],[360,740],[390,844],[768,1024],[844,390],[1920,1080],[2560,1080]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(130);
    assert.ok(await page.locator('.panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'home overflow '+width);
    await shot('map-'+width);
    await click('sample');await expectText('#timeline','Run 5');
    assert.ok(await page.locator('.panel').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'replay overflow '+width);
    await shot('replay-'+width);
    if (width<520) {
      await click('fold');await page.waitForSelector('#mapView.folded');await click('fold');
      await click('logbook');await page.locator('.day-row').first().waitFor();await shot('logbook-'+width);
      await click('stats');await page.locator('.summary-block').waitFor();await shot('stats-'+width);
      await click('friends');await page.locator('.contact').first().waitFor();
      assert.equal(await page.locator('.contact').count(),2);await shot('friends-'+width);
      await click('map');
    } else await click('back');
    await expectText('.panel','Start recording');
  }
  console.log('Small phone, portrait, landscape, tablet, desktop and ultrawide layouts passed.');
  await context.setOffline(false);
  await page.goto(new URL('../dist/OpenSlopes.html',import.meta.url).href);
  await expectText('.name','Zermatt');await click('sample');await expectText('#timeline','Run 5');
  console.log('Standalone HTML launched from disk and replayed the sample.');
  assert.deepEqual(errors,[]);
} catch (error) {
  console.error(errors);
  console.error((await text('body')).slice(-1500));
  await shot('failure');
  throw error;
} finally {
  await browser.close();server.close();
}
