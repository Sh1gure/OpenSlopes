import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanWorkouts,importedAlready,decodeHeart,matchHeart,normalizeReadings,zoneFor,validZones,exampleZones,workout} from '../web/app/pulse.js';

const read=(...b)=>decodeHeart(new DataView(Uint8Array.from(b).buffer));
test('Bluetooth heart measurement reads little-endian 8/16 bit values, respecting contact and length',()=>{
  assert.equal(read(0,123),123);
  assert.equal(read(7,150,0),150);
  for(const a of [[],[0],[1,150],[4,117],[1,20,1],[0,255],[0,0]])assert.equal(read(...a),null);
});
const a={
  points:[0,20,50,70,100].map(t=>({t:t*1000})),
  legs:[{kind:'run',from:0,to:1,length:110,moving:20},{kind:'lift',from:1,to:2,length:42,vertical:24,moving:23},{kind:'run',from:3,to:4,length:135,moving:24}],
  summary:{vertical:50,moving:44}
};
test('pulse boundaries reject inversions, skip gaps, never count a shared endpoint twice or extend a final reading',()=>{
  assert.equal(validZones(exampleZones),true);
  assert.equal(validZones([100,100,130,140]),false);
  assert.equal(zoneFor(100,exampleZones),1);
  const samples=[[-1,90],[0,70],[0,120],[5,140],[20,110],[40,110],[60,160],[70,92],[98,90],[101,150]].map(([t,bpm])=>({t:t*1000,bpm}));
  assert.equal(normalizeReadings(samples,0,100000).length,7);
  const body=matchHeart(a,samples,exampleZones);
  assert.equal(body.day.count,6);assert.equal(body.day.peak,140);
  assert.deepEqual(body.legs.map(l=>l.seconds),[20,25,15]);
  assert.equal(body.legs[0].average,135);assert.equal(body.legs[0].high,15);
  assert.equal(body.series[0].bpm,120);
  assert.equal(body.day.seconds,60);
});
test('workout payload is stable, contains no track or identifiers and excludes lifts from downhill distance',()=>{
  const d={sport:'ski',id:'SECRET-ID',title:'Private',notes:'secret'};
  const w=workout(a,d);
  assert.equal(w.distance,245);assert.equal(w.active,44);assert.equal(w.sections.length,2);
  assert.equal(w.id,workout(a,{...d,title:'changed'}).id);
  assert.doesNotMatch(JSON.stringify(w),/secret|title|lat|lon|notes/i);
  assert.equal(workout(a,d,0),null);assert.equal(workout(a,{...d,sample:true}),null);
  assert.equal(workout(a,d,1).sport,'uphill');
  assert.equal(workout({...a,legs:a.legs.map(l=>({...l,cat:true}))},d,1),null);
});
test('importing a workout avoids duplicates across existing activities and skips incomplete sessions',()=>{
  const x={start:10100,end:20100,sport:'ski',distance:100};
  const list=cleanWorkouts([x,x,{...x,end:1},{...x,sport:'running'},{...x,end:Infinity}],0,25000);
  assert.equal(list.length,1);assert.equal(importedAlready(x,[]),false);
  assert.ok(importedAlready(x,[{id:'hc-10100'}]));
  assert.ok(importedAlready(x,[{id:'foo',start:12000,summary:{elapsed:8}}]));
  assert.ok(importedAlready({...x,own:true},[]));
});
