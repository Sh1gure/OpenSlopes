import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
await exercise('display',async a=>{
  const {root,click,seen,page,shot,submit}=a;
  await page.addInitScript(()=>{
    let watch;
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(ok){watch=ok;return 1;},clearWatch(){watch=null;},
      getCurrentPosition(ok){ok({timestamp:Date.now(),coords:{latitude:50.39632,longitude:12.96905,accuracy:4,altitude:1237}});}
    }});
    window.postTrail=()=>{
      const now=Date.now.bind(Date),at=now();
      Date.now=()=>now()+58000;
      for(let i=0;i<30;i++)watch({timestamp:at+i*2000,coords:{latitude:50.39632+i*.000079,longitude:12.96905+i*.00006,accuracy:4,altitude:1237-i*2.9,speed:5}});
    };
    Object.defineProperty(window,'viewport',{value:{segments:null}});
    window.posture=mode=>{
      const w=innerWidth,h=innerHeight;
      window.viewport.segments=mode==='book'?[new DOMRect(0,0,w/2-9,h),new DOMRect(w/2+9,0,w/2-9,h)]:
        mode==='table'?[new DOMRect(0,0,w,h/2-9),new DOMRect(0,h/2+9,w,h/2-9)]:null;
      window.dispatchEvent(new Event('resize'));
    };
  });
  const size=async(width,height,fold='')=>{
    await page.setViewportSize({width,height});
    await page.evaluate(f=>window.posture(f),fold);await page.waitForTimeout(230);
  };
  const verify=async(key)=>{
    const issues=await page.evaluate(()=>{
      const broken=[];
      for(const q of ['.panel','#sheet[open]','#bar','#mobileNav']){
        const el=document.querySelector(q);
        if(!el||!el.offsetHeight)continue;
        if(el.scrollWidth>el.clientWidth+3)broken.push(q+' overflows '+(el.scrollWidth-el.clientWidth));
        const r=el.getBoundingClientRect();
        if(r.right>innerWidth+2||r.left< -2||r.bottom>innerHeight+2||r.top< -2)broken.push(q+' outside');
      }
      const hinge=window.viewport?.segments;
      for(const el of document.querySelectorAll('#mapUI .panel,#bar button,#controls button,#sheet[open],#resortSearch,#compass')){
        if(!el.offsetHeight||!hinge)continue;
        const b=el.getBoundingClientRect();
        if(!hinge.some(h=>b.left>=h.left-1&&b.right<=h.right+1&&b.top>=h.top-1&&b.bottom<=h.bottom+1))broken.push('crosses hinge '+(el.id||el.className||el.dataset.act));
      }
      return broken;
    });
    await shot(key);
    if(issues.length)console.log(key,issues);
    failures.push(...issues.map(s=>key+' '+s));
  };
  const failures=[];
  await page.setViewportSize({width:393,height:852});
  await page.goto(root+'?resort=klinovec');await seen('Klínovec','.panel');
  await click('settings');await click('appearance');await page.selectOption('#appTheme','dark');await submit();
  await page.locator('#sheet').waitFor({state:'hidden'});await page.locator('#toast.show').waitFor({state:'hidden'});await verify('dark');
  await click('start');await seen('Recording','.status');await page.evaluate(()=>window.postTrail());
  await page.waitForTimeout(1200);await verify('live');
  await page.locator('.live-readout [data-act=fold]').click();await verify('compact');
  await page.locator('#miniLive [data-act=miniPause]').click();await seen('Paused','#miniTime');await verify('paused');
  await page.locator('#miniLive [data-act=miniResume]').click();
  await page.locator('#miniLive [data-act=fold]').click();
  for(const [w,h,mode] of [[844,390,''],[640,360,''],[1024,768,''],[856,880,'book'],[735,940,'table'],[320,600,'']]){
    await size(w,h,mode);await verify(mode||'live-'+w);
  }
  await size(393,852);await click('settings');await click('appearance');await page.check('#gloves');await page.check('#strongContrast');await page.selectOption('#typeSize','largest');
  await submit();await page.locator('#sheet').waitFor({state:'hidden'});
  await verify('large');await click('settings');await verify('settings');await click('close');
  await page.locator('.live-readout [data-act=fold]').click();await verify('large-mini');
  await page.locator('#miniLive [data-act=fold]').click();await click('finish');
  await page.locator('#editDay [type=submit]').click();await page.locator('.detail-body').waitFor();
  await verify('large-day');
  await click('map');await verify('large-home');await size(320,601);await verify('narrow');
  await size(852,393);await verify('wide');await size(856,880,'book');await verify('book-home');
  await click('settings');await verify('book-settings');await click('close');
  assert.deepEqual(failures,[]);
  console.log('Klínovec recording panel, map controls, compact pause and resume, contrast, text, glove sizes and simulated dual-segment layouts passed.');
});
