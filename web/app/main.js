import { klSpec } from './ore.js';
import {meetings} from './arrivals.js';
import { SkiMap } from './map.js';
import { nearby, getLines, AREAS, HOME, KLINOVEC, loadCatalog, sampleDay } from './atlas.js';
import { dateKey, stat, duration, sportName, $, esc, Format, header, resortSearch, areaPanel, legend, mapControls, lineCard } from './ui.js';
import { icon } from './icons.js';
import { analyze } from './analysis.js';

import { Recorder, native, locate, download } from './recorder.js';
import * as db from './storage.js';
import { importActions, prepareFiles, localArchive } from './imports.js';
import { asGpx, prepare, estimateAltitude, terrainAltitude } from './transfer.js';
import { areasDialog, browseDialog, layersDialog, preferences, credits, licenses, modal, close, problem } from './sheets.js';
import { library, editDialog, edited, detailCard, timeline } from './logbook.js';
import { Social } from './social.js';
import { sharingActions } from './sharing-ui.js';
import { tripActions } from './trips.js';
import { TripVault } from './party.js';
import { inboxActions } from './inbox.js';
import { Friends } from './friends.js';
import { Playback } from './playback.js';
import { matchTrails } from './trails.js';

import { packActions,Packs } from './packs.js';
import { conditionActions,Conditions } from './conditions.js';
import { terrainActions,Explore } from './explore.js';
import { guideActions,Guide } from './guide.js';
import { routeActions,setupLibrary } from './routes.js';
import { historyActions } from './history.js';
import { supportActions, Monitor } from './support.js';
import { appearanceActions,installAppearance,appearance,segments } from './appearance.js';
import { tr } from './locale.js';
import {Companion,onApple,deviceActions} from './companion.js';
import { Fitness,fitnessActions } from './fitness.js';
import { Cloud } from './cloud.js';
import { accountActions } from './account.js';
import { shareCard } from './card.js';
import { insights, liveStats, compareSample } from './insights.js';
import { line, check, form, note } from './controls.js';
import { inspectTrack, driveStart, liftHints, corridor } from './snowday.js';
import { call } from './recorder.js';

const recording=new Recorder(onFix,notify);
const filter={year:'all',sport:'all'};
let playback, analysis, editing, items=[], returnTab='logbook', busy=false, gpsLocked=false, refreshHandle;
let prefs={sport:'ski',units:'metric',favorites:[],areaId:HOME,startMonth:7};
let stored;
try { stored=JSON.parse(localStorage.getItem('openslopes.prefs'));Object.assign(prefs,stored||{}); } catch {}
const opening=new URLSearchParams(location.search).get('resort')||document.documentElement.dataset.resort;
if(opening==='klinovec'||(!stored&&navigator.language?.startsWith('cs')))prefs.areaId=KLINOVEC;
let f=new Format(prefs.units), active='map', area, view='home', session=null;
const map=new SkiMap($('#map'),pick,displayView);
map.altitude=n=>f.height(n)+' '+f.m;
const friends=new Friends({recorder:recording,days:()=>items,format:()=>f,visible:()=>view==='friends',notify,
  pins:pins=>{
    if (!pins.length && !map.friends?.length) return;
    map.setFriends(pins,!$('#mapView').hidden);
  },
  focus:async position=>{
    const point={lat:position[1],lon:position[2]};
    if (recording.meta) await showRecording(point);
    else await home(nearby(point,12000)[0]?.area.id||null,point);
    map.center(point);
  }
});
map.onFriend=(id,neighbors)=>friends.mapContact(id,neighbors);
const ctx={
  map,db,recording,prefs,filter,friends,notify,handle,close,detail,home,settings,savePrefs,refresh,
  showLibrary,showPanel,showRecording,selectLeg,updateFriends,act,pick,displayView,layout,
  followGps(on){follow=on;},get following(){return follow;},
  get items(){return items},get area(){return area},get f(){return f},get session(){return session},
  get view(){return view},get playback(){return playback},get analysis(){return analysis},
  translate:tr,
  updateHeader(){header(active,!!recording.meta);},
  applyPrefs(){appearance(ctx);f=new Format(prefs.units);},
  emitView(tab){view=tab;active='map';},
  async reload(){items=await db.days();await updateFriends()},
  async updateDay(changes,index=null){
    if(!session||session.sample)throw new Error(tr('Save a real recording to make changes.'));
    const updated=prepare({...session,...changes,updated:Date.now()});
    await db.putSessions([updated]);await ctx.reload();close();await detail(updated,index);
  }
};
const features={shareCard,...deviceActions,...fitnessActions,...supportActions,...appearanceActions,...accountActions,...sharingActions,...tripActions,...inboxActions,...conditionActions,...packActions,...terrainActions,...guideActions,...routeActions,...importActions,...historyActions,...insights};
function updateFriends(){ ctx.cloud?.schedule();return friends.changed().catch(e=>friends.failed(e)); }
const compact=()=>matchMedia('(max-width:760px)').matches && !matchMedia('(orientation:landscape) and (max-height:600px)').matches;

function savePrefs() {
  try { localStorage.setItem('openslopes.prefs',JSON.stringify(prefs));ctx.device?.preferences(); }
  catch { notify(tr('Your preferences could not be saved in this browser.')); }
}
let timer;
function notify(msg) {
  const toast=$('#toast');
  toast.textContent=msg;
  toast.classList.add('show');
  clearTimeout(timer);
  timer=setTimeout(()=>toast.classList.remove('show'),3600);
}

