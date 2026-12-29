// Real Android WebView to real WKWebView, on isolated simulators. A local
// fixture supplies only a synthetic GPX, an unselected day and the server.
// Never run against a personal profile. The server cannot deliver email.
import {randomBytes} from 'node:crypto';
import {mkdtempSync,copyFileSync,rmSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {Accounts} from '../relay/vault.mjs';
import {relayServer} from '../relay/server.mjs';
import {asGpx} from '../web/app/transfer.js';
import {klinoDay} from './piste.mjs';
import {connect} from './android-device.mjs';

const [id,path,serial]=process.argv.slice(2);
assert.match(id,/^[a-f0-9-]{36}$/i);assert.ok(path.endsWith('.xctestrun'));
assert.match(serial,/^emulator-\d+$/);
const dir=mkdtempSync(join(tmpdir(),'os-private-'));
const accounts=new Accounts(dir);
const token=randomBytes(32).toString('base64url'),password='OpenSlopes'+randomBytes(12).toString('hex');
const server=relayServer({token,accounts,backupOnly:true});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
const port=server.address().port,tunnel='tcp:'+port,invite='http://127.0.0.1:'+port+'#'+token;
const requests=[];
server.prependListener('request',req=>{
  if(req.url!=='/v2/vault'||req.method!=='POST')return;
  const data=[];req.on('data',v=>data.push(v));req.on('end',()=>requests.push(Buffer.concat(data).toString()));
});
const file=join(dirname(path),'OpenSlopes-private-'+process.pid+'.xctestrun');
let device,mapped=false;
try{
  device=await connect(serial);
  const {adb,shell,page,seen,click,shot}=device;
  adb('reverse',tunnel,tunnel);mapped=true;
  shell('svc','power','stayon','true');
  await click('logbook');
  await page.locator('[data-act=manual]:visible').first().waitFor();
  assert.equal(await page.locator('.day-row').count(),0,'Use a fresh disposable emulator.');
  await click('manual');
  await page.fill('input[name=title]','Private note on Android');
  await page.fill('input[name=runs]','1');await page.fill('input[name=distance]','1.0');
  await page.locator('#editDay [type=submit]').click();await seen('Private note on Android','.manual');
  const gpx=asGpx({...await klinoDay(),title:'Klínovec transfer'});
  // Provide a file in memory. All import, storage and sync code is the
  // unmodified app. No host file or URL is exposed to the WebView.
  await page.evaluate(xml=>{
    const data=new DataTransfer();
    data.items.add(new File([xml],'Klínovec.gpx',{type:'application/gpx+xml'}));
    const input=document.getElementById('importFile');
    input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  },gpx);
  await seen('1 new day');await click('confirmImport');
  await seen('Pařezovka','#timeline');await seen('Dámská','#timeline');
  await click('runTable');await seen('Pařezovka');
  assert.equal(await page.locator('#runTable tbody tr').count(),6);
  await click('close');
  console.log('Android imported the 927-fix Klínovec GPX. The six runs and a private manual day are separate.');
  const submit=async()=>page.locator('#osForm [type=submit]').click();
  await click('settings');await click('account');await seen('Private backup');
  await page.fill('#accountServer',invite);await submit();await seen('Sign in');
  await click('authMode','register');
  await page.fill('#accountEmail','ski-test@example.invalid');
  await page.fill('#accountPassword',password);await page.fill('#accountRepeat',password);
  await submit();
  const secret=async()=>{
    const v=await page.inputValue('#privateCode');
    assert.ok(/^[A-Za-z0-9_-]{43}$/.test(v));
    await page.check('#savedSecret');await submit();return v;
  };
  const recovery=await secret();
  await click('unlockCloud');
  const key=await secret();
  assert.ok(key!==recovery);
  await seen('Select days & places');await seen('Private note on Android');
  assert.equal(await page.locator('#sheet .trip-list :checked').count(),0);
  await page.locator('.trip-list label').filter({hasText:'Klínovec transfer'}).locator('input').check();
  await submit();await seen('1 selected');await seen('0 online','.backup-counts');
  await seen('Selected with no online copy · 1');await shot('backup-before');
  assert.ok(requests.every(q=>JSON.parse(q).op!=='put'));
  await click('syncBackup');await page.locator('#sheet [data-act=syncBackup]:enabled').waitFor();
  await seen('Last exchange');await seen('1 online','.backup-counts');await shot('backup-after');
  await click('backupList');await seen('Klínovec transfer');
  assert.equal(await page.locator('[data-act=backupItem]').count(),1);
  assert.ok(!(await page.innerText('#sheet')).includes('Private note on Android'));
  await shot('backup-selection');
  assert.deepEqual(device.errors,[]);
  assert.ok(requests.length>0);
  console.log('Android backed up one selected day through the local server. Starting iOS restore.');
  copyFileSync(path,file);
  for(const [name,value] of Object.entries({OS_VAULT_INVITE:invite,OS_VAULT_PASSWORD:password,OS_VAULT_KEY:key}))
    execFileSync('plutil',['-insert','OpenSlopesUITests.EnvironmentVariables.'+name,'-string',value,file]);
  const args=['-xctestrun',file,'-resultBundlePath',join(dirname(file),'private-'+process.pid+'.xcresult'),'-destination','platform=iOS Simulator,id='+id,'-parallel-testing-enabled','NO','-only-testing:OpenSlopesUITests/OpenSlopesUITests/testAndroidBackupRestore','-test-timeouts-enabled','YES','-default-test-execution-time-allowance','280','test-without-building'];
  const child=spawn('xcodebuild',args,{stdio:'inherit'});
  const code=await new Promise(ok=>child.on('close',code=>ok(code??1)));
  if(code)process.exitCode=code;
  const files=readdirSync(dir,{recursive:true}).filter(p=>p==='accounts.json'||/^records-[^/]+\/[^/]+$/.test(p));
  assert.equal(files.length,2,'One account file and just one encrypted record');
  const stored=files.map(p=>readFileSync(join(dir,p),'utf8'));
  for(const s of [...stored,...requests])for(const text of ['Klínovec','Private note on Android','Pařezovka','50.40573',key,recovery,password])
    assert.ok(!s.includes(text),'Unexpected plaintext in the backup.');
  if(!code)console.log('Android → iPhone backup transfer, restart, run analysis and no track plaintext in server data passed.');
}finally{
  if(mapped)device.adb('reverse','--remove',tunnel);
  await device?.close().catch(()=>{});
  server.closeAllConnections();server.close();
  rmSync(file,{force:true});rmSync(dir,{recursive:true,force:true});
}
