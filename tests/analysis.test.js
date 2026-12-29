import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { analyze, distance, seasonOf, totals, accepts, METRES } from '../web/app/analysis.js';
import { AREAS, HOME, loadCatalog, getGrid, getLines, sampleDay, searchAreas } from '../web/app/atlas.js';
import { profile } from '../web/app/ui.js';
import { nearestSample } from '../web/app/playback.js';
import { SkiMap } from '../web/app/map.js';
import { matchTrails } from '../web/app/trails.js';

const path = elevations => elevations.map((z, i) => ({ t: i*2000, lat: i*18/METRES, lon: 7, z }));
const near = (x,y,tol=0.1) => assert.ok(Math.abs(x-y) < tol, x+' does not match '+y);

test('calculates city-scale distances and crosses the antimeridian', () => {
  near(distance({ lat: 0, lon: 179.99 }, { lat: 0, lon:-179.99 }),2223.90);
  near(distance({ lat: 60, lon: 0 }, { lat: 60, lon:.01 }),555.98);
});

test('summaries separate descents, lift time and idle time', () => {
  const raw = path([1000,950,900,930,980,990,960,925,900]);
  raw.push({...raw.at(-1), t:22000});
  const data = analyze(raw);
  assert.deepEqual(data.legs.map(l=>l.kind),['run','lift','run']);
  assert.equal(data.summary.vertical,190);
  assert.equal(data.summary.ascent,90);
  assert.equal(data.summary.riding,6);
  assert.equal(data.summary.moving,10);
  assert.equal(data.summary.idle,6);
  near(data.summary.distance,5*Math.hypot(18,18));
  near(data.summary.elapsed,22);
});

test('ignores a roller plus an isolated vertical outlier', () => {
  const day = analyze(path([570,530,530,1900,510,490,505,520,490,455,401]));
  assert.equal(day.summary.runs,1);
  assert.equal(day.summary.lifts,0);
  assert.equal(day.summary.vertical,169);
});

test('can reclassify and exclude any leg without editing original points', () => {
  const raw = path([500,450,400,430,480,500]);
  const result = analyze(raw, {'0':'rest', '4000':'run'});
  assert.equal(result.summary.lifts,0);
  assert.equal(result.summary.runs,1);
  assert.equal(result.summary.idle,4);
  assert.equal(result.legs[1].detected,'lift');
  assert.equal(analyze(raw).summary.lifts,1);
});

test('unknown heights preserve distance and never invent runs or vertical', () => {
  const raw = path([null,null,null,null]);
  const result = analyze(raw);
  assert.equal(result.summary.runs,0);
  near(result.summary.distance,54);
  assert.equal(result.summary.high,null);
  assert.equal(result.summary.vertical,0);
  assert.equal(result.legs[0].kind,'track');
  assert.deepEqual(analyze(path([500,null,400])).heights,[500,450,400]);
});

test('a pause, lost GPS and rejected first fix cannot make artificial connections', () => {
  const raw = path([1000,960,920,450,430,400]);
  raw[3].break = true;
  raw[3].acc = 80;
  const {summary,points,rejected} = analyze(raw);
  assert.equal(points[3].break,true);
  assert.equal(rejected,1);
  assert.equal(summary.vertical,110);
  assert.equal(summary.elapsed,6);
  const gap = path([910,880,640,590]);
  gap[2].t += 180000;
  gap[3].t += 180000;
  assert.equal(analyze(gap).summary.vertical,80);
});

test('zoom keeps an off-centre pointer anchored on the same geographic point',()=>{
  const map=Object.assign(Object.create(SkiMap.prototype),{
    lat:46,lon:7.6,ppm:.16,w:1100,h:740,inset:{left:390,bottom:22,top:0},schedule(){}
  });
  const point={lat:45.993,lon:7.613};
  for (const tilt of [true,false]) {
    map.tilt=tilt;
    map.grid={elevation:()=>2850};
    const [x,y]=map.point(point);
    map.zoom(2.6,x,y);
    const [a,b]=map.point(point);
    near(a,x,.01);near(b,y,.01);
    map.zoom(1/2.6,x,y);
  }
});

