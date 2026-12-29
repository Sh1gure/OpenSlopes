// Run against clean, disposable devices. Pass the iOS simulator UDID, the
// build-for-testing .xctestrun and an emulator running the Android debug app.
// Only the two unmodified phone apps hold identity keys or open the messages.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { execFileSync,spawn } from 'node:child_process';
import { copyFileSync,unlinkSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { relayServer } from '../relay/server.mjs';
import { app,connect } from './android-device.mjs';
import { parezovka,KLINOVEC } from './piste.mjs';

const [id,path,serial]=process.argv.slice(2);
assert.match(id,/^[a-f0-9-]{36}$/i);assert.ok(path.endsWith('.xctestrun'));
assert.match(serial,/^emulator-\d+$/);
const piste=await parezovka();
const start=async s=>new Promise((ok,fail)=>s.once('error',fail).listen(0,'127.0.0.1',()=>ok('http://127.0.0.1:'+s.address().port)));
const token=randomBytes(32).toString('base64url'),ticket='/'+randomBytes(20).toString('hex')+'/';
const relay=relayServer({token}),origin=await start(relay),invite=origin+'#'+token;
const tunnel='tcp:'+relay.address().port;
const requests=[];
relay.prependListener('request',(req)=>{
  const chunks=[];
  req.on('data',chunk=>chunks.push(chunk));
  req.on('end',()=>{requests.push([req.url,Buffer.concat(chunks).toString('utf8')]);});
});
const {page,adb,shell,allow,shot,seen,click,errors,close}=await connect(serial);
const file=join(dirname(resolve(path)),'mixed-'+process.pid+'.xctestrun');
const endpoint='http://127.0.0.1:';
const state=async()=>await page.locator('#page').innerText();
const shown=s=>page.locator(s).first().waitFor();
const sync=async()=>{
  await click('syncOnline');
  await shown('[data-act=syncOnline]:enabled');
  await wait(350);
};
const mountain=async()=>{
  await click('map');await shown('.hero-title');
  if(!(await page.innerText('.hero-title')).includes('Klínovec')){
    await click('areas');await page.fill('#areaQuery','Klinovec');
    await click('choose',KLINOVEC);
  }
  await seen('Klínovec','.hero-title');
};
let myID,appleID,last=0;
const poll=async check=>{
  for(let i=0;i<18;i++){
    await sync();if(await check())return;
    await wait(1450);
  }
  throw new Error('Expected phone update did not arrive');
};
const pinTime=async()=>await page.locator('.pin-badge').count()?Date.parse(await page.locator('.pin-badge').getAttribute('datetime')):0;
const choice=async on=>{
  await click('peer');await click('sharing');
  assert.equal(await page.isChecked('#mailDays'),!on);
  for(const field of ['daySpeed','broadcast','rankSpeed'])assert.equal(await page.isChecked('#'+field),false,field);
  if(on){await page.check('#mailDays');await page.check('#allowExchange');}else await page.uncheck('#mailDays');
  await page.locator('#osForm [type=submit]').click();
  await shown('[data-act=shareDays][aria-checked=false]');
  await shown('[data-act=sharePin][aria-checked=false]');
  await click('close');
  await sync();
};
const steps={
  async pair(other){
    appleID=other;
    assert.ok(other.length>30&&other!==myID);
    await click('addFriend');
    await page.fill('input[name=name]','Alex');await page.fill('#friendCode',other);
    assert.equal(await page.isChecked('input[name=share]'),false);
    await page.locator('#newFriend [type=submit]').click();await shown('.contact');
    await click('internet');await page.fill('#invite',invite);
    await page.locator('#connectRelay [type=submit]').click();
    await seen('Last sync at','.internet .relay-state');
    assert.equal(await pinTime(),0);
  },
  async summary(){
    await choice(true);assert.equal(await pinTime(),0);
    assert.equal(await page.locator('.outgoing').count(),0);
    assert.ok(requests.some(([url])=>url==='/v2/mail'));
  },
  async send(){
    await mountain();await click('start');await shown('#clock');
    for(let i=11;i<=14;i++){
      const p=piste[i];
      adb('emu','geo','fix',String(p.lon),String(p.lat),String(p.z),'9','15');await wait(1900);
    }
    await click('friends');await click('peer');await shown('[data-act=sharePin][aria-checked=false]');
    await click('sharePin');await shown('[data-act=sharePin][aria-checked=true]');
    await click('close');await shown('.outgoing');await sync();
  },
  async pause(){
    await click('map');await click('pause');await shown('[data-act=resume]');
    await click('friends');await sync();
    assert.equal(await page.locator('.outgoing').count(),0);
  },
  async received(){
    await poll(async()=>!!await pinTime());last=await pinTime();
    await click('peer');await seen('Expires at');await seen('Pařezovka');
    await click('friendMap');await wait(600);await shot('mixed-map');
    await click('friends');await shown('.pin-badge');
    last=await pinTime();
  },
  async updated(){
    await poll(async()=>await pinTime()>last);
    last=await pinTime();await click('peer');await seen('Pařezovka');
    await shot('mixed-friend');await click('close');
  },
  async withdrawn(){
    await poll(async()=>!await pinTime());
    await click('peer');assert.equal(await page.locator('[data-act=friendMap]').count(),0);
    await click('close');
  },
  async revoke(){
    await choice(false);
    assert.ok(requests.some(([url])=>url==='/v1/sync'));
    for(const [,body] of requests)for(const fragment of [myID,appleID,'Pařezovka','Private Klínovec test','50.39710','2026-','Klínovec',KLINOVEC,token]){
      assert.ok(!body.includes(fragment),'Unexpected plaintext inside relay request');
    }
    assert.deepEqual(errors,[]);
  }
};
let index=0;
const list=Object.keys(steps);
const control=createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  const op=list[index];
  if(!op||req.method!=='POST'||req.url!==ticket+op){res.writeHead(404);res.end();return;}
  index++;
  try{
    let value='';for await(const chunk of req)value+=chunk;
    await steps[op](value);
    console.log('Mixed group step passed',op);res.end('done');
  }catch(e){
    console.error('Mixed group error',op,e.message.slice(0,320));
    console.error((await state()).replaceAll(myID,'test').slice(-260));
    res.writeHead(400);res.end('error');process.exitCode=1;
  }
});
const coordinator=await start(control)+ticket.slice(0,-1);
try{
  assert.ok(origin.startsWith(endpoint));
  adb('reverse',tunnel,tunnel);shell('svc','power','stayon','true');
  assert.doesNotMatch(shell('dumpsys','package',app),/BLUETOOTH_(ADVERTISE|SCAN|CONNECT): granted=true/);
  allow('ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS');
  await mountain();await click('logbook');await click('manual');
  await page.fill('input[name=title]','Private Klínovec test');
  await page.fill('input[name=runs]','7');await page.fill('input[name=distance]','7.5');
  await page.locator('#editDay [type=submit]').click();await shown('.manual');
  await click('friends');await click('myId');
  myID=await page.locator('#publicId').inputValue();await click('close');
  assert.equal(await page.locator('.contact').count(),0,'Please use a clean, disposable emulator.');
  copyFileSync(path,file);
  for(const [name,value] of Object.entries({OS_MIX_INVITE:invite,OS_MIX_FRIEND:myID,OS_MIX_CONTROL:coordinator}))
    execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.'+name,'-string',value,file]);
  const args=['-xctestrun',file,'-resultBundlePath',join(dirname(file),'mixed-'+process.pid+'.xcresult'),'-destination','platform=iOS Simulator,id='+id,'-parallel-testing-enabled','NO','-only-testing:OpenSlopesUITests/OpenSlopesUITests/testMixedGroup','-test-timeouts-enabled','YES','-default-test-execution-time-allowance','300','test-without-building'];
  const child=spawn('xcodebuild',args,{stdio:'inherit'});
  const code=await new Promise(ok=>child.on('close',code=>ok(code??1)));
  if(code)process.exitCode=code;
  else{
    assert.equal(index,list.length);
    console.log('Mixed group iOS + Android summary, distinct pin opt-in, two-way GPS, newer background fix, pause and remote summary removal passed.');
  }
}finally{
  try{unlinkSync(file);}catch{}
  control.close();relay.close();await close();
  adb('reverse','--remove',tunnel);
}
