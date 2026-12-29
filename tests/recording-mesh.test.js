import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import vm from 'node:vm';
import { randomBytes } from 'node:crypto';
import { FriendMesh } from '../web/app/mesh.js';

const {outputFiles}=await build({entryPoints:['web/app/recording-mesh.js'],bundle:true,
  globalName:'RecordingMesh',format:'iife',target:'es2020',minify:true,write:false});
function screenLocked(device,days=[],android=false) {
  // A fresh context with no browser globals, like the native engines.
  const worker=vm.runInNewContext(outputFiles[0].text+';RecordingMesh');
  const plan=JSON.stringify(device.recordingPlan(days,'ski'));
  assert.ok(!plan.includes('secret'));
  assert.ok(!plan.includes(device.exportState().key));
  assert.ok(!plan.includes('notes'));
  assert.ok(!plan.includes('Private name'));
  assert.ok(!plan.includes('Private label'));
  assert.ok(!plan.includes('45.92342'));
  assert.equal(android?worker.installEncoded(btoa(plan)):worker.install(plan),'ready');
  return (time,fix,packet='',n=864)=>{
    const rand=randomBytes(n).toString('base64');
    const loc=fix?JSON.stringify(fix):'';
    const raw=android?worker.stepEncoded(time,btoa(loc),btoa(packet),rand):worker.step(time,loc,packet,rand);
    return JSON.parse(raw);
  };
}
const now=Date.now();
const pin={t:now,lat:45.92342,lon:7.60202,acc:6};
const saved={date:'2026-03-04',title:'Private name',sport:'snowboard',areaId:'fc76f378a2',notes:'private',
  summary:{top:10,distance:25000,moving:6000,vertical:2876,runs:15},points:[pin]};
function pair(a,b) {a.add(b.id,'Private label',true);b.add(a.id,'Private label',true);}

for (const android of [true,false]) test((android?'Android':'Apple')+' recording messages are compatible, opt-in and time-limited',()=>{
  const a=new FriendMesh(), b=new FriendMesh(), c=new FriendMesh();
  pair(a,b);pair(a,c);a.get(c.id).share=false;
  a.get(b.id).ride='ski';a.get(b.id).until=now+60000;
  const step=screenLocked(a,[saved],android);
  const a1=step(now,pin);
  assert.equal(a1.source,-1);
  assert.deepEqual(b.accept(a1.packet,now).friend.position,[now,pin.lat,pin.lon,6]);
  assert.equal(b.get(a.id).days[0][3],15);
  assert.equal(c.accept(a1.packet,now).friend.position,null);
  assert.deepEqual(c.get(a.id).days,[]);
  const a2=step(now+65000,{...pin,t:now+65000});
  assert.equal(b.accept(a2.packet,now+65000).friend.position,null);
  assert.deepEqual(step(now+70000,pin,'unrecognized'),{});
  assert.throws(()=>step(now+80000,pin,'',15));
});

test('a locked relay authenticates genuine messages and passes only sealed summaries',()=>{
  const a=new FriendMesh(), b=new FriendMesh(), c=new FriendMesh();
  pair(a,b);pair(a,c);pair(b,c);
  a.setRelay(true);c.setRelay(true);
  a.get(b.id).ride='ski';a.get(b.id).until=now+100000;
  a.get(c.id).share=false;
  const first=screenLocked(a,[saved],true);
  const relay=screenLocked(c,[]);
  const offered=first(now,pin).packet;
  const delivery=relay(now+100,null,offered);
  assert.equal(delivery.source,0);
  assert.equal(delivery.mail,true);
  assert.ok(!delivery.packet.includes(String(pin.lat)));
  assert.equal(b.accept(delivery.packet,now+200).delivered.length,1);
  assert.equal(b.get(a.id).days[0][3],15);
  assert.equal(b.get(a.id).position,null);
  assert.deepEqual(relay(now+300,null,offered),{});
  const other=new FriendMesh();
  other.add(c.id,'unknown');
  assert.deepEqual(relay(now+2000,null,other.build([saved])),{});
});

test('full locked group uses all three delivery paths without leaking a track or text on the relay',()=>{
  const a=new FriendMesh(), contacts=Array.from({length:12},()=>new FriendMesh());
  a.setRelay(true);
  for(const other of contacts) {
    pair(a,other);
    a.grant(a.get(other.id),'ski',true,pin,now);
  }
  const plan={...a.recordingPlan([saved,saved,saved],'ski'),internet:a.internetPlan('ski',now)};
  const worker=vm.runInNewContext(outputFiles[0].text+';RecordingMesh');
  const bytes=()=>randomBytes(864).toString('base64');
  worker.install(JSON.stringify(plan));
  const result=JSON.parse(worker.step(now,JSON.stringify(pin),'',bytes()));
  assert.equal(result.batch.write.length,12);
  assert.deepEqual(result.batch.read,[]);
  assert.equal(result.finished,false);
  assert.ok(result.packet.length<=24576);
  for(const s of [a.id,'Private label','Private name','45.92342','notes'])
    assert.ok(!JSON.stringify(result.batch).includes(s));
  for (const other of contacts) {
    assert.equal(other.acceptInternet(result.batch.write,now),true);
    assert.deepEqual(other.get(a.id).position,[now,pin.lat,pin.lon,6]);
    assert.equal(other.get(a.id).days.length,0);
    assert.equal(other.accept(result.packet,now).friend.days.length,3);
  }
  const stop=JSON.parse(worker.withdraw(now+100,bytes()));
  assert.equal(stop.finished,true);
  assert.equal(stop.packet,undefined);
  assert.equal(stop.batch.write.length,12);
  for (const other of contacts) {
    assert.ok(other.acceptInternet(stop.batch.write,now+101));
    assert.equal(other.get(a.id).position,null);
  }
});

test('internet-only locked sharing ignores Bluetooth, refreshes the latest fix and expires independently',()=>{
  const a=new FriendMesh(),b=new FriendMesh(),c=new FriendMesh();pair(a,b);pair(a,c);
  a.grant(a.get(b.id),'ski',true,pin,now);
  a.grant(a.get(c.id),'ski',false,pin,now);
  const plan={ride:'ski',internet:a.internetPlan('ski',now)};
  assert.equal(plan.internet.friends.length,1);
  const worker=vm.runInNewContext(outputFiles[0].text+';RecordingMesh');
  worker.installEncoded(btoa(JSON.stringify(plan)));
  const next=at=>JSON.parse(worker.stepEncoded(at,btoa(JSON.stringify({...pin,t:at})),'',randomBytes(864).toString('base64')));
  const first=next(now);
  assert.equal(first.packet,undefined);
  assert.equal(first.batch.write.length,1);
  assert.ok(!c.acceptInternet(first.batch.write,now));
  assert.ok(b.acceptInternet(first.batch.write,now));
  const last=next(now+3599000);
  assert.ok(b.acceptInternet(last.batch.write,now+3599000));
  const end=next(now+3600000);
  assert.equal(end.finished,true);
  assert.ok(b.acceptInternet(end.batch.write,now+3600000));
  assert.equal(b.get(a.id).position,null);
  assert.equal(next(now+7200000).batch,undefined);
});
