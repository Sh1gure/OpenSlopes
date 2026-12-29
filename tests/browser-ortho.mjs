import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
const cs=process.env.REVIEW_CS==='1';
await exercise(cs?'ortho-cs':'ortho',async({root,page,click,seen,shot})=>{
  const remote=[],images=[];
  page.on('request',req=>{
    if(req.url().endsWith('/maps/ortho-klinovec.gz'))images.push(req.url());
    if(!req.url().startsWith(new URL(root).origin+'/')&&req.url().startsWith('http'))remote.push(req.url());
  });
  if(process.env.TEST_SURVEY){
    const raster=gzipSync(await readFile(process.env.TEST_SURVEY));
    await page.route('**/maps/ortho-klinovec.gz',r=>r.fulfill({body:raster}));
  }
  await page.goto(root+'?resort=klinovec');
  await seen('Klínovec','.panel');
  const view=async name=>{
    await page.mouse.move(1,1);await page.waitForTimeout(600);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'layout '+name);
    await shot(name);
  };
  await click('layers');
  await seen(cs?'Letecký snímek':'Aerial photo');
  assert.equal(images.length,0);
  await click('layer','aerial');
  await page.locator('#sheet [data-value=aerial][aria-checked=true]').waitFor();
  await click('close');
  await seen('Ortofoto','#sourceLabel');
  await view('all');
  await click('browse');await page.fill('#trailQuery','Parezovka');
  await click('line');await seen('Pařezovka','.panel');await view('detail');
  await click('tilt');await page.locator('[data-act=tilt].blue').waitFor();
  await view('relief');await click('tilt');
  await page.setViewportSize({width:430,height:932});await view('phone');
  await click('deselect');await click('fit');await view('overview');
  await click('sample');await page.locator('#scrub').waitFor();await seen('Ortofoto','#sourceLabel');
  await page.locator('#scrub').press('End');await page.locator('#scrub').blur();await view('replay');
  await click('back');await click('areas');await page.fill('#areaQuery','Zermatt');await click('choose','fc76f378a2');
  await seen('Zermatt','.panel');await click('layers');
  assert.equal(await page.locator('#sheet [data-value=aerial]').count(),0);
  assert.doesNotMatch(await page.innerText('#sourceLabel'),/Ortofoto/);
  assert.equal(images.length,1);assert.deepEqual(remote,[]);
  console.log('Klínovec aerial layer, trail detail, tilted terrain, replay, mobile layout and release outside the survey passed.');
},{context:{locale:cs?'cs-CZ':'en-GB',viewport:{width:1440,height:950},timezoneId:'Europe/Prague'}});
