import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, statSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FriendMesh, recentLocation, validPin, LIVE_AGE, PIN_AGE } from '../web/app/mesh.js';
import { InternetRelay, parseInvite, exchange } from '../web/app/internet.js';
import { LatestPins, HOUR, relayServer } from '../relay/server.mjs';

const now=Date.now();
const fix={t:now,lat:46.01502,lon:7.75123,acc:6,z:2035};
const pin=[now,fix.lat,fix.lon,6];
const randomKey=()=>randomBytes(32).toString('base64url');
function friends() {
  const a=new FriendMesh(), b=new FriendMesh();
  const bContact=a.add(b.id,'Maya'), aContact=b.add(a.id,'Finn');
  a.grant(bContact,'ride',true,fix,now);
  return {a,b,aContact,bContact};
}
const upload=(a,point=fix,at=now)=>a.internetBatch(point,'ride',at);
const saved=obj=>JSON.parse(JSON.stringify(obj));
const inbox=(a,now)=>a.internetBatch(null,null,now);

test('one latest inbound pin is authenticated, contact scoped, private and separate from grants',()=>{
  const {a,b,aContact,bContact}=friends();
  const stranger=new FriendMesh();
  a.add(stranger.id,'Casey',true);
  const batch=upload(a);
  assert.equal(batch.write.length,1);
  assert.deepEqual(Object.keys(batch.write[0]),['slot','t','body']);
  for (const val of [a.id,b.id,'Maya','Finn','Casey',fix.lat,fix.lon,a.exportState().key])
    assert.ok(!JSON.stringify(batch).includes(val));
  assert.equal(batch.write[0].slot,inbox(b,now).read[0]);
  assert.ok(!batch.read.includes(batch.write[0].slot));
  assert.equal(stranger.acceptInternet(batch.write,now),false);
  assert.equal(b.acceptInternet([{...batch.write[0],t:now+1}],now),false);
  assert.equal(b.acceptInternet([{...batch.write[0],body:'b'.repeat(250)}],now),false);
  assert.equal(b.acceptInternet(batch.write,now),true);
  assert.deepEqual(aContact.position,pin);
  assert.equal(aContact.days.length,0);
  assert.equal(b.acceptInternet(batch.write,now+1),false);
  const restarted=new FriendMesh(saved(a.exportState(now)));
  assert.equal(upload(restarted).write.length,0);
  assert.equal(restarted.get(b.id).ride,undefined);
  assert.equal(restarted.get(b.id).online,undefined);
  assert.equal(restarted.internetPlan('ride',now),null);
  assert.equal(a.internetBatch(fix,'other',now).write.length,0);
  bContact.online=false;
  assert.equal(upload(a).write.length,0);
});

test('one hour starts at the authenticated fix across missing GPS, relay restarts and local reloads',()=>{
  assert.equal(HOUR,PIN_AGE);
  const {a,b,aContact}=friends();
  const store=new LatestPins(null);
  const batch=upload(a);
  store.sync(batch,now+1000);
  const latest=store.sync(inbox(b,now),now+90000);
  assert.ok(b.acceptInternet(latest.items,now+90000));
  assert.equal(recentLocation(aContact.position,now+LIVE_AGE-1),true);
  assert.equal(recentLocation(aContact.position,now+LIVE_AGE),false);
  const lostSignal=a.build([],null,'ride',now+LIVE_AGE+1000);
  b.accept(lostSignal,now+LIVE_AGE+1200);
  b.accept(a.build([],null,null,now+LIVE_AGE+2000),now+LIVE_AGE+2200,true);
  assert.deepEqual(aContact.position,pin);
  const state=saved(b.exportState(now+LIVE_AGE+2200));
  const recovered=new FriendMesh(state);
  assert.deepEqual(recovered.get(a.id).position,pin);
  assert.equal(validPin(pin,now+PIN_AGE-1),true);
  assert.equal(validPin(pin,now+PIN_AGE),false);
  assert.equal(recovered.acceptInternet(latest.items,now+PIN_AGE-1),false);
  assert.equal(recovered.prune(now+PIN_AGE),true);
  assert.equal(recovered.get(a.id).position,null);
  assert.deepEqual(recovered.exportState(now+PIN_AGE).pins,[]);
  store.sync(batch,now+PIN_AGE-1);
  assert.equal(store.sync(inbox(b,now),now+PIN_AGE).items.length,0);
  assert.equal(store.sync(batch,now+PIN_AGE).stored.length,0);
  assert.equal(recovered.acceptInternet(latest.items,now+PIN_AGE),false);
});

