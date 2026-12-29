// Two isolated installations, real HTTP transport, simulated GPS and elapsed time.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';
import { relayServer } from '../relay/server.mjs';
import { FriendMesh } from '../web/app/mesh.js';
import { exchange } from '../web/app/internet.js';
import { serve } from '../tools/server.mjs';

await mkdir('test-results',{recursive:true});
const dir=await mkdtemp(join(tmpdir(),'os-browser-')), file=join(dir,'latest.json');
const token=randomBytes(32).toString('base64url');
const site=serve('dist/site'), relay=relayServer({token,file});
const start=server=>new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',
  ()=>resolve('http://127.0.0.1:'+server.address().port)));
const base=await start(site)+'/tracker.html', address=await start(relay);
const invite=address+'#'+token;
const browser=await chromium.launch();
const errors=[], traffic=[];
async function device(width,height,url=base) {
  const c=await browser.newContext({viewport:{width,height}});
  const p=await c.newPage();
  p.setDefaultTimeout(12000);
  p.on('pageerror',err=>errors.push(err.message));
  p.on('request',req=>{
    if(req.url().startsWith(address) && req.method()==='POST') {
      traffic.push({url:req.url(),body:req.postData(),ref:req.headers().referer});
    }
  });
  await p.addInitScript(()=>{
    const real=Date.now.bind(Date);
    Date.now=()=>real()+Number(localStorage.getItem('mock-time')||0);
    let watch;
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(fn){watch=fn;return 1;},
      clearWatch(){watch=null;}
    }});
    window.testFix=latitude=>{
      const timestamp=Date.now();
      watch({timestamp,coords:{latitude,longitude:7.75023,altitude:2110,accuracy:5,speed:5}});
      return timestamp;
    };
  });
  const click=a=>p.locator('[data-act="'+a+'"]:visible').first().click();
  const contains=(s,t)=>p.locator(s).filter({hasText:t}).first().waitFor();
  const capture=async name=>{
    await p.waitForTimeout(200);
    assert.ok(await p.evaluate(()=>['#page','#sheet'].every(s=>{
      const el=document.querySelector(s);
      return !el.clientWidth || el.scrollWidth<=el.clientWidth+1;
    })),'Horizontal overflow on '+name);
    await p.screenshot({path:'test-results/'+name+'.png'});
  };
  await p.goto(url);
  if(url===base) await p.waitForFunction(()=>navigator.serviceWorker.controller);
  await click('friends');await click('myId');
  const id=await p.inputValue('#publicId');await click('close');
  async function add(id,name) {
    await click('addFriend');
    await p.fill('#friendCode',id);await p.fill('[name=name]',name);
    await p.locator('#newFriend [type=submit]').click();
    await contains('.contact',name);
  }
  async function connect(test=false) {
    await click('internet');
    const submit=()=>p.locator('#connectRelay [type=submit]').click();
    if(test) {
      await p.fill('#invite','http://example.org#'+token);await submit();
      await contains('#formError','HTTPS');
      await p.fill('#invite',address+'#'+randomBytes(32).toString('base64url'));await submit();
      await contains('#formError','denied');
      await p.fill('#invite','');
      await p.locator('#formError').evaluate(el=>el.textContent='');
      await capture('internet-setup');
    }
    await p.fill('#invite',invite);
    await submit();
    await contains('.relay-state','Last sync');
    assert.ok(!(await p.locator('body').textContent()).includes(token));
    assert.equal(await p.locator('.outgoing').count(),0);
  }
  async function sync() {
    await click('syncOnline');
    await p.locator('[data-act=syncOnline]:enabled').waitFor();
  }
  async function reloadAt(delta) {
    await p.evaluate(ms=>localStorage.setItem('mock-time',String(ms)),delta);
    await p.reload();
    await click('friends');
    await p.locator('.contact').waitFor();
  }
  return {p,c,id,click,add,connect,sync,capture,contains,reloadAt};
}
const written=async n=>{
  for(let i=0;i<100;i++) {
    try {
      const row=JSON.parse(await readFile(file,'utf8'))[0];
      if(row?.t>=n) return row;
    } catch { /* pre-write */ }
    await new Promise(resolve=>setTimeout(resolve,80));
  }
  throw Error('No current pin written.');
};
try {
  const a=await device(1280,800),b=await device(390,844);
  await a.add(b.id,'Maya');await b.add(a.id,'Finn');
  await a.connect(true);await b.connect();
  await a.click('map');await a.click('start');await a.contains('#signal','Waiting for GPS');
  const fix=async lat=>a.p.evaluate(n=>window.testFix(n),lat);
  const t=await fix(46.01502);
  await a.contains('#signal','GPS ±');
  await a.click('friends');await a.sync();
  assert.ok(traffic.every(row=>!JSON.parse(row.body).write.length));
  await a.click('peer');
  assert.equal(await a.p.locator('[data-act=sharePin]').getAttribute('aria-checked'),'false');
  await a.click('sharePin');await a.p.locator('[data-act=sharePin][aria-checked=true]').waitFor();
  await a.click('close');await a.capture('internet-sending');
  const first=await written(t);
  assert.equal(first.t,t);
  await b.sync();await b.contains('.contact','Recent');
  const instant=await b.p.locator('.pin-badge').getAttribute('datetime');
  assert.equal(Date.parse(instant),t);
  await b.click('peer');await b.contains('.friend-pin','Recent');
  await b.capture('internet-received');
  await b.click('friendMap');await b.p.waitForTimeout(400);
  await b.capture('internet-map');
  await b.c.setOffline(true);
  await b.reloadAt(14*60000);
  await b.contains('.contact','Last known');
  await b.contains('.relay-state','unreachable');
  assert.equal(await b.p.locator('.pin-badge').getAttribute('datetime'),instant);
  await b.capture('internet-offline');
  await b.click('peer');await b.contains('.friend-pin','14 min ago');
  await b.capture('internet-stale');
  await b.click('friendMap');await b.p.waitForTimeout(500);
  await b.capture('internet-stale-map');
  // The amber label above the centered map pin opens its contact card.
  await b.p.mouse.click(195,229);await b.contains('.friend-pin','Last known');
  await b.click('close');
  await b.reloadAt(3600000);
  assert.equal(await b.p.locator('.pin-badge').count(),0);
  await b.c.setOffline(false);
  await b.reloadAt(0);await b.sync();
  assert.equal(await b.p.locator('.pin-badge').count(),0);
  const t2=await fix(46.01503);
  await a.sync();await written(t2);await b.sync();await b.contains('.contact','Recent');
  await b.click('peer');await b.click('clearPin');
  await b.p.locator('.friend-pin').waitFor({state:'hidden'});
  await b.click('close');await b.sync();await b.reloadAt(0);
  await b.sync();assert.equal(await b.p.locator('.pin-badge').count(),0);
  const t3=await fix(46.01505);
  await a.sync();await written(t3);await b.sync();await b.contains('.contact','Recent');
  await a.c.setOffline(true);await a.click('map');await a.click('stopSharing');
  await a.p.locator('#shareStatus').waitFor({state:'hidden'});
  await a.click('friends');await a.contains('.internet','Waiting to remove');
  await b.sync();assert.equal(await b.p.locator('.pin-badge').count(),1);
  await a.c.setOffline(false);await a.sync();await written(t3+1);
  await b.sync();await b.p.locator('.pin-badge').waitFor({state:'hidden'});
  assert.equal(await a.p.locator('.outgoing').count(),0);
  for (const width of [320,360,768,1024,1440]) {
    await b.p.setViewportSize({width,height:width===320?568:844});
    await b.capture('relay-'+width);
  }
  await a.click('peer');await a.click('sharePin');await a.click('close');
  await a.click('map');const t4=await fix(46.01506);
  await a.p.waitForTimeout(150);
  await a.click('friends');await a.sync();await written(t4);await b.sync();await b.contains('.contact','Recent');
  await a.click('map');await a.click('pause');await written(t4+1);
  await b.sync();await b.p.locator('.pin-badge').waitFor({state:'hidden'});
  await b.click('internet');await b.click('disconnect');await b.contains('.internet','Connect a relay');
  await b.reloadAt(0);await b.contains('.internet','Connect a relay');
  const local=await device(1280,800,new URL('../dist/OpenSlopes.html',import.meta.url).href);
  const peer=new FriendMesh(),dest=peer.add(local.id,'Desktop');
  const point={t:Date.now(),lat:46.0152,lon:7.75023,acc:6};
  peer.grant(dest,'test',true,point);
  await exchange({origin:address,token},peer.internetBatch(point,'test'));
  await local.add(peer.id,'Erin');await local.connect();await local.sync();
  await local.contains('.contact','Recent');
  assert.equal(Date.parse(await local.p.locator('.pin-badge').getAttribute('datetime')),point.t);
  assert.deepEqual(errors,[]);
  for (const request of traffic) {
    assert.equal(request.url,address+'/v1/sync');
    assert.equal(request.ref||'','');
    for(const secret of [a.id,b.id,token,'46.015','7.75023','Maya','Finn','altitude'])
      assert.ok(!request.body.includes(secret));
  }
  console.log('Two devices and standalone HTML passed relay permission, tappable map, original time, offline cold start, expiry, clear, fresh fix, queued stop, pause and disconnect.');
} finally {
  await browser.close();relay.close();site.close();await rm(dir,{recursive:true});
}
