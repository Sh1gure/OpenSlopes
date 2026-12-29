import { tr,decimal,numberLocale,userLocale } from './locale.js';
import { $,esc,stat,dateKey,dateLabel,duration } from './ui.js';
import { action,group,form,check,field,select,note,line } from './controls.js';
import { modal,close } from './sheets.js';
import { native,call } from './recorder.js';
import { prepare } from './transfer.js';
import { exampleZones,validZones,decodeHeart,validBpm,zoneFor,normalizeReadings,samplePulse,matchHeart,workout,cleanWorkouts,importedAlready } from './pulse.js';

const ios=!!window.webkit?.messageHandlers?.openSlopes;
const platform=ios?'Apple Health':'Health Connect';
const health=(method,values={})=>call('health',{method,...values});
const sensor=(method,values={})=>call('sensor',{method,...values});
const names={ble:'Bluetooth',health:platform,watch:'Apple Watch'};
const palette=['#507aba','#008c98','#248155','#ba6506','#cd414c'];
const clock=t=>new Date(t).toLocaleTimeString(userLocale(),{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const unit=()=>tr('bpm');
const levels=f=>f.zones||exampleZones;
const energy=(rate,seconds)=>Number.isFinite(rate)&&rate>0&&rate<=3000&&seconds?Math.round(rate*seconds/3600):null;
const liveNow=r=>!!r.meta&&!r.paused;
const range=a=>({from:a.points[0].t,to:a.points.at(-1).t});
const kind=v=>v==='ski'?tr('Skiing'):v==='uphill'?tr('Uphill'):tr('Snowboarding');

export class Fitness{
  constructor(c){
    this.c=c;this.pending=Promise.resolve();this.options={};this.mode=null;this.last=null;
    this.event=e=>this.log({t:Date.now(),bpm:decodeHeart(e.target.value)},'ble');
    this.lost=()=>{if(this.mode==='ble'){this.mode=null;this.last=null;this.renderLive();c.notify(tr('Heart monitor disconnected.'));}};
    window.onSlopesHeart=(data)=>{
      if(!data||data.ride!==c.recording.meta?.id||!liveNow(c.recording))return;
      if(data.disconnected){
        if(this.mode==='apple'){this.mode=null;this.last=null;this.c.notify(tr('The Apple workout ended. Check your GPS recording.'));return;}
        return this.lost();
      }
      if(['watch','ble','health'].includes(data.source)&&validBpm(data.bpm))this.update(data);
    };
  }
  async init(){
    this.options=await this.c.db.readSetting('local-fitness')||{};
    this.zones=validZones(this.options.zones)?this.options.zones:null;
    if(native){
      this.info=await health('status').catch(()=>({available:false}));
      const ride=this.c.recording.meta;
      if(ride){
        const s=await sensor('status').catch(()=>null);
        if(s?.connected&&s.ride===ride.id)this.mode='ble';
        if(this.info.running===ride.id){this.mode='apple';this.applePulse=!!this.info.pulse;}
      }
    }
  }
  update(point){
    if(!validBpm(point.bpm)||!Number.isFinite(point.t)||point.t>Date.now()+5000)return;
    if(this.last?.t>point.t)return;
    this.last=point;this.renderLive();
  }
  log(point,source){
    const r=this.c.recording;
    if(!liveNow(r)||!validBpm(point.bpm)||!Number.isSafeInteger(point.t)||point.t<r.meta.start||this.mode!==source)return;
    const ride=r.meta.id,sample={t:point.t,bpm:Math.round(point.bpm),source};
    this.update(sample);
    this.pending=this.pending.then(()=>this.c.db.addHeart(ride,[sample])).catch(()=>{
      this.c.notify(tr('Could not store heart readings. GPS recording continues.'));
    });
  }
  renderLive(){
    const el=$('#liveHeart'),r=this.c.recording;
    if(!el)return;
    const on=liveNow(r)&&this.last&&Date.now()-this.last.t<16000;
    el.hidden=!on&&!this.mode;
    const v=on?this.last.bpm+' '+unit()+(this.zones?' · Z'+(1+zoneFor(this.last.bpm,this.zones)):'')+' · '+names[this.last.source]:
      r.paused?tr('Paused'):this.mode==='apple'&&!this.applePulse?tr('Apple workout in progress'):tr('Waiting for heart rate…');
    if(el.textContent!==v)el.textContent=v;
    if(!r.meta||this.mode!=='health'||this.reading||!liveNow(r)||document.hidden||Date.now()<this.next)return;
    const now=Date.now(),id=r.meta.id;
    this.next=now+8000;this.reading=true;
    const from=Math.max(r.meta.start,this.resume||0,now-30000,(this.last?.t||0)+1);
    health('read',{from,to:now}).then(v=>{
      if(!liveNow(r)||r.meta.id!==id||this.mode!=='health')return;
      for(const x of normalizeReadings(v.samples,from,now))this.log(x,'health');
    }).catch(e=>{this.mode=null;this.c.notify(e.message);}).finally(()=>this.reading=false);
  }
  async stop(){
    this.mode=null;this.last=null;
    if(this.sub){
      this.sub.removeEventListener('characteristicvaluechanged',this.event);
      this.device?.removeEventListener('gattserverdisconnected',this.lost);
      try{await this.sub.stopNotifications();}catch{}
      this.sub=null;
    }
    this.device?.gatt?.disconnect();this.device=null;
    if(native)await sensor('disconnect').catch(()=>{});
    await this.pending;this.renderLive();
  }
  async startWeb(){
    if(!navigator.bluetooth)throw new Error(tr('Bluetooth heart rate needs a supported browser or the phone app.'));
    const d=await navigator.bluetooth.requestDevice({filters:[{services:['heart_rate']}]});
    await this.stop();
    const id=this.c.recording.meta?.id;
    this.device=d;
    try{
      const g=await d.gatt.connect(),service=await g.getPrimaryService('heart_rate');
      this.sub=await service.getCharacteristic('heart_rate_measurement');
      if(!liveNow(this.c.recording)||id!==this.c.recording.meta?.id)throw new Error(tr('Start a recording first.'));
      d.addEventListener('gattserverdisconnected',this.lost);
      this.sub.addEventListener('characteristicvaluechanged',this.event);
      await this.sub.startNotifications();
      this.mode='ble';this.renderLive();
    }catch(e){await this.stop();throw e;}
  }
  async collect(id){
    if(!native)return;
    // The host archives readings while the WebView sleeps. A replayed
    // batch cannot create duplicates because its (ride,time) keys match.
    let after=0;
    for(let page=0;page<180;page++){
      const v=await sensor('read',{ride:id,after});
      const samples=(v?.samples||[]).filter(s=>Number.isSafeInteger(s.t)&&s.t>after&&validBpm(s.bpm));
      if(samples.length)await this.c.db.addHeart(id,samples.map(s=>({...s,source:['watch','health'].includes(s.source)?s.source:'ble'})));
      if(!v?.more||!samples.length)break;
      after=samples.at(-1).t;
    }
  }
  async endApple(save){
    if(this.mode!=='apple')return;
    try{await health('endLive',{save});}
    finally{this.mode=null;this.last=null;this.renderLive();}
  }
  async finished(id,discard=false){
    try{await this.endApple(!discard);}
    catch{this.c.notify(tr('Apple Health could not save the workout.'));}
    try{
      await this.stop();
      if(discard)await this.c.db.removeHeart(id);
      else if(native)await this.collect(id);
      if(native)await sensor('clear',{ride:id});
    }catch{this.c.notify(tr('Check the heart monitor. GPS recording is separate.'));}
  }
}
function settings(c,live=false){
  const m=c.fitness,enabled=liveNow(c.recording),can=m.info?.available;
  const connected=m.mode==='health'||m.mode==='apple'?platform:m.mode==='ble'?'Bluetooth':'';
  const notice=native?can?tr('Health access is optional. Reading and writing are requested separately when you choose an action.'):
    tr('The system health service is unavailable on this device.'):tr('Health Connect and Apple Health are available in their respective phone apps.');
  modal(tr('Heart rate & workouts'),(live?note(c.recording.paused?tr('Resume to connect a sensor.'):tr('Readings are saved only during this recording. Pausing creates a gap.')):'')+
    (m.mode==='apple'?line('stopApple',tr('End Apple workout'),tr('Continue GPS recording')):connected?line('stopHeart',tr('Disconnect monitor'),connected):enabled?line('pairHeart',tr('Bluetooth heart monitor'),tr('Choose a nearby heart rate sensor'))+
      (m.info?.live?line('appleSession',tr('Start an Apple workout'),tr('Use compatible AirPods or another Health sensor')):'')+
      (can?line('liveHealth',tr('Read live heart rate'),platform+' · '+tr('Recent samples while the app is open')):''):
      note(tr('Start recording to connect a heart monitor.')))+
    line('zoneSettings',tr('My heart-rate zones'),m.zones?m.zones.join(' · ')+' '+unit():tr('Set four personal boundaries'))+
    (can?line('healthHistory',tr('Review recent workouts'),platform+' · '+tr('Last 30 days'))+line('healthSettings',tr('Health permissions'),platform):'')+
    note(notice)+note(tr('Heart readings, zone settings and calorie estimates stay out of friends, GPX and logbook backups.'))+
    action('close',tr('Done'),'','primary'));
}
async function pair(c){
  const m=c.fitness;
  if(!liveNow(c.recording))throw new Error(tr('Start a recording first.'));
  if(!native){await m.startWeb();close();return;}
  modal(tr('Bluetooth heart monitor'),note(tr('Searching for sensors…')));
  const result=await sensor('discover');
  if(!$('#sheet').open||!liveNow(c.recording))return;
  const devices=result.devices||[];
  modal(tr('Bluetooth heart monitor'),(devices.length?devices.map((d,i)=>line('chooseMonitor',d.name||tr('Heart monitor'),d.detail||'',d.id)).join(''):
    note(tr('No heart rate service found. Wake your monitor and bring it closer.')))+action('pairHeart',tr('Search again')));
}
async function choose(c,id){
  const m=c.fitness;
  if(!liveNow(c.recording))throw new Error(tr('Start a recording first.'));
  await sensor('connect',{device:id,ride:c.recording.meta.id});
  m.mode='ble';m.renderLive();close();
}
function zones(c,back){
  const m=c.fitness;
  form(tr('My heart-rate zones'),
    note(tr('Enter the lower limit of zones 2 to 5 in beats per minute. Choose your own values. The demo limits are for illustration.'))+
    '<div class="grid2">'+[2,3,4,5].map((n,i)=>field('zone'+i,tr('Zone ')+n,m.zones?.[i]??'','number','required min="25" max="250" inputmode="numeric"')).join('')+'</div>'+
    field('energyRate',tr('Optional active kcal per hour'),m.options.rate||'','number','min="1" max="3000"')+
    note(tr('Estimated calories use this rate and your recorded moving time. The estimate is never written to a health service.')),
    tr('Save'),async()=>{
      const next=[0,1,2,3].map(i=>+$('#zone'+i).value);
      if(!validZones(next))throw new Error(tr('Enter increasing values.'));
      const options={zones:next,rate:+$('#energyRate').value||null};
      await c.db.saveSetting('local-fitness',options);m.options=options;m.zones=next;
      return back==='day'?fitness(c):settings(c);
    },group(action('resetZones',tr('Clear personal settings'),back),action('close',tr('Cancel'))));
}

function plot(a,series){
  const {from,to}=range(a),points=[];
  const low=Math.min(90,...series.slice(0,200).map(x=>x.bpm))-10;
  const max=series.reduce((v,s)=>Math.max(v,s.bpm),140);
  const min=series.reduce((v,s)=>Math.min(v,s.bpm),low);
  const label=tr('Heart rate over time');
  const step=Math.max(1,Math.ceil(series.length/1800));
  let prev;
  for(let i=0;i<series.length;i+=step){
    const s=series[i],x=10+570*(s.t-from)/Math.max(1,to-from),y=120-99*(s.bpm-min)/(max+5-min);
    const pos=x.toFixed(1)+' '+y.toFixed(1);
    const gap=!prev||s.t-prev.t>15000*step||prev.k!==s.k&&a.points[a.legs[s.k].from].break;
    points.push((gap?'M':'L')+pos);prev=s;
  }
  return `<svg class="pulse-chart" viewBox="0 0 590 136" role="img" aria-label="${label}">
    <path d="M10 24H580 M10 72H580 M10 120H580" fill="none" stroke="currentColor" opacity=".14" stroke-dasharray="4 5"/>
    <path d="${points.join('')}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.1"/></svg>
    <div class="row caption"><span>${clock(from)}</span><span>${clock(to)}</span></div>`;
}
const bpm=v=>v==null?'—':v+' '+unit();
function details(c,data,thresholds,sample){
  const m=c.fitness,a=c.analysis,d=data.day;
  const calories=energy(m.options.rate,a.summary.moving);
  const zoneBars=d.time.map((v,i)=>{
    const label=!i?'&lt; '+thresholds[0]:i===4?thresholds[3]+'+':thresholds[i-1]+'–'+(thresholds[i]-1);
    return `<div class="pulse-zone"><b>Z${i+1}</b><span>${label}</span><div><i style="background:${palette[i]};width:${100*v/Math.max(1,d.seconds)}%"></i></div><b>${duration(v)}</b></div>`;
  }).reverse().join('');
  const legs=a.legs.map((l,i)=>({l,i})).filter(({l,i})=>l.kind!=='rest'&&data.legs[i].count);
  return `<div class="row"><small>${tr('Average')} · ${d.count.toLocaleString(numberLocale())} ${tr('samples')}</small><small>${tr('Peak')} · ${bpm(d.peak)}</small></div>
    <h2 class="pulse-number">${bpm(d.average)}</h2>${plot(a,data.series)}
    <div class="row"><h3>${tr('Time in zones')}</h3>${action('zoneSettings',tr('Adjust'),'day','text-btn blue')}</div>
    <div class="zone-list">${zoneBars}</div>
    ${note([!m.zones?tr('Example boundaries'):tr('Your boundaries'),duration(d.seconds)+' '+tr('covered'),duration(Math.max(0,a.summary.elapsed-d.seconds))+' '+tr('without readings')].join(' · '))}
    ${calories?note(tr('Estimated active energy · ')+calories+' kcal · '+m.options.rate+' kcal/h'):''}
    <h3>${tr('Effort by section')}</h3>
    ${note(tr('Z4 + Z5 shows time in your highest two zones. Each reading covers up to 15 seconds. Gaps and pauses are skipped.'))}
    <div class="rows">${legs.map(({l,i})=>{
      const v=data.legs[i],label=l.kind==='run'?tr('Run'):l.kind==='lift'?(l.cat?tr('Snowcat'):tr('Ascent')):tr('Track');
      return line('heartLeg',label+' '+(l.number||'')+(l.near?' · '+l.near:''),bpm(v.average)+' · '+tr('Peak ')+bpm(v.peak)+' · Z4 + Z5 · '+duration(v.high),i);
    }).join('')}</div>`;
}
async function fitness(c,read=null){
  const m=c.fitness,a=c.analysis,day=c.session;
  if(!a||!day||day.manual)return settings(c);
  const demo=day.sample;
  const local=demo?[]:await c.db.heartSamples(day.id);
  if(c.session!==day)return;
  const samples=demo?samplePulse(a):read?.samples??local,source=demo?tr('Simulated heart rate · sample only'):
    read?platform:[...new Set(local.map(s=>names[s.source]).filter(Boolean))].join(' + ');
  const data=matchHeart(a,samples,levels(m));
  const options=demo?'':group(m.info?.available?action('readHealth',tr('Read heart rate'))+action('saveWorkout',tr('Save workout')):'',
    local.length?action('erasePulse',tr('Remove local readings'),'','text-btn danger'):'');
  modal(tr('Fitness'),`<div class="pulse-view">
    <strong>${esc(day.title)} · ${dateLabel(day.date)}</strong>
    ${source?`<div class="pulse-origin">${esc(source)}${demo?'':' · '+tr('Sensor readings')}</div>`:''}
    ${data.day.count?details(c,data,levels(m),demo):
      note(read?tr('No accessible heart samples during this recording. Check permissions and the recording time.'):tr('No heart readings for this day. Connect a monitor during recording or read matching samples from your health service.'))}
    ${options}
    ${!demo&&m.info?.available?note(tr('Read requests use the time of this day. Data queried for this screen is not saved.')):''}
    ${action('fitnessSettings',tr('Heart rate & workouts'),'','outline full')}</div>`,'pulse-sheet');
}
async function saveWorkout(c){
  const {analysis:a,session:day,fitness:m}=c;
  if(!a||day?.sample||!m.info?.available)return;
  const local=await c.db.heartSamples(day.id);
  const ble=local.filter(s=>s.source==='ble');
  const choices=[...(workout(a,day)?[['-1',kind(day.sport)+' · '+dateLabel(day.date)]]:[]),
    ...a.legs.flatMap((l,i)=>l.kind==='lift'&&workout(a,day,i)?[[i,tr('Ascent ')+l.number+' · '+clock(a.points[l.from].t)+' · '+duration(l.seconds)]]:[])];
  if(!choices.length)throw new Error(tr('No suitable workout in this recording.'));
  form(tr('Save workout'),select('workoutType',tr('Activity'),choices,choices[0][0])+
    check('confirmClimb',tr('For a selected ascent, I climbed on foot and did not ride a lift'))+
    (ble.length?check('writeBpm',tr('Include Bluetooth heart samples')):'')+
    note(platform+' · '+tr('Writes activity type, time and distance. No GPS coordinates, names or notes. An ascent is for uphill exercise only. Do not select a lift or snowcat ride.'))+
    note(tr('Existing workouts are checked by recording time before saving. To delete a saved workout use your health app.')),
    tr('Save workout'),async()=>{
      const index=+$('#workoutType').value,w=workout(a,day,index);
      if(!w||index>=0&&!$('#confirmClimb').checked)throw new Error(tr('Confirm this was a climb on foot.'));
      const samples=$('#writeBpm')?.checked?normalizeReadings(ble,w.from,w.to):[];
      const types=['readWorkout','writeWorkout','writeDistance',...(samples.length?['writeHeart']:[])];
      await health('authorize',{types,sport:w.sport});
      const {id:workoutId,...fields}=w;
      const result=await health('save',{...fields,workoutId,samples});
      close();
      c.notify(result.duplicate?tr('A matching workout is already saved.'):tr('Workout saved.')+' '+platform);
    },action('fitness',tr('Back'),'','quiet'));
}
async function history(c){
  const to=Date.now(),from=to-30*86400000;
  await health('authorize',{types:['readWorkout']});
  const result=await health('sessions',{from,to});
  const list=cleanWorkouts(result.workouts,from,to);
  c.fitness.history=list;
  modal(platform,note(tr('Last 30 days · ski and snowboard workouts. Each selected entry adds one day without a GPS track or heart data. It can be shared or backed up like any other logbook entry.'))+
    (list.length?list.map((w,i)=>{
      const label=kind(w.sport)+' · '+dateLabel(dateKey(new Date(w.start)));
      const info=clock(w.start)+' · '+duration((w.end-w.start)/1000);
      return importedAlready(w,c.items)||w.sport==='uphill'?note(label+' · '+info+' · '+(w.sport==='uphill'?tr('View only'):tr('Already recorded'))):
        line('importWorkout',label,info,i);
    }).join(''):note(tr('No accessible workouts. Check permissions or record a workout on your device.')))+
    action('fitnessSettings',tr('Back')));
}
export const fitnessActions={
  fitness:c=>fitness(c),fitnessSettings:c=>settings(c),liveSensor:c=>settings(c,true),
  pairHeart:pair,chooseMonitor:choose,saveWorkout,healthHistory:history,
  zoneSettings:zones,
  appleSession(c){
    const r=c.recording;
    if(!liveNow(r)||c.fitness.mode||!c.fitness.info?.live)return;
    const ride=r.meta.id,sport=r.meta.sport;
    form(tr('Start an Apple workout'),note(tr('HealthKit chooses a compatible sensor. Put on your heart-rate AirPods or connect your monitor first.'))+
      note(tr('If allowed, saving this recording also saves a workout, distance and active energy to Apple Health. Readings are stored with this day on the phone.'))+
      check('applePulse',tr('Read and keep heart rate for this recording')),
      tr('Start workout'),async()=>{
        if(!liveNow(r)||r.meta.id!==ride)throw new Error(tr('Start a recording first.'));
        const pulse=$('#applePulse').checked;
        await health('beginLive',{ride,sport,pulse});
        c.fitness.applePulse=pulse;
        c.fitness.mode='apple';close();c.fitness.renderLive();
      },action('liveSensor',tr('Back'),'','quiet'));
  },
  stopApple(c){
    form(tr('End Apple workout'),check('keepWorkout',tr('Save this workout to Apple Health'))+
      note(tr('The GPS recording and any local readings are kept.')),tr('End workout'),async()=>{
        await c.fitness.endApple($('#keepWorkout').checked);close();
      },action('liveSensor',tr('Cancel'),'','quiet'));
  },
  async stopHeart(c){await c.fitness.stop();close();},
  async resetZones(c,back){
    await c.db.saveSetting('local-fitness',{});c.fitness.options={};c.fitness.zones=null;
    return back==='day'?fitness(c):settings(c);
  },
  async liveHealth(c){
    if(!liveNow(c.recording))throw new Error(tr('Start a recording first.'));
    await health('authorize',{types:['readHeart']});
    c.fitness.mode='health';c.fitness.resume=Date.now()-16000;c.fitness.next=0;
    c.fitness.renderLive();close();
  },
  async readHealth(c){
    if(!c.analysis||c.session?.sample)return;
    const day=c.session,a=c.analysis;
    await health('authorize',{types:['readHeart']});
    const result=await health('read',range(a));
    if(c.session===day)await fitness(c,result);
  },
  healthSettings:()=>health('open'),
  async importWorkout(c,i){
    const w=c.fitness.history?.[+i];
    if(!w||w.sport==='uphill'||importedAlready(w,c.items))return;
    form(tr('Import workout'),note(kind(w.sport)+' · '+dateLabel(dateKey(new Date(w.start)))+' · '+clock(w.start))+
      field('workoutTitle',tr('Name or ski area'),kind(w.sport),'text','required maxlength="90"'),tr('Add to logbook'),async()=>{
        const t=(w.end-w.start)/1000;
        const day=prepare({id:'hc-'+w.start,source:platform,title:$('#workoutTitle').value,sport:w.sport,date:dateKey(new Date(w.start)),
          manual:true,summary:{elapsed:t,distance:w.distance}});
        if(!importedAlready(w,await c.db.days()))await c.db.putSessions([day],{merge:true});
        await c.reload();close();c.showLibrary('logbook');
      });
  },
  heartLeg(c,i){if(c.analysis?.legs[i]){close();c.selectLeg(+i);}},
  erasePulse(c){
    const id=c.session.id;
    form(tr('Remove local readings'),note(tr('Remove heart samples from this device for this day? The logbook track and system health records are kept.')),tr('Remove'),async()=>{
      await c.db.removeHeart(id);if(native)await sensor('clear',{ride:id});
      return fitness(c);
    },action('fitness',tr('Cancel')));
  }
};
