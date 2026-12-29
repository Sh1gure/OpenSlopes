import test from 'node:test';
import assert from 'node:assert/strict';
import {FriendMesh,DAY} from '../web/app/mesh.js';
import {offer,makeRequest,openRequest,decide,openDecision} from '../web/app/post.js';
import {combined,dailyRows,seasonRows,ladder,receivedData,sharePayload,placePayload,trackPayload,readTrack,tripScope,tripPlan} from '../web/app/sharing.js';

const now=Date.parse('2026-12-28T11:00:00Z'),kl='bcdeff232b',fichtel='6d58238a76';
const id='c'.repeat(32);
const place={id,type:'place',name:'Desk',notes:'private note',collection:'Alps',points:[{lat:50.4,lon:12.9,t:now,heart:165}],secret:'never'};
const ride={id,title:'test private note',date:'2026-12-28',areaId:kl,sport:'ski',summary:{runs:2,lifts:3,distance:2821,top:21.5,vertical:439,moving:710},riders:['private name']};
const days=[ride,{...ride,areaId:fichtel},{...ride,sport:'snowboard'},ride,{...ride,date:'2025-11-20'}];
const trip=tripPlan({id,name:'Czech weekend',start:'2026-12-27',end:'2026-12-30',areas:[kl]});
const peer={daySpeed:false};

test('a same-day split is merged before the daily limit, and respects trip dates and resorts',()=>{
  const rows=dailyRows(days,peer,now);
  assert.deepEqual(rows[0],['2026-12-28',kl,0,4,5642,878,0,1420]);
  assert.equal(rows.length,3);
  assert.deepEqual(combined(rows,ride.date),{date:ride.date,areas:[kl,fichtel],runs:8,distance:11284,vertical:1756,moving:2840,top:0});
  assert.equal(dailyRows(days,{daySpeed:true},now)[0][6],215);
  const guest={...peer,temp:tripScope(trip)};
  assert.deepEqual(sharePayload(guest,{scores:true,days:true,cards:true,places:[{id,sync:true}]},days,[place],null,7,now),{days:[rows[0],rows[2]]});
  assert.deepEqual(sharePayload(guest,{days:true},days,[],null,7,guest.temp.expires),{});
  assert.equal(combined(rows,'2026-12-30'),null);
});
test('private season comparisons handle missing seasons, month boundaries, optional speeds, deltas and ties',()=>{
  const a=seasonRows(days,7),b=seasonRows(days,7,true);
  assert.equal(a[0].days,1);assert.equal(a[0].runs,8);assert.equal(a[0].areas,2);assert.ok(!('top' in a[0]));
  assert.equal(b[0].top,215);
  const people=[{name:'T',years:b},{name:'S',years:a},{name:'U',years:seasonRows([ride],7)},{name:'Q',years:seasonRows(days,5,true)}];
  assert.deepEqual(ladder(people,'vertical',2026,7).map(p=>[p.name,p.rank,p.delta]),[['S',1,1317],['T',1,1317],['U',3,null]]);
  assert.deepEqual(ladder(people,'top',2026,7).map(p=>p.name),['T']);
  assert.throws(()=>receivedData({years:[{...a[0],top:-1}]}));
  assert.equal(seasonRows([{...ride,date:'2026-06-30'}],7)[0].year,2025);
});
test('profile, card, map and note fields require separate explicit grants',()=>{
  const payload=g=>sharePayload(peer,g,days,[place],'data:image/jpeg;base64,abc=',7,now);
  assert.deepEqual(payload({cards:true}),{});
  const data=payload({days:true,scores:true,places:[{id,sync:true}]});
  const json=JSON.stringify(data);
  for(const key of ['private','secret','heart','never','cards','image','top','riders','title'])assert.ok(!json.includes(key));
  assert.deepEqual(data.places[0].points,[{lat:50.4,lon:12.9}]);
  assert.equal(payload({days:true,cards:true}).cards,true);
  assert.deepEqual(receivedData({...data,unexpected:'private'}),data);
  assert.equal(payload({places:[{id,notes:true,value:placePayload(place,true)}]}).places[0].notes,place.notes);
  assert.equal(payload({picture:true}).picture,'data:image/jpeg;base64,abc=');
  assert.deepEqual(sharePayload(peer,{places:[{id,sync:true}]},days,[],null,7,now),{});
  assert.throws(()=>receivedData({picture:'javascript:123'}));assert.throws(()=>receivedData({days:[['2026-02-31',kl,0,1,1,1,1,1]]}));
});
test('a shared track keeps only the selected measurements, validates ranges and expires',()=>{
  const p={lat:50.123456,lon:12.1,t:now,altimeter:34,z:1030.2,pulse:111,speed:45};
  const track=trackPayload(id,ride,[p,{...p,t:now+1000,break:true}],now);
  assert.deepEqual(track.positions[0],[now,50.12346,12.1,1030,0]);
  assert.ok(readTrack(track,now)[1].break);assert.throws(()=>readTrack(track,now+7*DAY));
  assert.throws(()=>trackPayload(id,ride,[p,p],now));
  assert.throws(()=>readTrack({...track,positions:[[now,99,11,null,0],track.positions[1]]},now));
  assert.deepEqual(receivedData({tracks:[track]},now+7*DAY),{tracks:[]});
});
test('the request and decision bind the invitation dates, locations and names',()=>{
  const a=new FriendMesh(),b=new FriendMesh(),inv=offer(a,'trip','Alice',trip,now);
  const answer=makeRequest(b,inv,'Bob',now+1),yes=decide(a,inv,b.id,true,now+2);
  assert.ok(openDecision(b,inv,yes.item,now+3));
  assert.equal(openRequest(a,inv,answer.item,now+3).id,b.id);
  for(const change of [{name:'Other'},{trip:{...trip,end:'2027-01-31'}},{trip:{...trip,areas:[fichtel]}}]){
    assert.throws(()=>openDecision(b,{...inv,...change},yes.item,now+3));
    assert.throws(()=>openRequest(a,{...inv,...change},answer.item,now+3));
  }
});
