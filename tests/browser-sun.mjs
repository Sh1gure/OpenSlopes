import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
const cs=process.env.REVIEW_CS==='1';
await exercise(cs?'sun-cs':'sun',async({root,page,click,seen,shot,submit})=>{
  const remote=[];
  page.on('request',req=>{if(!req.url().startsWith(new URL(root).origin+'/')&&req.url().startsWith('http'))remote.push(req.url());});
  await page.goto(root+'?resort=klinovec');
  await seen('Klínovec','.panel');await click('layers');await click('sunSimulator');
  await seen('Europe/Prague');assert.equal(await page.inputValue('#sunZone'),'auto');
  await page.fill('#sunDate','2026-03-29');await page.fill('#sunTime','02:15');await submit();
  await seen(cs?'změně času':'skipped','#formError');
  await page.fill('#sunTime','09:30');await submit();await seen('09:30 UTC+2','#sunMoment');
  assert.equal(await page.getAttribute('#sunSlider','max'),'91');
  await click('sunDay','-1');await seen('09:30 UTC+1','#sunMoment');
  assert.equal(await page.getAttribute('#sunSlider','max'),'95');
  await click('sunSimulator');await page.fill('#sunDate','2026-10-25');await page.fill('#sunTime','02:30');await submit();
  await seen('02:30 UTC+2','#sunMoment');
  assert.equal(await page.getAttribute('#sunSlider','max'),'99');
  const move=value=>page.locator('#sunSlider').evaluate((o,v)=>{o.value=v;o.dispatchEvent(new Event('input',{bubbles:true}));},value);
  await move(14);await seen('02:30 UTC+1','#sunMoment');
  await click('sunSimulator');await page.fill('#sunDate','2026-12-28');await page.fill('#sunTime','08:45');await submit();
  const view=async name=>{
    await page.mouse.move(1,1);await page.waitForTimeout(500);
    const issues=await page.evaluate(()=>{
      const bar=document.querySelector('#sunBar'),r=bar.getBoundingClientRect(),bad=[];
      for(const q of ['#resortSearch','#compass','#controls','.panel']){
        const el=document.querySelector(q);
        if(!el||!el.offsetHeight)continue;
        const b=el.getBoundingClientRect();
        if(Math.max(b.left,r.left)<Math.min(b.right,r.right)&&Math.max(b.top,r.top)<Math.min(b.bottom,r.bottom))bad.push(q);
      }
      if(bar.scrollWidth>bar.clientWidth+1||r.left<0||r.right>innerWidth)bad.push('overflow');
      return bad;
    });
    assert.deepEqual(issues,[],name);
    await shot(name);
  };
  await seen('08:45 UTC+1','#sunMoment');await view('morning');
  await move(51);await seen('12:45 UTC+1','#sunMoment');await view('noon');
  await page.locator('#map').click({position:{x:910,y:450}});await seen('12:45 UTC+1');
  await seen(cs?'První':'First sunlight');await shot('point');await click('close');
  for(const [width,height] of [[820,930],[844,390],[393,852],[320,599]]){
    await page.setViewportSize({width,height});await view('width-'+width);
  }
  await click('sunOff');await page.locator('#sunBar').waitFor({state:'hidden'});
  assert.deepEqual(remote,[]);
  console.log('Klínovec local sun model, March gap, October repeated hour, point values, phone and landscape layouts passed.');
},{context:{locale:cs?'cs-CZ':'en-GB',viewport:{width:1440,height:950},timezoneId:'America/New_York'}});
