import { tr,userLocale,counted } from './locale.js';
import { matchesDay } from './history.js';
import { action } from './controls.js';
import { AREAS, nearby } from './atlas.js';
import { seasonOf, totals } from './analysis.js';
import { esc, dateLabel, duration, sportName, stat, button, num } from './ui.js';
import { icon } from './icons.js';
import { modal } from './sheets.js';
import { prepare } from './transfer.js';

export const seasonName=(year,m)=>m===1?String(year):`${year} / ${String(year+1).slice(-2)}`;
const monthLabel=date=>new Date(date+'T12:00:00').toLocaleDateString(userLocale(),{month:'long',year:'numeric'});
const option=(key,text,now)=>`<option value="${esc(key)}" ${String(key)===now?'selected':''}>${esc(text)}</option>`;
export function library(tab,items,prefs,f,filter,people=[],trips=[]) {
  const {startMonth} = prefs;
  const stats=tab==='stats', years=[...new Set(items.map(d=>seasonOf(d.date,startMonth)))];
  const season = filter.year, sport = filter.sport;
  const list=items.filter(d=>(stats||matchesDay(d,filter,people,trips)) && (season==='all' || seasonOf(d.date,startMonth)===Number(season)) && (sport==='all'||sport===d.sport));
  const title=stats?tr('Stats'):tr('Logbook');
  const actions=stats?'':`<button class="primary" data-act="manual">${icon('plus',18)}${tr("Add a day")}</button>`;
  const filters=`<div class="filters"><select id="yearFilter" aria-label="${tr("Season")}">${option('all',tr('All seasons'),season)}${years.map(y=>option(y,seasonName(y,startMonth),season)).join('')}</select><select id="sportFilter" aria-label="Sport">${option('all',tr('All activities'),sport)}${option('ski',tr('Skiing'),sport)}${option('snowboard',tr('Snowboarding'),sport)}</select></div>`;
  const empty=`<div class="empty">
    <div class="winter"></div><div class="empty-text"><h2>${stats?tr('Your season starts here'):tr('Your first day on snow')}</h2>
    <p>${stats?tr('Save a ski day to see your distance, vertical and personal bests.'):tr('Start a recording, import a GPX track or log a past day by hand.')}</p>
    <div class="row"><button class="primary" data-act="map">${icon('map')}${tr("Open map")}</button><button class="outline" data-act="import">${icon('upload',18)}${tr('Import recordings')}</button></div>
    <button class="sample" data-act="sample">${icon('circlePlay',18)}${tr("Explore a sample day")}</button></div></div>`;
  const showFilter=filter.query||filter.friend||filter.star||filter.area||filter.source;
  const nav=`<div class="subnav">${stats?(items.length?action('compareSeasons',tr('Compare seasons'),'','outline','stats')+action('historyGlobe',tr('Your mountains'),'','outline','peak')+action('passCalculator',tr('Pass value'),'','outline','calendar'):''):action('trips',tr('Trips'),'','outline','calendar')+(items.length?action('dayFilter',showFilter?tr('Matches · ')+list.length:tr('Find days'),'','outline','search')+(showFilter?action('clearLogFilter',tr('Clear'),'','quiet'):''):'')}${action('mapLibrary',tr('Saved routes'),'','outline','route')}</div>`;
  const body=!list.length?tr('No days match those filters.'):stats?statsBody(list,f,startMonth):dayList(list,f);
  return `<div class="library"><div class="page-title"><h1>${title}</h1>${actions}</div>
    ${nav}${items.length?filters+body:empty}
    </div>`;
}

