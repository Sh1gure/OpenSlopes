import { drawStatusMarkers } from './map-status.js';
import { tr,userLocale } from './locale.js';
import ore from './ore-geometry.json' with {type:'json'};
import { $,esc,stat,dateLabel,profile } from './ui.js';
import { modal,close } from './sheets.js';
import { group,action,line,note,form,select,pickFiles,check } from './controls.js';
import { AREAS,KLINOVEC,getLines } from './atlas.js';
import { reference } from './mountains.js';
import { HOUR,DAY,currentForecast,forecastURL,forecast,rankSnow,operationsURL as webOperationsURL,phoneOperationsURL,surfaceList,currentOps,statusFeed,operatorPage,mapOps,operationLabel,recentReports,labels } from './weather.js';
import { stamp,ageText,snow,link,collectStations,stationSheet,patrolActions,Bulletins } from './mountain-info.js';
import { publicJSON,readFeed,serverCall } from './resource.js';
import { readDirectoryJSON } from './public-source.js';
import { discoverReport,europeanArea,hour,reportCount } from './discovery.js';
import { resortZone } from './sun-time.js';
import { uid } from './storage.js';
import { native } from './recorder.js';
import { compass } from './mountain.js';

const operationsURL=native?phoneOperationsURL:webOperationsURL;
const temp=(t,f)=>Number.isFinite(t)?Math.round(f.mi?32+t*1.8:t)+(f.mi?'°F':'°C'):'—';
const speed=(v,f)=>v==null?'—':Math.round(v/(f.mi?1.609344:1))+' '+f.kph;
const hours=x=>!Number.isFinite(x)?'—':Math.round(x/3600000);
const provider=()=>group(link('https://open-meteo.com/',tr('Weather by Open-Meteo')),link('https://open-meteo.com/en/terms',tr('Non-commercial terms')));
const stale=d=>!currentForecast(d);
const reportZone=m=>m.source==='LiftRadar'?resortZone(m.area):undefined;
function timeSource(m){
  const zone=reportZone(m);
  const checked=(m.retrievedOnly?tr('Table checked '):tr('Published '))+stamp(m.issued,zone);
  return Number.isFinite(m.updatedAt)?checked+' · '+tr('Last change ')+stamp(m.updatedAt,zone):checked;
}
function count(feed,lift){
  const pair=reportCount(feed,lift);
  return pair?pair.open+tr(' of ')+pair.total:'—';
}
const supported=a=>!!operationsURL[a.id]||europeanArea(a);
function reportSources(feed){
  if(!Array.isArray(feed?.credits))return '';
  return (feed.reportName?note(tr('Report for ')+feed.reportName):'')+
    group(...feed.credits.map(x=>link(x.url,x.name)));
}
function relayStatus(c){
  return !native&&!!c.friends.link?.config&&c.prefs.groupFeeds!==false;
}
function operationControls(c,a,...other){
  if(!supported(a))return group(...other);
  if(europeanArea(a)||!relayStatus(c))return group(action('getOps',tr('Check status'),a.id,'primary'),...other);
  // The explicit one-off action does not enable the saved preference or
  // make any other resort or station requests on the private relay.
  return group(action('getRelayOps',tr('Refresh via relay'),a.id,'primary'),...other)+
    note(tr('The relay sees which resort you check. Your position stays private.'));
}
function updateOps(c,id,useRelay){
  const a=AREAS.get(id),v=c.conditions;
  if(!a||!supported(a)||useRelay&&(europeanArea(a)||!relayStatus(c)))return;
  void v.work('ops-'+id,()=>v.loadOps(a,useRelay),()=>v.ops(a),
    useRelay&&location.protocol!=='file:'?action('getOps',tr('Check website feed'),a.id):'');
}
function topForecast(w,f){
  const d=w.days[0];
  return `<div class="grid2">${stat('peak',tr('Temperature'),temp(d.min,f)+' – '+temp(d.max,f))}
    ${stat('layers',tr('5 days of snow'),snow(w.next,f))}
    ${stat('layers',tr('Overnight'),snow(d.night,f))}${stat('layers',tr('Daytime'),snow(d.day,f))}</div>`+
    note([stale(w)?tr('Stale forecast'):tr('Model forecast'),ageText(w.time),f.height(w.elevation)+' '+f.m,d.flags.map(tr).join(' · ')].filter(Boolean).join(' · '));
}
function surfaceSummary(rows){
  const v=recentReports(rows||[]);
  if(!v.length)return tr('No recent group reports');
  const tally=surfaceList.map(x=>[x,v.filter(r=>r.surface===x).length]).filter(x=>x[1]).sort((a,b)=>b[1]-a[1]);
  return tally.map(r=>tr(r[0])+' × '+r[1]).join(' · ')+tr(' · Latest ')+ageText(v[0].time);
}
export class Conditions {
  constructor(c){
    this.c=c;this.map=c.map;this.cache={};this.bulletins=new Bulletins(c);this.map.features.push(this);
    this.map.operations=l=>this.mapEnabled&&this.state(this.map.area,l);
    this.pending=new Set();this.mapEnabled=true;
    this.loads=new Map();this.failures=new Map();this.unlisted=new Map();
  }
  async init(){
    this.cache=await this.c.db.readSetting('conditions')||{};
    await this.bulletins.init();
    this.expire();
    const update=()=>this.expire();
    document.addEventListener('visibilitychange',update);
    if(native){
      window.addEventListener('openslopesresume',update);
      window.addEventListener('online',()=>{this.failures.clear();update();});
    }
  }
  selectResort(a){
    if(!native)return;
    this.selected=a;
    clearTimeout(this.retry);
    this.autoCheck(a);
  }
  autoCheck(a){
    if(!native||!a||!supported(a)||this.c.prefs.autoTrailStatus===false||
      document.hidden||navigator.onLine===false||this.unlisted.get(a.id)>Date.now()||
      this.loads.has(a.id)||this.pending.has('ops-'+a.id))return;
    const existing=this.entry(a).ops;
    if(currentOps(existing)&&!(existing.refreshAt<=Date.now()))return;
    const retryAt=this.failures.get(a.id);
    if(retryAt>Date.now()){
      if(a===this.selected){
        clearTimeout(this.retry);
        this.retry=setTimeout(()=>this.checkVisible(),retryAt-Date.now()+10);
      }
      return;
    }
    // Never open a sheet, request GPS, or fall back to a private relay.
    void this.loadOps(a,false).then(()=>this.reportChanged(a),()=>{
      this.reportChanged(a);
      if(this.selected===a)this.checkVisible();
    });
  }
  checkVisible(){
    if(!native||document.hidden)return;
    if($('#sheet').open&&($('#conditionsHome')||$('#operationList')))this.autoCheck(this.current);
    else if(this.c.view==='home'&&this.selected===this.c.area)this.autoCheck(this.selected);
  }
  loadOps(a,useRelay){
    const id=a.id;
    if(this.loads.has(id))return this.loads.get(id);
    const load=(async()=>{
      const previous=this.entry(a).ops;
      let report;
      if(europeanArea(a)){
        report=await discoverReport(a,native?publicJSON:readDirectoryJSON,undefined,true);
        if(!report){
          this.unlisted.set(id,Date.now()+hour);
          this.failures.delete(id);
          this.expire(false);
          return;
        }
        this.unlisted.delete(id);
      }else{
        const {text,fetchedAt}=await readFeed(this.c,id,useRelay);
        report=operatorPage(text,id,fetchedAt);
      }
      if(native&&!currentOps(report))throw Error(tr('Status expired'));
      await this.storeOps(a,report,native?{previous}:null);
      this.failures.delete(id);
    })().catch(async error=>{
      if((error.code==='report-expired'||error.code==='no-report')&&this.entry(a).ops?.source==='LiftRadar'){
        await this.save(a,{ops:null});
      }
      if(error.code==='no-report'){
        this.unlisted.set(id,Date.now()+hour);
        this.failures.delete(id);
        this.expire(false);
        return;
      }
      this.failures.set(id,Date.now()+120000);
      throw error;
    }).finally(()=>{this.loads.delete(id);this.map.schedule();});
    this.loads.set(id,load);
    this.map.schedule();
    return load;
  }
  reportChanged(a){
    const c=this.c;
    if(c.view==='home'&&c.area===a&&this.map.selected){
      const top=$('.panel')?.scrollTop||0;
      c.pick(this.map.selected,false);
      if($('.panel'))$('.panel').scrollTop=top;
    }
    if(!$('#sheet').open)return;
    // Update just the report. Leave an in-progress weather request or
    // search intact, and never replace a different resort's screen.
    if(this.current===a&&$('#resortStatus'))$('#resortStatus').innerHTML=this.summary(a);
    if(this.current===a&&$('#operationList')&&!this.pending.has('ops-'+a.id))this.ops(a);
    const guide=$('#guideReport');
    if(guide&&$('#guideData')?.dataset.area===a.id)guide.innerHTML=this.teaser(a);
    if(c.area===a&&$('#trailQuery'))c.guide.refreshStatus();
  }
  expire(redraw=true){
    clearTimeout(this.timer);
    const now=Date.now();
    const ends=[...this.unlisted.values()];
    for(const entry of Object.values(this.cache)){
      if(entry.ops)ends.push(entry.ops.expires,entry.ops.refreshAt);
      if(entry.weather)ends.push(entry.weather.expires??(entry.weather.time+12*HOUR));
      for(const report of entry.reports||[])ends.push(report.time+DAY);
    }
    for(const b of this.bulletins.rows)ends.push(b.start,b.end,b.now+8*HOUR);
    const next=ends.filter(e=>e>now).sort((a,b)=>a-b)[0];
    const signature=String(next);
    if(signature!==this.expiry){
      this.map.schedule();
      if(redraw&&this.bulletins.openPanel?.isConnected&&$('#sheet').open)this.bulletins.redrawSheet();
      if(redraw&&$('#sheet').open&&$('#operationList'))this.ops(this.current);
      if(redraw&&this.current&&$('#conditionsHome')&&$('#sheet').open)this.view(this.current.id);
      if(redraw&&$('#sheet').open){
        if(this.openForecast?.node?.isConnected)this.forecast(this.openForecast.a);
        if(this.openRank?.isConnected)this.rank(this.order);
        if(this.openReports?.node?.isConnected){
          const selected=$('#surface')?.value;
          this.reports(this.openReports.a);
          if(selected&&$('#surface'))$('#surface').value=selected;
        }
        this.c.guide?.refreshStatus();
      }
      if(redraw&&this.c.view==='home'&&this.map.selected&&this.c.area)this.c.pick(this.map.selected,false);
      this.expiry=signature;
    }
    if(next)this.timer=setTimeout(updateTimer,Math.max(30,Math.min(86400000,next-now+5)),this);
    if(redraw)this.checkVisible();
    function updateTimer(o){o.expire();}
  }
  entry(a){return this.cache[a?.id]||{};}
  async save(a,value){
    this.cache[a.id]={...this.cache[a.id],...value,saved:Date.now()};
    const entries=Object.entries(this.cache).sort((a,b)=>b[1].saved-a[1].saved);
    this.cache=Object.fromEntries(entries.slice(0,200));
    await this.c.db.saveSetting('conditions',this.cache);
    this.expire(false);this.map.schedule();
    this.c.device?.forecast?.(a,this.entry(a).weather);
  }
  state(a,l){
    const ops=this.entry(a).ops;
    if(!currentOps(ops))return null;
    if(ops.byID[l.id])return ops.byID[l.id];
    if(a?.id===KLINOVEC&&l.spec){
      const rows=ops.lines.filter(r=>r.lift===l.lift&&r.ref===l.ref);
      if(rows.length===1)return rows[0];
    }
    return null;
  }
  matches(a,l,filter){
    const s=this.state(a,l);
    return s&&(filter==='groomed'?s.groomed:s.state===filter);
  }
  label(a,l){
    const ops=this.entry(a).ops;
    if(!ops)return '';
    if(!currentOps(ops))return tr('Status expired');
    const row=this.state(a,l);
    if(!row)return tr('Status unavailable');
    const time=new Date(ops.issued).toLocaleTimeString(userLocale(),{hour:'2-digit',minute:'2-digit',timeZone:reportZone(ops)});
    return [operationLabel(row),ops.source,(ops.retrievedOnly?tr('Table checked '):tr('Published '))+time].join(' · ');
  }
  banner(p,ps){return this.bulletins.banner(p,ps);}
  statusMessage(a){
    if(!supported(a)||this.unlisted.get(a.id)>Date.now())return tr('Map only · no live report');
    if(this.loads.has(a.id))return tr('Checking trail status…');
    if(native&&navigator.onLine===false)return tr('Offline · status unavailable');
    if(this.failures.has(a.id))return tr('Live report unavailable. Try again later.');
    return tr('No current report loaded');
  }
  summary(a){
    const {ops}=this.entry(a);
    const live=currentOps(ops);
    const text=live?count(ops,true)+tr(' lifts · ')+count(ops,false)+tr(' trails open'):
      ops?tr('Status expired · ')+timeSource(ops):this.statusMessage(a);
    return line('ops',tr('Lifts & trails'),text,a.id)+
      (live?note(ops.source+' · '+timeSource(ops))+reportSources(ops):'')+
      (live&&(ops.reportedDepth!=null||ops.published)?note([tr('Operator news'),ops.reportedDepth!=null?snow(ops.reportedDepth,this.c.f)+tr(' of snow'):'',ops.published?stamp(ops.published):tr('Undated')].filter(Boolean).join(' · ')):'');
  }
  teaser(a){
    const {weather:w,ops}=this.entry(a);
    if(!ops&&!w)return '';
    return line('conditions',tr('Mountain update'),[
      w?(stale(w)?tr('Stale model'):snow(w.next,this.c.f)+tr(' over 5 days')):'',
      ops?(currentOps(ops)?count(ops,true)+tr(' lifts open'):tr('Status expired')):''
    ].filter(Boolean).join(' · '),a.id);
  }
  view(id){
    const c=this.c,a=AREAS.get(id)||c.area;
    if(!a)return this.bulletins.sheet({lon:c.map.lon,lat:c.map.lat});
    this.current=a;
    this.autoCheck(a);
    const {weather:w,reports}=this.entry(a);
    const opSite=operationsURL[a.id]||reference(a).operations||c.guide.info[a.id]?.site;
    modal(a.title+tr(' · Conditions'),`<div class="flow" id="conditionsHome">
      ${w?topForecast(w,c.f):note(tr('Update to see the model forecast and 30 days of snowfall. Open-Meteo receives the resort center only.'))}
      ${group(action('getWeather',tr('Update forecast'),a.id,'primary'),action('snowRank',tr('Compare favorites')))}
      ${w?line('forecast',tr('Weather & snow'),tr('Day, night, wind and freeze levels · Open-Meteo'),a.id):''}
      <h3>${tr("Mountain operations")}</h3>
      <div id="resortStatus" class="flow" aria-live="polite">${this.summary(a)}</div>
      ${operationControls(c,a,link(opSite,tr('Resort report')))}
      <div class="rows">
        ${line('stationSheet',tr('Measured snowpack'),tr('Station readings & history'),a.id)}
        ${line('snowReports',tr('Group snow reports'),surfaceSummary(reports),a.id)}
        ${line('warnings',tr('Avalanche bulletins'),tr('Official forecast areas · check before travel'),a.id)}
        ${line('patrol',tr('Ski patrol & coordinates'),tr('Show contacts and your GPS fix'),a.id)}
      </div>
      ${!native&&c.friends.link?.config?line('groupFeeds',tr('Use relay for public feeds'),c.prefs.groupFeeds===undefined?tr('Only when you choose Refresh via relay'):c.prefs.groupFeeds?tr('On · tap to turn off'):tr('Off · tap to configure'),a.id):''}
      ${note(tr('Refresh when connected. A feed can be delayed. Follow closures, signs and local instructions. Weather data is for non-commercial use.'))}
      ${w?provider():''}
      </div>`);
  }
  async work(key,task,done,retry=''){
    if(this.pending.has(key)){this.c.notify(tr('Already updating…'));return;}
    const holder=$('#sheetTitle');
    $('#sheet .small-info.danger[role=status]')?.remove();
    const status=document.createElement('p');status.className='small-info';status.role='status';status.textContent=tr('Updating from source…');
    $('.sheet-head')?.after(status);this.pending.add(key);
    try{
      const data=await task();
      if(holder?.isConnected&&$('#sheet').open)await done(data);
      else this.c.notify(tr('Mountain data updated.'));
    }catch(e){
      if(status.isConnected&&$('#sheet').open){
        status.textContent=e.message+tr(' Previous data kept.');status.classList.add('danger');
        if(retry)status.insertAdjacentHTML('beforeend','<br>'+retry);
        return;
      }
      this.c.notify(tr('Update failed. Check your connection.'));
    }finally{
      this.pending.delete(key);
      if(status.isConnected&&!status.classList.contains('danger'))status.remove();
    }
  }
  async weather(a){
    const w=forecast(await publicJSON(forecastURL(a)));
    await this.save(a,{weather:w});return w;
  }
  forecast(a){
    const c=this.c,f=c.f,w=this.entry(a).weather;
    if(!w)return this.view(a.id);
    const values=w.days.map(d=>`<tr><th scope="row">${dateLabel(d.date)}</th>
      <td>${snow(d.night,f)}</td><td>${snow(d.day,f)}</td>
      <td>${temp(d.min,f)} – ${temp(d.max,f)}</td>
      <td>${speed(d.wind[0],f)} – ${speed(d.wind[1],f)}</td>
      <td>${speed(d.gusts,f)} ${d.direction==null?'':compass(d.direction)}</td>
      <td>${d.freezing.map(h=>f.height(h)).join(' – ')} ${f.m}</td>
      <td>${esc(d.flags.map(tr).join(' · '))}</td></tr>`).join('');
    modal(tr('Forecast · ')+a.title,topForecast(w,f)+note(w.timezone+tr(' · Night starts at 18:00 on the previous day. Daytime runs from 06:00 to 18:00.'))+
      `<div class="os-table five-day"><table><thead><tr><th>${tr("Date")}</th><th>${tr("Night")}</th><th>${tr("Day")}</th><th>${tr("Temperature")}</th><th>${tr("Wind")}</th><th>${tr("Gust")}</th><th>${tr("Freezing level")}</th><th>${tr("Conditions")}</th></tr></thead><tbody>`+values+'</tbody></table></div>'+
      `<h3>${tr("Prior 30 days · modeled snowfall")}</h3>`+this.history(w.history)+note(tr('Retrieved ')+stamp(w.time)+tr('. Past model estimates can differ from measured snow. Gaps are omitted.'))+provider()+action('conditions',tr('Back to conditions'),a.id),'wide forecast');
    this.openForecast={a,node:$('.five-day')};
    const headings=[...document.querySelectorAll('.five-day thead th')];
    for(const row of document.querySelectorAll('.five-day tbody tr'))[...row.cells].forEach((el,i)=>el.dataset.label=headings[i].textContent);
  }
  history(history){
    const max=Math.max(1,...history.map(d=>d.snow||0)),f=this.c.f;
    return '<div class="sun-bars history-bars">'+history.map(d=>`<i title="${d.date} · ${snow(d.snow,f)}" style="height:${d.snow==null?0:Math.max(1,100*d.snow/max)}%"></i>`).join('')+
      '</div><div class="row caption"><span>'+dateLabel(history[0].date)+'</span><span>'+dateLabel(history.at(-1).date)+'</span></div>'+
      `<details class="filters"><summary>${tr("Show daily amounts")}</summary><div class="data-list">`+history.map(d=>'<span>'+dateLabel(d.date)+'</span><b>'+snow(d.snow,f)+'</b>').join('')+'</div></details>';
  }
  rank(field='next'){
    this.order=field;
    const c=this.c,rows=rankSnow(c.prefs.favorites.map(id=>AREAS.get(id)).filter(Boolean).map(a=>({a,data:this.entry(a).weather})),field);
    modal(tr('Snow at favorites'),group(action('snowRank',tr('Last 3 days'),'recent',field==='recent'?'primary':'outline'),action('snowRank',tr('Next 5 days'),'next',field==='next'?'primary':'outline'))+
      (rows.length?note(tr('Modeled snowfall · newest saved data up to 12 hours old. Updating sends the resort centers to Open-Meteo.'))+action('rankUpdate',tr('Update favorites'),'','primary')+
        '<div class="rows">'+rows.map(({a,data,value})=>line(data?'forecast':'conditions',a.title,(value==null?tr('Needs update'):snow(value,c.f))+(data?' · '+ageText(data.time):''),a.id)).join('')+'</div>':
        note(tr('Star a resort on the map first.')))+provider());
    this.openRank=$('#sheetTitle');
  }
  async storeOps(a,feed,request){
    const items=await getLines(a);
    const stored=this.entry(a).ops;
    if(request&&currentOps(stored)&&(stored!==request.previous||stored.issued>feed.issued))return;
    const features=a.id===KLINOVEC?[...items,...ore.areas.map(p=>({...p,lift:false,id:'area-'+p.ref}))]:items;
    const ops={...feed,byID:mapOps(feed,features)};
    await this.save(a,{ops});
  }
  ops(a){
    this.current=a;
    this.autoCheck(a);
    const c=this.c,feed=this.entry(a).ops;
    const valid=currentOps(feed),same=c.area?.id===a.id;
    const details=feed?.lines||[],url=operationsURL[a.id]||reference(a).operations||c.guide.info[a.id]?.site;
    const support=supported(a);
    const matching=new Map();
    if(valid)for(const [id,r] of Object.entries(feed.byID)){
      if(id.startsWith('area-'))continue;
      const key=[r.lift,r.ref,r.name].join('|');
      if(!matching.has(key)||same&&c.map.lines.find(x=>x.id===+id)?.length>c.map.lines.find(x=>x.id===matching.get(key))?.length)matching.set(key,+id);
    }
    modal(tr('Lifts & trails'),`<div id="operationList" class="flow">
      ${note(a.title+' · '+(feed?feed.source:tr('No status loaded')))}
      ${feed?note(timeSource(feed)+(feed.retrievedOnly&&!Number.isFinite(feed.updatedAt)?tr(' · No individual update time supplied.'):'')+' · '+(valid?tr('Refresh by ')+stamp(feed.expires,reportZone(feed)):tr('Expired · refresh to see statuses'))):''}
      ${operationControls(c,a,link(url,tr('Open operator report')),action('importOps',tr('Read status file'),a.id))}
      ${valid?`<div class="grid2">${stat('lift',tr('Lifts open'),count(feed,true))}${stat('route',tr('Trails open'),count(feed,false))}</div>
        ${reportSources(feed)}
        ${!details.length?note(tr('Only totals are available. Individual trail and lift statuses are unknown.')):
          !details.some(r=>!r.lift&&r.state!=='unknown')?note(tr('No individual trail status is available.')):''}
        ${group(same?action('opsToggle',this.mapEnabled?tr('Hide status on map'):tr('Show status on map'),a.id):'',same?action('browse',tr('Browse map lines')):'')}
        ${note(tr('Green open · gray closed · amber on hold · blue scheduled. Only matched lines have markers. A missing grooming mark means no grooming confirmation. Follow local closures.'))}
        ${details.length?select('statusQuery',tr('Filter'),[['',tr('All reports')],...Object.entries(labels).map(([v,s])=>[v,tr(s)]),['groomed',tr('Groomed')]],''):''}
        <div class="rows" id="statusRows"></div>`:
        support?(relayStatus(c)&&!europeanArea(a)?'':note(native||europeanArea(a)?this.statusMessage(a):tr('Select Check status for a fresh report.'))):note(tr('When a resort feed is unavailable, check the website or import a timestamped report.'))}
    </div>`);
    if(valid&&details.length){
      const repaint=()=>{
        const key=$('#statusQuery').value;
        const rows=details.filter(r=>!key||r.state===key||key==='groomed'&&r.groomed);
        $('#statusRows').innerHTML=rows.map(r=>{
          const id=matching.get([r.lift,r.ref,r.name].join('|'));
          const title=[r.ref,r.name].filter(Boolean).join(' '),detail=(r.lift?tr('Lift'):tr('Trail'))+' · '+operationLabel(r)+(r.length?' · '+c.f.height(r.length)+' '+c.f.m:'');
          if(same&&a.id===KLINOVEC&&r.ref&&
             (['I','J','T','U','7','12'].includes(r.ref)||c.map.lines.filter(l=>l.lift===r.lift&&String(l.ref)===r.ref).length>1)){
            return line('oreLine',title,detail,r.ref);
          }
          if(id!=null&&same)return line('line',title,detail,id);
          if(same&&a.id===KLINOVEC&&feed.byID['area-'+r.ref])return line('boundary',title,detail+tr(' · Area boundary'),r.ref);
          return `<div class="feat-row"><span><b>${esc(title)}</b><small>${esc(detail)}</small></span></div>`;
        }).join('')||note(tr('No reports match this filter.'));
      };
      $('#statusQuery').onchange=repaint;repaint();
    }
  }
  reports(a){
    const c=this.c,v=this.entry(a),online=!!c.friends.link?.config;
    const rows=recentReports(v.reports||[]);
    const token=v.reportKey;
    const text=note(tr('Your private group can read the resort, surface and time for up to 24 hours. The relay can read this report. Your name, GPS track and individual position are left out.'));
    const recent='<div class="rows">'+rows.map(r=>'<div class="data-list"><span>'+esc(tr(r.surface))+'</span><b>'+ageText(r.time)+'</b></div>').join('')+'</div>';
    if(!online||a.custom)modal(tr('Snow reports'),text+note(a.custom?tr('Available at catalog resorts.'):tr('Connect your group relay in Friends to use this feature.'))+recent);
    else form(tr('Reports · ')+a.title,select('surface',tr('Observed surface'),surfaceList.map(t=>[t,tr(t)]),'Powder')+text,tr('Post to group'),async()=>{
      await this.exchangeReports(a,$('#surface').value);this.reports(a);
    },group(action('getReports',tr('Refresh'),a.id),token?action('removeReport',tr('Remove mine'),a.id):'')+
      note(surfaceSummary(rows))+recent);
    this.openReports={a,node:$('#sheetTitle')};
  }
  async exchangeReports(a,surface=undefined){
    const c=this.c,config=c.friends.link?.config;
    const existing=this.entry(a),key=existing.reportKey||uid();
    const update=surface!==undefined;
    const result=await serverCall(config,'reports',{area:a.id,...(update?{key,surface}:{})},64000);
    if(!Array.isArray(result.rows))throw new Error(tr('Invalid group report response.'));
    await this.save(a,{reports:recentReports(result.rows),reportKey:update?(surface===null?null:key):existing.reportKey});
  }
  paint(g){
    const m=this.map,feed=this.entry(m.area).ops;
    const chip=$('#conditionKey');
    const current=currentOps(feed)&&this.mapEnabled&&!m.data&&!m.selected;
    if(chip){
      const forecast=this.bulletins.show&&!m.tilt&&this.bulletins.visible.length;
      chip.hidden=!forecast&&!current;
      if(native&&current&&this.countedFeed!==feed){
        const trails=reportCount(feed,false);
        this.trailCount=trails?trails.open+'/'+trails.total:null;
        this.countedFeed=feed;
      }
      const value=forecast?tr('Forecast zones · open bulletin'):current?(native&&this.trailCount?
        this.trailCount+' '+tr('trails open'):tr('Lift & trail status · ')+ageText(feed.issued)):'';
      if(chip.textContent!==value)chip.textContent=value;
      chip.dataset.act=forecast?'warnings':'ops';
      chip.dataset.value=forecast?'':m.area?.id||'';
    }
    if(current)drawStatusMarkers(g,m,feed.byID);
  }
}

