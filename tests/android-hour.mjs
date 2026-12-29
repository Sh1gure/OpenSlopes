// Explicit long test, on a fresh isolated debug AVD only. Nothing here changes
// the clock or contact timeout. Allow ~62 minutes without putting the host to sleep.
import {connect,app} from './android-device.mjs';
import {klinoDay,KLINOVEC} from './piste.mjs';
import {publishOldFix} from './expiry.mjs';
import {relayServer,HOUR} from '../relay/server.mjs';
import {FriendMesh} from '../web/app/mesh.js';
import {distance} from '../web/app/analysis.js';
import {randomBytes} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const serial=process.argv[2],day=await klinoDay(),track=day.points;
const c=await connect(serial);
const {adb,shell,click,page,seen,shot}=c;
const dir=await mkdtemp(join(tmpdir(),'os-hour-')),file=join(dir,'latest.json');
const token=randomBytes(32).toString('base64url'),peer=new FriendMesh();
const server=relayServer({token,file});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
const port=server.address().port,tunnel='tcp:'+port,origin='http://127.0.0.1:'+port;
const snapshot=async()=>JSON.parse(await readFile(file,'utf8'));
const log=(...args)=>console.log(new Date().toISOString(),...args);
const sleepUntil=ms=>wait(Math.max(0,ms-Date.now()));
const checkLock=()=>{
  assert.match(shell('dumpsys','power'),/mWakefulness=Asleep|mWakefulness=Dozing/);
  assert.match(shell('dumpsys','activity','services',app),/TrackService/);
};
// Interpolate irregular map vertices on wall time. Skip delayed injections
// instead of catching up in a burst that would imply unreasonable speeds.
let vertex=1;
function send(ms){
  const t=track[0].t+ms;
  while(vertex<track.length-1&&track[vertex].t<t)vertex++;
  const a=track[vertex-1],b=track[vertex],dt=b.t-a.t;
  const f=Math.min(1,(t-a.t)/dt);
  const mid=k=>String(a[k]+f*(b[k]-a[k]));
  const speed=t>track.at(-1).t?0:distance(a,b)*1000/dt*3600/1852;
  adb('emu','geo','fix',mid('lon'),mid('lat'),mid('z'),'9',String(speed));
}
let mapped=false;
try{
  adb('reverse',tunnel,tunnel);mapped=true;
  shell('svc','power','stayon','true');
  c.allow('ACCESS_COARSE_LOCATION','ACCESS_FINE_LOCATION','POST_NOTIFICATIONS');
  await click('map');await click('areas');
  await page.fill('#areaQuery','klinovec');await click('choose',KLINOVEC);
  await seen('Klínovec','.panel');
  send(0);
  await click('friends');await click('myId');
  peer.add(await page.inputValue('#publicId'),'Android');
  await click('close');
  assert.equal(await page.locator('.contact').count(),0,'Use a fresh AVD profile');
  await click('addFriend');await page.fill('input[name=name]','Finn');await page.fill('#friendCode',peer.id);
  await page.locator('#newFriend [type=submit]').click();
  await page.locator('.contact').waitFor();
  await click('internet');await page.fill('#invite',origin+'#'+token);
  await page.locator('#connectRelay [type=submit]').click();
  await seen('Last sync at','.internet .relay-state');
  const {t,expires}=await publishOldFix(peer,{origin,token},HOUR);
  await click('syncOnline');await page.locator('.pin-badge').waitFor();
  assert.equal(Date.parse(await page.getAttribute('.pin-badge','datetime')),t);
  assert.equal((await snapshot()).length,1);
  // Disconnect just the test phone. The relay continues its periodic sweep
  // with no further requests and one persisted encrypted record.
  adb('reverse','--remove',tunnel);mapped=false;
  log('Original fix',new Date(t).toISOString(),'deadline',new Date(expires).toISOString());
  await click('map');await seen('Klínovec','.panel');
  await click('start');await seen('Recording','.status');
  const start=Date.now(),length=track.at(-1).t-track[0].t;
  let gap=0,previous=start,calls=0,checkpoint=15000;
  shell('input','keyevent','223');
  while(Date.now()<start+length){
    const now=Date.now(),ms=now-start;
    gap=Math.max(gap,now-previous);previous=now;
    send(ms);calls++;
    if(ms>=checkpoint){
      checkLock();
      assert.equal((await snapshot())[0].t,t);
      const note=shell('dumpsys','notification','--noredact');
      assert.match(note,/OpenSlopes is recording/);
      const pss=shell('dumpsys','meminfo',app).match(/TOTAL PSS:\s*(\d+)/)?.[1];
      log('Locked',Math.round(ms/1000),'s',calls,'injections, max interval',gap,'ms, PSS',pss,'KiB',note.match(/Runs \d+/)?.[0]);
      checkpoint+=300000;
    }
    await sleepUntil(start+1000*Math.max(Math.floor(ms/1000)+1,Math.ceil((Date.now()-start)/1000)));
  }
  send(length+1);checkLock();
  log('End of locked sample',calls,'injections, max interval',gap,'ms');
  shell('input','keyevent','224');shell('wm','dismiss-keyguard');
  await seen('Recording','.status');await seen('Klínovec','#signal');await shot('hour-live');
  await click('pause');await seen('Paused','.status');
  await click('friends');await seen('Last known','.contact');
  assert.equal(Date.parse(await page.getAttribute('.pin-badge','datetime')),t);
  await click('peer');await seen('Pařezovka');await shot('hour-peer');await click('friendMap');
  const label=page.locator('#friendLabels button.old');
  await label.filter({hasText:'Last known'}).waitFor();
  await sleepUntil(expires-30000);
  assert.ok(await label.isVisible());assert.equal((await snapshot())[0].t,t);
  await shot('hour-last-known');
  await label.waitFor({state:'detached',timeout:49000});
  const late=Date.now()-expires;
  log('Offline pin disappeared',late,'ms after deadline');
  await shot('hour-expired');
  assert.ok(late>=-1000&&late<10000);
  await click('friends');await click('peer');await seen('Share my position');
  assert.equal(await page.locator('[data-act=friendMap],[data-act=clearPin]').count(),0);
  await click('close');await click('map');await seen('Paused','.status');await click('finish');
  await page.locator('#editDay [type=submit]').click();
  await seen('Klínovec','.detail-body');await seen('Pařezovka','#timeline');
  await shot('hour-recorded');
  log('Saved', (await page.locator('.detail-body').innerText()).slice(0,275));
  await click('runTable');await seen('Pařezovka');await shot('hour-runs');
  const rows=page.locator('#runTable tbody tr');
  log('Run table',await rows.allTextContents());
  await sleepUntil(expires+17000);
  assert.deepEqual(await snapshot(),[]);
  assert.equal(await rows.count(),6);
  assert.deepEqual(c.errors,[]);
  log('Six-run recording, offline expiry at one hour and unattended server cleanup passed.');
}finally{
  shell('input','keyevent','224');shell('wm','dismiss-keyguard');
  if(mapped)adb('reverse','--remove',tunnel);
  await c.close().catch(()=>{});
  server.closeAllConnections();server.close();
  await rm(dir,{recursive:true,force:true});
}
