import test from 'node:test';
import assert from 'node:assert/strict';
import {hubReport,hubURL,inHubRegion} from '../web/app/czech-hub.js';

const now=Date.parse('2026-12-29T12:00:00Z');
const area={id:'local',name:'Janské Lázně - Černá hora',center:[15.76,50.65],iso:'CZ'};
const iso=minutes=>new Date(now+minutes*60000).toISOString();
const slope={name:'Hofmanky',entityId:'slope:cerna-hora:5a',entityType:'slope',
  status:'open',session:'day',validUntil:iso(20),stale:false};
const lift={name:'Express',entityId:'lift:cerna-hora:a4',entityType:'lift',status:'hold',
  session:'day',validUntil:iso(15),todayHours:{opens:'08:30',closes:'16:00'}};
function snapshot(items=[slope,lift]){
  return {meta:{snapshotAt:iso(-3),stale:false},data:[
    {areaId:'area:cerna-hora',name:'Černá hora',seasonPhase:'in-season',items},
    {areaId:'area:pec',name:'Pec pod Sněžkou',seasonPhase:'in-season',
      items:[{...slope,name:'Javor 1',entityId:'slope:pec:1b',status:'closed'}]}
  ]};
}

test('one Czech snapshot resolves full resort names and labelled map sectors',()=>{
  assert.equal(hubURL,'https://data.skiresort.cz/api/v2/status?lang=cs');
  const json=snapshot([slope,lift,{...lift,session:'summer-day',status:'open'},
    {...slope,session:'evening',status:'closed'},{...slope,entityType:'attraction'}]);
  const r=hubReport(area,json,now);
  assert.equal(r.area,area.id);
  assert.equal(r.issued,now-3*60000);
  assert.equal(r.expires,now+15*60000);
  assert.equal(r.retrievedOnly,true);
  assert.deepEqual(r.lines.map(l=>[l.name,l.lift,l.state,l.hours]),
    [['Hofmanky',false,'open',''],['Express',true,'hold','08:30 – 16:00']]);
  assert.deepEqual(r.lines.map(l=>l.ref),['5a','']);
  const second=hubReport({id:'other',title:'Pec pod Snezkou',lat:50.68,lon:15.72,iso:'CZ'},json,now);
  assert.equal(second.area,'other');
  assert.equal(second.lines[0].name,'Javor 1');
  assert.equal(second.lines[0].state,'closed');
  assert.equal(second.lines.length,1);
});

test('only scoped piste codes can match an unnamed map line',()=>{
  const rows=['1a1','1a2','5a:other','5a-park',''].map(code=>({...slope,entityId:'slope:cerna-hora:'+code}));
  assert.deepEqual(hubReport(area,snapshot(rows),now).lines.map(x=>x.ref),['1a1','1a2','','','']);
});

test('rejects neighbours, ambiguous names, duplicates and cross-area records',()=>{
  for(const a of [null,{...area,custom:true},{...area,iso:'PL'},{...area,center:[12.96,50.39]}]){
    assert.equal(inHubRegion(a),false);
    assert.equal(hubReport(a,snapshot(),now),null);
  }
  assert.equal(hubReport({...area,name:'U Karla'},snapshot(),now),null);
  const json=snapshot();
  json.data.push(json.data[0]);
  assert.equal(hubReport(area,json,now),null);
  assert.equal(hubReport(area,snapshot([slope,slope]),now),null);
  assert.equal(hubReport(area,snapshot([{...slope,entityId:'slope:pec:1b'}]),now),null);
  assert.equal(hubReport(area,snapshot([]),now),null);
});

test('expired or missing day status cannot be restored by a schedule or past status',()=>{
  const json=snapshot();
  for(const meta of [{stale:true},{snapshotAt:iso(-31)},{snapshotAt:iso(3)},{snapshotAt:'bad'}]){
    assert.equal(hubReport(area,{...json,meta:{...json.meta,...meta}},now),null);
  }
  json.data[0].seasonPhase='off-season';
  assert.equal(hubReport(area,json,now),null);
  for(const change of [{session:'evening'},{validUntil:iso(0)},{stale:true},{status:'partial'},{status:'unknown',lastKnown:'open'}]){
    assert.equal(hubReport(area,snapshot([{...slope,...change},lift]),now),null);
  }
  const r=hubReport(area,snapshot([slope,{...lift,validUntil:iso(-1)}]),now);
  assert.equal(r.lines[1].state,'unknown');
  assert.equal(r.lines[1].hours,'');
});

test('retains the operator and Sitour credits without following links from the feed',()=>{
  const json=snapshot();
  json.meta.attributions=[{text:'More data',url:'https://example.org/'}];
  const {credits}=hubReport(area,json,now);
  assert.ok(credits.some(c=>c.name.includes('MEGA PLUS')));
  assert.ok(credits.some(c=>c.name.includes('www.holidayinfo.cz, (c) Sitour CZ')));
  assert.ok(credits.some(c=>c.name==='More data'));
  assert.ok(credits.every(c=>/^https:\/\/(?:data\.skiresort\.cz|www\.holidayinfo\.cz)\//.test(c.url)));
});
