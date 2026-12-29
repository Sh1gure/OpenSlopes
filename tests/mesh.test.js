import assert from 'node:assert/strict';
import test from 'node:test';
import { FriendMesh, parseId, recentLocation, CONTACT_LIMIT, WIRE_LIMIT } from '../web/app/mesh.js';

const day={id:'private',date:'2026-01-19',title:'Private title',notes:'My secret note',points:[{lat:45.98779,lon:7.772443}],
  areaId:'fc76f378a2',sport:'ski',summary:{runs:7,distance:25000.6,vertical:2700.8,top:15,moving:7325}};
const now=Date.now();
const pin={t:now,lat:45.92342,lon:7.60202,acc:6};
const pair=(a,b)=>{a.add(b.id,'Friend B',true);b.add(a.id,'Friend A',true);};
test('offline IDs are portable, checked and unique',()=>{
  const a=new FriendMesh(), b=new FriendMesh();
  assert.equal(parseId(a.id).length,32);assert.notEqual(a.id,b.id);
  assert.throws(()=>a.add(a.id,'Self'));
  assert.throws(()=>a.add(b.id.slice(0,-2)+'!!','Bad scan'));
  pair(a,b);assert.throws(()=>a.add(b.id,'Again'));
  const saved=new FriendMesh(JSON.parse(JSON.stringify(a.exportState())));
  assert.equal(saved.id,a.id);assert.equal(saved.get(b.id).name,'Friend B');
  assert.equal(b.accept(saved.build([day])).friend.days[0][3],7);
});
test('reciprocal contact required and day fields strictly minimized',()=>{
  const a=new FriendMesh(), b=new FriendMesh(), outsider=new FriendMesh();
  a.add(b.id,'B',true);
  outsider.add(a.id,'A',true);
  const text=a.build([day],pin,'ride',now);
  for(const field of [day.title,day.notes,a.id,b.id,String(pin.lat)]) assert.ok(!text.includes(field));
  assert.equal(outsider.accept(text,now),null);
  assert.equal(b.accept(text,now),null);
  b.add(a.id,'A',false);
  const f=b.accept(text,now).friend;
  assert.equal(f.position,null);
  assert.deepEqual(f.days,[['2026-01-19','fc76f378a2',0,7,25001,2701,150,7325]]);
  assert.deepEqual(a.accept(b.build([day]),Date.now()).friend.days,[]);
  assert.equal(b.accept(text,now),null);
  b.remove(a.id);assert.equal(b.accept(a.build([day])),null);
});
test('relay can forward only the sealed summaries, not a live position',()=>{
  const a=new FriendMesh(), relay=new FriendMesh(), b=new FriendMesh();
  pair(a,b);pair(a,relay);pair(relay,b);
  a.get(relay.id).share=false;
  a.setRelay(true);relay.setRelay(true);
  a.get(b.id).until=now+3600000;a.get(b.id).ride='ride';
  const first=a.build([day],pin,'ride',now);
  const result=relay.accept(first,now+1000);
  assert.deepEqual(result.friend.days,[]);
  assert.equal(result.friend.position,null);
  assert.equal(result.queued,1);
  const hop=relay.build([],null,null,now+2000);
  assert.equal(b.accept(hop,now+3000).delivered.length,1);
  const f=b.get(a.id);
  assert.equal(f.via,relay.id);assert.equal(f.lastDirect,0);assert.equal(f.days[0][3],7);
  assert.equal(f.position,null);
  assert.ok(b.accept(first,now+4000));
  assert.deepEqual(f.position,[now,pin.lat,pin.lon,6]);
  assert.equal(f.via,null);
  b.prune(now+121000);
  assert.equal(recentLocation(f.position,now+121000),false);
  assert.deepEqual(f.position,[now,pin.lat,pin.lon,6]);
  b.prune(now+3600000);assert.equal(f.position,null);
  assert.equal(!!a.exportState().friends.find(f=>f.id===b.id).until,false);
});
test('grants end on time, different recording, offline file or stop',()=>{
  const a=new FriendMesh(),b=new FriendMesh();
  pair(a,b);a.get(b.id).until=now+50000;a.get(b.id).ride='1';
  const msg=a.build([day],pin,'1',now);
  assert.equal(b.accept(msg,now,true).friend.position,null);
  assert.equal(b.accept(a.build([day],pin,'2',now+1),now+2).friend.position,null);
  assert.equal(b.accept(a.build([day],pin,'1',now+50000),now+50001).friend.position,null);
  assert.equal(recentLocation([now,900,20,20],now),false);
  a.stopPositions();
  assert.equal(a.get(b.id).until,0);
});

