import { tr,counted,decimal } from './locale.js';
import { $,esc,dateLabel,dateKey,stat } from './ui.js';
import {AREAS} from './atlas.js';
import { prepare,estimateAltitude } from './transfer.js';
import { inspectTrack } from './snowday.js';
import { normalizeReadings } from './pulse.js';
import {currentOps,localDay} from './weather.js';
import {call} from './recorder.js';
import { modal,close } from './sheets.js';
import { note,select,action,group,line,form,check } from './controls.js';

export const onApple=!!globalThis.webkit?.messageHandlers?.openSlopes;
const watch=(method,values={})=>call('watch',{method,...values});
function mount(c){
  const area=AREAS.get(c.prefs.areaId);
  if(!area)return {};
  const {ops,weather:w}=c.conditions.entry(area),f=c.f,now=Date.now();
  const next={areaId:area.id,name:area.title};
  if(w&&now>=w.time&&now-w.time<43200000&&w.today===localDay(now,w.timezone)){
    const d=w.days[0],temp=t=>Math.round(f.mi?32+t*1.8:t)+'°';
    next.updated=w.time;next.zone=w.timezone;
    if(d.min!=null&&d.max!=null)next.temperature=temp(d.min)+' – '+temp(d.max)+(f.mi?'F':'C');
    if(w.next!=null)next.outlook=decimal(w.next/(f.mi?2.54:1))+(f.mi?' in':' cm')+' · '+tr('5 days');
  }
  if(currentOps(ops)){
    const lifts=ops.lines.filter(r=>r.lift);
    if(lifts.length&&now-ops.issued<1800000){
      next.checked=Math.min(ops.issued,now);next.expires=ops.expires;
      next.operations=lifts.filter(r=>r.state==='open').length+'/'+lifts.length+' '+tr('lifts open');
    }
  }
  return next;
}