export const conditionActions={
  ...patrolActions,
  autoTrailStatus(c){
    if(!native)return;
    c.prefs.autoTrailStatus=c.prefs.autoTrailStatus===false;
    c.savePrefs();
    $('#sheet [data-act="autoTrailStatus"]').setAttribute('aria-checked',String(c.prefs.autoTrailStatus));
    $('#sheet [data-act="autoTrailStatus"]>b').textContent=c.prefs.autoTrailStatus?tr('On'):tr('Off');
    c.conditions.checkVisible();
  },
  conditions:(c,id)=>c.conditions.view(id),
  getWeather(c,id){
    const a=AREAS.get(id),v=c.conditions;
    void v.work('forecast-'+id,()=>v.weather(a),()=>v.forecast(a));
  },
  forecast:(c,id)=>c.conditions.forecast(AREAS.get(id)),
  snowRank:(c,k)=>c.conditions.rank(k||'next'),
  rankUpdate(c){
    const v=c.conditions;
    void v.work('rank',async()=>{
      let failures=0;
      for(const id of c.prefs.favorites){
        if(!AREAS.has(id))continue;
        try{await v.weather(AREAS.get(id));}catch{failures++;}
      }
      return failures;
    },n=>{v.rank(v.order);if(n)c.notify(n+tr(' forecasts unavailable.'));});
  },
  ops:(c,id)=>c.conditions.ops(AREAS.get(id)||c.area),
  getOps:(c,id)=>updateOps(c,id,false),
  getRelayOps:(c,id)=>updateOps(c,id,true),
  opsToggle(c,id){const v=c.conditions;v.mapEnabled=!v.mapEnabled;c.map.schedule();v.ops(AREAS.get(id));},
  async importOps(c,id){
    const [file]=await pickFiles('.json');if(!file)return;
    if(file.size>1500000)throw new Error(tr('Report too large.'));
    const feed=statusFeed(JSON.parse(await file.text()),id);
    feed.source=tr('Imported · ')+feed.source;
    const a=AREAS.get(id);await c.conditions.storeOps(a,feed);c.conditions.ops(a);
  },
  groupFeeds(c,id){
    form(tr('Public feeds'),check('viaGroup',tr('Use the group relay to retrieve public operator, station and regional data'),c.prefs.groupFeeds)+
      note(tr('This helps static web and desktop copies. The relay sees selected public data sources, which can identify a resort. No track, GPS fix or friend data is attached.')),tr('Save'),()=>{
        c.prefs.groupFeeds=$('#viaGroup').checked;c.savePrefs();c.conditions.view(id);
      });
  },
  stationSheet(c,id){const a=AREAS.get(id);stationSheet(c,a,c.conditions.entry(a).stations);},
  fetchStation(c,id){
    const a=AREAS.get(id),v=c.conditions;
    void v.work('stations-'+id,async()=>v.save(a,{stations:await collectStations(c,a)}),()=>stationSheet(c,a,v.entry(a).stations));
  },
  snowReports:(c,id)=>c.conditions.reports(AREAS.get(id)),
  getReports(c,id){
    const a=AREAS.get(id),v=c.conditions;
    void v.work('reports-'+id,()=>v.exchangeReports(a),()=>v.reports(a));
  },
  async removeReport(c,id){const a=AREAS.get(id);await c.conditions.exchangeReports(a,null);c.conditions.reports(a);},
  warnings:(c,id)=>c.conditions.bulletins.sheet(AREAS.get(id)||{lat:c.map.lat,lon:c.map.lon}),
  routeBulletin(c,id){
    const b=c.conditions.bulletins,r=b.routeCache?.get(id);
    if(r)b.sheet(r.p,r.ps);
  },
  updateWarnings(c,what){
    const v=c.conditions,b=v.bulletins;
    void v.work('advisory',async()=>{await b.install(what);v.expire(false);},()=>b.redrawSheet());
  },
  drawZones(c){
    const b=c.conditions.bulletins;b.show=!b.show;
    if(b.show&&c.map.tilt)c.map.toggle('tilt');
    close();c.map.schedule();if(b.show&&!b.rows.length)c.notify(tr('Refresh bulletins to see available zones.'));
  }
};
