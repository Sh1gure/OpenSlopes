import {exercise} from './harness.mjs';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {relayServer} from '../relay/server.mjs';
import {Accounts} from '../relay/vault.mjs';

const dir=mkdtempSync(join(tmpdir(),'os-store-'));
const token=randomBytes(32).toString('base64url'),accounts=new Accounts(dir);
const server=relayServer({token,accounts,backupOnly:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const address='http://127.0.0.1:'+server.address().port;
const requests=[],email='browser@example.invalid',password='private test password for browser';
async function backup(u){
  await u.click('settings');await u.seen('Private backup & account');await u.click('account');
  await u.seen('Private backup');
}
async function auth(u,register=false){
  const {page,click,seen,submit}=u;
  await backup(u);await page.fill('#accountServer',address+'#'+token);await submit();await seen('Sign in');
  if(register)await click('authMode','register');
  await page.fill('#accountEmail',email);await page.fill('#accountPassword',password);
  if(register)await page.fill('#accountRepeat',password);
  await page.check('#rememberAccount');await submit();
}
async function code(u){
  const value=await u.page.inputValue('#privateCode');
  assert.match(value,/^[a-zA-Z0-9_-]{43}$/);
  await u.page.check('#savedSecret');await u.submit();
  return value;
}
async function sync(u){
  await u.click('syncBackup');await u.page.locator('#sheet [data-act=syncBackup]:enabled').waitFor();
  await u.seen('Last exchange');
}
async function edit(u,name){
  await u.click('logbook');await u.click('day');await u.click('edit');
  await u.page.fill('#editDay [name=title]',name);
  await u.page.locator('#editDay [type=submit]').click();await u.seen(name,'.panel');
}
try{
await exercise('backup',async a=>{
  const {create,root,click,seen,submit,page,shot}=a;
  const b=await create({viewport:{width:393,height:852}});
  for(const u of [a,b]){
    u.page.on('request',req=>{if(req.url()===address+'/v2/vault'&&req.method()==='POST')requests.push(req.postData());});
    await u.page.goto(root+'?resort=klinovec');await u.seen('Klínovec','.panel');
  }
  await click('sample');const day=await a.receive(()=>click('export'));await click('back');
  await click('settings');await seen('Import recordings');
  await a.upload(()=>page.locator('#sheet [data-act=import]').click(),'sample.gpx',day.data,'application/gpx+xml');
  await seen('1 new day');await click('confirmImport');await seen('Klínovec','.panel');
  await click('map');await click('layers');await click('mapLibrary');await click('newMap','place');
  await page.locator('#map').click({position:{x:705,y:312}});await click('planSave');
  await page.fill('#geoTitle','Klínovec ski room');await page.fill('#geoNotes','My private note');
  await submit();await seen('Klínovec ski room');await click('close');
  assert.equal(requests.length,0);
  await auth(a,true);const recovery=await code(a);
  await click('unlockCloud');const key=await code(a);
  assert.notEqual(key,recovery);await seen('Select days & places');await seen('Klínovec ski room');
  assert.equal(await page.locator('#sheet .trip-list :checked').count(),0);
  assert.equal(await page.isChecked('#autoBackup'),false);
  await page.locator('#selectAll').click();await submit();
  await seen('0 online','.backup-counts');await seen('2 selected','.backup-counts');
  await seen('Selected with no online copy · 2','#backupLocalOnly');
  await seen('Use Sync now');await shot('manual');
  assert.equal(requests.filter(s=>JSON.parse(s).op==='put').length,0);
  await click('backupList');await seen('No online copy');await click('backupItem');
  await seen('Back up this copy');await click('backupList');await click('account');await click('chooseBackup');
  await page.check('#autoBackup');await submit();
  await seen('2 online','.backup-counts');
  assert.equal(await page.locator('#backupLocalOnly').count(),0);
  await seen('2 selected');await seen('Last exchange');await shot('selected');
  await page.reload();await seen('Klínovec','.panel');await backup(a);await seen('2 selected');await sync(a);
  console.log('Private account, saved restore key, opt-in selection and remembered session passed.');
  await auth(b);await b.click('unlockCloud');await b.page.fill('#restoreKey',recovery);await b.submit();await b.seen('Unable to verify');
  await b.page.fill('#restoreKey',key);await b.submit();await b.seen('0 selected');await b.click('backupList');
  await b.seen('Only online');await b.seen('Klínovec ski room');await b.shot('available');
  await b.click('account');await b.click('chooseBackup');await b.page.check('#autoRestore');await b.submit();
  await sync(b);await b.seen('2 selected');await b.click('close');
  await b.click('layers');await b.click('mapLibrary');await b.seen('Klínovec ski room');await b.click('close');
  const failed=[],statuses=new WeakMap();let stage='offline';
  b.page.on('response',r=>statuses.set(r.request(),r.status()));
  b.page.on('requestfailed',r=>failed.push([r.url().split('/').at(-1),r.method(),r.postDataJSON()?.op,
    r.failure()?.errorText,statuses.get(r),stage,Math.round(r.timing().responseEnd)]));
  const denied=[];b.page.on('response',r=>{if(r.status()===401)denied.push(r.url());});
  await b.context.setOffline(true);
  await edit(b,'Klínovec offline');await backup(b);await b.click('syncBackup');await b.seen('Offline');
  await a.click('close');await edit(a,'Klínovec from A');await backup(a);await sync(a);
  stage='reconnecting';await b.context.setOffline(false);await sync(b);await b.seen('Review conflicts');await b.click('syncReview');await b.click('backupItem');
  await b.seen('Klínovec offline');await b.seen('Klínovec from A');await b.shot('conflict');
  stage='push';await b.page.locator('[data-choice=push]').click();await b.submit();await b.seen('Last exchange');
  await sync(a);await a.click('exportCloud');const file=await a.receive(submit);
  const data=JSON.parse(file.data);
  assert.equal(data.sessions.length,1);assert.equal(data.sessions[0].title,'Klínovec offline');
  assert.equal(data.places.length,1);assert.equal(data.places[0].notes,'My private note');
  for(const item of [token,key,recovery,email,password])assert.ok(!file.data.includes(item));
  for(const query of requests)for(const item of [token,key,recovery,email,password,'ski room','private note','2026-02-14','bcdeff232b','Klínovec'])assert.ok(!query.includes(item));
  console.log('Second-device restore, wrong-key rejection, offline divergence, manual resolution and private export passed.');
  stage='remove';await b.click('backupList');await b.page.locator('#sheet [data-act=backupItem]').filter({hasText:'offline'}).click();
  await b.page.locator('[data-choice=erase]').click();await b.submit();await b.seen('1 selected');
  await sync(a);await seen('Review conflicts');await click('syncReview');await click('backupItem');await seen('Deleted or unavailable');
  await page.locator('[data-choice=keep]').click();await submit();await seen('1 selected');
  await click('accountSettings');await click('changeAccount','revoke');await page.fill('#currentPassword',password);await submit();
  stage='revoked';await seen('Account settings');await b.click('syncBackup');await b.seen('Check server');
  await click('changeAccount','delete');await page.fill('#currentPassword',password);await page.check('#confirmErase');await submit();
  await page.locator('#sheet').waitFor({state:'hidden'});await click('logbook');await seen('Klínovec offline','#page');
  assert.deepEqual(readdirSync(dir),['accounts.json']);assert.equal(readFileSync(join(dir,'accounts.json'),'utf8'),'[]');
  // Chromium reports deliberately blocked offline asset requests and the
  // specifically revoked session to the console. No other error is allowed.
  assert.deepEqual(denied,[address+'/v2/vault']);
  assert.deepEqual(failed,[]);
  assert.equal(a.errors.filter(s=>s.startsWith('Failed to load resource:')&&s.includes('401 (Unauthorized)')).length,1);
  a.errors.splice(0,a.errors.length,...a.errors.filter(s=>!/^Failed to load resource: the server responded with a status of 401 \(Unauthorized\)$/.test(s)));
  console.log('The local map layer remained available while offline.');
  console.log('Single-item deletion, other-session revocation and account deletion preserve local recordings.');
});
}finally{server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
