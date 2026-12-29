import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
await mkdir('test-results',{recursive:true});
const browser=await chromium.launch();
const sizes=process.argv.slice(2);
try {
  for (const size of (sizes.length?sizes:['1440x900','390x844'])) {
    const [width,height]=size.split('x').map(Number);
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    page.on('console',m=>{if(m.type()!=='log') console.log(m.text().slice(0,600));});
    page.on('pageerror',m=>console.error(m));
    const time=Date.now();
    await page.goto(process.env.URL||'http://127.0.0.1:4173');
    await page.waitForSelector('.panel',{timeout:10000});
    console.log(size,'first render', Date.now()-time,'ms');
    const actions=process.env.ACTIONS;
    if (actions) for (const action of actions.split(',')) {
      await page.locator('[data-act="'+action+'"]:visible').first().click({timeout:4000});
      await page.waitForTimeout(280);
    }
    await page.waitForTimeout(240);
    await page.screenshot({path:'test-results/'+(process.env.TAG||'home')+size+'.png'});
    await page.close();
  }
} finally { await browser.close(); }