function displayView({scale,px,tilt,available}) {
  const el=$('#scale');
  el.textContent=f.scale(scale);
  el.style.width=px+'px';
  const key=String(tilt)+available+view+document.documentElement.lang;
  if ($('#controls').dataset.mode!==key) {
    $('#controls').dataset.mode=key;
    mapControls(available,tilt,view!=='home');
  }
}
function layout() {
  const split=segments(),panel=$('.panel');
  if(!panel||$('#mapView').hidden)return;
  const r=panel.getBoundingClientRect(),container=$('#mapView'),folded=container.classList.contains('folded');
  const foot=split==='table'||(split!=='book'&&compact());
  const bottom=foot?r.height:0;
  container.style.setProperty('--dock',bottom+'px');
  let left=foot||folded?0:r.right+15,top=foot?($('#resortSearch')?65:22):0,base=bottom+24;
  if(split==='book')left=parseFloat(document.documentElement.style.getPropertyValue('--paneX'))+10;
  if(split==='table')base=container.getBoundingClientRect().bottom-parseFloat(document.documentElement.style.getPropertyValue('--paneHeight'))+24;
  if(!split&&folded&&!foot)top=view==='home'?106:64;
  // Keep the summit and the selected trail below the time slider on a
  // phone. Compact views use the same space for search or sunlight.
  const solar=$('#sunBar');
  if(foot&&solar&&!solar.hidden)top=Math.max(top,solar.getBoundingClientRect().bottom-container.getBoundingClientRect().top+5);
  map.setInset(left,base,top);
}
const observer=new ResizeObserver(layout);
window.addEventListener('resize',layout);
function showPanel(content,search=true) {
  observer.disconnect();
  const folded=view==='record'&&$('#mapView').dataset.view==='record'&&$('#mapView').classList.contains('folded');
  $('#mapView').classList.toggle('folded',folded);
  $('#mapView').dataset.view=view;
  $('#mapView').classList.toggle('ore-area',area?.id===KLINOVEC);
  const label=view==='record'?tr('Show recording'):view==='detail'?tr('Show replay'):map.selected?tr('Show trail details'):tr('Show ski area');
  const handle=`<button class="grip" aria-label="${tr("Toggle full map")}" aria-expanded="${!folded}" data-act="fold"><i></i><span>${label}</span></button>`;
  const mini=view==='record'?`<aside id="miniLive" aria-label="${tr("Recording controls")}">
    <button data-act="fold" aria-label="${tr("Show recording")}"><i class="live-dot"></i><span><b id="miniTime"></b><small id="miniStats"></small></span></button>
    <button class="quiet" data-act="${recording.paused?'miniResume':'miniPause'}">${icon(recording.paused?'play':'pause',17,true)}${recording.paused?tr('Resume'):tr('Pause')}</button>
    </aside>`:'';
  $('#mapUI').innerHTML=`${search?resortSearch():''}<article class="float panel" aria-label="${label}">${handle}${mini}${content}</article>`;
  const grip=$('.grip');
  let down;
  grip.onpointerdown=e=>{down=e.clientY;grip.setPointerCapture?.(e.pointerId);};
  grip.onpointercancel=()=>{down=null;};
  grip.onpointerup=e=>{
    if(down==null||Math.abs(e.clientY-down)<18)return;
    const collapse=e.clientY>down;
    if(collapse!==$('#mapView').classList.contains('folded'))act('fold');
    grip.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();},{once:true});
    down=null;
  };
  if(view==='home')ctx.device?.badge();
  observer.observe($('.panel'));
  layout();
}
function pick(line,refit=true) {
  if(view!=='home'){if(line)ctx.guide.trail(line);return;}
  if(line&&ctx.guide?.mark?.meeting)ctx.guide.mark=null;
  if(refit)map.select(line);
  showPanel(line?lineCard(line,f,ctx.guide?.trailInfo(line),klSpec(area,line)):areaPanel(area,map.lines,prefs,f));
}

// A slow resort switch must never show the previous ski area under a new
// friend pin. Keep the current frame for ordinary updates to the same map.
let areaTransition=0;
async function showArea(next,data,focus){
  const root=$('#mapView'),loading=$('#loading');
  if(!map.grid&&!map.area&&!root.classList.contains('changing'))return map.setSource(next,data,focus);
  const cover=root.classList.contains('changing')||map.area?.id!==next?.id;
  if(!cover)return map.setSource(next,data,focus);
  const id=++areaTransition;
  root.classList.add('changing');root.setAttribute('aria-busy','true');loading.hidden=false;
  try{return await map.setSource(next,data,focus);}
  finally{
    requestAnimationFrame(()=>{
      if(id!==areaTransition)return;
      loading.hidden=true;root.classList.remove('changing');root.removeAttribute('aria-busy');
    });
  }
}
async function home(id=prefs.areaId,focus=null) {
  ctx.library?.cancel();
  if (recording.meta) return showRecording();
  playback?.stop();playback=null;analysis=null;map.here=null;
  if(ctx.guide&&!ctx.guide.orient){ctx.guide.gpsHeading=null;ctx.guide.indicate(null);}
  view='home';map.live=false;active='map';session=null;header('map');
  $('#mapView').hidden=false;
  $('#page').hidden=true;
  const next=id==null && focus?null:AREAS.get(id) || AREAS.get(HOME);
  if (!await showArea(next,null,focus) || view!=='home') return;
  area=next;
  if (area && !focus) { prefs.areaId=area.id;savePrefs(); }
  if(!$('#mapView').classList.contains('changing'))$('#loading').hidden=true;
  $('#legend').innerHTML=area?legend(area.scheme,map.layers,area):'';
  pick(null);
  // A friend's pin or meeting point may temporarily show an unrelated resort.
  ctx.conditions?.selectResort(focus?null:area);
}