function dayList(list,f) {
  let prev='';
  return list.map(day=>{
    const mon=monthLabel(day.date),title=prev===mon?'':`<h3 class="month">${mon}</h3>`;
    prev=mon;
    const s=day.summary;
    return title+`<button class="day-row" data-act="day" data-value="${esc(day.id)}">
      <span class="sport-icon">${icon(day.sport,28)}</span>
      <span class="name-date"><b>${day.favorite?'★ ':''}${esc(day.title)}</b><small>${dateLabel(day.date)} · ${sportName(day.sport)}${day.manual?tr(' · Manual'):''}</small></span>
      <span class="day-metrics">
        <span><b>${s.runs}</b><small>${tr("Runs")}</small></span>
        <span><b>${f.dist(s.distance)} ${f.km}</b><small>${tr("Distance")}</small></span>
        <span><b>${f.height(s.vertical)} ${f.m}</b><small>${tr("Vertical")}</small></span>
      </span>${icon('right',19)}</button>`;
  }).join('');
}
function statsBody(list,f,startMonth) {
  const s=totals(list);
  const ordered=[...list].reverse();
  const winners = [['vertical',tr('Most vertical'),'vertical'],['distance',tr('Longest distance'),'route'],['top',tr('Top speed'),'speed'],['runs',tr('Most runs'),'ski']];
  const records=winners.map(([key,label,sym])=>{
    const day=list.reduce((best,d)=>best.summary[key]>d.summary[key]?best:d);
    const v=day.summary[key];
    if (!v) return '';
    const n=key==='vertical'?f.height(v)+' '+f.m:key==='distance'?f.dist(v)+' '+f.km:key==='top'?f.speed(v)+' '+f.kph:num(v);
    return `<button class="feat-row" data-act="day" data-value="${esc(day.id)}">${icon(sym)}<span><b>${label}</b><small>${esc(day.title)} · ${dateLabel(day.date)}</small></span><b>${n}</b>${icon('right',18)}</button>`;
  }).join('');
  const mountains = new Map();
  for (const item of list) {
    const name=AREAS.get(item.areaId)?.title || item.title;
    if (!mountains.has(name)) mountains.set(name,[]);
    mountains.get(name).push(item);
  }
  const places=[...mountains.entries()].sort((a,b)=>b[1].length-a[1].length).map(([name,days])=>{
    const t=totals(days);
    return `<button class="feat-row" data-act="day" data-value="${esc(days[0].id)}" title="${tr("Open latest day")}">${icon('peak')}<span><b>${esc(name)}</b><small>${counted(t.days,'day')} · ${counted(t.runs,'run')}</small></span><b>${f.dist(t.distance)} ${f.km}</b>${icon('right',18)}</button>`;
  }).join('');
  const hasVertical=!!s.vertical;
  const y=hasVertical?'vertical':'distance';
  const max=list.reduce((n,d)=>Math.max(n,d.summary[y]),1);
  const bars=ordered.slice(-32).map(d=>{
    const value=hasVertical?f.height(d.summary.vertical)+' '+f.m:f.dist(d.summary.distance)+' '+f.km;
    const title=dateLabel(d.date)+' · '+d.title+' · '+value;
    return `<button data-act="day" title="${esc(title)}" aria-label="${esc(title)}" data-value="${esc(d.id)}" style="--pct:${Math.max(3,100*d.summary[y]/max)}%"><i></i></button>`;
  }).join('');
  return `<section class="summary-block block">
    ${stat('calendar',tr('Days'),s.days)}${stat('ski',tr('Runs'),num(s.runs))}${stat('route',tr('Distance'),f.dist(s.distance),f.km)}${stat('vertical',tr('Vertical'),f.height(s.vertical),f.m)}
    ${stat('speed',tr('Top speed'),f.speed(s.top),f.kph)}${stat('time',tr('On snow'),duration(s.moving))}${stat('lift',tr('Lifts'),num(s.lifts))}${stat('clock',tr('Total time'),duration(s.elapsed))}
    </section>
    <section class="block history-bars"><div class="row"><h3>${hasVertical?tr('Vertical'):tr('Distance')} ${tr("per session")}</h3><small>${tr("Last")} ${Math.min(list.length,32)}</small></div>
    <div class="bars">${bars}</div><div class="row caption"><span>${dateLabel(ordered.slice(-32)[0].date)}</span>${ordered.length>1?dateLabel(list[0].date):''}</div></section>
    <div class="split">
      <section class="block"><h3>${tr("Personal bests")}</h3>${records||`<p class="hint">${tr("No measured runs yet.")}</p>`}</section>
      <section class="block"><h3>${tr("Mountains")}</h3>${places}</section>
    </div>`;
}

