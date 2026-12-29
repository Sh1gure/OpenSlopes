import test from 'node:test';
import assert from 'node:assert/strict';
import { mapOps } from '../web/app/weather.js';

const row=(name,ref='',state='open',lift=false)=>({name,ref,state,lift,groomed:false});
const lift=(name,ref='',state='open')=>row(name,ref,state,true);
const feature=(id,name,ref='',lift=false)=>({id,name,ref,lift});
const match=(rows,lines)=>mapOps({area:'test',lines:rows,credits:[{name:'Source'}]},lines);

test('European lifts use whole local names and recognize Czech lift labels',()=>{
  const rows=[lift('LD Skalka'),lift('LV Staré Pláně'),lift('Zahrádky 2'),lift('Černohorský Express')];
  const mapped=match(rows,[
    feature(1,'Lanová dráha Skalka','C',true),feature(2,'Vlek Staré Pláně','H',true),
    feature(3,'Zahrádky II','',true),feature(4,'Černohorský Express, Schwarzhorn Express','A1',true),
    feature(5,'Skalka'),feature(6,'Nová Skalka','',true),feature(7,'Vlek Skalka','',true)
  ]);
  assert.deepEqual(mapped,{1:rows[0],2:rows[1],3:rows[2],4:rows[3]});
});

test('leading references and exact names support split pistes without overriding conflicting numbers',()=>{
  const rows=[row('2 Spannagelabfahrt'),row('2 Unterm Eisbruch','','closed'),row('11a Kaserereck'),row('17b')];
  const mapped=match(rows,[
    feature(1,'Spannagelabfahrt','2'),feature(2,'Unterm Eisbruch','2'),feature(3,'','2'),
    feature(4,'Kaserereck','11A'),feature(5,'Kaserereck','11b'),feature(6,'Tuxerjoch','17b'),
    feature(7,'','11a'),feature(8,'Unrelated','11a')
  ]);
  assert.deepEqual(mapped,{1:rows[0],2:rows[1],4:rows[2],6:rows[3]});
});

test('no guesses on reused numbers, unidentified variants or conflicting sections',()=>{
  const rows=[row('6 Schlegeis'),row('6 Schlegeis','','closed'),row('13 Lärmstange'),
    row('13 Gletscherzunge','','closed'),lift('6er Sommerberg'),lift('8er Sommerberg','','closed'),
    row('12 Höllscharte'),row('14','','closed')];
  const mapped=match(rows,[
    feature(1,'Schlegeis','6'),feature(2,'13'),feature(3,'Sommerberg','',true),
    feature(4,'8er Sommerberg','',true),feature(5,'Höllscharte','12'),feature(6,'Höllscharte','14'),
    feature(7,'Höllscharte')
  ]);
  assert.deepEqual(mapped,{4:rows[5],5:rows[6],6:rows[7]});
});

test('matches numbered hubs including unnamed atlas lines, but never by report order or across types',()=>{
  const rows=[row('Duncan 1','1e'),row('Duncan 2','2e'),row('U lesa','3e'),lift('Duncan','E1')];
  assert.deepEqual(match(rows,[feature(1,'','2e'),feature(2,'1e'),feature(3,'','3e',true),
    feature(4,'Duncan','e1',true),feature(5,'','1e, 2e'),feature(6,'','4e')]),{1:rows[1],2:rows[0],4:rows[3]});
});

test('matching preserves map edits and does not change ordinary imported file rules',()=>{
  const lines=[{id:7,original:feature(2,'Spannagelabfahrt','2')}];
  const rows=[row('2 Spannagelabfahrt')];
  assert.deepEqual(match(rows,lines),{7:rows[0]});
  assert.deepEqual(mapOps({area:'test',lines:rows},lines),{});
});
