import { tr,userLocale } from './locale.js';
import { $, esc, duration, dateLabel, stat } from './ui.js';
import { action, choices, field, form, group, note, select } from './controls.js';
import { modal, close } from './sheets.js';
import { analyze, bestRuns } from './analysis.js';
import { qualityFlags } from './snowday.js';
import { timedLeg } from './laps.js';
import { compareTracks } from './comparison.js';

export function liveStats(a,f) {
  const s=a.summary,runs=a.legs.filter(l=>l.kind==='run'),last=a.legs.at(-1),moving=last?.kind==='run';
  const recent=[moving?last:null,runs.at(moving?-2:-1)];
  return `<div class="grid2">${stat('time',tr('Moving'),duration(s.moving))}${stat('lift',tr('Riding'),duration(s.riding))}
    ${stat('clock',tr('Idle'),duration(s.idle))}${stat('speed',tr('Average'),f.speed(s.average),f.kph)}
    ${stat('speed',tr('Peak'),f.speed(s.top),f.kph)}${stat('vertical',tr('Ascent'),f.height(s.ascent),f.m)}</div>`+
    recent.map((r,i)=>r?`<div class="small-info"><b>${i?tr('Previous'):tr('Current')} ${tr('Run').toLocaleLowerCase(userLocale())} ${r.number}</b> · ${duration(r.seconds)} · ${f.height(r.vertical)} ${f.m} · ${f.dist(r.length,2)} ${f.km} · ${f.speed(r.top)} ${f.kph}</div>`:'').join('')+
    note([s.cats?s.cats+tr(' cat rides'):'',...qualityFlags(a)].filter(Boolean).join(' · '));
}