export function editDialog(day,f,isNew=false,showDiscard=false) {
  const manual=day.manual;
  const field=(key,label,type='text',value='',opts='')=>`<label class="field">${label}<input name="${key}" type="${type}" value="${esc(value)}" ${opts}></label>`;
  const s=day.summary||{};
  const number=(key,label,raw,max,step='any')=>field(key,label,'number',raw===undefined?'':Number(raw.toFixed(2)),`min="0" max="${max}" step="${step}" inputmode="${step===1?'numeric':'decimal'}" placeholder="0"`);
  const manualInputs=manual?`<div class="grid2">
    ${number('runs',tr('Runs'),s.runs,999,1)}
    ${number('distance',tr('Distance (')+f.km+')',s.distance/f.d||undefined,5000)}
    ${number('vertical',tr('Vertical (')+f.m+')',s.vertical/f.h||undefined,500000)}
    ${number('top',tr('Top speed (')+f.kph+')',s.top/f.v||undefined,Math.floor(90/f.v))}
    ${number('minutes',tr('On snow (min)'),s.moving/60||undefined,1440)}
    ${number('lifts',tr('Lifts'),s.lifts,999,1)}</div>`:'';
  modal(isNew?tr('Add a day'):showDiscard?tr('Finish recording'):tr('Edit day'),`<form id="editDay">
    ${!manual&&s.distance!=null?`<div class="grid3">${stat('route',tr('Distance'),f.dist(s.distance),f.km)}${stat('ski',tr('Runs'),s.runs)}${stat('vertical',tr('Vertical'),f.height(s.vertical),f.m)}</div>`:''}
    ${field('title',tr('Name or ski area'),'text',day.title,'required maxlength="90" placeholder="Mountain name"')}
    <div class="grid2">${field('date',tr('Date'),'date',day.date,'required min="1900-01-01" max="9999-12-31"')}
    <label class="field">${tr("Activity")}<select name="sport">${option('ski',tr('Skiing'),day.sport)}${option('snowboard',tr('Snowboarding'),day.sport)}</select></label></div>
    ${manualInputs}
    ${showDiscard?areaChoices(day):''}
    ${day.driveSuggestion?`<label class="opt"><input type="checkbox" name="trim"><span>${tr("Exclude possible drive after")} ${new Date(day.driveSuggestion).toLocaleTimeString(userLocale())} ${tr("from totals and GPX. You can restore it later.")}</span></label>`:''}
    <label class="field">${tr("Notes")}<textarea rows="2" name="notes" placeholder="${tr("How was the snow?")}" maxlength="3000">${esc(day.notes||'')}</textarea></label>
    ${day.estimated?`<p class="hint">${tr("Missing altitude was estimated from the terrain grid.")}</p>`:''}
    <p id="formError" role="alert"></p>
    <button class="primary full" type="submit">${isNew||showDiscard?tr('Save day'):tr('Save changes')}</button>
    ${showDiscard?`<button class="danger text-btn" type="button" data-act="discard">${tr("Discard recording")}</button>`:''}
    </form>`);
}
function areaChoices(day) {
  const areas=[...new Set([...(day.areaIds||[]),...nearby(day.points[0],25000).slice(0,6).map(v=>v.area.id)])];
  if(!areas.length)return '';
  return `<label class="field">${tr("Resort tag")}<select name="areaTag"><option value="auto">${tr("Detected ·")} ${esc(day.areaIds?.map(k=>AREAS.get(k)?.title).join(' + ')||tr('No match'))}</option>
    <option value="">${tr("Outside mapped areas")}</option>${areas.map(id=>option(id,AREAS.get(id)?.title,'')).join('')}</select></label>`;
}
export function edited(day,f,form) {
  const input=Object.fromEntries(new FormData(form));
  const result={...day,title:input.title,date:input.date,notes:input.notes,sport:input.sport};
  if(input.areaTag!=null && input.areaTag!=='auto') {
    result.areaId=input.areaTag||null;
    result.areaIds=input.areaTag?[input.areaTag]:[];
  }
  if(input.trim)result.driveCut=day.driveSuggestion;
  result.updated=Date.now();
  if (day.manual) {
    const moving=Number(input.minutes)*60;
    const area=[...AREAS.values()].find(a=>a.title.toLowerCase()===input.title.toLowerCase().trim());
    result.areaId=area?.id;
    result.summary={runs:Number(input.runs),lifts:Number(input.lifts),vertical:Number(input.vertical)*f.h,
      distance:Number(input.distance)*f.d,top:Number(input.top)*f.v,moving,elapsed:moving};
  }
  return prepare(result);
}