test('a tilted route remains centered at large elevations',()=>{
  const map=Object.assign(Object.create(SkiMap.prototype),{
    tilt:true,grid:{elevation:()=>4190},ppm:.1,w:1000,h:700
  });
  const points=[{lon:12.3,lat:47},{lon:12.301,lat:47.002}];
  map.fitPoints(points);
  near((map.point(points[0])[1]+map.point(points[1])[1])/2,map.frame.y,.02);
});

test('trail labels ignore distant or perpendicular paths, and cannot change stats',()=>{
  const raw=path([900,875,850,825,800,775,750,725,700,675]);
  const day=analyze(raw),before=JSON.stringify(day.summary);
  matchTrails(day,[{lift:false,name:'Elsewhere',points:raw.map(p=>({...p,lon:8}))},
    {lift:false,name:'Crossing',points:[{lat:raw[5].lat,lon:6.999},{lat:raw[5].lat,lon:7.001}]},
    {lift:true,name:'Parallel lift',points:raw}]);
  assert.equal(day.legs[0].near,undefined);
  matchTrails(day,[{lift:false,name:'Right trail',points:raw}]);
  assert.equal(day.legs[0].near,'Right trail');
  assert.equal(JSON.stringify(day.summary),before);
});

test('rejects invalid coordinates, impossible jumps, old and poor fixes', () => {
  const [a,b] = path([500,400]);
  for (const patch of [{lat:91},{lon:182},{t:-42},{t:0},{z:NaN},{acc:61},{lon:1}])
    assert.equal(accepts(a,{...b,...patch}),false);
  assert.equal(accepts(a,b),true);
  assert.equal(accepts(a,{...b,lon:1,break:true}),true);
});

test('stationary fixes do not create a downhill run', () => {
  const fixes = path([1400,1410,1428,1440,1415,1390,1370]).map(p=>({...p,lat:0,acc:7}));
  const { summary } = analyze(fixes);
  assert.equal(summary.vertical,0);
  assert.equal(summary.runs+summary.lifts,0);
  assert.equal(summary.moving,0);
});

test('seasons and per-day counts respect multiple sessions in one day', () => {
  assert.equal(seasonOf('2026-03-04'),2025);
  assert.equal(seasonOf('2026-07-01'),2026);
  assert.equal(seasonOf('2026-01-01',1),2026);
  const s = { date: '2026-02-01', areaId:'a', summary:{distance:400,moving:20,top:25} };
  const sum = totals([s,s,{...s,date:'2026-02-02'}]);
  assert.deepEqual([sum.days, sum.average, sum.top, sum.distance, sum.areas],[2,20,25,1200,1]);
});

test('bundled ski area search, height data and sample work entirely offline', async () => {
  const fetch = globalThis.fetch;
  globalThis.fetch = async path => new Response(await readFile(new URL('../web/'+path,import.meta.url)));
  try {
    await loadCatalog();
    assert.ok(AREAS.size>3000);
    assert.equal(searchAreas('cervinia')[0].id,HOME);
    assert.match(searchAreas('solden')[0].title,/Sölden/);
    const lines = await getLines(AREAS.get(HOME));
    assert.ok(lines.length > 300);
    const grid = await getGrid('matterhorn');
    near(grid.elevation(7.73212,46.00167),1860,15);
    assert.equal(grid.elevation(-101,30),null);
    const sample = analyze((await sampleDay()).points);
    assert.equal(sample.rejected,0);
    assert.equal(sample.summary.runs,5);
    assert.equal(sample.summary.lifts,5);
    assert.ok(sample.summary.distance>26000);
    matchTrails(sample,lines);
    assert.match(sample.legs[1].near,/Kumme/);
    assert.equal(sample.legs.filter(l=>l.near).length,10);
  } finally { globalThis.fetch = fetch; }
});

