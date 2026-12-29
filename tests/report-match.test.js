import test from 'node:test';
import assert from 'node:assert/strict';
import { matchReports } from '../web/app/report-match.js';

const area=(name,options={})=>({id:'atlas',iso:'CZ',name,center:[15,50],lifts:8,...options});
const row=(name,options={})=>({id:'operator',country:'cz',name,location:{lat:50.01,lon:15},
  lifts:{total:9},...options});

test('match whole Czech names, alternative names and resort labels without any ID table',()=>{
  for(const [a,r] of [
    [area('Špindlerův Mlýn'),row('Spindleruv Mlyn')],
    [area('Skiareál Ještěd, Jeschken'),row('Ještěd')],
    [area('Skiareál Kamenec'),row('Jablonec nad Jizerou',{aliases:['Ski areál Kamenec']})],
    [area('Lipno-Kramolín'),row('Lipno')],
    [area('Test – Nový Vrch'),row('Nový Vrch / Test')],
    [area('Unbekannt',{title:'Zermatt',iso:'CH'}),row('Zermatt',{country:'ch'})],
    [area('Skigebiet Weißsee',{iso:'AT'}),row('Weisssee',{country:'at'})],
    [area("Estació d'Esquí de Port-Ainé",{iso:'ES'}),row('Port Ainé',{country:'es'})]
  ]){
    const areas=new Map([[a.id,a]]);
    const out=matchReports(areas.values(),[r]);
    assert.equal(out.get(a.id),r,a.name);
  }
});

test('do not use geographic proximity, fragments, country mismatches or unrelated village names',()=>{
  const a=area('Kamenec',{locality:'Vesnice',region:'Krkonoše'});
  for(const r of [
    row('Other',{id:'kamenec'}),row('Vesnice'),row('Krkonoše'),row('Kamenec nad řekou'),
    row('Kamenec',{country:'sk'}),row('Kamenec',{location:{lat:51,lon:15}}),
    row('Kamenec',{lifts:{total:80}}),row('Village',{aliases:['Kamenec'],location:{lat:50.04,lon:15}})
  ])assert.equal(matchReports([a],[r]).size,0,r.name);
  assert.equal(matchReports([area('Alpha - South')],[row('Alpha - North')]).size,0);
});

test('reject ambiguous groups in either direction instead of assigning the closest report',()=>{
  const north=row('North',{id:'north',aliases:['Valley']});
  const south=row('South',{id:'south',aliases:['Valley'],location:{lat:50,lon:15}});
  const valley=area('Valley');
  assert.equal(matchReports([valley],[north,south]).size,0);
  assert.equal(matchReports([area('North / South')],[north,south]).size,0);
  assert.equal(matchReports([area('North'),area('South',{id:'other'})],[row('North / South')]).size,0);
  assert.equal(matchReports([area('North')],[north,row('North',{id:'another'})]).size,0);
  assert.equal(matchReports([area('North')],[north,row('Other',{id:'north'})]).size,0);
  for(const rows of [[south,north],[north,south]]){
    const out=matchReports([area('North'),valley],rows);
    assert.deepEqual([...out],[['atlas',north]]);
  }
});

test('prefer the full ski area name to an alias even when a sector is nearer',()=>{
  const full=area('Mountain',{lat:50.03,lon:15}),part=area('Peak',{id:'peak'});
  const report=row('Mountain',{aliases:['Peak']});
  assert.deepEqual([...matchReports([full,part],[report])],[[full.id,report]]);
  const far={...full,lat:50.1};
  assert.equal(matchReports([far],[report]).size,0);
  assert.equal(matchReports([{...far,lifts:53}],[{...report,lifts:{total:49}}]).size,1);
});

test('invalid rows and missing coordinates never match or prevent a later valid match',()=>{
  const good=row('Ještěd');
  const reports=[null,{},row('Ještěd',{id:'../escape'}),row('Ještěd',{name:[]}),
    row('Ještěd',{location:{lat:91,lon:15}}),row('Ještěd',{location:null}),
    row('Ještěd',{location:{lat:'50',lon:15}}),good];
  const areas=[null,{},area('Ještěd',{center:null}),area('Ještěd')];
  assert.deepEqual([...matchReports(areas,reports)],[['atlas',good]]);
});
