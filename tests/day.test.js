import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync,zipSync,strToU8,strFromU8 } from 'fflate';
import { terrainAltitude } from '../web/app/transfer.js';
import { analyze, METRES } from '../web/app/analysis.js';
import { skiArchive, toKmz,localArchiveDate } from '../web/app/ski-files.js';
import { liftHints, driveStart, grades,inspectTrack } from '../web/app/snowday.js';
import { encryptArchive,decryptArchive } from '../web/app/encrypted.js';
import { readFile } from 'node:fs/promises';
import { sampleDay,loadCatalog, HOME } from '../web/app/atlas.js';

const line=(n,len,slope=0,dt=4000)=>Array.from({length:n},(_,i)=>({t:i*dt,lat:i*len/METRES,lon:7,z:500+i*slope}));
test('a sustained mapped gondola counts, crossing and high-speed descents do not',()=>{
  for(const z of [0,-5]) {
    const points=line(25,20,z),lines=[{points,lift:true}];
    const rides=liftHints(points,lines);assert.deepEqual(rides,[[0,96000]]);
    const a=analyze(points,{}, {rides});
    assert.equal(a.summary.lifts,1);assert.equal(a.summary.distance,0);
    assert.deepEqual(liftHints(line(25,20,z,1000),lines),[]);
    assert.deepEqual(liftHints(points,[{lift:true,points:points.map(p=>({...p,lat:0,lon:7+p.lat}))}]),[]);
  }
});
test('idle intervals, weak GPS and driving suggestions preserve original points',()=>{
  const noisy=line(20,0,-8);noisy.forEach((p,i)=>{p.lat+=(i%2)*2/METRES;});
  assert.equal(analyze(noisy).summary.moving,0);
  const pts=line(20,10,-8),anomaly={...pts[4],t:pts[4].t+1000,lat:pts[4].lat+50/METRES};
  assert.equal(analyze([...pts.slice(0,5),anomaly,...pts.slice(5)]).rejected,1);
  const stop={...pts.at(-1),t:pts.at(-1).t+35000};pts.push(stop);
  for(let i=1;i<=38;i++)pts.push({...stop,t:stop.t+2000*i,lat:stop.lat+45*i/METRES});
  const driveCut=driveStart(pts);assert.equal(driveCut,stop.t);
  assert.equal(analyze(pts,{}, {driveCut}).points.length,21);
  assert.ok(analyze(pts).summary.distance>1500);assert.equal(pts.length,59);
});
test('cat mode recognizes gentle climbs. Grade respects pauses',()=>{
  const points=line(20,15,.8);points[10].break=true;
  assert.equal(grades(points)[10],null);
  delete points[10].break;
  assert.equal(analyze(points,{}, {cat:true}).summary.cats,1);
  assert.equal(analyze(points).summary.lifts,0);
});
test('offline track matching identifies the sample resort',async()=>{
  const fetch=globalThis.fetch;
  globalThis.fetch=async p=>new Response(await readFile(new URL('../web/'+p,import.meta.url)));
  try{await loadCatalog();const {points}=await sampleDay(),tags=await inspectTrack(points,HOME);
    assert.equal(tags.areaId,HOME);assert.equal(analyze(points,{},tags).summary.runs,5);
    assert.equal((await inspectTrack(line(15,10))).areaId,null);
  }finally{globalThis.fetch=fetch;}
});
test('both compressed ski formats preserve Unix time and reject invalid backup contents',()=>{
  for(const key of ['GPS.csv','Nodes.csv','archive/RawGPS.csv']){
    const file=zipSync({[key]:strToU8('time,lat,lon,alt,course,speed,acc\n1769070000,46,7,500,0,10,5\n1769070001,46.0001,7,495,0,10,4')});
    const result=skiArchive(file);
    assert.equal(result.points.length,2);assert.equal(result.points[0].t,1769070000000);
    assert.equal(result.source,key==='Nodes.csv'?'Ski Tracks':'Slopes');
  }
  assert.equal(localArchiveDate(Date.UTC(2026,1,1,23),'+0130'),'2026-02-02');
  assert.throws(()=>skiArchive(zipSync({'strange.db':strToU8('other')})),/older database/);
});
test('KMZ respects breaks, XML escaping and drive cuts',()=>{
  const points=line(12,10);points[5].break=true;
  const kml=strFromU8(unzipSync(toKmz({points,driveCut:points[8].t,title:'A & B'}))['doc.kml']);
  assert.equal(kml.match(/<LineString>/g).length,2);
  assert.match(kml,/A &amp; B/);assert.ok(!kml.includes(String(points.at(-1).lat)));
});
test('private backup round-trips and detects a wrong password or modified payload',async()=>{
  const password='wilderness not for sharing',plain='{"days":"private"}',sealed=await encryptArchive(plain,password);
  assert.ok(!sealed.includes(plain));assert.equal(await decryptArchive(sealed,password),plain);
  await assert.rejects(decryptArchive(sealed,'no matching password'));
  const box=JSON.parse(sealed);box.content=(box.content[0]==='C'?'B':'C')+box.content.slice(1);
  await assert.rejects(decryptArchive(box,password));
});