test('short speed spikes are limited once for the summary, lap, graph and map',()=>{
  let t=0,y=0;
  const raw=[{t,lat:0,lon:7,z:500}];
  for(const [ms,v] of [[1000,10],[1000,10],[600,46],[1800,10],[2000,10],[1000,10]]){
    t+=ms;y+=v*ms/1000;raw.push({t,lat:y/METRES,lon:7,z:500,v});
  }
  const a=analyze(raw),leg=a.legs[0];
  assert.ok(leg.limited && a.summary.top<12);
  assert.equal(leg.top,Math.max(...a.speeds));
  assert.equal(leg.top,a.speeds[leg.peakAt]);assert.equal(a.summary.top,leg.top);
  assert.equal(raw[3].v,46);
});

test('sustained speed is independent of sample rate and never crosses a break',()=>{
  for(const ms of [125,500,1000,1500,3000,6000]){
    const points=[];
    for(const [i,speed] of [22,6].entries())for(let j=0;j<=12000/ms;j++){
      points.push({t:i*30000+ms*j,lat:45+(j*ms*speed/1000)/METRES,lon:7,z:500,
        v:speed,break:!!i&&!j});
    }
    const a=analyze(points);
    assert.deepEqual(a.legs.map(l=>l.top),[22,6]);
    assert.equal(a.speeds[a.legs[1].from],0);
    assert.equal(a.legs[1].peakAt,a.legs[1].from+1);
  }
});

test('sparse intervals retain a useful average and stale zero readings cannot hide travel',()=>{
  const a=analyze([0,5,85,90].map((m,i)=>({lat:m/METRES,lon:7,z:500,t:[0,1000,21000,22000][i],v:0})));
  assert.equal(a.speeds[2],4);
  assert.ok(a.legs[0].sparse && a.summary.top>=4);
  const two=analyze([{lat:0,lon:7,t:0},{lat:10/METRES,lon:7,t:1000}]);
  assert.ok(two.legs[0].sparse);near(two.summary.top,10);
});

test('chart preserves brief peaks, both endpoints and separate parts on an elapsed axis',()=>{
  const values=Array.from({length:30000},()=>55);
  values[14]=90;values[28999]=null;values[29999]=40;
  const graph=profile(values);
  const stroke=graph.match(/<path d="([^"]*)" stroke=/)[1];
  assert.ok(stroke.includes(' 9.00') && stroke.endsWith('330.00 73.00'));
  assert.equal(stroke.match(/M/g).length,2);
  assert.ok(stroke.length<12000);
  assert.equal(profile([null,null]),'');
  const times=[0,125,950,999,1000,1500];
  const parts=profile([1,4,0,10,5,0],'profile',times,[false,false,false,false,true,false]);
  assert.match(parts,/27\.50 47\.40/);
  assert.match(parts,/M220\.00 41\.00/);
  assert.equal(nearestSample(times,963),2);
  assert.equal(nearestSample(times,992),3);
  assert.equal(nearestSample(times,0),0);assert.equal(nearestSample(times,1600),5);
});

test('a provider repeating the last fix on resume cannot add speed or distance across a pause',()=>{
  const fix=(t,m,z,v=8)=>({t:t*1000,lat:50+m/METRES,lon:13,z,acc:5,v});
  const before=[fix(0,0,1200),fix(2,16,1196),fix(4,32,1192)];
  const repeat=[{...fix(37,32,1192),break:true},fix(39,32,1192)];
  const resumed=[fix(41,100,1170),fix(43,116,1165),fix(45,132,1160),fix(47,148,1155)];
  const a=analyze([...before,...repeat,...resumed]);
  assert.equal(a.rejected,2);assert.equal(a.points[3].t,41000);assert.ok(a.points[3].break);
  assert.ok(a.summary.top<9 && a.summary.distance<86);
  assert.equal(a.summary.elapsed,10);
  assert.equal(a.legs.length,2);
  const stayed=analyze([...before,...repeat,fix(41,48,1187),fix(43,64,1182)]);
  assert.equal(stayed.rejected,0);assert.equal(stayed.summary.idle,2);
  const skied=analyze([...before,...repeat,fix(41,100,1170,34)]);
  assert.equal(skied.rejected,0);
  const sparse=analyze([...before,...repeat,fix(70,100,1170)]);
  assert.equal(sparse.rejected,0);
});
