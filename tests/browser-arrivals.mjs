import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
await exercise('meet',async a=>{
  const {root,create}=a;
  for(const lng of ['cs','en']){
    const {page,click,seen,shot}=await create({locale:lng==='cs'?'cs-CZ':'en-GB',viewport:{width:393,height:852}});
    const web=[];
    page.on('request',req=>{if(/^https?:/.test(req.url())&&!req.url().startsWith(new URL(root).origin+'/'))web.push(req.url());});
    const capture=async name=>{
      await page.mouse.move(1,1);await page.waitForTimeout(430);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
        (!document.querySelector('#sheet[open]')||document.getElementById('sheet').scrollWidth<=document.getElementById('sheet').clientWidth+1)),name);
      if(name==='park'||name==='summit'||name.startsWith('compact-')){
        const button=page.locator('#meetingLabel');
        await button.waitFor();
        assert.equal(await button.evaluate(el=>{
          const b=el.getBoundingClientRect();
          return [...document.querySelectorAll('#sourceLabel,#credits button,#resortSearch,#controls .tool-group,#compass,#scale,.panel')].some(other=>{
            const r=other.getBoundingClientRect();
            return r.width&&r.height&&b.right>r.left&&b.bottom>r.top&&b.left<r.right&&b.top<r.bottom;
          });
        }),false,'Meeting label overlaps a control');
      }
      await shot(lng+'-'+name);
    };
    await page.goto(root+'?resort=klinovec');
    await seen('Klínovec','.panel');
    await click('guide');await seen('Klínovec');await capture('guide');
    await click('arrivals');await seen('Dětský park u Huga');
    assert.equal(await page.locator('#sheet [data-act=meeting]').count(),4);
    assert.equal(await page.locator('#sheet [data-act=parking]').count(),3);
    await capture('meeting');
    await page.setViewportSize({width:320,height:602});await capture('small');
    await page.setViewportSize({width:393,height:852});
    for(const n of [1,2,3,4]){
      await click('meeting',n);
      await seen(lng==='cs'?'Poloha je orientační':'Approximate area only');
      assert.equal(await page.locator('#sheet [data-act=link][data-value^="https://mapy.cz/s/"]').count(),1);
      await click('arrivals');
    }
    await click('parking',1);await seen('P4 · P5');await seen('Mapy.com Express');await capture('base');
    await click('close');
    await click('layers');await click('layer','aerial');
    await page.locator('[data-act=layer][data-value=aerial]:enabled').waitFor();
    await click('close');
    await click('areas');await page.fill('#areaQuery','p5 Klinovec');
    await page.locator('[data-act=searchHit]').filter({hasText:'P4 · P5'}).click();
    await seen('Jáchymov');await click('meeting',1);await click('showPoi');await capture('park');
    await page.locator('#meetingLabel').press('Enter');await click('clearMeeting');
    await page.locator('#meetingLabel').waitFor({state:'hidden'});
    await click('areas');await page.fill('#areaQuery','sraz 3 klinovec');
    await page.locator('[data-act=searchHit]').filter({hasText:'horní stanice'}).click();
    await seen('Dámská');await click('showPoi');await capture('summit');
    await page.setViewportSize({width:375,height:720});await capture('summit');
    await page.setViewportSize({width:393,height:852});await capture('summit');
    await page.click('#meetingLabel');await click('clearMeeting');
    for(const height of [520,599]){
      await page.setViewportSize({width:320,height});
      for(const n of [1,2,3,4]){
        await click('guide');await click('arrivals');await click('meeting',n);await click('showPoi');
        await capture('compact-'+height+'-'+n);
        const label=page.locator('#meetingLabel');
        assert.equal(await label.getAttribute('data-value'),String(n));
        assert.match(await label.getAttribute('aria-label'),new RegExp(String(n)));
        await click('fold');
        await capture('compact-panel-'+height+'-'+n);
        assert.ok(await page.locator('[data-act=start]').first().evaluate(el=>{
          const b=el.getBoundingClientRect();
          return b.height>=44&&b.bottom<=document.querySelector('.panel').getBoundingClientRect().bottom+1;
        }),'Start button needs to stay above the bottom navigation');
        await label.click();await click('clearMeeting');
      }
    }
    await page.setViewportSize({width:393,height:852});
    await click('guide');await click('amenities');await page.fill('#poiQuery','ski school');
    assert.equal(await page.locator('#amenities [data-act=poi]').filter({hasText:'Dámská'}).count(),2);
    await click('close');
    await click('guide');await click('browse');await click('oreLine','12');
    await seen(lng==='cs'?'Chybí ověřená trasa. Polohu zkontrolujte na mapě areálu.':'No verified map line');
    await click('meeting',1);await seen('Dětský park u Huga');await click('close');
    await click('browse');await click('oreLine','7');await click('oreLine','F');await seen('MiniAreál','.panel');
    await click('deselect');await click('browse');await page.locator('#filter button').last().click();
    await click('oreLine','T');await seen('MAX');await click('oreLine','D');await seen('Dámská','.panel');
    assert.deepEqual(web,[]);
    console.log(lng,'· Four meeting areas, three parking groups, search, untraced lift references and no network requests passed.');
  }
});
