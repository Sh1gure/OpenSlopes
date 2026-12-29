// Launch the unmodified host scripts from a new directory. Neither the host
// nor the test client needs access to a public DNS server or certificate store.
import { readFileSync, mkdtempSync, copyFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { request } from 'node:https';
import { createServer } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
import { FriendMesh } from '../web/app/mesh.js';
import { makeRequest,offer,openRequest } from '../web/app/post.js';
import { Locker,makeKeys,restoreKey } from '../web/app/locker.js';
import { parseInvite } from '../web/app/internet.js';

const dir=mkdtempSync(join(tmpdir(),'os-https-'));
const source=resolve(process.argv[2]||'relay');
let server,port,backup;
const cert=join(dir,'server.crt');
const key=join(dir,'server.key');
async function start(https,mode='group') {
  const env={...process.env,RELAY_PORT:'0',RELAY_BIND:'127.0.0.1',RELAY_TLS_CERT:cert,RELAY_TLS_KEY:key};
  for (const key of ['RELAY_TOKEN','RELAY_DIR','ENABLE_BACKUPS','BACKUP_ONLY','BACKUP_DIR','SENDMAIL','BACKUP_FROM','AVALANCHE_ORG_PERMISSION'])delete env[key];
  if(mode==='private')env.BACKUP_ONLY='1';
  if(mode==='both')env.ENABLE_BACKUPS='1';
  env.BACKUP_DIR=join(dir,'backups');
  if(!https) {delete env.RELAY_TLS_KEY;delete env.RELAY_TLS_CERT;}
  const server=spawn(process.execPath,['server.mjs'],{env,cwd:dir,stdio:['ignore','pipe','inherit']});
  const port=await new Promise((ok,fail)=>{
    server.once('error',fail);
    server.once('exit',()=>fail(Error('Server exited.')));
    server.stdout.once('data',data=>{
      const parsed=/port (\d+) /.exec(data.toString());
      if(parsed) ok(Number(parsed[1]));
      else fail(Error('Server failed to start HTTPS.'));
    });
  });
  return {server,port};
}
async function boot(https=true,mode) {
  ({server,port}=await start(https,mode));
}
async function stop(child=server) {
  const server=child;
  if(!server || server.exitCode!==null || server.signalCode) return;
  const exited=once(server,'exit');
  server.kill();
  await exited;
}
const post=(token,batch,ca=true,path='/v1/sync')=>new Promise((resolve,reject)=>{
  const req=request({
    hostname:'127.0.0.1',port,method:'POST',path,agent:false,
    ...(ca?{ca:readFileSync(cert)}:{}),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}
  },res=>{
    let text='';
    res.on('data',d=>text+=d);
    res.on('end',()=>{
      try{resolve({...JSON.parse(text||'{}'),status:res.statusCode,code:res.statusCode});}
      catch(e){reject(e);}
    });
  });
  req.on('error',reject);req.end(JSON.stringify(batch));
});
try {
  for(const name of ['server.mjs','setup.mjs','mail.mjs','vault.mjs','mountain.mjs','sources.mjs','Caddyfile','compose.yaml','README.md'])
    copyFileSync(join(source,name),join(dir,name));
  const setup=()=>execFileSync(process.execPath,['setup.mjs','https://relay.example.org'],{cwd:dir,encoding:'utf8'}).trim().split('\n').pop();
  const invite=setup();
  assert.equal(setup(),invite);
  assert.equal(statSync(join(dir,'data/token')).mode&0o777,0o600);
  const {token}=parseInvite(invite);
  assert.equal(readFileSync(join(dir,'data/token'),'utf8').trim(),token);
  assert.ok(!readFileSync(join(dir,'.env'),'utf8').includes(token));
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1',
    '-keyout',key,'-out',cert],{stdio:'ignore'});
  await boot();
  const a=new FriendMesh(), b=new FriendMesh();
  const recipient=a.add(b.id,'Maya'), sender=b.add(a.id,'Finn');
  const fix={lat:46.0152,lon:7.7545,acc:7,t:Date.now()};
  a.grant(recipient,'test',true,fix);
  const batch=a.internetBatch(fix,'test');
  await assert.rejects(post(token,batch,false),/certificate|self.signed/i);
  assert.equal((await post('invalid',batch)).code,401);
  assert.equal((await post(token,batch)).code,200);
  assert.equal(readFileSync(join(dir,'data/latest.json'),'utf8').includes(String(fix.lat)),false);
  await stop();
  await boot();
  const poll=()=>post(token,b.internetBatch(null,null));
  const response=await poll();
  assert.equal(response.items.length,1);
  assert.ok(b.acceptInternet(response.items));
  assert.deepEqual(sender.position,[fix.t,fix.lat,fix.lon,fix.acc]);
  a.stopPositions();
  assert.equal((await post(token,a.internetBatch(null,null))).stored.length,1);
  assert.ok(b.acceptInternet((await poll()).items));
  assert.equal(sender.position,null);
  console.log('Private setup, TLS trust, access checks, server restart, original GPS time and withdrawal passed.');
  // The default server cannot create an account. Backup-only mode does
  // not expose a position, invitation or report endpoint.
  const call=(path,payload)=>post(token,payload,true,'/v2/'+path);
  const info=()=>call('account',{op:'info'});
  const area='bcdeff232b';
  assert.equal((await info()).code,404);
  const inviteFriend=offer(a,'friend','Finn');
  const msg=makeRequest(b,inviteFriend,'Maya').item;
  const relayMessage=()=>call('mail',{read:[{slot:msg.slot,t:0}],write:[]});
  assert.deepEqual((await call('mail',{write:[msg],read:[]})).stored,[msg.slot]);
  assert.ok(!readFileSync(join(dir,'data/latest.json.mail',msg.slot),'utf8').includes('Maya'));
  const checkFriends=async()=>{
    assert.equal(openRequest(a,inviteFriend,(await relayMessage()).items[0]).name,'Maya');
    assert.equal((await call('source',{key:'unknown'})).code,400);
    assert.deepEqual((await call('reports',{area})).rows,[]);
    const rows=(await call('reports',{area,key:'4'.repeat(32),surface:'Groomed'})).rows;
    assert.equal(rows[0].surface,'Groomed');
    for(const k of ['source','reports','mail','account','vault']){
      assert.equal((await post('invalid',{},true,'/v2/'+k)).code,401);
    }
    assert.equal((await post(token,{},true,'/more')).code,404);
  };
  await stop();
  await boot(true,'private');
  assert.equal((await info()).code,200);
  assert.equal((await poll()).code,404);
  assert.equal((await relayMessage()).code,404);
  const login={email:'test@example.invalid',password:'An example password for the local test only'};
  const created=await call('account',{op:'register',...login});
  assert.ok(created.recovery&&created.id);
  const credentials={id:created.id,session:created.session};
  const locker=new Locker(created.id,await makeKeys(created.id,restoreKey()));
  assert.equal((await call('account',{...credentials,op:'init',proof:await locker.proof()})).ok,true);
  const day={id:'b'.repeat(32),title:'Pařezovka test',date:'2026-12-28',notes:'Personal'};
  const row=await locker.prepare('day',day.id,0,day);
  assert.equal((await call('vault',{...credentials,...row})).rev,1);
  const verifyBackup=async()=>{
    assert.equal((await info()).emailCodes,false);
    assert.equal((await call('vault',{op:'list'})).code,401);
    const list=await call('vault',{...credentials,op:'list'});
    assert.equal(list.rows.length,1);
    const head=await locker.header(list.rows[0]);
    const record=await call('vault',{...credentials,op:'get',slot:head.slot,rev:head.rev});
    assert.deepEqual(await locker.read(head,record),day);
  };
  await stop();
  await boot(true,'both');
  await verifyBackup();await checkFriends();
  console.log('Private-only deployment, combined service, encrypted invitation, snow report and isolated account restart passed.');
  if(process.env.CADDY_BIN) {
    // Validate the same routing and headers through a real local proxy. Only
    // the bind address, local certificate and upstream differ from Compose.
    await stop();
    await boot(false);
    backup=await start(false,'private');
    const reserve=createServer();
    reserve.listen(0,'127.0.0.1');await once(reserve,'listening');
    const local=reserve.address().port;
    reserve.close();await once(reserve,'close');
    const config=readFileSync(join(dir,'Caddyfile'),'utf8')
      .replace('{$RELAY_DOMAIN} {','https://127.0.0.1:'+local+' {\n bind 127.0.0.1\n tls server.crt server.key')
      .replaceAll('relay:8787','127.0.0.1:'+port).replaceAll('backups:8787','127.0.0.1:'+backup.port);
    writeFileSync(join(dir,'Testfile'),'{\n admin off\n auto_https off\n}\n'+config);
    const proxy=spawn(resolve(process.env.CADDY_BIN),['run','--config','Testfile','--adapter','caddyfile'],{
      cwd:dir,stdio:['ignore','ignore','pipe'],env:{PATH:process.env.PATH,HOME:dir,XDG_DATA_HOME:dir,XDG_CONFIG_HOME:dir}
    });
    port=local;
    try {
      await wait(600);
      assert.equal((await post('invalid',batch)).code,401);
      const viaProxy=await poll();
      assert.equal(viaProxy.code,200);
      assert.equal(viaProxy.items.length,1);
      await verifyBackup();await checkFriends();
      console.log('Caddy forwarded all six authenticated HTTPS routes to two separate local processes.');
    } finally {
      if(proxy.exitCode===null) {const exited=once(proxy,'exit');proxy.kill();await exited;}
    }
  }
} finally {
  await stop();
  if(backup)await stop(backup.server);
  rmSync(dir,{recursive:true});
}