// Local review links only open the requested view. They never start a
// recording, fetch a report, send an invitation or grant a permission.
async function resortPreview() {
  if(native||document.documentElement.dataset.resort!=='klinovec'||recording.meta||area?.id!==KLINOVEC)return;
  const target=new URLSearchParams(location.search).get('view');
  if(!target||location.hash)return;
  if(['sample','peak','runs','compare','split'].includes(target)){
    if(view!=='home'||$('#sheet').open)return;
    const day=await sampleDay(KLINOVEC);
    if(view!=='home'||recording.meta||$('#sheet').open)return;
    await detail(day);
    if(view!=='detail'||session!==day||!playback||recording.meta||$('#sheet').open)return;
    if(target==='peak'){
      if(!map.layers.heat){map.toggle('heat');playback.syncHeat();}
      return insights.jumpMax(ctx);
    }
    if(target==='runs')return insights.runTable(ctx);
    if(target==='compare'||target==='split')return compareSample(ctx,target==='split');
    return;
  }
  if(target==='guide')return ctx.guide?.view(KLINOVEC);
  if(target==='arrival')return act('arrivals');
  if(target==='directory')return ctx.guide?.browse();
  if(target==='conditions')return ctx.conditions?.view(KLINOVEC);
  if(target==='sun')return ctx.explore?.simulator();
  const meeting=target?.match(/^meet([1-4])$/);
  if(target==='aerial'||target==='parezovka'||meeting){
    if(!await map.loadAerial())return;
    if(view!=='home'||recording.meta||$('#sheet').open){map.restyle();return;}
    map.toggle('aerial');
    if(meeting)return ctx.guide.focus(meetings[+meeting[1]-1],KLINOVEC);
    if(target==='parezovka'){
      const piste=map.lines.find(l=>!l.lift&&l.ref==='3');
      if(piste)pick(piste);
    }
  }
}

async function init() {
  installAppearance(ctx);
  await Promise.all([loadCatalog(),document.fonts.load('800 14px Manrope')]);
  try {
    items=await db.days();
    await recording.recover();
    ctx.packs=new Packs(ctx);await ctx.packs.init();
    ctx.guide=new Guide(ctx);
    await ctx.guide.init();
    await setupLibrary(ctx);
    ctx.explore=new Explore(ctx);
    ctx.conditions=new Conditions(ctx);await ctx.conditions.init();
    ctx.tripVault=new TripVault(ctx);await ctx.tripVault.init();
    ctx.social=new Social(ctx);await ctx.social.init();
    ctx.cloud=new Cloud(ctx);
    ctx.monitor=new Monitor(ctx);
    ctx.fitness=new Fitness(ctx);await ctx.fitness.init();
    if(onApple)ctx.device=new Companion(ctx);
    ctx.onContent=()=>{ctx.social.queue();ctx.cloud.schedule();};
    await ctx.cloud.init();
  } catch (e) { notify(e.message || tr('Storage is unavailable. Use a regular browser window.')); }
  await home();
  await resortPreview().catch(handle);
  try { await friends.load();ctx.social?.fromAddress(); } catch(e) { notify(tr('Friend sync is unavailable. ')+e.message); }
  if(native){
    window.onSlopesCommand=message=>systemAction(message).catch(handle);
    const open=await call('ready').catch(()=>null);
    if(open)window.onSlopesCommand(open);
    if(ctx.device)ctx.device.refresh().catch(()=>{});
  }
  setTimeout(checkLift,6000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkLift();});
  setInterval(checkLift,120000);
}
init().catch(error=>{
  console.error(error);
  $('#loading').textContent=tr('The map could not load. Reopen OpenSlopes or refresh while online.');
});


async function systemAction(msg){
  if(msg?.notice)return notify(tr(msg.notice));
  if(msg?.action==='watch'&&ctx.device)return ctx.device.open();
  if(msg?.join)return window.onSlopesJoin?.(msg.join);
  if(!msg?.action)return;
  if(msg.ride&&recording.meta?.id&&msg.ride!==recording.meta.id)return;
  if(msg.action==='resort'||msg.action==='conditions'){
    const id=AREAS.has(msg.area)?msg.area:prefs.areaId;
    close();await home(id);
    if(msg.action==='conditions')ctx.conditions.view(id);
    return;
  }
  if(msg.action==='search'){await act('areas');return;}
  if(['record','finish','resume'].includes(msg.action)){
    await recording.poll(true);
    if(!recording.meta||msg.ride&&recording.meta.id!==msg.ride)return;
    close();await showRecording();
    if(msg.action==='finish')await finish();
    if(msg.action==='resume'&&recording.paused)await act('resume');
  }
}

function showLibrary(tab) {
  ctx.library?.cancel();
  playback?.stop(); playback=null;
  view=tab; active=tab; session=null;
  header(tab,!!recording.meta);
  $('#mapView').hidden=true;
  $('#page').hidden=false;
  $('#page').innerHTML=library(tab,items,prefs,f,filter,friends.mesh?.friends||[],ctx.trips||[]);
  $('#page').scrollTop=0;
}

