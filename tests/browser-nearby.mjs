// Real group relay, two languages, simulated first fixes on either side of the border.
import {exercise} from './harness.mjs';
import {randomBytes} from 'node:crypto';
import {relayServer} from '../relay/server.mjs';
import assert from 'node:assert/strict';
const token=randomBytes(32).toString('base64url'),server=relayServer({token});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const host='http://127.0.0.1:'+server.address().port;
const requests=[];
const kl=[50.39950,12.95402],near=[50.39962,12.95658],de=[50.42833,12.95626];
async function prepare(d,root,cs){
  const {click,page,seen,submit}=d;
  await page.addInitScript(()=>{
    let watcher;
    window.alerts=[];
    window.Notification=class {
      static permission='granted';
      constructor(title,data){window.alerts.push(data.body);}
    };
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(ok){watcher=ok;return 1},clearWatch(){watcher=null}
    }});
    window.postPosition=([latitude,longitude])=>{
      const timestamp=Date.now();
      watcher({timestamp,coords:{latitude,longitude,altitude:1150,accuracy:3,speed:3}});
      return timestamp;
    };
  });
  page.on('request',req=>{
    if(req.url().startsWith(host+'/')&&req.method()==='POST')requests.push([req.url().split('/').at(-1),req.postData()]);
  });
  await page.goto(root+'?resort=klinovec');await seen('Klínovec','.panel');
  await click('friends');await click('myId');
  d.id=await page.inputValue('#publicId');await click('close');
  d.add=async(id,name)=>{
    await click('addFriend');await page.fill('#friendCode',id);await page.fill('[name=name]',name);
    await page.locator('#newFriend [type=submit]').click();await seen(name,'.contact');
    await click('internet');await page.fill('#invite',host+'#'+token);
    await page.locator('#connectRelay [type=submit]').click();await seen(cs?'Poslední synchronizace':'Last sync','.relay-state');
    await click('peer');await click('sharing');
    await page.check('#sameArea');await submit();await seen(cs?'Pro pravidlo':'Enable check-ins','#formError');
    await page.check('#broadcast');await page.check('#arrival');await page.check('#allowExchange');
    await submit();await seen(cs?'Sdílet moji polohu':'Share my position');
    assert.equal(await page.getAttribute('#sheet [data-act=sharePin]','aria-checked'),'false');
    await click('close');
  };
  d.ride=async point=>{
    await click('map');await click('start');await seen(cs?'Čekám na GPS':'Waiting for GPS','#signal');
    d.time=await page.evaluate(p=>window.postPosition(p),point);
    await seen('GPS ±','#signal');await page.waitForTimeout(300);
    await click('friends');
  };
  d.end=async()=>{
    await click('map');await click('finish');await click('discard');await click('confirmDiscard');
    await page.locator('[data-act=start]').waitFor();await click('friends');
  };
  d.sync=async()=>{
    await click('syncOnline');await page.locator('[data-act=syncOnline]:enabled').waitFor();
    await page.waitForTimeout(220);
  };
}
try{
await exercise('nearby',async a=>{
  const b=await a.create({locale:'cs-CZ',timezoneId:'Europe/Prague',viewport:{width:393,height:852}});
  const devices=[a,b];
  await prepare(a,a.root,false);await prepare(b,a.root,true);
  await a.add(b.id,'Eliška');await b.add(a.id,'Matěj');
  await a.ride(kl);await b.ride(de);
  async function exchange(){for(const d of [b,a,b,a])await d.sync();}
  const writes=()=>requests.filter(([key])=>key==='sync').flatMap(([,s])=>JSON.parse(s).write);
  await exchange();
  await a.click('peer');await a.click('sharing');await a.seen('Fichtelberg');await a.seen('Klínovec');
  await a.click('close');await a.click('peer');await a.click('sharePin');
  await a.page.locator('[data-act=sharePin][aria-checked=true]').waitFor();
  await a.seen('waiting for a match');await a.click('close');await exchange();
  assert.equal(writes().length,0,'no location with different resorts');
  assert.equal(await b.page.locator('.pin-badge').count(),0);
  await b.end();await b.ride(near);await exchange();
  for(const d of devices)await d.sync();
  await b.page.locator('.pin-badge').waitFor();
  assert.equal(Date.parse(await b.page.getAttribute('.pin-badge','datetime')),a.time);
  assert.ok(writes().length>0);
  assert.ok(requests.every(([,data])=>!['50.3995','12.954','Eliška','Klínovec','bcdeff232b','Fichtelberg',a.id,b.id].some(t=>data.includes(t))));
  for(const d of devices)assert.equal((await d.page.evaluate(()=>window.alerts)).filter(s=>s.includes('Klínovec')).length,1);
  await b.click('peer');await b.seen('Stejný areál potvrzen');await b.seen('Rondo','.friend-pin');
  assert.equal(await b.page.locator('#sheetTitle').innerText(),'Matěj');
  await b.page.waitForTimeout(3800);await b.shot('cz-profile');
  await b.click('friendMap');await b.page.waitForTimeout(500);await b.shot('cz-map');
  const badge=b.page.getByRole('button',{name:/Matěj.*Nedávná/});
  await badge.press('Enter');
  await b.seen('Rondo','.friend-pin');
  assert.equal(await b.page.locator('#sheetTitle').innerText(),'Matěj');
  await b.click('close');
  await b.click('friends');await a.click('map');await a.click('pause');await a.click('friends');
  await exchange();await b.page.locator('.pin-badge').waitFor({state:'hidden'});
  assert.equal(await b.page.locator('#friendLabels button').count(),0,'no stale button in hidden map');
  await b.click('map');await b.page.waitForTimeout(300);
  assert.equal(await b.page.locator('#friendLabels button').count(),0);
  await a.click('map');await a.click('resume');await a.click('friends');await a.click('peer');
  assert.equal(await a.page.getAttribute('#sheet [data-act=sharePin]','aria-checked'),'false');
  console.log('Klínovec / Fichtelberg two-language relay · different-resort block, opt-in pin, GPS time, one arrival each, nearby trail, pause withdrawal and no automatic restart passed.');
},{context:{locale:'en-GB',timezoneId:'Europe/Prague'}});
}finally{server.close();}
