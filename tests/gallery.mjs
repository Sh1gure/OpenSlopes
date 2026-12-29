import {engine,reviewFile,suffix} from './review-browser.mjs';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await engine.launch();
const base=reviewFile('Klinovec-screens.html');
await mkdir('test-results',{recursive:true});
try{
  const c=await browser.newContext({viewport:{width:1440,height:950},locale:'en-GB',timezoneId:'America/New_York'});
  await c.setOffline(true);
  const errors=[],network=[];
  c.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  c.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url());});
  const p=await c.newPage();
  const shot=async label=>{await p.evaluate(()=>document.fonts.ready);await p.mouse.move(1,1);await p.screenshot({path:'test-results/gallery-'+suffix+label+'.png',fullPage:true});};
  const check=async()=>{
    await p.locator('#shot').evaluate(el=>el.decode());
    const state=await p.evaluate(()=>{
      const photo=document.getElementById('shot'),fig=photo.closest('figure').getBoundingClientRect(),box=photo.getBoundingClientRect();
      const wide=Array.from(document.querySelectorAll('body *')).filter(x=>x.offsetHeight&&(x.getBoundingClientRect().right>innerWidth+1||x.scrollWidth>x.clientWidth+1)&&!x.matches('nav button')).map(x=>[x.id||x.nodeName,x.clientWidth,x.scrollWidth,Math.round(x.getBoundingClientRect().right)]);
      return {id:photo.dataset.scene,w:innerWidth,wide,alt:photo.alt,overflow:document.documentElement.scrollWidth>innerWidth,
        clipped:box.left<fig.left-1||box.right>fig.right+1||box.top<fig.top-1||box.bottom>fig.bottom+1};
    });
    assert.ok(!state.overflow&&!state.clipped&&state.alt.length>25,JSON.stringify(state));
    return state.id;
  };
  await p.goto(base);
  await shot('desktop');
  const ids=new Set();
  for(let i=0;i<35;i++){
    ids.add(await check());
    await p.keyboard.press('ArrowRight');
  }
  assert.equal(ids.size,35);
  assert.equal(await check(),'aerial');
  await p.click('#picture');
  await p.locator('dialog[open] img').evaluate(el=>el.decode());
  await p.keyboard.press('Escape');
  await p.locator('dialog').waitFor({state:'hidden'});
  await p.click('#cs');await p.click('#next');
  assert.equal(await check(),'cs-aerial');
  assert.match(await p.innerText('#title'),/propojené/);
  await shot('tall');
  for(const [width,height] of [[1440,770],[1000,834],[840,410],[820,1180],[393,852],[320,599]]){
    await p.setViewportSize({width,height});
    await p.emulateMedia({colorScheme:width===820?'dark':'light'});
    await check();await shot('cs-'+width);
    await p.click('#next');await check();await shot('w-'+width);await p.click('#prev');
    await p.getByRole('button',{name:'Přátelé',exact:true}).click();
    assert.equal(await check(),'iphone-friend');
    await p.locator('#list button').nth(4).click();
    assert.equal(await check(),'iphone-last-known');
    await shot('friends-'+width);
    await p.click('#next');assert.equal(await check(),'iphone-expired');
    await p.locator('nav button').last().click();await check();
    await p.locator('nav button').first().click();await p.click('#next');
  }
  assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
  console.log('Thirty-five captures, English and Czech captions, keyboard, full size, light, dark and narrow screen layouts passed.');
  if(!process.env.LAYOUT_ONLY){
    for(const [name,query] of [['aerial','#sourceLabel:has-text("Ortofoto")'],['cs-aerial-parezovka','.panel .trail-extra'],['cs-directory','#oreCount'],['cs-meeting','.kl-meet'],['cs-hugo','#meetingLabel[data-value="1"]'],['cs-meet-summit','#meetingLabel[data-value="3"]'],['status','#conditionsHome'],['cs-sun-noon','#sunZone'],['replay','#scrub'],['peak','.replay-leg:has-text("Pařezovka")'],['cs-runs-phone','#runTable tbody tr:first-child'],['cs-compare-map','#raceViews button:first-child[aria-pressed=true]'],['cs-compare','#raceViews button:last-child[aria-pressed=true]']]){
      await p.goto(base+'#'+name);await p.reload();
      assert.equal(await check(),name);
      await p.locator('#jump').click();
      await p.locator(query).waitFor({timeout:18000});
      if(name==='cs-aerial-parezovka')assert.match(await p.innerText('.panel'),/Pařezovka/);
      if(name==='aerial')assert.match(await p.innerText('#sourceLabel'),/Ortofoto/);
    }
    assert.deepEqual(network,[]);assert.deepEqual(errors,[]);
    console.log('Gallery opens the map, selected trail, directory, conditions, sunlight and sample from disk without a network.');
  }
}finally{await browser.close();}
