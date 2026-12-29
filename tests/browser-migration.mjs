// Exercise migration with synthetic timed samples along the actual mapped
// Pařezovka. The ZIP layouts are illustrative, with no user files included.
import {exercise} from './harness.mjs';
import {parezovka,KLINOVEC} from './piste.mjs';
import {distance} from '../web/app/analysis.js';
import {asGpx} from '../web/app/transfer.js';
import {zipSync,unzipSync,strToU8,strFromU8} from 'fflate';
import {decryptArchive} from '../web/app/encrypted.js';
import assert from 'node:assert/strict';

const area=KLINOVEC,route=await parezovka(),password='A private backup for the synthetic test.';
const stamp=Date.parse('2026-12-27T23:10:00Z');
const routeAt=start=>{
  let t=start;
  return route.map((p,i)=>{
    if(i)t+=Math.round(Math.max(1000,distance(p,route[i-1])*105));
    return {...p,t};
  });
};
const csv=t=>'time,lat,lon,height,course,speed,acc,extra\n'+
  routeAt(t).map(p=>[p.t/1000,p.lat,p.lon,p.z,20,9,3,1].join(',')).join('\n');
const file=(name,text)=>({name,mimeType:name.endsWith('gpx')?'application/gpx+xml':'application/json',buffer:Buffer.from(text)});
const packed=(name,entries)=>({name,mimeType:'application/zip',buffer:Buffer.from(zipSync(Object.fromEntries(
  Object.entries(entries).map(([k,v])=>[k,strToU8(v)]))))});
const ski=packed('klinovec.skiz',{
  'Nodes.csv':csv(stamp)+'\n1400000000,1000,0',
  'Track.xml':'<track name="Klínovec – první sníh" activity="snowboarding" description="Sraz u vysílače" tz="+01:00" />',
  'Photos.csv':'personal sample not for import'
});
const slopes=packed('parezovka.slopes',{
  'day/GPS.csv':csv(stamp+3600000),'day/RawGPS.csv':csv(stamp+3100000),
  'day/Metadata.xml':`<Slopes locationName="Pařezovka" equipment="skiing" timeZoneOffset="+0100">
    <notes>Čerstvý sníh &amp; vítr</notes><actions><Action type="Run" start="2026-12-28 01:10:00 +0100" end="2026-12-28 01:17:00 +0100"/></actions>
    </Slopes>`,
  'day/other.dat':'unrelated file'
});
const gpx=asGpx({title:'Krušné hory',sport:'ski',points:routeAt(stamp+7200000)}).replace('<type>','<desc>Boží Dar &amp; Neklid</desc><type>');
const upload=async(u,files)=>{
  await u.click('settings');
  const [dialog]=await Promise.all([u.page.waitForEvent('filechooser'),u.page.locator('#sheet[open] [data-act="import"]').click()]);
  assert.ok(dialog.isMultiple());
  await dialog.setFiles(files);
};
const library=async u=>u.page.evaluate(async()=>{
  const db=await import('./app/storage.js');
  return {days:await db.allSessions(),places:await db.readSetting('places'),trips:await db.readSetting('trips')};
});
const manual=i=>({title:'Zápis '+i,id:String(i).padStart(16,'0'),manual:true,date:'2026-12-27',sport:'ski',summary:{runs:i}});
const set={format:'OpenSlopes',version:1,sessions:Array.from({length:18},(_,i)=>manual(i+1)),
  places:[{id:'a'.repeat(32),type:'place',name:'Sraz na vrcholu',notes:'U rozhledny',points:[route[0]]}],
  trips:[{id:'b'.repeat(32),name:'Výlet na Klínovec',start:'2026-12-27',end:'2026-12-29',areas:[area],days:[]}],
  preferences:{units:'metric',favorites:[area],theme:'light',language:'cs',remind:true,relayToken:'excluded'}};
