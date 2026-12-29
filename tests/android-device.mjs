// Connect only to an Android emulator running our own debug build. Use a
// fresh disposable AVD. Never run these tests against personal data.
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
import {setTimeout as wait} from 'node:timers/promises';

export const app='org.openslopes.app';
export async function connect(serial){
  assert.match(serial,/^emulator-\d+$/);
  const exec=(...args)=>execFileSync(process.env.ADB||'adb',['-s',serial,...args],{maxBuffer:10e6});
  const adb=(...args)=>exec(...args).toString().trim();
  const pid=adb('shell','pidof',app);assert.match(pid,/^\d+$/);
  await mkdir('test-results',{recursive:true});
  adb('shell','input','keyevent','224');adb('shell','wm','dismiss-keyguard');
  const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid);
  let browser,page;
  const close=async()=>{await browser?.close();adb('forward','--remove','tcp:'+port);};
  try{
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{noDefaults:true});
    for(let i=0;i<30&&!page;i++){
      page=browser.contexts()[0]?.pages().find(p=>p.url()==='https://app.openslopes.invalid/');
      if(!page)await wait(250);
    }
    assert.ok(page);
  }catch(e){await close();throw e;}
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const click=async(key,value)=>{
    const sel='[data-act="'+key+'"]'+(value==null?'':'[data-value="'+value+'"]')+':visible';
    const modal=page.locator('#sheet[open] '+sel);
    await (await modal.count()?modal:page.locator(sel)).first().click();
  };
  const seen=(t,s='#sheet')=>page.locator(s).filter({hasText:t}).first().waitFor();
  const shot=async label=>{
    await wait(2000);
    await writeFile('test-results/android-'+label+'.png',exec('exec-out','screencap','-p'));
  };
  const shell=(...args)=>adb('shell',...args);
  const allow=(...types)=>{for(const t of types)shell('pm','grant',app,'android.permission.'+t);};
  return {adb,page,close,click,seen,shot,errors,shell,allow};
}