test('clearing suppresses duplicates across transports and a genuinely newer fix is accepted',()=>{
  const {a,b,aContact}=friends();
  const old=upload(a);
  b.acceptInternet(old.write,now);
  b.clearPin(aContact);
  const recovered=new FriendMesh(saved(b.exportState()));
  const f=recovered.get(a.id);
  assert.equal(recovered.acceptInternet(old.write,now+20),false);
  recovered.accept(a.build([],fix,'ride',now+100),now+100);
  assert.equal(f.position,null);
  const fresh={...fix,t:now+5000,lat:46.01612};
  recovered.accept(a.build([],fresh,'ride',now+5100),now+5200);
  assert.equal(f.position[1],fresh.lat);
  recovered.acceptInternet(old.write,now+5500);
  assert.equal(f.position[0],fresh.t);
  recovered.remove(a.id);
  assert.deepEqual(recovered.exportState().pins,[]);
});

test('a queued stop survives app restart and defeats late packets and stale acknowledgements',()=>{
  const {a,b,aContact,bContact}=friends();
  const store=new LatestPins();
  const old=upload(a);
  store.sync(old,now);
  b.acceptInternet(old.write,now+10);
  a.stopPositions(now+1000);
  assert.equal(a.withdrawals.length,1);
  assert.equal(a.acknowledge(old,[old.write[0].slot]),false);
  const after=new FriendMesh(saved(a.exportState()));
  const stopped=inbox(after,now+4000);
  assert.equal(stopped.write.length,1);
  const ack=store.sync(stopped,now+4000);
  assert.equal(after.acknowledge(stopped,ack.stored),true);
  assert.equal(after.withdrawals.length,0);
  assert.equal(store.sync(old,now+5000).stored.length,0);
  b.acceptInternet(store.sync(inbox(b,now+5000),now+5000).items,now+5000);
  assert.equal(aContact.position,null);
  assert.equal(b.acceptInternet(old.write,now+6000),false);
  a.grant(bContact,'ride',true,fix,now+7000);
  assert.equal(upload(a,fix,now+7001).write[0].t,now+1000);
  const next=upload(a,{...fix,t:now+8000},now+8001);
  assert.equal(next.write.length,1);
  assert.ok(b.acceptInternet(next.write,now+8001));
  assert.equal(aContact.position[0],now+8000);
});

test('a stop takes priority over a slightly fast GPS clock on both transports',()=>{
  const {a,b}=friends();
  const point={...fix,t:now+6000};
  b.accept(a.build([],point,'ride',now),now);
  const previous=upload(a,point,now);
  assert.equal(b.get(a.id).position[0],point.t);
  a.stopPositions(now+100);
  b.accept(a.build([],null,'ride',now+200),now+200);
  assert.equal(b.get(a.id).position,null);
  assert.equal(b.acceptInternet(previous.write,now+300),false);
  assert.ok(inbox(a,now+300).write[0].t>point.t);
});

test('friend removal can withdraw a sent pin even after cold start, and locked plans exclude unselected friends',()=>{
  const {a,b}=friends();
  const c=new FriendMesh();a.add(c.id,'Casey',true);
  const plan=a.internetPlan('ride',now);
  assert.equal(plan.friends.length,1);
  assert.equal(plan.keys.length,1);
  assert.ok(!JSON.stringify(plan).includes(c.id));
  assert.equal(a.internetPlan('ride',now+HOUR),null);
  const old=upload(a);
  b.acceptInternet(old.write,now);
  const restart=new FriendMesh(saved(a.exportState()));
  restart.remove(b.id);
  const del=inbox(restart,Date.now());
  assert.equal(del.write.length,1);
  assert.equal(b.acceptInternet(del.write,Date.now()),true);
  assert.equal(b.get(a.id).position,null);
});

