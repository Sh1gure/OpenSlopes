import {exercise} from './harness.mjs';
import {fullDay} from './piste.mjs';
import assert from 'node:assert/strict';

const {meta,points}=await fullDay(),i=points.findIndex(p=>p.break);
const f=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
const before=f.format(points[i-1].t),after=f.format(points[i].t);
const record={...meta,date:'2026-02-14',points,title:'Klínovec'};
const extra={...record,id:'gaps-only',title:'Two pages',points:points.slice(0,200).map((p,i)=>({...p,break:i>0&&i%13===0}))};
await exercise('gaps',async({start,page,click,seen,shot})=>{
  await start();
  page.setDefaultTimeout(25000);
  await page.evaluate(async rows=>{
    const db=await import('./app/storage.js'),{prepare}=await import('./app/transfer.js');
    await (await import('./app/atlas.js')).loadCatalog();
    await db.putSessions(rows.map(prepare));
  },[record,extra]);
  await page.reload();await page.locator('.name').waitFor();
  await click('logbook');await click('day',record.id);await seen('Pařezovka','#timeline');
  const gaps=page.locator('#gapList');
  assert.match(await gaps.innerText(),/Mezery v záznamu · 1/);
  assert.equal(await page.locator('.chart-gap').count(),1);
  await page.locator('#gapList').scrollIntoViewIfNeeded();
  await shot('day');await click('recordingGaps');await seen('00:40:01');await seen(before);await seen(after);
  await shot('gap');
  await click('gapPoint',i-1);assert.equal(await page.innerText('#stamp'),before);
  await page.keyboard.press('ArrowRight');assert.equal(await page.innerText('#stamp'),after);
  await click('recordingGaps');await click('gapPoint',i);
  assert.equal(await page.innerText('#stamp'),after);
  await page.keyboard.press('ArrowLeft');assert.equal(await page.innerText('#stamp'),before);
  await page.locator('#scrub').blur();await shot('before');
  for(const size of [{width:393,height:852},{width:320,height:599},{width:844,height:390},{width:1300,height:800}]){
    await page.setViewportSize(size);await click('runTable');
    const rows=page.locator('#runTable tbody tr');assert.equal(await rows.count(),48);
    await rows.last().locator('button').first().click();
    await page.waitForTimeout(540);
    assert.equal(await gaps.count(),0);
    assert.match(await page.innerText('.replay-leg'),/48.*Pařezovka/);
    await shot('replay-'+size.width);
    assert.ok(await page.locator('.chart-picker button').evaluateAll(nodes=>
      nodes.every(el=>el.clientWidth>=el.scrollWidth-1&&getComputedStyle(el).whiteSpace==='nowrap')));
    assert.ok(await page.locator('#play').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'Replay control must be on screen after choosing lap 48 on '+size.width);
    await click('allLegs');
  }
  await click('back');await click('day',extra.id);await click('recordingGaps');
  assert.equal(await page.locator('.gap-row').count(),12);
  await click('recordingGaps',12);
  assert.equal(await page.locator('.gap-row').count(),3);
  await click('recordingGaps',0);
  assert.equal(await page.locator('.gap-row').count(),12);
  console.log('Klínovec · 27,440 GPS fixes, a gap across lunch, both endpoints, keyboard replay, paginated gaps and run 48 passed.');
},{context:{viewport:{width:393,height:852},timezoneId:'America/New_York',locale:'cs-CZ'}});
