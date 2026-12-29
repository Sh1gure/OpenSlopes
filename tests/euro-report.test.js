import test from 'node:test';
import assert from 'node:assert/strict';
import { euroReport } from '../web/app/euro-report.js';

const row={
  country:'cz',id:'jested',status:'open',checked_at:'2026-12-29T13:41:45.638252+01:00',
  slopes:{open:2,total:15},lifts:{open:2,total:10},
  source_details:{
    conditions:[{url:'https://www.kudyznudy.cz/',attribution_required:null}],
    resort_info:[{url:'https://www.skijested.cz/',attribution_required:true}]
  }
};
const details={
  id:row.id,country:row.country,fetched_at:row.checked_at,source:'https://www.kudyznudy.cz/',updated_at:null,
  lifts:[{id:'lift-1',name:'LD Skalka',status:'open'}],
  slopes:[
    {id:'slope-1',name:' Nová  Skalka ',status:'open',length_m:1500},
    {id:'slope-2',name:'Liberecká',status:'closed',ref:2},
    {id:'slope-3',name:'Slalomák',status:'preparation',map_length_m:870},
    {id:'slope-4',name:'FunPark',status:'new-value'}
  ]
};
const now=Date.parse('2026-12-29T14:00:00+01:00');
const read=(r={},d=null,at=now)=>euroReport('local-map-id',{...row,...r},d,at);

test('European report keeps published totals separate from the named subset and labels',()=>{
  const report=read({},details);
  assert.equal(report.area,'local-map-id');
  assert.equal(report.source,'LiftRadar');
  assert.equal(report.retrievedOnly,true);
  assert.equal(report.issued,Date.parse('2026-12-29T12:41:45.638Z'));
  assert.equal(report.expires,report.issued+6*3600000);
  assert.deepEqual(report.totals,{trails:{open:2,total:15},lifts:{open:2,total:10}});
  assert.deepEqual(report.lines.map(x=>[x.name,x.lift,x.state,x.ref,x.length]),[
    ['LD Skalka',true,'open','',null],['Nová Skalka',false,'open','',1500],
    ['Liberecká',false,'closed','2',null],['Slalomák',false,'unknown','',null],['FunPark',false,'unknown','',null]
  ]);
});

test('summary works without experimental details, preserving missing and zero counts',()=>{
  const report=read({lifts:null,slopes:{open:0,total:15},status:'closed'});
  assert.deepEqual(report.lines,[]);
  assert.deepEqual(report.totals,{lifts:{open:null,total:null},trails:{open:0,total:15}});
  assert.deepEqual(read({slopes:{total:9,open:null}}).totals.trails,{open:null,total:9});
  assert.deepEqual(read({},{...details,lifts_from_map:true,slopes:null}).lines,[]);
  assert.throws(()=>read({lifts:null,slopes:null}));
});

test('source links retain required credits, deduplicate and reject unsafe destinations',()=>{
  const source_details={...row.source_details,conditions:[...row.source_details.conditions,
    ...['javascript:alert(1)','http://insecure.example/','https://user:pass@bad.example/',
      'https://127.0.0.1/','https://bad.example/?token=abc'].map(url=>({url,attribution_required:true}))]};
  assert.deepEqual(read({source_details},details).credits.map(x=>x.url),[
    'https://liftradar.eu/','https://creativecommons.org/licenses/by/4.0/',
    'https://www.kudyznudy.cz/','https://www.skijested.cz/'
  ]);
});

test('freshness uses the check time and local midnight in each resort, independent of device time',()=>{
  for(const [country,checked_at,midnight] of [
    ['cz','2026-12-29T22:30:00+01:00','2026-12-29T23:00:00Z'],
    ['fi','2026-07-04T22:30:00+02:00','2026-07-04T21:00:00Z'],
    ['gb','2026-12-29T23:30:00+01:00','2026-12-30T00:00:00Z']
  ]){
    const end=Date.parse(midnight);
    assert.equal(read({country,checked_at},null,end-1).expires,end);
    assert.throws(()=>read({country,checked_at},null,end));
  }
  assert.throws(()=>read({},null,Date.parse(row.checked_at)+6*3600000));
  assert.throws(()=>read({},null,Date.parse(row.checked_at)-1));
  assert.throws(()=>read({checked_at:'2026-12-29T13:45:00'}));
  assert.throws(()=>read({checked_at:'invalid'}));
});

test('a successful recheck keeps unchanged counts and individual states live until the check expires',()=>{
  const updated_at='2026-12-28T08:26:55.325678+01:00';
  const d={...details,updated_at};
  const report=read({},d);
  assert.equal(report.updatedAt,Date.parse('2026-12-28T07:26:55.325Z'));
  assert.equal(report.issued,Date.parse(row.checked_at));
  assert.equal(report.expires,report.issued+6*3600000);
  assert.deepEqual(report.lines,read({},details).lines);
  assert.equal(report.totals.trails.open,2);
  assert.throws(()=>read({},d,report.expires),{code:'report-expired',checkedAt:report.issued});
  const late={...row,checked_at:'2026-12-29T23:30:00+01:00'};
  const midnight=Date.parse('2026-12-30T00:00:00+01:00');
  const lateDetails={...d,fetched_at:late.checked_at};
  assert.equal(read(late,lateDetails,midnight-1).expires,midnight);
  assert.throws(()=>read(late,lateDetails,midnight),{code:'report-expired'});
});

test('missing, malformed or later-than-checked change times are omitted without dropping current data',()=>{
  for(const updated_at of [undefined,null,'invalid','2026-12-29T12:45:00Z','2026-12-29T15:00:00Z']){
    const report=read({},{...details,updated_at});
    assert.equal(report.updatedAt,null);
    assert.equal(report.expires,read().expires);
    assert.deepEqual(report.lines,read({},details).lines);
  }
});

test('rejects no report, invalid totals and incompatible detail runs without corrupting the index',()=>{
  for(const input of [{status:'no_report'},{status:'closed'},{id:'../another'},
    {slopes:{open:4,total:3}},{lifts:{open:-1,total:2}},{lifts:{open:'2',total:3}}]){
    assert.throws(()=>read(input));
  }
  for(const change of [{id:'different'},{country:'de'},{fetched_at:'2026-12-29T12:10:00Z'},
    {lifts:[...details.lifts,{...details.lifts[0],status:'closed'}]},{slopes:{}}]){
    assert.throws(()=>read({},{...details,...change}));
  }
  assert.throws(()=>read({slopes:{open:0,total:15}},details));
  assert.equal(read().totals.trails.open,2);
});