export class Companion{
  constructor(c){
    this.c=c;this.state={pending:[]};
    window.onWatch=s=>this.changed(s);
    window.addEventListener('openslopesresume',()=>this.refresh().catch(()=>{}));
    this.forecast=a=>{if(a.id===c.prefs.areaId)this.preferences();};
  }
  preferences(){
    const {units,sport,cat,drive,remind,wearLock,batteryCopy,preferWatch,liveActivity,watchOptionsAt}=this.c.prefs;
    call('preferences',{units,sport,cat:!!cat,drive:drive!==false,remind:!!remind,wearLock:!!wearLock,
      watchOptionsAt:watchOptionsAt||0,batteryCopy:!!batteryCopy,preferWatch:!!preferWatch,liveActivity:liveActivity!==false,...mount(this.c)}).catch(()=>{});
  }
  async refresh(){this.changed(await watch('status'));}
  changed(s){
    if(!s)return;
    if(this.waiting){this.incoming=s;return;}
    const before=this.state,pending=before.pending?.length??0;
    this.state=s;
    const p=this.c.prefs;
    if(s.options?.watchOptionsAt>(p.watchOptionsAt||0)){
      const {watchOptionsAt,wearLock,batteryCopy,preferWatch}=s.options;
      Object.assign(p,{watchOptionsAt,wearLock,batteryCopy,preferWatch});
      this.c.savePrefs();
      if($('#sheet').open&&$('#watchDefault')){
        $('#watchDefault').value=preferWatch?'watch':'phone';
        $('#wearLock').checked=wearLock;$('#batteryCopy').checked=batteryCopy;
      }
    }
    const status=$('#watchStatus');
    if($('#sheet').open&&status){
      const shape=value=>JSON.stringify([value.reachable,value.installed,value.live?.ride,value.live?.paused,
        value.progress,value.pending?.map(p=>p.key)]);
      // Do not replace an action button under a finger as the timer advances.
      if(shape(s)!==shape(before))status.innerHTML=this.summary();
      else if(s.live&&$('#wristStats'))$('#wristStats').innerHTML=this.metrics(s.live);
      const phone=$('[data-act="startPhone"]');
      if(phone)phone.hidden=!!(s.live&&s.reachable);
    }
    if(this.c.view==='home')this.badge();
    if(!pending&&s.pending?.length&&!$('#sheet').open)this.c.notify(tr('Watch recording ready for review.'));
  }
  badge(){
    const btn=$('.panel [data-act="start"]');
    if(!btn)return;
    const n=this.state.pending?.length||0;
    const label=this.state.live?tr('Watch recording'):this.c.prefs.preferWatch?tr('Start on Watch'):tr('Start recording');
    btn.innerHTML='<i class="record-icon"></i>'+label;
    let chip=$('#watchInbox');
    if(!n){chip?.remove();return;}
    if(!chip){
      btn.insertAdjacentHTML('beforebegin','<button id="watchInbox" class="quiet full" data-act="watchPanel"></button>');
      chip=$('#watchInbox');
    }
    chip.textContent=tr('Apple Watch · Review transfers')+' ('+n+')';
  }
  metrics(l){
    return `<h3>${l.paused?tr('Paused'):tr('Recording')} · ${esc(l.time)}</h3>
      <div class="grid3">${stat('ski',tr('Runs'),l.runs)}${stat('vertical',tr('Vertical'),l.vertical)}${stat('route',tr('Distance'),l.distance)}</div>
      <p class="watch-time">${tr('Watch update · ')}${new Date(l.at).toLocaleTimeString()}${l.battery!=null?' · '+l.battery+'%':''}</p>`;
  }
  summary(){
    const s=this.state,l=s.live,c=this.c;
    const label=s.reachable?tr('Connected'):s.installed?tr('Out of reach'):tr('Open the paired Watch app to connect');
    const pending=s.pending||[];
    return `<div class="row"><strong>Apple Watch</strong><small>${label}</small></div>
      ${l?`<div id="wristStats">${this.metrics(l)}</div>
        ${s.reachable?group(action('watchControl',l.paused?tr('Resume'):tr('Pause'),l.paused?'resume':'pause'),
          action('watchControl',tr('Finish on Watch'),'finish','primary'))+action('watchControl',tr('Transfer to iPhone'),'handoff','outline full'):
          note(tr('Last update only. Use the controls on your Watch.'))}`:
        !c.recording.meta&&s.reachable?action('watchControl',tr('Start on Watch'),'start','primary full'):''}
      ${s.progress>0&&s.progress<1?`<progress max="1" value="${s.progress}"></progress> ${Math.round(s.progress*100)}%`:''}
      ${pending.length?'<h3>'+tr('Transfers')+'</h3>'+pending.map(d=>line('watchReview',dateLabel(dateKey(new Date(d.start)))+' · '+
        (d.checkpoint?tr('Safety copy'):d.handoff?tr('Handoff'):tr('Watch recording')),counted(d.fixes,'fix')+' · '+(AREAS.get(d.area)?.title||tr('Check track')),d.key)).join(''):''}`;
  }
  async open(){
    await this.refresh();
    const c=this.c,p=c.prefs;
    form(tr('Watch & lock screen'),`<div id="watchStatus">${this.summary()}</div>`+
      group(action('watchRefresh',tr('Refresh status')),
        c.recording.meta?'':action('startPhone',tr('Record on iPhone')))+
      select('watchDefault',tr('Default recorder'),[['phone','iPhone'],['watch','Apple Watch']],p.preferWatch?'watch':'phone')+
      check('wearLock',tr('Turn on Water Lock when recording on Watch'),p.wearLock)+
      check('batteryCopy',tr('Send a safety copy at 15% Watch battery'),p.batteryCopy)+
      check('liveActivity',tr('Show recording as a Live Activity'),p.liveActivity!==false)+
      note(tr('The Watch records without the phone. Completed days travel privately to the paired iPhone for review. A safety copy includes the track and any saved heart readings.'))+
      note(tr('A handoff pauses the Watch. Open the transfer here and resume on the iPhone. A live position is never started by a handoff.')),
      tr('Save options'),async()=>{
        Object.assign(p,{watchOptionsAt:Date.now(),preferWatch:$('#watchDefault').value==='watch',wearLock:$('#wearLock').checked,
          batteryCopy:$('#batteryCopy').checked,liveActivity:$('#liveActivity').checked});
        c.savePrefs();close();this.badge();
      });
    const phone=$('[data-act="startPhone"]');
    if(phone)phone.hidden=!!(this.state.live&&this.state.reachable);
  }
  async start(){
    await this.refresh();
    if(this.state.live)return this.open();
    if(!this.state.reachable)return this.open();
    await this.control('start');
    return this.open();
  }
  async control(command){
    const l=this.state.live;
    if(command!=='start'&&!l)throw new Error(tr('Recording changed. Reopen OpenSlopes.'));
    if(command==='finish'||command==='handoff'){
      const handoff=command==='handoff';
      form(handoff?tr('Transfer to iPhone'):tr('Finish on Watch'),note(handoff?
        tr('Pause the Watch and send this recording for continuation on the phone?'):
        tr('Finish the workout and send this recording to your iPhone?')),
        tr('Confirm'),async()=>{await watch('control',{command,ride:l.ride});await this.open();},action('watchPanel',tr('Back')));
      return;
    }
    const controls=$('#watchStatus');
    const actions=controls?.querySelectorAll('[data-act="watchControl"]')||[];
    this.waiting=true;this.incoming=null;
    controls?.setAttribute('aria-busy','true');
    for(const button of actions)button.disabled=true;
    const progress=document.createElement('small');
    progress.setAttribute('role','status');progress.textContent=tr('Waiting for Watch…');
    controls?.append(progress);
    try{
      // WatchConnectivity may deliver live stats several seconds before the
      // command reply. Don't expose the next action until taps can be handled.
      this.incoming=await watch('control',{command,ride:l?.ride||'',sport:this.c.prefs.sport});
      const matches=()=>this.incoming?.live&&
        (command==='start'||(this.incoming.live.ride===l.ride&&this.incoming.live.paused===(command==='pause')));
      for(let n=0;n<8&&!matches();n++){
        await new Promise(resolve=>setTimeout(resolve,300));
        if(!matches())this.incoming=await watch('status');
      }
      if(!matches())throw new Error(tr('Watch status has not updated. Check the recording on your Watch.'));
    }finally{
      this.waiting=false;progress.remove();controls?.removeAttribute('aria-busy');
      for(const button of actions)button.disabled=false;
      this.changed(this.incoming);this.incoming=null;
    }
  }
  async review(key){
    const c=this.c,d=this.state.pending.find(x=>x.key===key);
    if(!d)return this.open();
    let index=0,meta,points=[],heart=[];
    modal(tr('Apple Watch'),'<div id="readingWatch">'+note(tr('Reading recording…'))+'</div>');
    const loading=$('#readingWatch');
    const visible=()=>$('#sheet').open&&loading.isConnected;
    for(let i=0;i<360;i++){
      const part=await watch('read',{key,index});
      if(!visible())return;
      if(part.meta?.id!==d.id||!Array.isArray(part.points)||!Array.isArray(part.samples))throw new Error(tr('Invalid transfer.'));
      meta=part.meta;points.push(...part.points);heart.push(...part.samples);
      if(!part.next)break;
      if(part.next<=index)throw new Error(tr('Invalid transfer.'));
      index=part.next;
    }
    if(points.length!==d.fixes||heart.length!==d.samples)throw new Error(tr('Invalid transfer.'));
    const existing=await c.db.sessionById(d.id);
    const clipped=await estimateAltitude(points),info=await inspectTrack(points,meta.areaId);
    const title=info.areaIds.map(id=>AREAS.get(id).title).join(' + ')||tr('Watch recording');
    if(!visible())return;
    if(existing&&(existing.source!=='Apple Watch'||existing.points?.[0]?.t!==points[0]?.t))
      throw new Error(tr('A different recording uses this ID. Export a backup before making changes.'));
    const edits=existing?{notes:existing.notes,favorite:existing.favorite,condition:existing.condition,
      riders:existing.riders,title:existing.title,corrections:existing.corrections,labels:existing.labels}:{};
    const day=prepare({...clipped,...info,title,cat:meta.cat,sport:meta.sport,id:d.id,date:dateKey(new Date(meta.start)),
      source:'Apple Watch',updated:Date.now(),...edits});
    const s=day.summary;
    const duplicate=existing?.points?.length>=day.points.length;
    form(title,`<div class="grid3">${stat('ski',tr('Runs'),s.runs)}${stat('vertical',tr('Vertical'),c.f.height(s.vertical),c.f.m)}${stat('route',tr('Distance'),c.f.dist(s.distance,2),c.f.km)}</div>`+
      note(dateLabel(day.date)+' · '+counted(day.points.length,'fix'))+
      (day.estimated?note(tr('Missing altitude was estimated from the terrain grid.')):'')+
      (d.checkpoint?note(tr('This is a low-battery snapshot. If the Watch is still recording, wait for the full day.')):'')+
      (existing?note(duplicate?tr('A recording with this ID is already saved.'):tr('The full day will replace the earlier safety copy. Keep a backup of any edits first.')):'')+
      (!duplicate&&heart.length?check('keepWatchPulse',tr('Keep heart readings locally')+' · '+heart.length,true):''),
      duplicate?tr('Open saved day'):tr('Save to logbook'),async()=>{
        if(!duplicate){
          const readings=$('#keepWatchPulse')?.checked?normalizeReadings(heart,day.points[0].t,day.points.at(-1).t):[];
          if(c.recording.meta?.id===day.id)throw new Error(tr('Finish your current recording first.'));
          await c.db.installWatchDay(day,readings,existing||null);
        }
        this.changed(await watch('clear',{key}));await c.reload();close();
        return c.detail(duplicate?existing:day);
      },group(d.handoff&&!existing&&!c.recording.meta?action('continueWatch',tr('Continue on iPhone'),key):'',
        action('forgetTransfer',tr('Remove transfer'),key,'text-btn danger'),action('watchPanel',tr('Back'))));
  }
}
export const deviceActions={
  watchPanel:c=>c.device.open(),watchRefresh:c=>c.device.refresh(),
  watchControl:(c,command)=>c.device.control(command),watchReview:(c,key)=>c.device.review(key),
  async continueWatch(c,key){
    const data=await watch('continue',{key,keepHeart:!!$('#keepWatchPulse')?.checked});close();
    await c.device.refresh();
    await c.recording.poll(true);
    if(c.recording.meta?.id!==data.id)throw new Error(tr('Invalid transfer.'));
    await c.showRecording();
    c.notify(tr('Ready to resume on iPhone.'));
  },
  forgetTransfer(c,key){
    form(tr('Remove transfer'),note(tr('Delete this incoming copy? If it has not been saved, the recording may be lost.')),
      tr('Remove'),async()=>{await watch('clear',{key});await c.device.open();},action('watchPanel',tr('Cancel')));
  }
};
