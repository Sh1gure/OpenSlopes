import { $,esc,dateKey } from './ui.js';
import { modal,close } from './sheets.js';
import { group,action,note,line,prettyBytes,copyText } from './controls.js';
import { native,call,locate,download } from './recorder.js';
import { asGpx } from './transfer.js';
import { KLINOVEC,sampleDay } from './atlas.js';
import { tr } from './locale.js';

const steps=[
  ['Explore Klínovec','Choose Guide for trails, lift status and snow. Tap a line for its elevation profile. Search for Klinovec without the accent, or use Boží Dar to find the connected sector.','Try the map','tourMap'],
  ['Replay six runs','Follow a simulated day at Klínovec. Drag the altitude chart to move the marker. Pick a run in the table to see just that descent. Samples stay out of your logbook.','Open sample','tourDay'],
  ['Record your own day','Choose skis or snowboard and press Start recording outside with a clear view of the sky. Map view keeps Pause within reach. Finish lets you review the track before saving.','Check this device','deviceCheck'],
  ['Ride with friends','Both people accept a request or exchange IDs. Choose summaries, positions and season totals separately. Position sharing ends when you pause, finish or reach one hour.','Open Friends','friends']
];
const unknown='Unavailable';
const shown=x=>typeof x==='boolean'?x?tr('On'):tr('Off'):x??unknown;
const available=val=>Number.isSafeInteger(val)&&val>=0?val:null;
const state=k=>['granted','denied','prompt','limited','off','unavailable','restricted'].includes(k)?k:unknown;
async function permission(name){
  try{return state((await navigator.permissions.query({name})).state);}catch{return unknown;}
}
export async function inspectDevice(c){
  let device={};
  if(native){
    try{device=await call('diagnostics');}catch{}
  }
  let power=Number.isFinite(device.battery)&&device.battery>=0?Math.round(device.battery):null;
  if(!native&&navigator.getBattery){
    try{const b=await navigator.getBattery();power=Math.round(b.level*100);device.charging=b.charging;}catch{}
  }
  const estimate=await navigator.storage?.estimate?.().catch(()=>null);
  const localSpace=estimate?available(estimate.quota-estimate.usage):null;
  const bytes=[available(device.freeBytes),localSpace].filter(n=>n!=null);
  const lock=!!c.recording.meta&&!c.recording.paused;
  const p=c.recording.points.at(-1),now=Date.now();
  // Explicit, coarse report fields only. Never include a device ID, user
  // name, email, invite, location, recent date, notes or diagnostic errors.
  return {
    version:'0.3.0',host:native?(window.webkit?.messageHandlers?.openSlopes?'iOS':'Android'):'Browser',
    appOffline:native||!!window.localFiles||!!navigator.serviceWorker?.controller,
    online:navigator.onLine,language:document.documentElement.lang,
    size:window.innerWidth+' × '+window.innerHeight,
    power,charging:typeof device.charging==='boolean'?device.charging:null,
    saver:typeof device.powerSave==='boolean'?device.powerSave:null,free:bytes.length?Math.min(...bytes):null,
    location:native?state(device.location):await permission('geolocation'),
    notifications:native?state(device.notifications):await permission('notifications'),
    camera:native?state(device.camera):await permission('camera'),
    bluetooth:native?state(device.bluetooth):navigator.bluetooth?'Supported':unknown,
    gps:!lock?'Idle':!p?'Waiting':now-p.t>35000?'Stale':p.acc>30?'Weak':'Receiving',
    recording:!c.recording.meta?'Idle':c.recording.paused?'Paused':'Active',
    localData:c.recording.unsaved||c.recording.draftWarning?'Storage warning':'Ready',
    relay:c.friends.link?.config?c.friends.link.error?'Last exchange failed':'Configured':'Off',
    backup:c.cloud?.enabled?'Automatic':'Off'
  };
}
function rows(d){
  return [
    [tr('App'),'OpenSlopes '+d.version+' · '+tr(d.host)],
    [tr('Map files'),d.appOffline?tr('Available offline'):tr('Keep this page online')],
    [tr('Network'),d.online?'Online':'Offline'],[tr('Display'),d.size+' · '+d.language],
    [tr('Free storage'),d.free==null?unknown:prettyBytes(d.free)],[tr('Battery'),d.power==null?unknown:d.power+'%'+(d.charging?tr(' · Charging'):'')],
    [tr('Power saving'),shown(d.saver)],[tr('Location'),d.location],[tr('Notifications'),d.notifications],[tr('Camera'),d.camera],['Bluetooth',d.bluetooth],
    ['GPS',d.gps],[tr('Recording'),d.recording],[tr('Local journal'),d.localData],[tr('Internet relay'),d.relay],[tr('Backup'),d.backup]
  ];
}
function walkthrough(c,n=0){
  const i=Math.max(0,Math.min(steps.length-1,Number(n)||0));
  const [title,detail,cta,key]=steps[i].map(tr);
  modal(tr('Getting started'),`<div class="ore-guide tutorial-art" role="img" aria-label="Klínovec"></div>
    <div class="row"><small>${i+1} / ${steps.length}</small><div class="steps">${steps.map((s,k)=>`<i class="${i===k?'now':''}"></i>`).join('')}</div></div>
    <h3>${esc(title)}</h3><p>${esc(detail)}</p>`+
    action(key,cta,'','primary')+
    group(i?action('walkthrough',tr('Previous'),i-1):action('support',tr('Help')),
      i+1<steps.length?action('walkthrough',tr('Next'),i+1):action('close',tr('Done'))));
}
function support(c){
  modal(tr('Help & setup'),'<div class="rows">'+line('walkthrough',tr('Quick tour'),tr('Four steps with Klínovec'))+
    line('tourDay',tr('Try a sample day'),tr('Six simulated runs in Czechia'))+
    line('deviceCheck',tr('Check this device'),tr('Permissions, battery, storage and GPS'))+
    line('batteryGuide',tr('Keep recording'),tr('Battery tips and recovery'))+
    line('diagnostic',tr('Review diagnostic report'),tr('Inspect the whole report before you save it'))+
    line('helpTopics',tr('Troubleshooting'),tr('Maps, imports and friends'))+'</div>'+
    note(tr('This is a self-hosted project. Ask the person who provided your build or server for support. Nothing is sent from this screen.')));
}
function helpTopics(){
  modal(tr('Troubleshooting'),`<h3>${tr("Offline maps")}</h3><p>${tr("Keep the original file or installed app. For the hosted version, open it online once and check Settings for offline availability. Conditions need internet to refresh.")}</p>
    <h3>${tr("Missing recordings")}</h3><p>${tr("Use the same app or browser profile. A different website or file can have different storage. Restore a saved backup from Import recordings. Check the preview for duplicates.")}</p>
    <h3>${tr("Nearby sync")}</h3><p>${tr("Keep both apps open with Bluetooth enabled. Verify both IDs. Each friend controls what they send. Open Delivery to check recent exchanges and receipts.")}</p>
    <h3>${tr("No new pin")}</h3><p>${tr("Review the time of the last fix. Both phones need a working relay connection outside Bluetooth range. Same-resort sharing also needs two recent matching check-ins. A missing pin does not tell you where your friend is.")}</p>`+
    group(action('support',tr('Help')),action('deviceCheck',tr('Device check'))));
}
function batteryGuide(c){
  modal(tr('Keep recording'),`<h3>${tr("Before you start")}</h3><p>${tr("Charge your phone, check free space, and grant precise location when prompted. Keep the device warm. Download optional map regions before going offline.")}</p>
    <h3>${tr("During the day")}</h3><p>${native?tr('Lock the screen to reduce power use. Keep the recording service running. Check for an active GPS fix after changing power-saving settings.'):tr('Keep this tab visible and the screen awake. A browser can suspend GPS while locked. Use the phone app for a day with the screen locked.')}</p>
    <h3>${tr("After an interruption")}</h3><p>${tr("Reopen the same app. Check the elapsed time and GPS status, then resume a paused recording or finish to save it. A gap without GPS cannot be reconstructed. Sharing needs a new grant after a restart.")}</p>`+
    (c.recording.points.length>1?action('copyDraft',tr('Save a GPX safety copy')):'')+group(action('support',tr('Help')),action('deviceCheck',tr('Device check'))));
}
async function report(c,downloadable=false){
  const d=await inspectDevice(c),values=rows(d).map(pair=>pair.map(tr));
  modal(downloadable?tr('Review diagnostic report'):tr('Check this device'),
    (downloadable?note(tr('Only these fields will be included. No locations, tracks, names, IDs, login details or health records are included.')):'')+
    '<div class="data-list diagnostic">'+values.map(([k,v])=>'<span>'+esc(k)+'</span><b>'+esc(v)+'</b>').join('')+'</div>'+
    (downloadable?
      `<div class="grid2"><button type="button" class="outline" id="copyReport">${tr("Copy")}</button><button type="button" class="primary" id="saveReport">${tr("Save report")}</button></div>`:
      action('testLocation',tr('Test GPS here'),'','primary')+`<p class="hint" id="gpsTest" role="status">${tr("Checks one fix with your permission. The test only shows accuracy.")}</p>`+
      group(native?action('permissionSettings',tr('System settings')):'',action('deviceCheck',tr('Recheck')),action('diagnostic',tr('Review report')))) +
    action('support',tr('Help'),'','quiet'));
  if(downloadable){
    const text=values.map(([k,v])=>tr(k)+' · '+tr(v)).join('\n')+'\n';
    $('#copyReport').onclick=()=>copyText(text,c.notify);
    $('#saveReport').onclick=()=>download('OpenSlopes-device-report.txt',text,'text/plain').catch(c.handle);
  }
}
async function testLocation(c){
  const label=$('#gpsTest');label.textContent=tr('Checking GPS…');
  try{
    const p=await locate();label.textContent='GPS ±'+c.f.height(p.acc)+' '+c.f.m+' · '+(p.acc<=30?tr('Good signal'):tr('Move to a clearer view of the sky.'));
  }catch(e){label.textContent=e.message;}
}
export function recordWarnings(d,r){
  const alerts=[];
  if(r.draftWarning)alerts.push(tr('Could not save recording state. Save a GPX safety copy before closing.'));
  if(r.unsaved)alerts.push(tr('Some points are only in memory. Save a GPX safety copy before closing.'));
  if(d?.free!=null&&d.free<50000000)alerts.push(tr('Low storage. Free some space and save a copy.'));
  if(d?.power!=null&&d.power<=20&&!d.charging)alerts.push(tr('Low battery. Connect power or save your recording soon.'));
  if(d?.saver)alerts.push(tr('Power saving is on. Check for gaps in GPS.'));
  return alerts;
}
export class Monitor{
  constructor(c){
    this.c=c;this.report=null;this.last=0;this.flags=new Set();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.check(true);});
    setInterval(()=>this.check(),45000);
  }
  async check(force=false){
    const c=this.c,r=c.recording,ride=r.meta;
    if(!ride||document.hidden||this.busy)return;
    const now=Date.now();
    if(force||now-this.last>=40000){
      this.busy=true;
      try{this.report=await inspectDevice(c);this.last=Date.now();}
      catch{}finally{this.busy=false;}
    }
    if(ride.id!==r.meta?.id)return;
    this.draw();
    for(const text of recordWarnings(this.report,r)){
      const key=ride.id+text;if(this.flags.has(key))continue;
      this.flags.add(key);c.feedback(text);
      // The background recorder already sends storage and battery alerts.
      if(native&&ride.remind&&text===tr('Power saving is on. Check for gaps in GPS.'))
        call('notify',{title:'OpenSlopes',body:text,key:'saver'+ride.id}).catch(()=>{});
    }
  }
  draw(){
    const node=$('#recordHealth');if(!node)return;
    const warnings=recordWarnings(this.report,this.c.recording);
    node.hidden=!warnings.length;
    const label=warnings.join(' ');
    if(node.dataset.message!==label){
      node.dataset.message=label;
      node.innerHTML=warnings.length?esc(label)+group(action('copyDraft',tr('Safety copy'),'','quiet'),action('batteryGuide',tr('Tips'),'','quiet')):'';
    }
  }
}
export const supportActions={
  support,walkthrough,helpTopics,batteryGuide,testLocation,deviceCheck:c=>report(c),diagnostic:c=>report(c,true),
  permissionSettings:()=>call('appSettings'),
  tourMap:c=>{close();return c.home(KLINOVEC);},
  async tourDay(c){
    if(c.recording.meta)throw new Error(tr('Finish recording before opening the sample.'));
    close();return c.detail(await sampleDay(KLINOVEC));
  },
  async copyDraft(c){
    const r=c.recording;if(r.points.length<2)throw new Error(tr('Wait for at least two GPS fixes.'));
    if(native&&!r.paused)await r.poll();
    await download('OpenSlopes-progress-'+dateKey()+'.gpx',asGpx({title:tr('Recording in progress'),sport:r.meta.sport,points:r.points}),'application/gpx+xml');
  }
};