async function detail(day, selectedIndex=null) {
  ctx.library?.cancel();
  if (!day) throw new Error(tr('This day is no longer available.'));
  playback?.stop();playback=null;
  analysis=day.manual?null:analyze(day.points,day.corrections,day);
  session=day;
  const snapshot=analysis;
  view='detail';map.live=false;active=day.sample?'map':'logbook';
  header(active,!!recording.meta);
  area=AREAS.get(day.areaId);
  if (day.manual) {
    $('#mapView').hidden=true;
    $('#page').hidden=false;
    $('#page').innerHTML=`<div class="manual block">${detailCard(day,null,f,returnTab)}</div>`;
    return;
  }
  $('#mapView').hidden=false;
  $('#page').hidden=true;
  map.here=null;
  if(ctx.guide&&!ctx.guide.orient)ctx.guide.indicate(null);
  if (!await showArea(area,analysis,analysis.points[0]) || analysis!==snapshot || view!=='detail') return;
  matchTrails(analysis,map.lines);
  for(const leg of analysis.legs)if(day.labels?.[leg.key]){
    leg.near=day.labels[leg.key];leg.manualLabel=true;
  }
  $('#legend').innerHTML='';
  showPanel(detailCard(day,analysis,f,returnTab),false);
  playback=new Playback(map,analysis,f);
  selectLeg(selectedIndex);
}

