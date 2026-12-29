import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { queryPoint,decodeLayer,lineStats,applyMapReview,correctionKey,makeIndex } from '../web/app/mountains.js';
import { geometry,exportGeometry,importGeometry,pieces,snapPath,routeStats } from '../web/app/geo.js';
import { localRelief,sunlight,sunSchedule,model,bearing } from '../web/app/mountain.js';
import { extent,tilePlan,planPack,makeGrid,decodeTiles,verifyPack,checksum,matchingPacks,terrainWithPack } from '../web/app/tiles.js';
import { METRES } from '../web/app/analysis.js';
import { HOME,terrainSpacing } from '../web/app/atlas.js';

const a={lat:46,lon:7},b={lat:46.001,lon:7},c={lat:46.002,lon:7};
test('import and export map files with breaks and polygons, rejecting invalid rings and coordinates',()=>{
  const data=[geometry({name:'A & B',type:'place',points:[a]}),geometry({type:'route',points:[a,b,{...b,break:true},c]}),geometry({type:'area',points:[a,b,{...c,lon:7.001}]})];
  assert.equal(pieces(data[1]).length,2);
  assert.deepEqual(pieces(data[2])[0].at(-1),a);
  const x=importGeometry(exportGeometry(data,'geojson'));
  assert.equal(x[2].points.length,4);assert.deepEqual(x[1].points,data[1].points);
  assert.match(exportGeometry(data,'gpx'),/A &amp; B/);
  assert.equal(exportGeometry(data,'kml').match(/<Polygon>/g).length,1);
  assert.throws(()=>importGeometry('{"type":"Polygon","coordinates":[[],[]]}'));
  assert.throws(()=>geometry({type:'place',points:[{lat:100,lon:0}]}));
  assert.throws(()=>importGeometry('<!DOCTYPE foo>'));
  assert.throws(()=>geometry({type:'route',points:[a]}));
});
test('snapping respects explicit graph junctions, breaks and distance constraints',()=>{
  const p={lat:46.001,lon:7.001};
  assert.deepEqual(snapPath(a,c,[{points:[a,b,c]},{points:[a,p,c]}]),[a,b,c]);
  assert.equal(snapPath(a,c,[{points:[a,b]},{points:[p,c]}]),null);
  assert.equal(snapPath(a,c,[{points:[a,b,{...c,break:true}]}]),null);
  assert.equal(snapPath({lat:45,lon:7},c,[{points:[a,b,c]}]),null);
});
test('map angles, profiles, bearings and map reviews keep source data intact',()=>{
  const points=[{...a,z:300},{...b,z:300},{...c,z:190}];
  const s=lineStats(points);
  assert.ok(Math.abs(s.flat-111)<1);assert.ok(Math.abs(s.steep-45)<1);
  const p=routeStats(points);
  assert.equal(p.up,0);assert.equal(p.down,110);assert.equal(p.max,300);
  assert.equal(bearing(a,c),0);assert.equal(bearing(c,a),180);
  const area={id:HOME},l={id:8,name:'Test',ref:'x',lift:true,points};
  const rev={area:HOME,name:'West',kind:'piste',target:correctionKey(HOME,l),state:'pending'};
  assert.equal(applyMapReview(area,[l],[rev])[0].name,'Test');
  rev.state='active';assert.equal(applyMapReview(area,[l],[rev])[0].name,'West');assert.equal(l.lift,true);
  rev.kind='hide';assert.deepEqual(applyMapReview(area,[l],[rev]),[]);
  assert.deepEqual(queryPoint('46.02, -114.12'),{lat:46.02,lon:-114.12});
  assert.equal(queryPoint('95 25'),null);
});
test('offline guide index and supplemental Zermatt layers decode consistently',async()=>{
  const read=async n=>JSON.parse(gunzipSync(await readFile('web/maps/'+n+'.gz')));
  const byArea=await read('search'),pois=await read('landmarks'),data=decodeLayer((await read('vector-ch-f'))[HOME]);
  assert.equal(pois[HOME].length,data.poi.length);
  assert.ok(Object.keys(byArea).length>=3900);
  assert.ok(data.ways.length>100&&data.trees.length>0);
  for(const p of data.ways[0].points)assert.ok(Math.abs(p.lat-a.lat)<1&&Math.abs(p.lon-a.lon)<2);
  const index=makeIndex({[HOME]:byArea[HOME]},{[HOME]:pois[HOME]});
  assert.ok(index.some(x=>x.key.includes('kumme')));
  assert.ok(index.some(x=>x.key.includes('peak')));
});
test('solar direction, topography, shade, terrain models and polar winter',()=>{
  const summer=sunlight(46,0,Date.parse('2026-06-21T12:00Z'));
  assert.ok(summer.elevation>66&&summer.elevation<69&&Math.abs(summer.az-180)<3);
  assert.ok(sunSchedule({lat:82,lon:11},'2026-12-20').every(v=>v.up<0));
  const grid={dx:.0002,dy:.0002,elevation:(x,y)=>1000+(y-46)*METRES*.4};
  const at=localRelief(grid,a);
  assert.equal(at.aspect,180);assert.ok(Math.abs(at.angle-21.8)<.1);
  const times=sunSchedule(a,'2026-01-21');
  const sunny=model(grid,at,times,times[24],0,()=>false);
  const wood=model(grid,at,times,times[24],180,()=>true);
  assert.ok(sunny.first&&sunny.hours>2&&sunny.hours<15);
  assert.ok(wood.shade>=sunny.shade&&wood.wind<sunny.wind);
  assert.equal(localRelief(null,a),null);
});
test('automatic terrain uses the finest complete coverage and can retain separate imagery',()=>{
  const box=extent([a,c]),lines=[{points:[b,c]}];
  const small={id:'summit',...extent([a],30),w:200,h:200};
  const compact={id:'compact',...box,w:60,h:60,key:'compact',saved:1};
  const finer={id:'finer',...box,w:300,h:300,key:'finer',saved:2};
  const base={...box,w:100,h:100,key:'base'};
  const packs=[compact,small,finer];
  assert.deepEqual(matchingPacks(packs,a,a,lines),[finer,compact]);
  assert.deepEqual(matchingPacks(packs,a,a,lines,'summit'),[small]);
  assert.equal(terrainWithPack(base,finer,a),finer);
  assert.equal(terrainWithPack(base,compact,a),base);
  assert.equal(terrainWithPack(null,compact,a),compact);
  assert.equal(terrainWithPack(base,null,a),base);
  const combined=terrainWithPack(base,{...compact,imagery:{w:10,h:10},date:'2025-08-11'},a);
  assert.equal(terrainSpacing(combined,a.lat),terrainSpacing(base,a.lat));
  assert.deepEqual(combined.imagery.bounds,box);
  assert.equal(combined.date,'2025-08-11');
});
test('tile plan limits, terrain conversion and corruption detection',async()=>{
  assert.throws(()=>extent([{lat:90,lon:0}]));
  const box=extent([a,c]),{dem,photo,count}=planPack(box,13,true);
  assert.ok(dem.tiles.length<=36&&count>1&&photo.w<dem.w);
  const tile=new Uint8ClampedArray(256*256*4);
  for(let i=0;i<tile.length;i+=4)tile.set([132,80,0,255],i);
  const z=decodeTiles(dem,new Map(dem.tiles.map(t=>[t.x*dem.n+t.y,tile])));
  assert.ok(z.every(v=>v===1104));
  const pack={meta:{...box,w:dem.w,h:dem.h,hash:await checksum(z)},z};
  const grid=makeGrid(await verifyPack(pack));
  assert.ok(Math.abs(grid.elevation(a.lon,a.lat)-1104)<.001);assert.equal(grid.elevation(10,48),null);
  z[0]=2010;await assert.rejects(verifyPack(pack),/verification/);
  assert.ok(tilePlan(box,11).spacing>dem.spacing);
});