export function table(ctx){
  const {analysis:a,f}=ctx,runs=a.legs.filter(l=>l.kind==='run');
  const cols=[['number',tr('Run'),v=>v],['vertical',tr('Drop · ')+f.m,v=>f.height(v)],['length',tr('Distance · ')+f.km,v=>f.dist(v,2)],
    ['seconds',tr('Duration'),v=>duration(v)],['moving',tr('Moving'),v=>duration(v)],['average',tr('Avg · ')+f.kph,v=>f.speed(v)],['top',tr('Peak · ')+f.kph,v=>f.speed(v)]];
  const s=a.summary;
  modal(tr('Run analysis'),`<div class="grid3 breakdown">${stat('ski',tr('Moving'),duration(s.moving))}${stat('lift',tr('Riding'),duration(s.riding))}${stat('clock',tr('Idle'),duration(s.idle))}</div>
    <div class="lap-view">
     <div class="segments" id="lapGroups">${[tr('Route'),tr('Time'),tr('Speed')].map((label,i)=>`<button data-metric="${i}" aria-pressed="${i===0}">${label}</button>`).join('')}</div>
     <div id="runTable" class="os-table" data-metric="0"></div>
    </div>
    ${note(tr('Blue cells mark the largest values for this recording. Select a header to sort or a run to replay.'))}
    <small id="recordKey" hidden>★ ${tr('Your best recorded run for this sport across all days.')}</small>
    ${group(action('compareLaps',tr('Compare runs')),action('jumpMax',tr('Find top speed')))}
    ${qualityFlags(a).length?note(tr('Estimates · ')+qualityFlags(a).join(' · ')):''}`,'wide');
  for(const button of document.querySelectorAll('#lapGroups button'))button.onclick=()=>{
    $('#runTable').dataset.metric=button.dataset.metric;
    for(const entry of document.querySelectorAll('#lapGroups button'))entry.setAttribute('aria-pressed',String(entry===button));
  };
  let sort='number',dir=1;
  // Compare only the user's saved GPS runs in this sport. Sessions
  // predating the index are read on demand without rewriting the logbook.
  const table=$('#runTable'),other=ctx.items.filter(d=>d.id!==ctx.session.id && !d.manual &&
    !d.sample && d.sport===ctx.session.sport && d.summary.runs);
  let personal=null;
  async function loadBests(){
    if(ctx.session.sample||!runs.length||!other.length)return;
    const records=bestRuns(a.legs);
    for(const entry of other){
      if(!table.isConnected)return;
      let best=entry.runBests;
      if(!best){
        const d=await ctx.db.sessionById(entry.id);
        if(!d)return;
        best=bestRuns(analyze(d.points,d.corrections,d).legs);
      }
      for(const k of Object.keys(records))records[k]=Math.max(records[k],best[k]);
    }
    if(!table.isConnected)return;
    personal=records;
    $('#recordKey').hidden=!runs.some(l=>Object.keys(personal).some(k=>l[k]>0&&l[k]===personal[k]));
    show();
  }
  function show() {
    const max=Object.fromEntries(cols.map(([k])=>[k,runs.reduce((m,l)=>Math.max(m,l[k]),0)]));
    $('#runTable').innerHTML=`<table><thead><tr>${cols.map(([k,title])=>`<th aria-sort="${sort===k?(dir===1?'ascending':'descending'):'none'}"><button data-sort="${k}">${title}${k===sort?(dir>0?' ↑':' ↓'):''}</button></th>`).join('')}</tr></thead>
      <tbody>${runs.sort((a,b)=>dir*(a[sort]-b[sort])).map(l=>`<tr>${cols.map(([k,label,display])=>k==='number'?
      `<td>${action('replayLap',tr('Run ')+l.number,a.legs.indexOf(l),'blue')}<br><small>${esc(l.near||'')}</small></td>`:
      `<td class="${max[k]&&l[k]===max[k]?'win':''}">${k==='top'?`<button data-act="peakLap" data-value="${a.legs.indexOf(l)}" title="${tr('Show peak on the map')}">${display(l[k])}</button>`:display(l[k])}${l[k]>0&&personal?.[k]===l[k]?`<span class="record" role="img" aria-label="${tr('Personal best')}"></span>`:''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    for(const b of document.querySelectorAll('[data-sort]'))b.onclick=()=>{dir=sort===b.dataset.sort?-dir:-1;sort=b.dataset.sort;show()};
    if(!runs.length)$('#runTable').textContent=tr('No timed descents in this recording.');
  }
  show();
  loadBests().catch(()=>{if(table.isConnected)ctx.notify(tr('Could not compare earlier runs.'));});
}

function lapChoices(a){
  return a.legs.map((l,i)=>[i,tr('Run ')+l.number+' · '+duration(l.seconds)+(l.near?' · '+l.near:'')]).filter(([i])=>a.legs[i].kind==='run');
}
function lapSeries(data,l,day,index,f){
  if(!l||l.kind!=='run')throw new Error(tr('Select a recorded run.'));
  const name=(index?'B':'A')+tr(' · Run ')+l.number+' · '+(l.near?l.near+' · ':'')+f.height(l.vertical)+' '+f.m;
  return {name,area:day.areaId,f,points:timedLeg(data,l)};
}
export function compareSample(ctx,separate){
  if(!ctx.session?.sample)return;
  const runs=ctx.analysis.legs.filter(l=>l.kind==='run').slice(0,2);
  if(runs.length===2)compareTracks(runs.map((l,i)=>lapSeries(ctx.analysis,l,ctx.session,i,ctx.f)),{separate,guide:ctx.guide});
}
export function compareLaps(ctx) {
  const {analysis:a,session,items,f}=ctx, runs=lapChoices(a);
  if(!runs.length)throw new Error(tr('This day has no detected runs.'));
  const other=items.filter(d=>d.id!==session.id&&!d.manual && d.summary.runs);
  if(runs.length<2&&!other.length)throw new Error(tr('A second run is needed on this or another saved day.'));
  const dates=[['',tr('Same day')],...other.map(d=>[d.id,d.title+' · '+dateLabel(d.date)])];
  let b=a,second=ctx.session;
  form(tr('Select two runs'),select('lapA',tr('First run'),runs,runs[0][0])+select('compDay',tr('Compare with'),dates,'')+
    select('lapB',tr('Second run'),runs,runs[1]?.[0]),tr('Compare'),()=>{
      if(!b)throw new Error(tr('Loading the second day…'));
      if(a===b&&$('#lapA').value===$('#lapB').value)throw new Error(tr('Choose a different second run.'));
      const list=[a,b].map((data,index)=>{
        const id=index?'#lapB':'#lapA', l=data.legs[+$(id).value];
        return lapSeries(data,l,index?second:session,index,f);
      });
      compareTracks(list,{guide:ctx.guide});
    });
  const switchDay=async()=>{
    const id=$('#compDay').value;
    b=null;
    const day=id?await ctx.db.sessionById(id):null;
    if($('#compDay')?.value!==id)return;
    b=day?analyze(day.points,day.corrections,day):a;
    second=day||session;
    if(day)for(const l of b.legs)if(day.labels?.[l.key])l.near=day.labels[l.key];
    const list=lapChoices(b);
    $('#lapB').innerHTML=choices(list,list[b===a?1:0]?.[0]);
  };
  $('#compDay').onchange=switchDay;
  if(runs.length<2){$('#compDay').value=dates[1][0];switchDay();}
}

function recordingGaps(ctx,offset=0){
  const replay=ctx.playback;
  if(!replay?.gaps?.length)return;
  replay.stop();
  const gaps=replay.gaps,start=Math.max(0,+offset||0);
  const date=new Intl.DateTimeFormat(userLocale(),{timeZone:replay.zone,day:'numeric',month:'short',year:'numeric'});
  const time=new Intl.DateTimeFormat(userLocale(),{timeZone:replay.zone,timeZoneName:'shortOffset',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const rows=gaps.slice(start,start+12).map(({at,from,to})=>{
    const fix=(t,idx,title)=>`<button data-act="gapPoint" data-value="${idx}">
      <span><b>${title}</b><small>${date.format(t)}</small></span><b>${time.format(t)}</b></button>`;
    return `<section class="gap-row">
      <strong>${duration(Math.round((to-from)/1000),true)}</strong>
      ${fix(from,at-1,tr('Last fix before'))}
      ${fix(to,at,tr('First fix after'))}
    </section>`;
  }).join('');
  const nav=[start? action('recordingGaps',tr('Previous'),start-12):'',
    start+12<gaps.length?action('recordingGaps',tr('Next'),start+12):''].filter(Boolean);
  modal(tr('Recording gaps'),note(tr('Pauses and missing GPS fixes are skipped in replay. Choose a reading to see it on the map.'))+
    `<small>${esc(replay.zone)}</small>`+rows+(nav.length?group(...nav):''));
}

export const insights={
  recordingGaps,
  gapPoint(ctx,v){
    const p=ctx.playback;
    if(!p||!p.gaps.some(g=>g.at===+v||g.at-1===+v))return;
    close();p.seek(+v,true);p.showControls();
    $('#scrub').focus({preventScroll:true});
  },
  runTable:table,compareLaps,
  replayLap(ctx,v){close();ctx.selectLeg(+v,false);ctx.playback.showControls();},
  peakLap(ctx,v){
    if(v!=null&&v!==''){close();ctx.selectLeg(+v,false);}
    ctx.playback.showPeak();
  },
  jumpMax(ctx){
    const l=ctx.analysis.legs.filter(l=>l.kind==='run'||l.kind==='track').sort((a,b)=>b.top-a.top)[0];
    if(!l)throw new Error(tr('No recorded speed.'));
    close();ctx.selectLeg(ctx.analysis.legs.indexOf(l),false);ctx.playback.showPeak();
  },
  relabel(ctx,key){
    const current=ctx.analysis.legs.find(l=>l.key===key);
    form(tr('Trail name'),field('lapLabel',tr('Your label'),ctx.session.labels?.[key]||'','text','maxlength="120"')+
      note(tr('Leave blank to use map matching. ')+(current?.near?tr('Nearby · ')+current.near:'')),tr('Save label'),async()=>{
      await ctx.updateDay({labels:{...ctx.session.labels,[key]:$('#lapLabel').value.trim()}},ctx.analysis.legs.indexOf(current));
    });
  },
  restoreDrive:ctx=>ctx.updateDay({driveCut:null})
};