function selectLeg(index,scroll=true) {
  const pos=$('.panel').scrollTop;
  const leg=analysis.legs[index]||null;
  if (playback.leg!==leg) playback.mount(leg);
  $('#timeline').innerHTML=timeline(analysis,leg,f,!session.sample,playback.zone);
  $('.panel').scrollTop=pos;
  if (leg && scroll) {
    const el=$('.leg-row.current');
    const panel=$('.panel');
    const top=Math.max($('#playback').offsetTop-24,el.offsetTop+el.offsetHeight-panel.clientHeight+10);
    panel.scrollTo({top,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
  }
}

async function settings() {
  items=await db.days();
  preferences(prefs,items.length,ctx.cloud?.label);
}
async function refresh() {
  if (view==='detail') return detail(session);
  if (view==='friends') return friends.render();
  if (view==='record') return livePanel();
  if (view==='home') {
    $('#legend').innerHTML=area?legend(area.scheme,map.layers,area):'';
    ctx.guide?.indicate(map.heading);map.schedule();
    return pick(map.selected);
  }
  return showLibrary(active);
}

async function locateUser() {
  if (gpsLocked) return;
  if (view==='record' && recording.points.length) {
    map.center(recording.points.at(-1));follow=true;return;
  }
  gpsLocked=true;
  notify(tr('Finding your location…'));
  try {
    const current=view, source=map.ticket;
    const point=await locate();
    ctx.lastFix=point;
    if (current!==view || source!==map.ticket) return;
    if (current==='home') {
      const match=nearby(point,13000)[0];
      if (match && match.area.id!==area?.id) {
        await home(match.area.id);
        if (view!=='home' || area?.id!==match.area.id) return;
      }
      if (!match) {
        await home(null,point);
        if (view!=='home') return;
        const near=nearby(point,250000)[0];
        notify(near?tr('The nearest mapped area is ')+near.area.title+', '+f.dist(near.d,0)+' '+f.km+tr(' away.'):tr('No nearby ski area. GPS recording still works here.'));
      }
    }
    map.here=point;ctx.guide?.course(point);
    if(!recording.meta&&prefs.remind&&area&&point.acc<=60&&map.lines?.some(l=>l.lift)&&
        corridor(map.lines)(point,85,true).length)
      alertOnce('start'+dateKey(),tr('Near a lift? Start a recording when you are ready.'));
    map.center(point);
    if ($('#toast').textContent===tr('Finding your location…')) notify(tr('Location accuracy ±')+f.height(point.acc)+' '+f.m);
    if (view==='record') follow=true;
  } finally { gpsLocked=false; }
}

// Only while the map is visible. Use previously granted permission and a
// single fix at a time. No location history, geofencing or network request.
let nextLiftCheck=0,testingLift=false;
async function checkLift(){
  if(!prefs.remind||testingLift||Date.now()<nextLiftCheck||view!=='home'||document.hidden||gpsLocked||
    recording.meta||$('#sheet').open||alerts.has('start'+dateKey()))return;
  testingLift=true;
  try{
    const allowed=native?(await call('diagnostics')).location:(await navigator.permissions.query({name:'geolocation'})).state;
    if(allowed!=='granted')return;
    if(recording.meta||gpsLocked||document.hidden||!prefs.remind)return;
    nextLiftCheck=Date.now()+240000;
    const point=await locate();
    if(point.acc>60||Date.now()-point.t>30000)return;
    for(const {area:mountain} of nearby(point,12000).slice(0,4)){
      const lines=await getLines(mountain);
      if(!prefs.remind||recording.meta||document.hidden||view!=='home')return;
      if(corridor(lines)(point,85,true).length){
        alertOnce('start'+dateKey(),tr('Near a lift? Start a recording when you are ready.'));
        break;
      }
    }
  }catch{}finally{testingLift=false;}
}

let follow=true, locatedDay=false, recordData=null;
function recordingArea(point) {
  const matches=nearby(point,13000);
  return (matches.find(v=>v.area.id===recording.meta.areaId) || matches[0])?.area;
}
function livePanel() {
  const meta=recording.meta;
  if (!meta || view!=='record') return;
  const paused=recording.paused;
  const status=paused?tr('Paused'):meta.cat?tr('Cat skiing'):tr('Recording');
  showPanel(`<div class="live-body">
    <div class="row"><span class="status ${paused?'is-paused':''}"><i class="live-dot"></i>${status}</span>
      <span class="sport">${icon(meta.sport,21)}${sportName(meta.sport)}</span></div>
    <div class="live-readout"><div id="clock" role="timer" aria-label="${tr("Elapsed time")}"></div>
      <button class="quiet" data-act="fold">${icon('map',18)}${tr("Map view")}</button></div>
    <div id="signal" role="status"></div><div id="recordHealth" role="status" hidden></div>
    <button class="pulse-origin" data-act="liveSensor" id="liveHeart" hidden></button>
    <div id="shareStatus" hidden>
      <button data-act="friends" aria-label="${tr("Manage position sharing")}">${icon('pin',19)}<span><b>${tr("Position sharing")}</b><small></small></span></button>
      <button data-act="stopSharing" aria-label="${tr("Stop sharing my position with everyone")}">${tr("Stop sharing")}</button>
    </div>
    <div id="liveStats" class="grid2"></div>
    <div class="track-tools">
      <button class="${paused?'primary':'outline'}" data-act="${paused?'resume':'pause'}">${icon(paused?'play':'pause',18,true)}${paused?tr('Resume'):tr('Pause')}</button>
      <button class="${paused?'outline':'primary'}" data-act="finish">${icon('stop',18,true)}${tr("Finish")}</button>
    </div>
    <details id="liveMore"><summary>${tr("Run details and time breakdown")}</summary><div id="moreValues"></div></details>
    <div class="day-actions"><button class="outline" data-act="guide">${tr("Guide")}</button><button class="outline" data-act="patrol">${tr("Ski patrol")}</button>
    <button class="outline" data-act="liveSensor">${tr("Heart rate")}</button><button class="outline" data-act="batteryGuide">${tr("Recording help")}</button></div>
    <p class="track-hint">${native?tr('You can lock your phone while recording.'):tr('Keep this page visible and the screen awake for continuous GPS in a browser.')}</p>
  </div>`,false);
  paintLive();
  ctx.monitor?.check();
}
function updateClock() {
  const el=$('#clock');
  if (view!=='record' || !el || !recording.meta) return;
  const elapsed=duration(recording.elapsed(),true);
  el.textContent=elapsed;
  if($('#miniTime'))$('#miniTime').textContent=recording.paused?tr('Paused'):elapsed;
  const recent=recording.points.at(-1);
  const stale=recent && Date.now()-recent.t>35000;
  const signal=$('#signal');
  const weak=recent?.acc>30;
  signal.classList.toggle('weak',!!recording.error||!!stale||!!weak);
  ctx.monitor?.draw();ctx.fitness?.renderLive();
  const description=recording.error || (recording.paused?tr('Recording paused')+(area?' · '+area.title:''):!recent?tr('Waiting for GPS…'):
    stale?tr('Waiting for a fresh GPS fix…'):(weak?tr('Weak GPS ±'):'GPS ±')+f.height(recent.acc)+' '+f.m+' · '+(area?.title || tr('Outside mapped areas')));
  const message=description+(recordData?.estimated?' · '+tr('Altitude estimated from terrain.'):'');
  if(signal.textContent!==message)signal.textContent=message;
  updateSharing();
}
function updateSharing() {
  const box=$('#shareStatus');
  if (!box || view!=='record') return;
  const now=Date.now(), people=friends.sharing(now);
  box.hidden=!people.length;
  const label=tr(people.length?'Show recording · Position sharing on':'Show recording');
  const grip=$('.panel .grip span');
  if (grip.textContent!==label) grip.textContent=label;
  if (people.length) {
    const list=people.map(p=>p.name).join(', ');
    const minutes=Math.ceil((people[0].until-now)/60000);
    const sending=people.some(p=>p.online);
    const method=sending && friends.link.error?tr('Relay offline · '):'';
    const line=method+(people.length>1?list:`${people[0].name} · ${minutes} ${tr("min left")}`);
    const detail=box.querySelector('small');
    if (detail.textContent!==line) detail.textContent=detail.title=line;
  }
}
setInterval(updateClock,1000);
function paintLive() {
  updateClock();
  if (!$('#liveStats') || !recordData) return;
  const s=recordData.summary;
  if($('#miniStats'))$('#miniStats').textContent='↓ '+f.height(s.vertical)+' '+f.m+' · '+f.dist(s.distance)+' '+f.km;
  const recent=recording.points.at(-1);
  const speed=recording.paused || !recent || Date.now()-recent.t>15000 ? 0 : recent.v??recordData.speeds.at(-1)??0;
  $('#moreValues').innerHTML=liveStats(recordData,f);
  $('#liveStats').innerHTML=stat('route',tr('Distance'),f.dist(s.distance,2),f.km)+stat('vertical',tr('Vertical'),f.height(s.vertical),f.m)
    +stat('ski',tr('Runs'),s.runs)+stat('lift',tr('Lifts'),s.lifts)+stat('speed',tr('Speed'),f.speed(speed),f.kph)+stat('peak',tr('Altitude'),f.height(recent?.z??recordData.points.at(-1)?.z),f.m);
}
const alerts=new Set();
function alertOnce(key,text){
  if(alerts.has(key))return;
  alerts.add(key);notify(text);ctx.feedback(text);
  if(native)call('notify',{text,key}).catch(()=>{});
  else if(globalThis.Notification?.permission==='granted')try{new Notification('OpenSlopes',{body:text,tag:key})}catch{}
}
function checkReminders(){
  const m=recording.meta,p=recording.points.at(-1),now=Date.now();
  if(!m)return;
  if(m.remind&&m.pausedAt&&now-m.pausedAt>30*60000)alertOnce('pause'+m.pausedAt,tr('Still on the mountain? Recording is paused.'));
  if(!m.pausedAt && m.remind && (recording.elapsed()>9*3600 || (p && now-p.t>300000)))alertOnce('finish'+m.id,tr('Check your recording. Finish when your day is over.'));
  if(!m.pausedAt && m.drive!==false && driveStart(recording.points,map.lines))alertOnce('drive'+m.id,tr('Possible drive detected. Review the end of the track when you finish.'));
}
setInterval(checkReminders,30000);
function liveAnalysis(){
  const m=recording.meta;
  const {points,estimated}=terrainAltitude(recording.points,map.baseGrid);
  const rides=map.lines?.length&&!m?.cat?liftHints(recording.points,map.lines,true):[];
  return {...analyze(points,{}, {cat:m?.cat,rides}),estimated};
}
function onFix(newPoint) {
  if (friends.mesh?.revokePastGrants(recording.meta)) updateFriends();
  if (view!=='record' || !recording.meta) return;
  clearTimeout(refreshHandle);
  refreshHandle=setTimeout(async()=>{
    if (view!=='record' || !recording.meta) return;
    try {
      if (newPoint || !recordData) recordData=liveAnalysis();
      const point=recording.points.at(-1);
      if (point && !locatedDay) {
        locatedDay=true;
        area=recordingArea(point);
        if (!await map.setSource(area,recordData,point) || view!=='record') return;
        map.ppm=.17;
        recordData=liveAnalysis();
      }
      if(point)ctx.guide?.course(point,recording.points);
      map.updateTrack(recordData,!!point && follow);
      if (!!$('[data-act="resume"]') !== recording.paused) livePanel();
      else paintLive();
    } catch (e) {notify(e.message);}
  },30);
}

async function showRecording(friendPoint=null) {
  playback?.stop();playback=null;
  view='record';map.live=true;active='map';session=null;follow=!friendPoint;
  header('map',true);
  $('#page').hidden=true;
  $('#mapView').hidden=false;
  $('#legend').innerHTML='';
  $('#loading').hidden=true;
  map.here=null;
  recordData=liveAnalysis();
  const point=recording.points.at(-1);
  const focus=friendPoint||point||(!recording.meta.areaId?map.focus:null);
  locatedDay=!!point;
  area=focus?recordingArea(focus):AREAS.get(recording.meta.areaId);
  if (!await showArea(area,recordData,focus) || view!=='record') return;
  recordData=liveAnalysis();
  if (focus) {map.ppm=.17;map.center(focus,true);}
  if(point)ctx.guide?.course(point,recording.points);
  map.updateTrack(recordData,false);
  livePanel();
  if (recording.points.at(-1)!==point) onFix(true);
}
$('#map').addEventListener('pointermove',e=>{ if (view==='record' && e.buttons) follow=false; });
async function finish() {
  await recording.pause();await updateFriends();
  recordData=liveAnalysis();
  livePanel();
  if (!recordData.legs.length) {
    modal(tr('No route yet'),`<p>${tr("Wait for at least two continuous GPS fixes to save a route. You can also discard this recording and add a day manually.")}</p>
    <button class="primary full" data-act="resume">${tr("Resume recording")}</button>
    <button class="danger text-btn" data-act="discard">${tr("Discard recording")}</button>`);
    return;
  }
  const meta=recording.meta;
  const tags=await inspectTrack(recording.points,meta.areaId);
  const title=tags.areaIds.map(id=>AREAS.get(id).title).join(' + ');
  const {points,estimated}=await estimateAltitude(recording.points);
  editing=prepare({id:meta.id,sport:meta.sport,cat:meta.cat,title:title||sportName(meta.sport)+' day',...tags,
    date:dateKey(new Date(meta.start)),points,estimated,notes:'',source:meta.watch?'Apple Watch + iPhone':native?'Phone':'Browser'});
  if(meta.drive!==false)editing.driveSuggestion=driveStart(points,map.lines);
  editDialog(editing,f,false,true);
}

function askDelete(live) {
  const removeOnline=ctx.cloud?.s?.erase&&ctx.cloud.s.selected['day:'+session?.id]?.active;
  const message=tr('This day and its track will be removed from this device.')+(removeOnline?tr(' The online copy will also be removed at the next sync.'):'');
  modal(live?tr('Discard recording?'):tr('Delete this day?'),`<p>${live?tr('The unsaved GPS points will be removed.'):message}</p>
    <div class="grid2"><button class="outline" data-act="close">${tr("Cancel")}</button><button class="primary danger" data-act="${live?'confirmDiscard':'confirmDelete'}">${live?tr('Discard'):tr('Delete')}</button></div>`);
}

async function saveDay(form) {
  const day=edited(editing,f,form);
  const live=day.id===recording.meta?.id;
  await db.putSessions([day],{finish:live && !native});
  if (live) {await ctx.fitness?.finished(day.id);await recording.clear(true);}
  items=await db.days();updateFriends();
  filter.sport=filter.year='all';
  if (live || view!=='detail') returnTab='logbook';
  close();
  await detail(day);
  notify(tr('Day saved to your logbook'));if(live)ctx.feedback(tr('Day saved to your logbook'));
}

async function act(key,value,el) {
  switch(key) {
    case 'map': close();return home();
    case 'stats': case 'logbook': close();items=await db.days();return showLibrary(key);
    case 'friends':
      ctx.library?.cancel();close();
      playback?.stop();playback=null;
      items=await db.days();await friends.load(true);
      active=view='friends';header('friends',!!recording.meta);
      $('#mapView').hidden=true;$('#page').hidden=false;$('#page').scrollTop=0;return friends.render();
    case 'settings': return settings();
    case 'close': return close();
    case 'areas': return ctx.guide.search();
    case 'choose': close();return home(value);
    case 'browse': return ctx.guide.browse();
    case 'line': close();return pick(map.lines.find(l=>l.id===Number(value)));
    case 'deselect': return pick(null);
    case 'favorite':
      prefs.favorites=prefs.favorites.includes(area.id)?prefs.favorites.filter(id=>id!==area.id):[area.id,...prefs.favorites];
      savePrefs();showPanel(areaPanel(area,map.lines,prefs,f));
      return notify(prefs.favorites.includes(area.id)?tr('Added to favorites'):tr('Removed from favorites'));
    case 'sport': prefs.sport=value;savePrefs();
      for (const b of document.querySelectorAll('.sport-picker button')) b.setAttribute('aria-pressed',String(b===el));
      return;
    case 'fold':{
      const folded=$('#mapView').classList.toggle('folded');
      $('.grip').setAttribute('aria-expanded',String(!folded));
      $('.panel').scrollTop=0;layout();
      if(view==='record'){
        paintLive();
        $(folded?'#miniLive button':'.live-readout button')?.focus({preventScroll:true});
      }
      return;
    }
    case 'in': return map.zoom(1.45);
    case 'out': return map.zoom(1/1.45);
    case 'fit': if (view==='record') follow=false;return map.fit();
    case 'tilt': return map.toggle('tilt');
    case 'locate': close();locateUser().catch(handle);return;
    case 'layers': return layersDialog(map);
    case 'layer':
      if(value==='aerial'&&!map.layers.aerial){
        el.disabled=true;el.setAttribute('aria-busy','true');
        if(!await map.loadAerial())return;
        if(!el.isConnected||!$('#sheet').open){map.restyle();return;}
      }
      if(value==='satellite'&&!map.layers.satellite&&!ctx.packs?.active?.imagery)return ctx.packs?.list();
      if(value==='satellite'&&!map.layers.satellite)map.layers.relief=true;
      map.toggle(value);
      if (view==='home' && area) $('#legend').innerHTML=legend(area.scheme,map.layers,area);
      if (playback) playback.syncHeat();
      {
        const top=$('#sheet').scrollTop;layersDialog(map);
        $('#sheet').scrollTop=top;
        $('#sheet [data-act="layer"][data-value="'+value+'"]')?.focus({preventScroll:true});
        return;
      }
    case 'credits':return credits();
    case 'notices':return licenses();
    case 'hemisphere':prefs.startMonth=+value;savePrefs();filter.year='all';await refresh();return settings();
    case 'units':
      prefs.units=value;f=new Format(value);savePrefs();
      await refresh();return settings();
    case 'day':close();returnTab=active==='map'?'logbook':active;return detail(await db.sessionById(value));
    case 'sample': close();return detail(await sampleDay(area?.id));
    case 'leg':return selectLeg(map.leg===analysis.legs[Number(value)]?null:Number(value));
    case 'allLegs':return selectLeg(null);
    case 'back':return session?.sample?home():showLibrary(returnTab);
    case 'edit':editing=session;return editDialog(session,f);
    case 'manual':
      editing={id:db.uid(),sport:prefs.sport,date:dateKey(),title:'',manual:true};
      return editDialog(editing,f,true);
    case 'dayMore':
      return modal(tr('Day options'),'<div class="rows">'+
        (!session.sample?line('starDay',session.favorite?tr('Remove favorite'):tr('Favorite this day'))+line('riders',tr('Rode together'))+line('backupOptions',tr('Back up this day'),tr('Optional passphrase'),'day'):'')+
        (!session.manual?line('saveRoute',tr('Save route'),tr('Day, run or lift'))+(!session.sample?line('sharePortion',tr('Share a recorded section'),tr('One friend · explicit permission')):'')+line('kmz',tr('Export KMZ'),tr('Open in a globe viewer'))+line('fitness',tr('Fitness'),tr('Workouts and heart rate')):'')+
        line('shareCard',tr('Make share card'))+'</div>');
    case 'starDay':return ctx.updateDay({favorite:!session.favorite});
    case 'recordOptions':
      return form(tr('Recording options'),check('catMode',tr('Cat skiing · separate snowcat rides'),prefs.cat)+
        check('remind',tr('Remind me to start, resume or finish'),prefs.remind)+
        note(tr('With location permission, the open map checks for a nearby lift every four minutes. Other reminders cover a long pause or a possible end of day.'))+
        check('drive',tr('Suggest removing a drive home'),prefs.drive!==false)+
        note(tr('Drive detection only suggests a cut. Review it before saving. In a browser keep the page open.')),tr('Save options'),async()=>{
          Object.assign(prefs,{cat:$('#catMode').checked,drive:$('#drive').checked,remind:$('#remind').checked});
          savePrefs();close();await refresh();
          if(prefs.remind){
            setTimeout(checkLift,1200);
            if(native)call('reminders',{enabled:true,areaId:area?.id,lat:area?.lat,lon:area?.lon}).catch(e=>notify(e.message));
            else globalThis.Notification?.requestPermission?.().catch(()=>{});
          }else if(native)call('reminders',{enabled:false}).catch(()=>{});
        });
    case 'start':case 'startPhone':
      if(key==='start'&&ctx.device&&(prefs.preferWatch||ctx.device.state.live))return ctx.device.start();
      if(key==='startPhone')close();
      el.disabled=true;
      try {
        items=await db.days();
        const storage=await navigator.storage?.estimate?.().catch(()=>null);
        if(storage && storage.quota-storage.usage<20000000)notify(tr('Low storage. Make space for this recording.'));
        await recording.start(prefs.sport,area?.id||null,prefs);
        ctx.feedback(tr('Recording started'),false);
        await updateFriends();
        await showRecording();
      } finally {el.disabled=false;}
      return;
    case 'miniPause':case 'pause':await recording.pause();ctx.fitness.last=null;await updateFriends();ctx.feedback(tr('Recording paused'),false);return livePanel();
    case 'stopSharing':await friends.action(key);return updateSharing();
    case 'miniResume':case 'resume':
      close();await recording.resume();
      if(recording.paused)return livePanel();
      ctx.fitness.resume=Date.now();await updateFriends();ctx.feedback(tr('Recording resumed'),false);return livePanel();
    case 'finish':ctx.feedback(tr('Review your recording'),false);return finish();
    case 'discard':return askDelete(true);
    case 'confirmDiscard':await ctx.fitness?.finished(recording.meta.id,true);await recording.clear();updateFriends();close();return home();
    case 'delete':return askDelete(false);
    case 'confirmDelete':
      await db.deleteSession(session.id);
      items=await db.days();updateFriends();close();showLibrary('logbook');return notify(tr('Day removed'));
    case 'backup':
      return localArchive(ctx);
    case 'import':close();$('#importFile').click();return;
    case 'export':return download('OpenSlopes-'+session.date+'.gpx',asGpx(session),'application/gpx+xml');
    default:if(Object.hasOwn(features,key)) return features[key](ctx,value,el);
      return friends.action(key,value);
  }
}
function handle(error) {
  console.error(error);
  const msg=error?.message || tr('Something went wrong.');
  if ($('#sheet').open && $('#formError')) $('#formError').textContent=msg;
  else problem(msg);
}
// A tab can become visible before the previous action (e.g. importing a
// single day) finishes reading its track. Keep the latest tab selection.
// Never queue mutations, dialog buttons or clicks on stale day content.
let pendingTab=null;
async function perform(action){
  busy=true;
  try {
    await action();
    while(pendingTab&&!$('#sheet').open){
      const tab=pendingTab;pendingTab=null;
      await act(tab);
    }
  } catch(e){handle(e);}
  finally{pendingTab=null;busy=false;}
}
document.addEventListener('click',event=>{
  const btn=event.target.closest('button[data-act]');
  if(!btn||btn.disabled)return;
  event.preventDefault();
  if(busy){
    if(!$('#sheet').open&&btn.matches('#bar nav button,#bar .brand,#mobileNav nav button'))pendingTab=btn.dataset.act;
    return;
  }
  perform(()=>act(btn.dataset.act,btn.dataset.value,btn));
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='editDay')return;
  e.preventDefault();
  if(!busy)perform(()=>saveDay(e.target));
});
document.addEventListener('change',async e=>{
  const input=e.target,v=input.value;
  try {
    switch(input.id) {
      case 'startMonth':prefs.startMonth=Number(v);filter.year='all';savePrefs();if (['logbook','stats'].includes(view)) showLibrary(view);break;
      case 'yearFilter':filter.year=v;showLibrary(view);break;
      case 'sportFilter':filter.sport=v;showLibrary(view);break;
      case 'correct':{
        const updates={...session.corrections,[input.dataset.value]:v};
        const day=prepare({...session,corrections:updates});
        await db.putSessions([day]);
        items=await db.days();updateFriends();
        await detail(day,analysis.legs.indexOf(map.leg));
        notify(tr('Timeline updated'));break;
      }
      case 'importFile':{
        const files=[...input.files];input.value='';await prepareFiles(ctx,files);break;
      }
    }
  } catch(error) { handle(error); }
});
document.addEventListener('keydown',e=>{
  if ($('#sheet').open || e.target.matches('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key==='/' && view==='home') {e.preventDefault();ctx.guide.search();}
  if (e.key==='Escape') window.openSlopesBack();
});
window.openSlopesBack=()=>{
  if ($('#sheet').open) close();
  else if (view==='detail') { if (session?.sample) home(); else showLibrary(returnTab); }
  else if (view==='plan') ctx.library.cancel(true);
  else if (view==='home' && map.selected) pick(null);
  else if (['logbook','stats','friends'].includes(view)) home();
  else if ($('#mapView').classList.contains('folded')) $('.grip').click();
  else return false;
  return true;
};
if ('serviceWorker' in navigator && !native && location.protocol!=='file:' && typeof __PACKAGED__ !== 'undefined' && __PACKAGED__) {
  const offlineError=()=>{
    if (navigator.serviceWorker.controller) return;
    if ($('#mapsReady')) $('#mapsReady').textContent=tr('Offline cache unavailable');
    notify(tr('Could not save all maps offline. Check storage and reload while connected.'));
  };
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if ($('#mapsReady')) $('#mapsReady').textContent=tr('Available offline');
  });
  window.addEventListener('load',async()=>{
    try {
      const registration=await navigator.serviceWorker.register('./sw.js');
      const worker=registration.installing;
      worker?.addEventListener('statechange',()=>{if(worker.state==='redundant') offlineError();});
    } catch {offlineError();}
  });
}