test('live lift matching agrees with a full replay during waits, pauses, asset changes and a new ski day',()=>{
  const trail=line(74,7,-.5,1600),lift=[{points:trail,lift:true}],other=[{points:trail,lift:false}],raw=[];
  trail[31].break=true;
  const wait=trail.slice(0,51).map(p=>({...p}));
  for(let i=0;i<14;i++)wait.push({...wait.at(-1),t:wait.at(-1).t+1800});
  wait.push(...trail.slice(51).map(p=>({...p,t:p.t+14*1800})));
  for(const p of wait){
    raw.push(p);
    assert.deepEqual(liftHints(raw,lift,true),liftHints(raw,lift));
  }
  assert.equal(liftHints(raw,lift,true).length,3);
  assert.deepEqual(liftHints(raw,other,true),[]);
  assert.deepEqual(liftHints(raw,lift,true),liftHints(wait,lift));
  raw.length=0;raw.push(...line(50,9,0,1800));
  assert.deepEqual(liftHints(raw,lift,true),liftHints(raw,lift));
});
test('a 30,000 fix day tolerates a restart, a missing altitude block and low quality fixes',()=>{
  const points=[],lines=[{points:line(110,8),lift:true}];
  for(let i=0;i<30000;i++){
    const n=i%200,k=n<100?n:200-n;
    points.push({lat:k*8/METRES,lon:7+(n<100?0:.0006),t:i*1500,z:i>=8000&&i<8200?null:950+k*3,acc:5,
      break:i===8000||i===8200});
    if(i%11===0)liftHints(points,lines,true);
  }
  const rides=liftHints(points,lines,true);assert.deepEqual(rides,liftHints(points,lines));
  const result=analyze(points,{}, {rides});
  assert.equal(result.points.length,30000);
  assert.ok(result.summary.runs>=148);assert.ok(result.summary.lifts>=148);
  assert.ok(result.summary.distance>100000&&result.summary.distance<150000);
  assert.equal(result.heights[8001],null);
  assert.equal(analyze(points.concat({...points.at(-1),acc:85,t:45000000})).rejected,1);
});

test('use terrain only within unmeasured blocks and preserve original fixes across device handoff',()=>{
  const points=line(150,10,-3,1000),grid={key:'test',elevation:(lon,lat)=>990-0.2*lat*METRES};
  points[40].break=true;points[100].break=true;
  for(let i=40;i<100;i++)points[i].z=null;
  points[125].z=null;
  const live=terrainAltitude(points,grid);
  assert.equal(live.estimated,true);
  assert.equal(live.points[0].z,500);
  assert.equal(live.points[40].z,910);assert.equal(points[40].z,null);
  assert.equal(live.points[125].z,null);
  assert.equal(analyze(live.points).summary.runs,3);
  assert.equal(terrainAltitude(points,null).estimated,false);
  points[40].z=312;
  assert.equal(terrainAltitude(points,grid).points,points);
  for(let i=41;i<150;i++)points[i].t+=120000;
  assert.equal(terrainAltitude(points,grid).points[41].z,908);
});
