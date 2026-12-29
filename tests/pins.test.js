import test from 'node:test';
import assert from 'node:assert/strict';
import { placePins,pinsAt,routeOffset } from '../web/app/pin-layout.js';
const pin=(x,y,id=1)=>({x,y,id,w:185,h:44,minimum:145});
const marker=(x,y,id=1,expires=100)=>({x,y,id,w:40,h:40,expires});
const overlaps=(l,r)=>Math.abs(l.x-r.x)<(l.w+r.w)/2&&Math.abs(l.y-r.y)<(l.h+r.h)/2;
test('two riders on Pařezovka keep the GPS time clear of the heading arrow',()=>{
  const rider={x:227,y:101},friend=pin(196,126);
  const controls=[{x:310,y:37,w:90,h:46},{x:37,y:37,w:46,h:46},{x:198,y:350,w:396,h:184}];
  const [box]=placePins([friend],394,678,controls,rider);
  assert.ok(box);
  assert.ok(box.y>friend.y);
  assert.equal(controls.some(q=>overlaps(q,box)),false);
  assert.equal(overlaps({...rider,w:62,h:62},box),false);
  assert.deepEqual(box.pin,friend);
});
test('stacked friends use separate labels and expose all unexpired contacts in tap order',()=>{
  const anchors=[pin(195,182),pin(195,182,2),pin(188,180,3)];
  const labels=placePins(anchors,390,400,[],{x:195,y:184});
  assert.equal(labels.length,3);
  assert.equal(new Set(labels.map(x=>x.pin.id)).size,3);
  for(const a of labels){
    for(const b of labels)if(a!==b)assert.equal(overlaps(a,b),false);
    assert.ok(anchors.every(p=>!overlaps({...p,w:36,h:36},a)));
  }
  const hit=[marker(195,182),marker(195,182,2,70),marker(188,180,3)];
  assert.deepEqual(pinsAt(hit,188,180,60),[3,1,2]);
  assert.deepEqual(pinsAt(hit,188,180,70),[3,1]);
  assert.deepEqual(pinsAt(hit,188,180,100),[]);
  assert.deepEqual(pinsAt(hit,70,30,0),[]);
});
test('phone labels fit above the bottom panel or disappear without moving the GPS coordinates',()=>{
  const pinA={...pin(305,153),w:306,minimum:188,h:58};
  const fixed=[{x:256,y:62,w:115,h:108},{x:160,y:435,w:320,h:385}];
  const [label]=placePins([pinA],320,620,fixed,null);
  assert.ok(label);
  assert.ok(label.x+label.w/2<320&&label.x-label.w/2>=0);
  assert.ok(label.y+label.h/2<243);
  assert.equal(label.pin.x,305);
  assert.deepEqual(placePins([pinA],320,620,[{x:160,y:310,w:320,h:620}],null),[]);
});

test('track framing moves both endpoints together around the map toolbar',()=>{
  const ends=[[155,114],[178,52]],control={x:204,y:32,w:88,h:44};
  assert.deepEqual(routeOffset(ends,[],24,24),[0,0]);
  assert.deepEqual(routeOffset(ends,[control],24,24),[0,18]);
  assert.equal(routeOffset(ends,[control],12,9),null);
  const marker={x:648,y:34,w:46,h:44};
  const move=routeOffset([[510,279],[648,34]],[marker],90,24);
  assert.deepEqual(move,[-39,0]);
  assert.deepEqual(ends,[[155,114],[178,52]]);
});