test('enabling relay after a direct encounter allows the next copy of queued summaries',()=>{
  const a=new FriendMesh(), b=new FriendMesh(), c=new FriendMesh();
  pair(a,b);pair(a,c);pair(b,c);
  a.setRelay(true);a.get(c.id).share=false;
  assert.equal(c.accept(a.build([day],null,null,now),now).queued,0);
  c.setRelay(true);
  assert.equal(c.accept(a.build([day],null,null,now+1),now+1).queued,1);
  assert.deepEqual(b.accept(c.build([],null,null,now+2),now+2).delivered,['Friend A']);
  assert.equal(c.accept(a.build([day],null,null,now+3),now+3).queued,0);
});

test('a summary can cross two relays, but expires before a third carrier',()=>{
  const sender=new FriendMesh(),recipient=new FriendMesh();
  const x=new FriendMesh(), y=new FriendMesh(), z=new FriendMesh();
  pair(sender,recipient);pair(sender,x);pair(x,y);pair(y,z);pair(z,recipient);pair(y,recipient);
  for(const node of [sender,x,y,z]) node.setRelay(true);
  sender.get(x.id).share=false;
  x.accept(sender.build([day],null,null,now),now);
  y.accept(x.build([],null,null,now+1),now+1);
  const twoHops=y.build([],null,null,now+2);
  z.accept(twoHops,now+2);
  recipient.accept(z.build([],null,null,now+3),now+3);
  assert.equal(recipient.get(sender.id).version,0);
  recipient.accept(twoHops,now+4);
  assert.equal(recipient.get(sender.id).days[0][3],7);
});
test('bad, expired and replayed envelopes cannot replace newer data',()=>{
  const a=new FriendMesh(),b=new FriendMesh();
  pair(a,b);a.setRelay(true);b.setRelay(true);
  const msg=a.build([day],null,null,now);
  for(const junk of ['',null,'not json','[{}]',JSON.stringify(['OS1',[],null]),'x'.repeat(25000)]) assert.equal(b.accept(junk),null);
  const edited=JSON.parse(msg);edited[2]=[];
  assert.equal(b.accept(JSON.stringify(edited),now),null);
  assert.equal(b.accept(msg,now+360000),null);
  assert.ok(b.accept(msg,now));
  a.get(b.id).share=false;
  assert.deepEqual(b.accept(a.build([day],null,null,now+100),now+110).friend.days,[]);
  assert.equal(b.accept(msg,now+200),null);
  b.prune(now+7*3600000);assert.equal(b.queue.length,0);
});
test('the largest group fits the transport budget, with duplicate suppression and bounded storage',()=>{
  const a=new FriendMesh(), b=new FriendMesh();pair(a,b);a.setRelay(true);b.setRelay(true);
  for(let i=1;i<CONTACT_LIMIT;i++) {
    pair(a,new FriendMesh());pair(b,new FriendMesh());
  }
  assert.throws(()=>a.add(new FriendMesh().id,'Too many'));
  const items=Array(3).fill(day);
  assert.equal(b.accept(a.build(items),Date.now()).queued,11);
  assert.equal(b.accept(a.build(items),Date.now()+1).queued,0);
  const largest=b.build(items);
  assert.ok(largest.length<=WIRE_LIMIT);
  assert.equal(a.accept(largest,Date.now()).friend.days.length,3);
  b.setRelay(false);assert.equal(b.queue.length,0);
});


test('a pause and resume from a locked device cancels both sending paths before the next fix',()=>{
  const a=new FriendMesh(),b=new FriendMesh();pair(a,b);
  const f=a.get(b.id),ride='stable-day';
  a.grant(f,ride,true,pin,now);
  assert.equal(a.revokePastGrants({id:ride,resumedAt:now-4000},now+1000),false);
  assert.equal(b.accept(a.build([],pin,ride,now),now).friend.position[0],now);
  assert.ok(a.internetPlan(ride,now));
  assert.equal(a.revokePastGrants({id:ride,resumedAt:now+2000},now+3000),true);
  assert.equal(a.internetPlan(ride,now+3000),null);
  const later={...pin,t:now+5000};
  assert.equal(b.accept(a.build([],later,ride,later.t),later.t).friend.position,null);
  assert.equal(a.internetBatch(later,ride,later.t).write.length,1); // only a withdrawal
  assert.equal(a.revokePastGrants({id:ride,resumedAt:now+2000},later.t),false);
  a.grant(f,ride,true,later,later.t);
  assert.ok(a.internetPlan(ride,later.t));
  assert.equal('grantedAt' in a.exportState().friends[0],false);
  assert.equal(a.revokePastGrants({id:ride,pausedAt:later.t+1000},later.t+1000),true);
});
