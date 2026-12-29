import {exercise} from './harness.mjs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {relayServer} from '../relay/server.mjs';

const token=randomBytes(32).toString('base64url'),relay=relayServer({token});
await new Promise(ok=>relay.listen(0,'127.0.0.1',ok));
const service='http://127.0.0.1:'+relay.address().port;
const requests=[];
const kl='bcdeff232b';
async function connect(app,root){
  const {page,click,seen}=app;
  page.on('request',req=>{if(req.url()===service+'/v2/mail'&&req.method()==='POST')requests.push(req.postData());});
  await page.goto(root+'?resort=klinovec');await seen('Klínovec','.panel');
  await click('friends');await click('internet');
  await page.fill('#invite',service+'#'+token);await page.locator('#connectRelay [type=submit]').click();
  await seen('Last sync','.relay-state');
  app.sync=async()=>{
    if(await page.locator('#sheet[open]').count())await click('close');
    await click('syncOnline');await page.locator('[data-act=syncOnline]:enabled').waitFor();
    await page.waitForTimeout(300);
  };
  app.openCode=async(value)=>{
    await click('inbox');await click('enterLink');await page.fill('#openLink',value);await app.submit();
  };
}
async function pair(a,b,name,request){
  const code=await a.page.inputValue('#joinCode');
  assert.ok(code.startsWith('openslopes://join#OS2.'));
  assert.ok(!code.includes(token));
  await a.click('close');await b.openCode(code);await b.page.fill('#linkName',name);
  await b.page.check('#allowExchange');await b.submit();await b.seen('Your request');
  await b.sync();await a.sync();
  await a.click('inbox');await a.seen('Request from '+name);
  await a.click('offerCard');await a.seen('Review request');
  await a.shot(request+'-request');await a.submit();await a.seen('Accepted');
  await a.sync();await b.sync();
  await a.seen(name,'.contact');await b.seen('Alice','.contact');await a.sync();await b.sync();
}
try{
await exercise('crew',async a=>{
  const {create,root,click,seen,submit,page,shot}=a;
  const b=await create({viewport:{width:393,height:852}});
  await connect(a,root);await connect(b,root);
  await click('inbox');await click('newInvite');await page.fill('#linkName','Alice');
  await page.check('#allowExchange');await submit();
  await pair(a,b,'Eliška','friend');
  await b.click('peer');await b.seen('No shared days');
  assert.equal(await b.page.locator('#sheet [data-act=shareDays]').getAttribute('aria-checked'),'false');
  await b.click('sharing');await b.seen('Season totals');await b.shot('choices');await b.click('close');
  await click('postHealth');await seen('Nothing sent');await click('close');
  console.log('One-use invitation, request, acceptance and default private contacts passed.');
  await click('trips');await click('tripNew');await page.fill('#tripName','Weekend in the Ore Mountains');
  await page.fill('#tripSearch','Fichtelberg');await page.locator('[data-include="6d58238a76"]').click();
  await submit();await seen('Starts today');await seen('Klínovec');await seen('Fichtelberg');await shot('itinerary');
  await click('tripInvite');await submit();const d=await create({viewport:{width:400,height:890}});
  await connect(d,root);
  await pair(a,d,'Chris','trip');
  await d.click('trips');await d.click('tripView');await d.seen('Weekend in the Ore Mountains');
  await d.seen('Participants · 2');await d.shot('trip');
  await d.click('tripMember');await d.click('friendProfile');await d.seen('Trip contact through');
  assert.equal(await d.page.locator('[data-act=shareDays]').getAttribute('aria-checked'),'false');
  await d.click('close');await d.click('trips');await d.click('tripView');await d.click('leaveTrip');await d.submit();await d.sync();
  await a.sync();await a.click('trips');await a.click('tripView');await a.seen('Participants · 1');
  await a.click('close');assert.equal(await page.locator('.contact').count(),1);
  assert.equal(await d.page.locator('.contact').count(),0);
  assert.ok(requests.length>4);
  for(const body of requests)for(const text of ['OS1-','Eliška','Chris','Alice',kl,'Ore Mountains',token])assert.ok(!body.includes(text),'Unexpected plaintext '+text);
  console.log('Two-resort trip, guest consent, leaving, contact cleanup and encrypted transport passed.');
  if(process.env.CREW_FULL)await comprehensive(a,b);
});
}finally{relay.closeAllConnections();relay.close();}