import { dayClock,resortZone,clockLabel,localClock } from '../web/app/sun-time.js';
test('the sunlight slider uses true local dates, skips missing minutes and distinguishes a repeated hour',()=>{
  const zone=resortZone('bcdeff232b');
  assert.equal(zone,'Europe/Prague');
  assert.equal(resortZone('19291bcc85'),'America/Vancouver');
  const mar=dayClock('2026-03-29',zone),oct=dayClock('2026-10-25',zone);
  assert.equal(mar.ticks.length,92);assert.equal(oct.ticks.length,100);
  assert.equal(mar.at('02:01'),null);
  const a=oct.at('02:12'),b=oct.at('02:12',a+3600000);
  assert.equal(clockLabel(a,zone),'02:12 UTC+2');
  assert.equal(clockLabel(b,zone),'02:12 UTC+1');
  const p={lat:50.3948,lon:12.968};
  for(const period of [mar,oct]){
    const schedule=period.schedule(p);
    assert.equal(schedule.length,period.ticks.length/2);
    assert.ok(schedule.every((s,i)=>i===0||s.instant===schedule[i-1].instant+1800000));
    assert.ok(schedule.every(s=>localClock(s.instant,zone).date===period.date));
    assert.ok(schedule.some(s=>s.up>0));
  }
  assert.equal(clockLabel(Date.parse('2026-12-24T05:30Z'),'Asia/Kathmandu'),'11:15 UTC+5:45');
});
