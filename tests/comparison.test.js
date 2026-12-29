import {test} from 'node:test';
import assert from 'node:assert/strict';
import {progressPath,racePosition,timedLeg} from '../web/app/laps.js';
import {analyze,METRES} from '../web/app/analysis.js';
import {prepare} from '../web/app/transfer.js';
import {qualityFlags} from '../web/app/snowday.js';

test('a summit wait and a lift queue belong to idle time, with an in-run stop retained',()=>{
  let t=0;
  const points=[[0,500],[35,530],[75,570],[90,579],[90,579,48],[120,586],[150,558],[175,541],
    [175,541,40],[205,512],[235,502],[260,505],[260,505,60],[290,533],[320,561]].map(([m,z,dt=4])=>
    ({lat:50+m/METRES,lon:13,z,t:t+=dt*1000}));
  const a=analyze(points),leg=a.legs[1];
  assert.deepEqual(a.legs.map(l=>l.kind),['lift','run','lift']);
  assert.deepEqual([leg.from,leg.to],[4,11]);
  assert.equal(leg.idle,40);assert.equal(a.summary.idle,148);
  const clip=timedLeg(a,leg);
  assert.equal(clip.at(-1).t-clip[0].t,64000);
  assert.equal(analyze(points,{[points[5].t]:'rest'}).legs[1].kind,'rest');
  assert.equal(analyze(points,{},{labels:{[points[5].t]:'Cabin'}}).legs[1].from,5);
});

test('split tracks interpolate only between authorized points, including at the date line',()=>{
  const points=[{t:0,lat:50,lon:179.999,z:1000,v:5},{t:10000,lat:50,lon:-179.999,z:940,v:7},
    {t:30000,break:true,lat:50,lon:12,z:800,v:3},{t:40000,lat:50,lon:12.0005,z:780,v:5}];
  const path=progressPath(points),at=t=>racePosition(points,path,t,true);
  assert.equal(path[1],path[2]);assert.ok(path.at(-1)<300);
  assert.equal(Math.abs(at(5000).lon),180);
  assert.equal(at(5000).z,970);assert.equal(at(5000).v,6);
  assert.equal(at(5000).length,path[1]/2);
  assert.deepEqual([-1,0,5000,10000,10001,29999,30000,40000,40001].map(t=>at(t).visible),
    [false,true,true,true,false,false,true,true,false]);
  assert.equal(racePosition(points,path,60000,false).visible,true);
});

test('discarded fix counts survive saving and reimport without retaining rejected coordinates',()=>{
  const points=Array.from({length:10},(_,i)=>({lat:50+i*15/METRES,lon:13,z:1230-7*i,t:i*2000,acc:i===3?200:3}));
  const d=prepare({id:'day_12345',points,title:'Klínovec',date:'2026-02-14'});
  const copy=prepare(d);
  assert.equal(copy.points.length,9);assert.equal(copy.discardedFixes,1);
  assert.equal(qualityFlags(analyze(copy.points,copy.corrections,copy))[0],'1 discarded fix');
  assert.equal(copy.runBests.top,copy.summary.top);
});