test('the relay retains only the latest sealed update across restarts and purges expired files',()=>{
  const dir=mkdtempSync(join(tmpdir(),'os-relay-'));
  try {
    const file=join(dir,'latest.json');
    const {a,b}=friends();
    let store=new LatestPins(file,now);
    const old=upload(a);
    store.sync(old,now);
    const p={...fix,t:now+8000,lat:46.01512};
    const latest=upload(a,p,p.t);
    store.sync(latest,p.t);
    assert.deepEqual(store.sync(old,p.t+1).stored,[]);
    const raw=readFileSync(file,'utf8');
    assert.equal(statSync(file).mode&0o777,0o600);
    assert.ok(!raw.includes(old.write[0].body));
    for (const text of [a.id,b.id,fix.lat,p.lat,fix.lon,'Maya']) assert.ok(!raw.includes(text));
    writeFileSync(file+'.next',JSON.stringify(old.write).slice(0,-6),{mode:0o600});
    store=new LatestPins(file,p.t+300000);
    assert.ok(!existsSync(file+'.next'),'interrupted snapshot removed on restart');
    assert.deepEqual(store.sync(inbox(b,now),p.t+300000).items,latest.write);
    store=new LatestPins(file,p.t+HOUR);
    assert.equal(readFileSync(file,'utf8'),'[]');
    assert.throws(()=>store.sync({read:['bad'],write:[]}));
    assert.throws(()=>store.sync({read:[],write:[{...old.write[0],lat:46}]}));
    assert.deepEqual(store.sync({read:[],write:[{...old.write[0],t:now+60001}]},now).stored,[]);
  } finally {rmSync(dir,{recursive:true});}
});

test('invite parsing accepts only an HTTPS origin or the explicit local test host',()=>{
  const token=randomKey();
  assert.deepEqual(parseInvite('https://relay.example.org/#'+token),{origin:'https://relay.example.org',token});
  for (const s of ['http://example.org','https://me:password@relay.example.org','https://relay.example.org/p',
    'https://test?key=secret','http://127.0.0.2','javascript:alert(1)','https://example.org:70000'])
    assert.throws(()=>parseInvite(s+'#'+token));
  assert.throws(()=>parseInvite('https://relay.example.org#guess'));
  assert.throws(()=>relayServer({token:'guess'}));
});

test('real relay checks access, request limits, response cache policy, and end-to-end withdrawal',async t=>{
  const token=randomKey(), service=relayServer({token});
  await new Promise((ok,fail)=>service.once('error',fail).listen(0,'127.0.0.1',ok));
  t.after(()=>service.close());
  const config=parseInvite('http://127.0.0.1:'+service.address().port+'#'+token);
  const url=config.origin+'/v1/sync';
  const options=await fetch(url,{method:'OPTIONS'});
  assert.equal(options.status,204);
  assert.equal(options.headers.get('access-control-allow-origin'),'*');
  assert.equal(options.headers.get('cache-control'),'no-store');
  assert.equal((await fetch(url)).status,405);
  const {a,b,aContact}=friends();
  const batch=upload(a);
  await assert.rejects(exchange({...config,token:randomKey()},batch),/denied/);
  const send=body=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body});
  assert.equal((await send('invalid')).status,400);
  assert.equal((await send('x'.repeat(20481))).status,413);
  assert.equal((await send(JSON.stringify({read:[],write:[fix]}))).status,400);
  assert.ok((await exchange(config,batch)).stored.length);
  const link=new InternetRelay({config,recorder:{points:[]},mesh:b,changed:()=>{}});
  await link.sync();
  assert.deepEqual(aContact.position,pin);
  const publisher=new InternetRelay({config,recorder:{points:[fix],meta:{id:'ride'}},mesh:a,changed:()=>{}});
  assert.equal(await publisher.disconnect(),false);
  await link.sync(true);
  assert.equal(aContact.position,null);
  assert.equal(publisher.config,null);
});