const ready=async u=>{await u.page.goto(u.root+'?resort=klinovec');await u.seen('Klínovec','.panel');};
await exercise('migration',async a=>{
  const {page,click,seen,shot}=a;
  await ready(a);
  await upload(a,[ski,slopes,file('skiday.gpx',gpx),file('again.gpx',gpx),packed('older.slopes',{'db.dat':'legacy'})]);
  await page.waitForSelector('#reviewFiles summary');
  const preview=await page.innerText('#sheet');
  assert.match(preview,/3 nové dny/);
  assert.match(preview,/1 již/);
  assert.match(preview,/older\.slopes/);
  assert.match(preview,/Ski Tracks/);
  assert.match(preview,/Slopes/);
  assert.ok(!preview.includes('Your existing'));
  assert.equal(await page.inputValue('#fileDay0'),'2026-12-28');
  assert.equal(await page.inputValue('#fileSport0'),'snowboard');
  assert.equal(await page.inputValue('#fileNotes0'),'Sraz u vysílače');
  assert.equal(await page.inputValue('#fileNotes1'),'Čerstvý sníh & vítr');
  assert.equal(await page.inputValue('#fileNotes2'),'Boží Dar & Neklid');
  for(const i of [0,1,2])assert.equal(await page.inputValue('#fileArea'+i),area);
  await shot('cs');
  await page.setViewportSize({width:320,height:590});await page.click('#fileEntry0 summary');
  assert.equal(await page.locator('#sheet').evaluate(s=>s.scrollWidth<=s.clientWidth+1),true);
  await page.click('#fileEntry0 summary');await page.setViewportSize({width:393,height:852});
  await page.click('#fileEntry2 summary');
  await page.selectOption('#fileArea2','');
  await page.fill('#resortFilter2','klinovec');await page.selectOption('#fileArea2',area);
  await page.fill('#fileTitle2','Klínovec • Neklid');
  await click('confirmImport');await page.locator('.day-row').first().waitFor();
  let stored=await library(a);
  assert.equal(stored.days.length,3);
  const local=stored.days.find(d=>d.source==='Slopes');
  assert.deepEqual(Object.values(local.corrections),['run']);
  assert.equal(local.notes,'Čerstvý sníh & vítr');
  assert.equal(stored.days.find(d=>d.source==='GPX').title,'Klínovec • Neklid');
  console.log('Czech migration, original place names, Ski Tracks equipment and local date, Slopes edits and notes, GPX metadata and duplicate suppression passed.');
  await upload(a,[file('more.json',JSON.stringify(set))]);await page.waitForSelector('#moreFiles');
  await page.click('#fileEntry0 summary');await page.fill('#fileTitle0','První ruční záznam');
  await page.click('#moreFiles');await page.click('#fileEntry16 summary');await page.check('#skip16');
  await page.click('#prevFiles');assert.equal(await page.inputValue('#fileTitle0'),'První ruční záznam');
  await page.check('#alsoPlaces');await page.check('#alsoPrefs');await click('confirmImport');
  await page.waitForSelector('#sheet[open]',{state:'hidden'});
  stored=await library(a);
  assert.equal(stored.days.length,20);assert.equal(stored.places[0].name,'Sraz na vrcholu');
  assert.ok(stored.days.some(d=>d.title==='První ruční záznam'));
  assert.equal(stored.trips.trips[0].name,'Výlet na Klínovec');
  await click('day',local.id);await click('dayMore');
  const kmz=await a.receive(()=>click('kmz'));
  assert.match(strFromU8(unzipSync(kmz.data)['doc.kml']),/Pařezovka/);
  await click('backupOptions');await page.fill('#backupPwd',password);await page.fill('#backupAgain',password);
  const single=await a.receive(a.submit);assert.ok(single.name.endsWith('.private.json'));
  const one=JSON.parse(await decryptArchive(single.data.toString(),password));
  assert.equal(one.sessions.length,1);assert.equal(one.sessions[0].id,local.id);
  assert.equal(one.places,undefined);assert.equal(one.preferences,undefined);
  await click('settings');await click('backupOptions');await page.fill('#backupPwd',password);await page.fill('#backupAgain',password);
  const all=await a.receive(a.submit);
  const decoded=JSON.parse(await decryptArchive(all.data.toString(),password));
  assert.equal(decoded.sessions.length,20);assert.equal(decoded.places[0].notes,'U rozhledny');
  assert.equal(decoded.trips.length,1);assert.equal(decoded.preferences.language,'cs');
  assert.equal(decoded.preferences.remind,undefined);assert.equal(decoded.preferences.relayToken,undefined);
  assert.ok(!all.data.toString().includes('Pařezovka'));
  console.log('Batched preview, skip, map pin, trip plan, KMZ and password-protected single and full exports passed.');
  const b={...await a.create({viewport:{width:393,height:852},locale:'en-GB'}),root:a.root};
  await ready(b);
  await upload(b,[file(all.name,all.data)]);
  await b.page.fill('#archivePassword','wrong password');await b.submit();await b.seen('incorrect');
  assert.equal((await library(b)).days.length,0);
  await b.click('close');await upload(b,[file(all.name,all.data)]);
  await b.page.fill('#archivePassword',password);await b.submit();await b.seen('20 new days');
  await b.page.check('#alsoPlaces');await b.page.check('#alsoPrefs');
  await b.click('confirmImport');await b.page.waitForSelector('#sheet[open]',{state:'hidden'});
  const restored=await library(b);
  assert.equal(restored.days.length,20);
  assert.equal(restored.places[0].name,stored.places[0].name);
  assert.equal(restored.trips.trips[0].name,stored.trips.trips[0].name);
  assert.equal(restored.days.find(d=>d.id===local.id).notes,local.notes);
  assert.equal(await b.page.getAttribute('html','lang'),'cs');
  await b.page.reload();await b.seen('Klínovec','.panel');
  assert.equal((await library(b)).days.length,20);
  console.log('Separate profile rejected a wrong passphrase then restored language, local plans and 20 days across a restart.');
  const failed=await b.page.evaluate(async()=>{
    const db=await import('./app/storage.js');
    const before=(await db.allSessions())[0];
    const pin=await db.readSetting('places');
    let reason='';
    try{
      await db.importLibrary([{...before,id:'testUncommitted'}],{
        places:()=>[],trips:()=>{throw new Error('Rejected test plan');}
      });
    }catch(error){reason=error.message;}
    return [reason,await db.sessionById('testUncommitted')||null,JSON.stringify(pin)===JSON.stringify(await db.readSetting('places'))];
  });
  assert.deepEqual(failed,['Rejected test plan',null,true]);
  await a.context.close();
  console.log('An interrupted collection merge rolls back day metadata, tracks and map changes.');
  const c={...await a.create({viewport:{width:375,height:720},locale:'en-GB'}),root:a.root};
  await ready(c);
  await c.page.evaluate(async sample=>{
    const db=await import('./app/storage.js');
    const many=Array.from({length:2002},(_,i)=>({...sample,id:'snowbook_'+i,title:'Klínovec '+i,notes:'Ž'.repeat(80)}));
    await db.putSessions(many);
  },manual(9));
  await c.click('settings');await c.click('backupOptions');
  await c.page.fill('#backupPwd',password);await c.page.fill('#backupAgain',password);
  await c.submit();await c.seen('Save backup in parts');
  const chunks=[];
  for(const n of [1,2]){
    await c.seen('Part '+n,'#archivePart');
    const sent=await c.receive(()=>c.page.click('#saveArchivePart'));
    assert.ok(sent.name.endsWith('part-00'+n+'.private.json'));
    const chunk=JSON.parse(await decryptArchive(sent.data.toString(),password));
    assert.equal(chunk.sessions.length,n===1?2000:2);
    assert.equal(chunk.batch.part,n);assert.equal(chunk.batch.last,n===2);
    chunks.push(file(sent.name,sent.data));
    await c.page.click('#nextArchivePart');
  }
  await c.page.locator('#sheet[open]').waitFor({state:'hidden'});
  await c.page.locator('#backupPwd,#archivePart').waitFor({state:'detached'});
  await upload(c,[chunks[1]]);
  await c.page.fill('#archivePassword',password);await c.submit();await c.seen('Partial set.');
  await c.click('close');
  await upload(c,[chunks[1],chunks[0]]);
  await c.page.fill('#archivePassword',password);await c.submit();
  await c.seen('Complete set');
  assert.match(await c.page.innerText('#sheet'),/0 new days/);
  console.log('2,002 sessions, both protected parts, out-of-order selection, partial-set notice and duplicate skips passed.');
},{context:{locale:'cs-CZ',timezoneId:'America/New_York',viewport:{width:393,height:852}}});