export function detailCard(day,analysis,f,returnTab='logbook') {
  const s=analysis?.summary||day.summary;
  const meta=day.sample?`<span class="sample-tag">${tr("Sample")}</span>`:day.manual?`<span class="sample-tag">${tr("Manual")}</span>`:'';
  return `<div class="detail-body">
    <div class="row">
      <button data-act="back" class="back">${icon('back',19)}${day.sample?tr('Map'):returnTab==='stats'?tr('Stats'):tr('Logbook')}</button>
      <div class="row">${meta}
      ${day.sample?'':button('edit','edit',tr('Edit day'))}
      ${day.manual?'':button('export','download','Export GPX')}
      ${day.sample?'':button('delete','trash',tr('Delete day'),'icon-btn danger',19)}</div>
    </div>
    <h2>${esc(day.title)}</h2>
    <p class="date-line">${icon(day.sport,19)}${sportName(day.sport)} · ${dateLabel(day.date)}</p>
    <div class="grid3 detail-stats">
      ${stat('vertical',tr('Vertical'),f.height(s.vertical),f.m)}
      ${stat('route',tr('Distance'),f.dist(s.distance),f.km)}
      ${stat('ski',tr('Runs'),s.runs)}
      ${!analysis||!s.top?stat('speed',tr('Top speed'),f.speed(s.top),f.kph):
        `<button type="button" class="metric peak-stat" data-act="jumpMax" title="${tr('Show top speed on the map')}">
          <span>${icon('speed',16)}${tr('Top speed')} ↗</span><b>${f.speed(s.top)} <small>${f.kph}</small></b></button>`}
      ${stat('lift',tr('Lifts'),s.lifts)}
      ${stat('clock',tr('Time'),duration(s.elapsed))}
    </div>
    ${day.manual?'':`<div id="playback"></div>`}
    <div class="day-actions">
      ${day.manual?'':action('runTable',tr('Run table'),'','quiet','stats')+action('compareLaps',tr('Compare'),'','quiet','chart')}
      ${action('shareCard',tr('Share card'),'','outline')}
      ${action('dayMore',tr('Day options'),'','outline')}
    </div>
    ${day.driveCut?action('restoreDrive',tr('Restore excluded drive'),'','blue text-btn'):''}
    ${day.areaIds?.length>1?`<p class="hint">${day.areaIds.map(id=>esc(AREAS.get(id)?.title)).join(' · ')}</p>`:''}
    ${s.unclassified ? `<p class="hint">${tr("Unclassified track sections count toward distance. Select a section to correct its type.")}</p>`:''}
    ${day.estimated?`<p class="hint">${tr("Altitude estimated from terrain.")}</p>`:''}
    ${day.notes?`<p class="notes">${esc(day.notes)}</p>`:''}
    ${day.manual?'':`<div id="timeline"></div>`}
    </div>`;
}

export const kindName = k => ({lift:tr('Lift'),run:tr('Run'),track:tr('Track'),rest:tr('Rest')})[k];
export function timeline(data,selected,f,editable,zone) {
  const local=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const legRows=data.legs.map((l,i)=>{
    const selectedRow=l===selected;
    const sym=l.kind==='lift'?'lift':l.kind==='rest'?'pause':'route';
    const name=(l.cat?tr('Snowcat'):kindName(l.kind))+' '+(l.number||'');
    const start=new Date(data.points[l.from].t);
    const extra=selectedRow?`<div class="leg-extra">
      <div class="row caption"><span>${f.height(l.low)} – ${f.height(l.high)} ${f.m}</span><button data-act="peakLap" class="text-btn blue" title="${tr('Show peak on the map')}">${f.speed(l.top)} ${f.kph} max ↗</button></div>
      ${editable?`<label>${tr("Type")} <select id="correct" data-value="${l.key}">${['run','lift','track','rest'].map(k=>option(k,kindName(k)+(k===l.detected?tr(' (auto)'):''),l.kind)).join('')}</select></label>${action('relabel',tr('Name trail'),l.key,'text-btn blue')}`:''}</div>`:'';
    return `<div class="leg-row ${selectedRow?'current':''}"><button data-act="leg" data-value="${i}" class="feat-row" aria-pressed="${selectedRow}">
      <span class="badge ${l.kind}">${icon(sym,18)}</span><span><b>${name}</b><small>${local.format(start)} · ${duration(l.seconds)}</small>${l.idle>=18&&l.kind!=='rest'?`<small>${tr('Idle')} · ${duration(l.idle)}</small>`:''}${l.near?`<small class="trail-match" title="${esc(l.near)}">${l.manualLabel?'':l.ambiguous?tr('Possible · Near '):tr('Near ')}${esc(l.near)}</small>`:''}</span>
      <span class="leg-dist"><b>${f.dist(l.length,2)} ${f.km}</b><small>${l.kind==='lift'?'↑':'↓'} ${f.height(l.vertical)} ${f.m}</small></span>${icon(selectedRow?'up':'down',16)}</button>${extra}</div>`;
  }).join('');
  return `<div class="row"><h3>${tr("Timeline")}</h3><small>${duration(data.summary.moving)} ${tr('moving')}</small></div>${legRows}`;
}
