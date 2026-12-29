import test from 'node:test';
import assert from 'node:assert/strict';
import {backupParts,previewParts} from '../web/app/portable.js';
import {encryptArchive,decryptArchive} from '../web/app/encrypted.js';
import {restoredSettings} from '../web/app/restore-library.js';
import {toKmz,localArchiveDate,skiArchive} from '../web/app/ski-files.js';
import {asGpx} from '../web/app/transfer.js';
import {strFromU8,unzipSync,strToU8,zipSync} from 'fflate';

const label='Klínovec, Krkonoše a Pařezovka';
const records=['sessions','sessions','places','trips'].map((k,i)=>[k,{id:i,name:label.repeat(2)}]);
const collect=async parts=>{const rows=[];for await(const s of parts)rows.push(s);return rows;};

test('a normal library remains a single OpenSlopes JSON backup and an empty logbook keeps its settings',async()=>{
  const [whole]=await collect(backupParts(records,{units:'imperial'}));
  assert.equal(whole.last,true);
  const fields=JSON.parse(whole.text);
  assert.deepEqual(fields.sessions,[records[0][1],records[1][1]]);
  assert.equal(fields.batch,undefined);
  assert.equal(fields.places[0].name,label.repeat(2));
  assert.equal(fields.trips[0].id,3);
  assert.equal(fields.preferences.units,'imperial');
  const [empty]=await collect(backupParts([],{language:'cs'}));
  assert.deepEqual(JSON.parse(empty.text),{format:'OpenSlopes',version:1,sessions:[],preferences:{language:'cs'}});
});

test('UTF-8 backup parts preserve whole records, detect missing files and unlock independently',async()=>{
  const parts=await collect(backupParts(records,{language:'cs'},100));
  assert.equal(parts.length,4);
  const content=parts.map(p=>JSON.parse(p.text)),segments=content.map(v=>v.batch);
  for(const [i,p] of content.entries()){
    const [field,item]=records[i];
    assert.deepEqual(p[field],[item]);assert.ok(Array.isArray(p.sessions));
    assert.equal(p.batch.part,i+1);assert.equal(p.batch.last,i===3);
    assert.equal(p.batch.series,parts[0].series);
  }
  assert.match(previewParts([segments[0],segments[1],segments[3]])[0],/Partial/);
  assert.match(previewParts(segments.slice(0,3))[0],/Partial/);
  assert.match(previewParts([...segments.reverse(),segments[0]])[0],/Complete/);
  const key='temporary test passphrase';
  const encrypted=await encryptArchive(parts[2].text,key);
  assert.ok(!encrypted.includes('Pařezovka'));
  assert.deepEqual(JSON.parse(await decryptArchive(encrypted,key)),content[2]);
});

test('exports read one part ahead and never turn a missing day into a successful last part',async()=>{
  let pulled=0;
  async function* changes(){
    for(const entry of records){pulled++;yield entry;}
    yield ['sessions',null];
  }
  const exportRows=backupParts(changes(),null,10);
  const a=await exportRows.next();
  assert.equal(pulled,2);
  assert.ok(!a.value.last);
  await assert.rejects(collect(exportRows),/library changed/);
});

test('restore keeps local map edits and excludes shared contacts, membership and received copies',()=>{
  const p={id:'a'.repeat(32),type:'place',name:'Sraz',points:[{lat:50.4,lon:12.96}]};
  const trip={id:'b'.repeat(32),name:label,start:'2026-12-26',end:'2026-12-28',areas:['bcdeff232b'],members:[{id:'unauthenticated'}]};
  const merges=restoredSettings([{places:[p,{...p,owner:'stranger',id:'f'.repeat(32)}],trips:[trip,{...trip,host:'other',id:'d'.repeat(32)}]}]);
  const list=merges.places([{...p,name:'Local edit'}]);
  assert.equal(list.length,1);assert.equal(list[0].name,'Local edit');
  const plans=merges.trips({notices:['kept']});
  assert.equal(plans.trips.length,1);assert.deepEqual(plans.trips[0].members,[]);assert.deepEqual(plans.notices,['kept']);
  assert.throws(()=>restoredSettings([{places:[{type:'place',points:[]}]}]));
});

test('GPX and KMZ preserve time gaps even for retained raw drive trims and missing altitude',()=>{
  const day={title:label,sport:'ski',driveCut:300000,points:[0,1,206,207,350].map((t,i)=>({t:t*1000,lat:50.4+i*.0001,lon:12.97,z:i<2?1100-i:null}))};
  const gpx=asGpx(day),kml=strFromU8(unzipSync(toKmz(day))['doc.kml']);
  assert.equal(gpx.match(/<trkseg>/g).length,2);assert.equal(kml.match(/<LineString>/g).length,2);
  assert.match(kml,/clampToGround/);assert.match(kml,/>absolute</);
  assert.equal(localArchiveDate(Date.UTC(2026,1,1,23),'+9999'),'2026-02-01');
  assert.throws(()=>skiArchive(zipSync({'A/GPS.csv':strToU8(''), 'B/GPS.csv':strToU8('')})),/multiple tracks/);
});