async function comprehensive(a,b){
  await a.click('map');await a.click('sample');await a.seen('Klínovec','.panel');
  const gpx=await a.receive(()=>a.click('export'));await a.click('back');
  for(const u of [a,b]){
    if(u===b)await b.click('map');
    await u.click('settings');await u.seen('Import recordings');
    await u.upload(()=>u.page.locator('#sheet [data-act=import]').click(),'day.gpx',gpx.data,'application/gpx+xml');await u.seen('1 new day');
    // Select the next tab as soon as the import dialog disappears, before
    // the saved day can finish loading from IndexedDB. Only the last tab wins.
    if(u===b)await u.page.evaluate(()=>{
      const sheet=document.getElementById('sheet');
      const observer=new MutationObserver(()=>{
        if(sheet.open)return;
        observer.disconnect();
        const nav=document.getElementById('mobileNav');
        nav.querySelector('[data-act=stats]').click();
        nav.querySelector('[data-act=friends]').click();
      });
      observer.observe(sheet,{attributes:true,attributeFilter:['open']});
    });
    await u.click('confirmImport');
    if(u===a){await u.page.locator('#timeline').waitFor();await u.click('friends');}
    await u.seen(u===a?'Eliška':'Alice','.contact');await u.click('peer');await u.click('sharing');
    for(const id of ['mailDays','scores','rankSpeed','permitCard'])await u.page.check('#'+id);
    await u.submit();await u.seen('Sharing & alerts');await u.sync();
  }
  await a.sync();await b.sync();
  await b.click('friendsBoard');await b.page.selectOption('#leaderMetric','top');await b.seen('1. Alice','#leaders');
  await b.seen('1. You','#leaders');await b.seen('Tie','#versus');await b.shot('seasons');await b.click('close');
  await b.click('peer');await b.click('compareDays');await b.seen('Klínovec');await b.shot('daily');
  await b.click('day');await b.click('dayMore');await b.click('riders');await b.seen('Same date');
  await b.page.check('#rider0');await b.submit();await b.click('dayMore');await b.click('riders');
  assert.equal(await b.page.isChecked('#rider0'),true);
  await b.click('close');await b.click('dayMore');await b.click('shareCard');
  await b.page.selectOption('#cardPeer',{label:'Alice'});
  let first;
  for(const style of ['plain','route','terrain','history','photo']){
    await b.page.selectOption('#cardStyle',style);
    if(style==='photo'){
      assert.ok(await b.page.locator('#saveCard').isDisabled());
      await b.page.locator('#cardPhoto').setInputFiles({name:'saved.png',buffer:first,mimeType:'image/png'});
    }
    await b.page.locator('#saveCard:enabled').waitFor();
    if(style==='terrain'){await b.page.locator('#previewCard').click();await b.shot('card');}
    const card=await b.receive(()=>b.page.locator('#saveCard').click());
    assert.match(card.name,/\.png$/);assert.equal(card.data.readUInt32BE(16),1080);assert.equal(card.data.readUInt32BE(20),1080);
    assert.ok(!card.data.includes('eXIf'));assert.ok(!card.data.includes('OS1-'));if(!first)first=card.data;
    else assert.notDeepEqual(first,card.data);
  }
  console.log('Card preview, approved friend, route, terrain, resort history and device photo passed.');
  await b.click('close');await b.click('dayMore');await b.click('sharePortion');
  await b.page.selectOption('#shareLeg','day');await b.submit();await b.seen('Review the selection');
  await b.page.check('#approveTrack');await b.submit();await b.seen('expires');await b.click('close');
  await b.click('friends');await b.sync();await a.sync();
  await a.click('peer');await a.click('privateTracks');await a.seen('expires');await a.click('groupReplay');
  await a.submit();await a.page.locator('#raceMap').waitFor();await a.shot('group');await a.click('close');
  // Use Czech for this action so localizing a selector cannot silently
  // break choosing an individual friend's run.
  const language=async lang=>{
    await a.click('settings');await a.click('appearance');await a.page.selectOption('#interfaceLanguage',lang);await a.submit();
    await a.page.locator('html[lang="'+lang+'"] #sheet:not([open])').waitFor({state:'attached'});
  };
  await language('cs');
  await a.click('peer');await a.click('privateTracks');await a.click('peerLaps');
  await a.page.locator('#peerFirstNumber').waitFor();await a.page.locator('#peerSecondNumber').waitFor();
  await a.submit();await a.page.locator('#raceMap').waitFor();await a.seen('Porovnat jízdy','#sheetTitle');await a.seen('Klínovec','#raceCredit');await a.shot('runs');await a.click('close');
  await language('en');
  console.log('Daily comparisons, companion tags, mutual speed opt-in, tied seasons, explicit track consent, group replay and cross-device laps passed.');
  await a.click('map');await a.click('layers');await a.click('mapLibrary');await a.click('newMap','place');
  await a.page.locator('#map').click({position:{x:762,y:340}});await a.click('planSave');
  await a.page.fill('#geoTitle','Klínovec meeting point');await a.page.fill('#geoGroup','Mountain crew');await a.page.fill('#geoNotes','This is a private note.');
  await a.submit();await a.click('mapShare');await a.page.check('#keepShared');await a.submit();
  await a.seen('Follows edits');await a.click('postFiles');
  const file=await a.receive(()=>a.click('savePost'));assert.ok(!file.data.includes('meeting point'));
  await a.click('close');await a.click('friends');
  await b.click('peer');await b.click('postFiles');await b.upload(()=>b.click('readPost'),file.name,file.data);
  await b.page.locator('#sheet').waitFor({state:'hidden'});await b.click('peer');await b.click('sharedItems');
  await b.seen('Klínovec meeting point');await b.click('placeCard');await b.seen('Shared copy');
  assert.ok(!(await b.page.locator('#sheet').innerText()).includes('private note'));await b.shot('place');await b.click('close');
  await a.click('peer');await a.click('sharedItems');await a.click('revokePlace');await a.seen('No shared items');await a.sync();
  await b.click('peer');await b.click('privateTracks');await b.click('revokeTrack');await b.seen('Open a recorded day');await b.sync();await a.sync();
  await b.click('peer');await b.click('sharedItems');await b.seen('No items received yet');await b.click('close');
  await a.click('peer');await a.click('privateTracks');await a.seen('No shared track sections');await a.click('close');
  await a.click('peer');await a.click('sharing');await a.page.uncheck('#rankSpeed');await a.submit();await a.seen('Sharing & alerts');await a.sync();await b.sync();
  await b.click('friendsBoard');assert.equal(await b.page.locator('#leaderMetric option[value=top]').count(),0);
  for(const body of requests)for(const text of ['OS1-','Eliška','Chris','Alice',kl,'Ore Mountains',token,'<gpx','meeting point','private note','2026-'])assert.ok(!body.includes(text),'Unexpected plaintext '+text);
  console.log('Selective place update, encrypted local file, withheld notes, track and place revocation, and speed withdrawal passed.');
}
