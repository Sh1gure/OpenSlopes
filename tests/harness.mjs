import { chromium } from 'playwright';
import { mkdir,readFile } from 'node:fs/promises';
import { serve } from '../tools/server.mjs';
import assert from 'node:assert/strict';
export async function exercise(name,run,options={}){
  await mkdir('test-results',{recursive:true});
  const server=serve(options.dist?'dist/site':'web');
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const root='http://127.0.0.1:'+server.address().port+'/tracker.html';
  const browser=await chromium.launch();
  const errors=[];
  async function create(opts={}){
    const context=await browser.newContext({viewport:{width:1250,height:840},acceptDownloads:true,serviceWorkers:'block',...opts});
    const page=await context.newPage();
    page.setDefaultTimeout(11000);
    page.on('pageerror',err=>errors.push(err.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    const start=async()=>{await page.goto(root);await page.locator('.name').waitFor();};
    const click=async(key,value)=>{
      const sel='[data-act="'+key+'"]'+(value==null?'':'[data-value="'+value+'"]')+':visible';
      const modal=page.locator('#sheet[open] '+sel);
      await (await modal.count()?modal:page.locator(sel)).first().click();
    };
    const seen=(t,s='#sheet')=>page.locator(s).filter({hasText:t}).first().waitFor();
    const shot=async n=>{
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await page.screenshot({path:'test-results/'+name+'-'+n+'.png',animations:'disabled'});
    };
    const submit=()=>page.locator('#osForm [type=submit]').click();
    const receive=async fn=>{
      const [dl]=await Promise.all([page.waitForEvent('download'),fn()]);
      return {data:await readFile(await dl.path()),name:dl.suggestedFilename()};
    };
    const upload=async(fn,name,data,mimeType='application/json')=>{
      const [file]=await Promise.all([page.waitForEvent('filechooser'),fn()]);
      await file.setFiles({name,buffer:Buffer.from(data),mimeType});
    };
    return {start,context,page,click,seen,shot,submit,receive,upload};
  }
  const main=await create(options.context);
  try{
    await run({...main,root,create,errors});
    assert.deepEqual(errors,[]);
  }catch(e){
    for(const c of browser.contexts())for(const p of c.pages()){
      if(p.isClosed())continue;
      console.log(await p.locator('body').innerText().then(s=>s.slice(-660)).catch(()=>''),errors);
      await p.screenshot({path:'test-results/'+name+'-error.png'}).catch(()=>{});
    }
    throw e;
  }finally{await browser.close();server.close();}
}
