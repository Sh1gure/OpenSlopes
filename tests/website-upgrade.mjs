// After npm run build, run node tests/website-upgrade.mjs. Use an isolated
// browser profile with a cache-first tracker installed at the old root URL.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { publicServer } from '../relay/public.mjs';
import { FriendMesh } from '../web/app/mesh.js';
import { offer,linkFor } from '../web/app/post.js';

const script=await readFile('dist/site/sw.js','utf8');
const files=JSON.parse(script.match(/,files=(\[.*\]);/)[1]);
const oldFiles=files.filter(path=>!['./privacy.html','./tracker.html','./mountain.css','./app/resort.js'].includes(path));
const oldWorker=`
  const cacheName='openslopes-'+self.registration.scope+'-legacy';
  self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(${JSON.stringify(oldFiles)}))));
  self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
  self.addEventListener('fetch',e=>{
    if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;
    e.respondWith(caches.open(cacheName).then(async cache=>
      await cache.match(e.request,{ignoreSearch:true})||fetch(e.request)));
  });`;
let upgraded=false;
const site=publicServer({dir:process.env.SITE_DIR||'dist/site',fetcher:async()=>new Response('Unavailable',{status:503})});
const prior=process.env.PREVIOUS_SITE;
const actual=prior?publicServer({dir:prior}):null;
const previousScript=prior?await readFile(prior+'/sw.js','utf8'):null;
const server=createServer((req,res)=>{
  const path=req.url.split('?')[0];
  if(!upgraded&&actual){actual.emit('request',req,res);return;}
  if(!upgraded){
    if(path==='/sw.js'){
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
      return res.end(oldWorker);
    }
    if(path==='/'||path==='/index.html')req.url='/tracker.html';
  }
  site.emit('request',req,res);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const root='http://127.0.0.1:'+server.address().port+'/';
const legacy='openslopes-'+root+'-'+(previousScript?.match(/const version="([^"]+)"/)?.[1]||'legacy');
const other='openslopes-'+root+'other/-unrelated';
let browser;
try{
  browser=await chromium.launch();
  const context=await browser.newContext({locale:'en-US',serviceWorkers:'allow'});
  await context.route('https://**',route=>route.abort());
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(20000);
  page.on('pageerror',err=>errors.push(err.message));
  const click=name=>page.locator('[data-act="'+name+'"]:visible').first().click();
  const seen=(selector,text)=>page.locator(selector).filter({hasText:text}).first().waitFor();
  const identity=async()=>{
    await click('friends');await click('myId');
    const id=await page.inputValue('#publicId');
    await click('close');
    return id;
  };
  await page.goto(root+'?resort=klinovec');
  await seen('.name','Klínovec');
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  await page.evaluate(async key=>{await (await caches.open(key)).put('keep',new Response('intact'));},other);
  assert.ok((await page.evaluate(()=>caches.keys())).includes(legacy));
  await context.setOffline(true);
  assert.ok((await page.reload()).fromServiceWorker());
  await seen('.name','Klínovec');
  await click('favorite');
  await click('logbook');await click('manual');
  const title='Winter before the upgrade';
  for(const [name,value] of Object.entries({title,runs:'7',vertical:'1750',distance:'12',minutes:'124',top:'32'})){
    await page.fill('#editDay [name="'+name+'"]',value);
  }
  await page.locator('#editDay [type=submit]').click();
  await seen('.manual',title);
  const before=await identity();
  assert.ok(before);

  // Trigger the browser's normal update check while the old tracker is open.
  // The new worker must install completely before it takes over this tab.
  upgraded=true;
  await context.setOffline(false);
  await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready;
    const before=navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      window.upgraded=navigator.serviceWorker.controller!==before;
    },{once:true});
    await registration.update();
  });
  await page.waitForFunction(()=>window.upgraded===true);
  await page.waitForFunction(async key=>!(await caches.keys()).includes(key),legacy);
  assert.equal(await page.evaluate(async key=>(await (await caches.open(key)).match('keep'))?.text(),other),'intact');
  assert.ok((await page.reload()).fromServiceWorker());
  await seen('#cover','Klínovec');
  assert.equal(await page.locator('[data-act=start]').count(),0);
  await page.locator('#footer a[href="./tracker.html"]').waitFor();
  await context.setOffline(true);
  assert.ok((await page.reload()).fromServiceWorker());
  await seen('#cover','Klínovec');
  await page.locator('#footer a[href="./tracker.html"]').click();
  await seen('.name','Klínovec');
  assert.equal(await page.locator('[data-act=favorite]').getAttribute('aria-pressed'),'true');
  assert.equal(await identity(),before);
  await click('logbook');
  await seen('.day-row',title);
  assert.equal(await page.locator('.day-row').count(),1);

  // An old link must pass the invite to the tracker and remove it from the
  // address bar after opening the review sheet, without accepting it.
  const invite=offer(new FriendMesh(),'friend','Aneta');
  await page.goto(root+'#'+linkFor(invite).split('#')[1],{waitUntil:'commit'});
  await seen('#sheet[open]','Aneta');
  assert.ok((await page.innerText('#sheet')).includes(invite.host));
  assert.equal(page.url(),root+'tracker.html');
  assert.deepEqual(errors,[]);
  console.log('Legacy root upgraded to resort information. Offline tracker, day, favorite, ID, invitation and unrelated cache survived.');
}finally{
  await browser?.close();
  server.close();
}
