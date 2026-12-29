// Public website. Keep the tracker, geolocation, account and friend keys out
// of this entry point. Only public place and line IDs belong in these URLs.
import { $,esc } from './ui.js';
import { mark,icon } from './icons.js';
import { searchAreas,loadCatalog,KLINOVEC,AREAS,getLines,normalize } from './atlas.js';
import { reference } from './mountains.js';
import { SkiMap } from './map.js';
import { MapDetails } from './map-details.js';
import { drawStatusMarkers } from './map-status.js';
import { resortZone } from './sun-time.js';
import { tr,isCzech,setLanguage,userLocale,localCountry } from './locale.js';
import { currentOps,labels,operationsURL } from './weather.js';
import { symbol,flake,fetchWeather,freshWeather,condition } from './outlook.js';
import { fetchPublicOps,readDirectoryJSON } from './public-source.js';
import { discoverReport,europeanArea,hour,reportCount } from './discovery.js';
import { directory,matchesRow } from './resort-rows.js';
import { browseResorts } from './browse.js';

const key='openslopes.public.';
function read(name,fallback=null){
  try{return JSON.parse(localStorage.getItem(key+name))??fallback;}catch{return fallback;}
}
function save(name,value){
  try{localStorage.setItem(key+name,JSON.stringify(value));}catch{/* Optional on shared and private browsers. */}
}
const search=new URLSearchParams(location.search);
setLanguage(search.get('lang')||read('lang','system'));
const t=(en,cs)=>isCzech()?cs:en;
let imperial=read('imperial',false)===true;
let saved=read('saved',[]);
if(!Array.isArray(saved))saved=[];
let active,showingSaved=false,highlight=-1,matches=[],map;
const ok=Number.isFinite;
const dash='—';
const number=(n,dec=0)=>(n||0).toLocaleString(userLocale(),{maximumFractionDigits:dec,useGrouping:false});
const temp=(v,unit=false)=>ok(v)?number(Math.round(imperial?v*1.8+32:v))+'°'+(unit?(imperial?'F':'C'):''):dash;
const wind=v=>ok(v)?number(imperial?v/1.609344:v)+(imperial?' mph':' km/h'):dash;
const height=v=>ok(v)?number(imperial?v/.3048:v)+(imperial?' ft':' m'):dash;
const snow=v=>!ok(v)?dash:(v>0&&v<(imperial?.254:.1)?'<0'+t('.',',')+'1':number(imperial?v/2.54:v,1))+(imperial?' in':' cm');
const time=(n,opts={hour:'2-digit',minute:'2-digit',hourCycle:'h23'})=>ok(n)?
  new Intl.DateTimeFormat(userLocale(),{timeZone:resortZone(active.a.id),...opts}).format(n):dash;
const dated=n=>time(n,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const place=a=>[a.region,localCountry(a)].filter(Boolean).map(esc).join(' · ');
const link=(url,content,cls='')=>url?`<a target="_blank" rel="noopener noreferrer" href="${esc(url)}" class="${cls}">${content} ${glyph('external',15)}</a>`:'';
const paths={
  external:'<path d="M6 18 18 6M6 6h12v12"/>',
  wind:'<path d="M2 8h10a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-3-3M3 16h10a3 3 0 1 1-3 3"/>',
  flake,refresh:'<path d="M3 4v6h6M21 20v-6h-6M3 10a9 9 0 0 1 16-4M21 14a9 9 0 0 1-16 4"/>',
  sun:'<path d="M2 17h20M6 21h12M6 16a6 6 0 0 1 12 0M3 9l2 2m16-2-2 2M12 2v5m-3-3 3-3 3 3"/>',
  webcam:'<path d="M2 6h13v13H2zM15 10l7-4v12l-7-4"/>',
  globe:'<circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4" ry="10"/><path d="M2 12h20"/>'
};
function glyph(name,size=20){
  return paths[name]?`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`:icon(name,size);
}
const button=(id,label,body,attr='')=>`<button id="${id}" title="${label}" aria-label="${label}" ${attr}>${body}</button>`;
const opURL=()=>operationsURL[active.a.id]||reference(active.a).operations;
const cameraURL='https://klinovec.cz/zive-vysilani-webkamer/';
function fitSearch(){
  const q=$('#query');
  if(q)q.placeholder=q.clientWidth<228?t('Search','Hledat'):q.getAttribute('aria-label');
}
window.addEventListener('resize',fitSearch);
function header(){
  const hint=t('Search resorts, trails and lifts','Hledat areály, sjezdovky a vleky');
  $('#bar').innerHTML=`<a class="brand" href="./">${mark}OpenSlopes</a>
    <div id="find-tools"><div id="finder">${icon('search')}<input id="query" maxlength="100" type="search" autocomplete="off" placeholder="${hint}" aria-label="${hint}" role="combobox" aria-controls="matches" aria-autocomplete="list" aria-expanded="false"><kbd>/</kbd>
    <div class="popover" id="results" hidden><div id="list-caption"></div><div id="matches" role="listbox" aria-label="${hint}"></div></div></div>
    <a id="browse" href="?browse=1&amp;lang=${t('en','cs')}" aria-label="${t('Browse resorts','Procházet areály')}">${icon('mountain',19)}<span>${t('Browse resorts','Procházet areály')}</span><span>${t('Resorts','Areály')}</span></a></div>
    <div id="options">
    ${button('saved',t('Saved resorts','Uložené areály'),icon('heart',18)+`<span>${t('Saved','Uložené')}</span>`,'aria-expanded="false" aria-controls="results"')}
    ${button('units',imperial?t('Use Celsius','Přepnout na stupně Celsia'):t('Use Fahrenheit','Přepnout na stupně Fahrenheita'),imperial?'°F':'°C')}
    ${button('language',t('Čeština','English'),glyph('globe',17)+t('EN','CS'))}</div>`;
  const q=$('#query');
  fitSearch();
  q.addEventListener('focus',()=>suggest(q.value));
  q.addEventListener('click',()=>suggest(q.value));
  q.addEventListener('input',()=>suggest(q.value));
  q.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();hideResults();q.blur();}
    if(e.key==='Enter'&&matches.length&&!$('#results').hidden){
      e.preventDefault();const choice=matches[Math.max(0,highlight)];
      if(choice.row)goToRow(choice.row);else navigate(choice);
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    if($('#results').hidden)suggest(q.value);
    e.preventDefault();
    if(!matches.length)return;
    const step=e.key==='ArrowDown'?1:-1;
    highlight=(highlight<0?(step>0?0:matches.length-1):(highlight+step+matches.length)%matches.length);
    [...$('#matches').children].forEach((el,i)=>el.setAttribute('aria-selected',i===highlight));
    const pick=$('#matches').children[highlight];q.setAttribute('aria-activedescendant',pick.id);
    pick.scrollIntoView({block:'nearest'});
  });
}
function hideResults(){
  $('#results').hidden=true;
  $('#query').setAttribute('aria-expanded','false');
  $('#query').removeAttribute('aria-activedescendant');
  $('#saved').setAttribute('aria-expanded','false');
  showingSaved=false;
}
function goToRow(key){
  const row=active.rows.find(x=>x.key===key);
  if(!row)return;
  hideResults();
  $('#query').value='';$('#query').blur();
  select(key,'map');
  $('#trails').scrollIntoView({block:'center'});
  $('#map').focus({preventScroll:true});
}
// Reports and the map load independently. Keep the same buttons mounted
// when a late reply adds a status, including between pointerdown and click.
function reconcile(container,markup,key){
  const next=document.createElement('template');
  next.innerHTML=markup;
  const nodes=[...next.content.children];
  const old=new Map([...container.children].map(node=>[key(node),node]));
  nodes.forEach((newNode,i)=>{
    const current=old.get(key(newNode));
    if(current)old.delete(key(newNode));
    const node=current||newNode;
    if(current){
      if(current.innerHTML!==newNode.innerHTML)current.innerHTML=newNode.innerHTML;
      for(const attr of newNode.attributes){
        if(current.getAttribute(attr.name)!==attr.value)current.setAttribute(attr.name,attr.value);
      }
    }
    const before=container.children[i];
    if(node!==before)container.insertBefore(node,before||null);
  });
  for(const node of old.values())node.remove();
}
const searchKey=el=>el?.dataset.area||el?.dataset.hit;
function suggest(q='',favorites=false,update=false){
  const selected=update?searchKey($('#matches [aria-selected=true]')):null;
  showingSaved=favorites;highlight=-1;
  $('#query').removeAttribute('aria-activedescendant');
  matches=favorites?saved.map(id=>AREAS.get(id)).filter(Boolean):searchAreas(q,saved).slice(0,20);
  const term=normalize(q.trim());
  if(!favorites&&term&&active){
    const hits=active.rows.filter(r=>matchesRow(r,q)&&
      (term.length>1||String(r.ref).toLowerCase()===term)).sort((a,b)=>
        Number(normalize(String(b.ref))===term)-Number(normalize(String(a.ref))===term));
    const local=hits.slice(0,6).map(r=>({row:r.key,r}));
    if(matches[0]&&normalize(matches[0].title)===term)matches.splice(1,0,...local);
    else matches.unshift(...local);
  }
  $('#list-caption').textContent=favorites?(matches.length?t('Saved resorts','Uložené areály'):t('Use the heart beside a resort to save it here.','Oblíbený areál uložíte srdíčkem u jeho názvu.')):
    matches.length?(q?t('Search results','Výsledky hledání'):t('Explore resorts','Objevte areály')):t('No matches','Žádné výsledky');
  const markup=matches.map((a,i)=>a.row?`<button data-hit="${a.row}" id="choice-${i}" role="option" aria-selected="false">${badge(a.r)}<span class="hit">${esc(a.r.name)}<small>${esc(active.a.title)} · ${a.r.lift?t('Lift','Vlek'):t('Trail','Sjezdovka')}</small></span>${rowState(a.r)}</button>`:`<button id="choice-${i}" data-area="${a.id}" role="option" aria-selected="false">${icon('mountain',20)}<span>${esc(a.title)}<small>${place(a)}</small></span>${saved.includes(a.id)?icon('heart',17,true):''}</button>`).join('');
  reconcile($('#matches'),markup,searchKey);
  if(selected){
    highlight=matches.findIndex(item=>(item.row||item.id)===selected);
    const el=$('#matches').children[highlight];
    if(el){el.setAttribute('aria-selected','true');$('#query').setAttribute('aria-activedescendant',el.id);}
  }
  $('#results').hidden=false;$('#query').setAttribute('aria-expanded','true');
  $('#saved').setAttribute('aria-expanded',favorites);
}
function banner(){
  const {a}=active,kl=a.id===KLINOVEC;
  const title=a.title,has=saved.includes(a.id);
  document.title=title+' · '+t('Snow & weather','Sníh a počasí')+' · OpenSlopes';
  $('#cover').className=kl?'klinovec':'alpine';
  $('#cover').innerHTML=`<div class="identity"><div class="place">${icon('pin',16)}${place(a)}</div>
    <div class="title"><h1>${esc(title)}</h1>${button('heart',has?t('Remove from saved','Odebrat z uložených'):t('Save resort','Uložit areál'),icon('heart',20,has),'aria-pressed="'+has+'"')}</div>
    <div class="facts">${kl?`<span>${icon('peak',18)}${height(1244)}</span><span>${icon('route',17)}${imperial?'19.6 mi':t('31.5 km','31,5 km')}</span>`:''}<span>${icon('clock',16)}<time id="clock"></time></span></div></div>
    <div class="quick">${kl?link(cameraURL,glyph('webcam',17)+t('Webcams','Webkamery')):''}
    ${link(opURL(),t('Resort report','Hlášení areálu'))}</div>`;
  clock();
}
function clock(){
  if($('#clock'))$('#clock').textContent=time(Date.now(),{weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
}
const reading=(name,note,label,iconName)=>`<div class="reading"><span>${glyph(iconName,17)}${label}</span><strong>${name}</strong><small>${note}</small></div>`;
function current(){
  const {weather:w,weatherLoading,report}=active;
  const fresh=freshWeather(w,active.a);
  const source=fresh?time(w.model):w?time(w.model,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const status=weatherLoading?t('Checking weather…','Načítám počasí…'):t('Weather unavailable','Počasí není dostupné');
  const dir=ok(w?.direction)?(isCzech()?['S','SV','V','JV','J','JZ','Z','SZ']:['N','NE','E','SE','S','SW','W','NW'])[Math.round(w.direction/45)%8]:'';
  const reported=currentOps(report)&&ok(report.reportedDepth);
  $('#now').innerHTML=`<div id="current" class="${!fresh?'unavailable':''}">${w?symbol(w.code,w.day):glyph('cloud',48)}
    <div><div class="actual">${w?temp(w.temp,true):dash}</div>
    <b>${w?condition(w.code,isCzech()):status}</b>
    <small>${fresh?t('Feels like ','Pocitově ')+temp(w.feels):w?t('Last report · ','Poslední údaj · ')+source:''}</small></div></div>
    ${reading(fresh?wind(w.wind):dash,fresh?dir+' · '+t('Gusts ','Nárazy ')+wind(w.gusts):' ',t('Wind','Vítr'),'wind')}
    ${reading(fresh?snow(w.snow):dash,t('Next 24 hours','Příštích 24 hodin'),t('Snowfall','Sněžení'),'flake')}
    ${reported?reading(snow(report.reportedDepth),t('Resort report','Hlášení areálu'),t('Snow depth','Výška sněhu'),'layers'):
    reading(fresh?time(w.days[0].set):dash,t('Sunrise ','Východ ')+(fresh?time(w.days[0].rise):dash),t('Sunset','Západ'),'sun')}`;
}
function unavailableReport(){
  const {a,report,opsError:error,opsFailed}=active;
  const provider=error?.provider||report?.source;
  if(error?.code==='no-report')return {
    title:t('No current report','Bez aktuálního hlášení'),
    reason:t('LiftRadar has no current report for this resort. Check again later.',
      'LiftRadar pro tento areál nemá aktuální hlášení. Zkuste to později.')
  };
  if(report||error?.code==='report-expired'){
    const checked=error?.checkedAt??report?.issued;
    const updated=error?.updatedAt??(checked===report?.issued?report?.updatedAt:null);
    const reason=[];
    if(ok(checked))reason.push((provider==='LiftRadar'?t('LiftRadar checked ','Kontrola v LiftRadaru '):
      report?.retrievedOnly?t('Checked ','Ověřeno '):t('Published ','Vydáno '))+dated(checked));
    if(ok(updated))reason.push(t('Last change ','Poslední změna ')+dated(updated));
    const rule=provider==='LiftRadar'?
      t('We hide counts six hours after the last successful check or at local midnight, whichever comes first. The resort may still be open.',
        'Počty skrýváme šest hodin po posledním úspěšném ověření, nejpozději o místní půlnoci. Areál může být stále v provozu.'):
      t('Check the latest resort report before heading out.','Před cestou si ověřte aktuální hlášení areálu.');
    return {title:t('Report expired','Hlášení vypršelo'),dates:reason,reason:rule};
  }
  if(opsFailed||operationsURL[a.id])return {
    title:t('Live status unavailable','Aktuální stav není dostupný'),
    reason:error?.status===404?t('This report is missing. Check the resort website.',
      'Hlášení chybí. Podívejte se na web areálu.'):
      t('We couldn’t load the report. Check your internet access and try again later.',
        'Hlášení se nepodařilo načíst. Zkontrolujte připojení k internetu a zkuste to později.')
  };
  return {
    title:t('Map only · no live report','Pouze mapa · bez aktuálního hlášení'),
    reason:t('No matching report was found. Check the resort website for openings.',
      'Nenašli jsme odpovídající hlášení. Provoz si ověřte na webu areálu.')
  };
}
function totals(notice){
  const {a,report,opsLoading}=active;
  const live=currentOps(report);
  const entries=live?report.lines:active.rows;
  $('#openings').innerHTML=[false,true].map(lift=>{
    const list=entries.filter(x=>x.lift===lift);
    const summary=live&&report.totals?reportCount(report,lift):null;
    const total=summary?.total??(a.id===KLINOVEC?(lift?18:31):list.length);
    const count=summary?.open??list.filter(x=>x.state==='open').length;
    const name=lift?t('Lifts','Lanovky a vleky'):t('Trails','Sjezdovky');
    const missing=live&&!summary?Math.max(0,total-list.filter(r=>r.state!=='unknown').length):0;
    const known=live&&total>missing;
    const label=known?t('open','v provozu'):opsLoading?t('Checking…','Ověřuji…'):t('View list','Zobrazit');
    return `<button data-list="${lift?'lifts':'trails'}" class="opening" ${missing?'title="'+missing+t(' unreported',' bez hlášení')+'"':''}><span>${icon(lift?'lift':'route',17)}${name}${icon('right',15)}</span>
      <span class="value"><strong>${known?count:dash}</strong>${known||a.id===KLINOVEC?`<b>/ ${total}</b>`:''}<small>${label}</small></span>
      <span class="track"><i style="width:${known?100*count/total:0}%"></i></span>
      ${missing?`<small class="unknown-count">${missing}${t(' unreported',' bez hlášení')}</small>`:''}</button>`;
  }).join('');
  let box=$('#report-notice');
  if(!notice){box?.remove();return;}
  if(!box){
    box=document.createElement('div');box.id='report-notice';box.role='status';
    $('#summit').append(box);
  }
  const dates=(notice.dates||[]).map(d=>` <span>${esc(d)}</span>`).join('');
  box.innerHTML=`${icon('info',18)}<div><b>${esc(notice.title)}</b>${dates}<p>${esc(notice.reason)}</p></div>
    ${link(opURL(),t('Official report','Hlášení areálu'))}`;
}
function outlook(){
  const {a,weather:w,weatherLoading,weatherFailed,expanded}=active;
  const fresh=freshWeather(w,a),usable=fresh&&w.days.length;
  const label=t('Weather forecast','Předpověď počasí');
  const message=weatherLoading?t('Checking forecast…','Načítám předpověď…'):t('Forecast unavailable','Předpověď není dostupná');
  const info=fresh?[height(w.elevation),time(w.model)].join(' · '):w?t('Forecast expired','Předpověď vypršela'):message;
  const title=t('Refresh weather','Aktualizovat počasí');
  const showHour=expanded!=null&&usable;
  $('#outlook').innerHTML=`<div class="section-head">
    <div class="forecast-heading"><h2 id="outlook-title">${label}</h2>
      ${usable?button('hourly-toggle',t('Hourly forecast','Hodinová předpověď'),icon('clock',15)+t('Hourly','Po hodinách'),'aria-expanded="'+showHour+'" aria-controls="hours"'):''}</div>
    <div class="byline"><span>${info}</span> <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>
      ${button('weather-refresh',title,glyph('refresh',16),weatherLoading?'disabled':'')}</div></div>
    ${weatherFailed&&fresh?`<div class="note">${t('Refresh failed. Showing the last forecast.','Aktualizace se nezdařila. Zobrazuji poslední předpověď.')}</div>`:''}
    ${usable?`<div class="week">${w.days.map((d,i)=>`<button data-day="${i}" aria-expanded="${expanded===i}" aria-controls="hours" title="${t('Hourly forecast','Hodinová předpověď')} · ${d.date}">
        <span class="date">${i?time(d.time,{weekday:'short'}):t('Today','Dnes')}<small>${time(d.time,{day:'numeric',month:'short'})}</small></span>
        <span class="weather-icon">${symbol(d.code)}<span>${condition(d.code,isCzech())}</span></span>
        <span class="range">${temp(d.max)} <span>${temp(d.min)}</span></span>
        <span class="snow ${d.snow>0?'snowfall':''}">${glyph('flake',14)}${snow(d.snow)}</span>
        ${icon('down',15)}
      </button>`).join('')}</div>
      <div id="hours" ${showHour?'':'hidden'}>${showHour?hourly(w,expanded):''}</div>`:
    weatherLoading?'<div class="skeleton"></div>':`<div class="empty">${glyph('cloud',28)}${t('Couldn’t load the latest mountain weather.','Aktuální počasí na horách nelze načíst.')} <button id="weather-retry">${t('Try again','Zkusit znovu')}</button></div>`}`;
}
function hourly(w,i){
  const d=w.days[i],rows=w.hours.filter(h=>h.date===d.date);
  const local=t('Resort time','Místní čas');
  return `<div class="hour-date"><strong>${time(d.time,{weekday:'long',day:'numeric',month:'short'})}</strong>
    <span>${glyph('sun',17)}${time(d.rise)} – ${time(d.set)}</span>
    <span>${glyph('wind',17)}${t('Max. wind','Max. vítr')} ${wind(d.wind)}</span>
    ${button('hide-hours',tr('Close'),icon('close',18))}</div>
    <div class="hours" tabindex="0"><table><thead><tr><th>${local}</th>${rows.map(h=>`<th class="${h.time<=Date.now()&&h.time+3600000>Date.now()?'this-hour':''}">${time(h.time)}</th>`).join('')}</tr></thead>
    <tbody>${[
      [t('Temperature','Teplota'),h=>symbol(h.code,h.day)+temp(h.temp)],
      [t('Snowfall','Sněžení'),h=>snow(h.snow)],
      [t('Wind','Vítr'),h=>wind(h.wind)],
      [t('Gusts','Nárazy'),h=>wind(h.gusts)],
      [t('Freezing level','Hranice mrazu'),h=>height(h.freeze)]
    ].map(([label,cell])=>`<tr><th scope="row">${label}</th>${rows.map(h=>`<td>${cell(h)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function openDay(i){
  active.expanded=active.expanded===i?null:i;
  outlook();
  const day=$('[data-day="'+i+'"]');
  day?.focus({preventScroll:true});
  if(active.expanded==null)return;
  const table=$('.hours'),now=$('.this-hour');
  if(now)table.scrollLeft=Math.max(0,now.offsetLeft-table.querySelector('th').offsetWidth-24);
  if($('#hours').getBoundingClientRect().bottom>innerHeight)$('#hours').scrollIntoView({block:'nearest'});
}
function overview(){
  const {a}=active;
  $('#report').innerHTML=`<div id="status-head"><h2 id="report-title">${t('Trails & lifts','Sjezdovky a vleky')}</h2>
    ${operationsURL[a.id]?button('ops-refresh',t('Refresh status','Aktualizovat stav'),glyph('refresh',17)):''}</div>
    <div id="providers" hidden></div>
    <div id="tabs"></div>
    <div class="filters"><label for="filter">${icon('search',17)}<input type="search" autocomplete="off" id="filter" placeholder="${t('Name or number','Název nebo číslo')}" aria-label="${t('Filter by name or number','Hledat název či číslo')}"></label><label id="open-label"><input type="checkbox" id="only-open">${t('Open only','Jen v provozu')}</label></div>
    <div id="rows" tabindex="0" role="region" aria-labelledby="report-title"></div>`;
  $('#filter').value=active.query;
  $('#filter').oninput=e=>{active.query=e.target.value;list(true);};
  $('#only-open').onchange=e=>{active.onlyOpen=e.target.checked;list(true);};
  status();
}
function status(){
  const {report,opsLoading,opsFailed,a}=active;
  const live=currentOps(report);
  const notice=!live&&!opsLoading?unavailableReport():null;
  const url=opURL(),linkText=t('Official report','Hlášení areálu');
  const radar=live&&report.source==='LiftRadar';
  const label=opsFailed?t('Last check ','Poslední kontrola '):report?.retrievedOnly?t('Checked ','Ověřeno '):t('Published ','Vydáno ');
  const info=live?label+(radar?dated(report.issued):time(report.issued)):
    opsLoading?t('Checking available reports…','Hledám dostupná hlášení…'):notice.title;
  const checked=$('#checked')||document.createElement('div');
  checked.id='checked';
  if(radar){
    const changed=ok(report.updatedAt)?`<span>${t('Last change ','Poslední změna ')}<time datetime="${new Date(report.updatedAt).toISOString()}">${dated(report.updatedAt)}</time></span>`:'';
    checked.innerHTML=`<div><span class="valid">LiftRadar · ${info}</span> ${changed}</div> ${link(url,linkText)}`;
    $('#summit').append(checked);
  }else{
    checked.innerHTML=`<span class="${live?'valid':''}">${info}</span> ${link(url,linkText)}`;
    $('#providers').before(checked);
  }
  const credits=live&&Array.isArray(report.credits)?report.credits.filter(x=>/^https:\/\//.test(x?.url)):[];
  $('#providers').hidden=!credits.length;
  $('#providers').innerHTML=credits.length?`<span>${t('Report for ','Hlášení pro ')}${esc(report.reportName||a.title)}</span> ${credits.map(x=>link(x.url,esc(x.name))).join(' ')}`:'';
  if($('#ops-refresh'))$('#ops-refresh').disabled=opsLoading;
  if(!live)active.onlyOpen=false;
  $('#open-label').hidden=!live;
  $('#only-open').checked=active.onlyOpen;
  list(false);
  picked();
  totals(notice);
  current();
}
function rowState(row){
  const r=row.report;
  const live=currentOps(active.report);
  return live&&(r||!active.report.totals)?`<span class="state ${r?.state||'unknown'}">${tr(labels[r?.state]||labels.unknown)}</span>`:'';
}
function badge(r){
  const text=r.ref||'';
  return `<span class="ref ${r.lift?'chair':''}" style="--level:${r.color||'#60748a'}">${r.lift?icon('lift',15):''}${esc(text)||(!r.lift?icon('route',14):'')}</span>`;
}
function rowLength(r){
  return ok(r.length)?height(r.length):'';
}
function list(reset){
  const {rows,lifts,query,selected,report}=active;
  const summaryOnly=currentOps(report)&&report.totals&&!rows.some(r=>r.lift===lifts&&r.report&&r.report.state!=='unknown');
  if(summaryOnly)active.onlyOpen=$('#only-open').checked=false;
  $('#open-label').hidden=!currentOps(report)||!!summaryOnly;
  const {onlyOpen}=active;
  const tab=(v,title)=>`<button data-tab="${v?'lifts':'trails'}" aria-pressed="${v===lifts}">${title} <span>${rows.filter(r=>r.lift===v).length}</span></button>`;
  $('#tabs').innerHTML=tab(false,t('Trails','Sjezdovky'))+tab(true,t('Lifts','Lanovky a vleky'));
  const items=rows.filter(r=>r.lift===lifts&&(!onlyOpen||r.report?.state==='open')&&matchesRow(r,query));
  const box=$('#rows'),prev=reset?0:box.scrollTop;
  const msg=active.linesLoading&&!rows.length?t('Loading trails…','Načítám trasy…'):
    active.mapFailed&&!rows.length?t('Map data unavailable','Mapová data nejsou k dispozici'):
      onlyOpen&&!query?t('None reported open','Nic není hlášeno v provozu'):t('No matching entries','Nic neodpovídá filtru');
  const markup=items.map(r=>`<button class="row" data-row="${r.key}" aria-pressed="${selected===r.key}">
      ${badge(r)}<span class="row-name">${esc(r.name)}<small>${rowLength(r)}${r.report?.groomed?' · '+tr('Groomed'):''}</small></span>
      ${rowState(r)}${icon('right',16)}</button>`).join('')||`<div class="empty">${msg}</div>`;
  const message=summaryOnly?`<p class="totals-note">${t('Map entries only. Individual statuses are unavailable.','Pouze položky z mapy. Jednotlivé stavy nejsou dostupné.')}</p>`:'';
  reconcile(box,message+markup,el=>el.dataset.row||(el.classList.contains('totals-note')?'totals':'empty'));
  box.scrollTop=prev;
}
function switchTab(lifts,focus){
  active.lifts=lifts;active.query='';active.onlyOpen=false;
  $('#only-open').checked=false;$('#filter').value='';
  list(true);
  if(focus){
    $('#report').scrollIntoView({block:'start'});
    $('#tabs [aria-pressed=true]').focus({preventScroll:true});
  }
}
function select(key,origin){
  const row=active.rows.find(x=>x.key===key);
  active.selected=row?.key;
  // A list selection should reveal a trail even if its layer was hidden.
  if(row?.selection&&active.mapReady){
    const layer=row.lift?'lifts':'runs';
    if(!map.layers[layer]){map.toggle(layer);syncLayers();}
  }
  if(row&&origin==='map'){
    switchTab(row.lift,false);
    const el=$('#rows [aria-pressed=true]');
    if(el)$('#rows').scrollTop+=el.getBoundingClientRect().top-$('#rows').getBoundingClientRect().top-32;
  }else{
    for(const el of document.querySelectorAll('.row'))el.setAttribute('aria-pressed',el.dataset.row===key);
  }
  if(active.mapReady)map.select(row?.selection||null);
  picked();
  if(row&&origin==='list')$('#trails').scrollIntoView({block:'nearest'});
}
function picked(){
  const box=$('#picked'),row=active.rows.find(x=>x.key===active.selected);
  syncLayers();
  if(!row){
    const grades=active.a.scheme==='europe'?['easy','intermediate','advanced']:['novice','easy','advanced'];
    const runs=map.layers.runs?grades.map((v,i)=>`<span class="${v}">${[t('Easy','Lehké'),t('Intermediate','Střední'),t('Advanced','Těžké')][i]}</span>`).join(''):'';
    const lifts=map.layers.lifts?`<span class="dash">${t('Lift','Vlek')}</span>`:'';
    const states=map.layers.status&&currentOps(active.report)?
      new Set(active.lines.filter(l=>map.layers[l.lift?'lifts':'runs']).map(l=>active.byLine[l.id]?.state)) : new Set();
    const markers=['open','closed','hold','scheduled'].filter(s=>states.has(s)).map(s=>
      `<span class="marker-key ${s}">${tr(labels[s])}</span>`).join('');
    box.innerHTML=`<div class="legend">${runs}${lifts}${markers}</div>`;
    box.hidden=!runs&&!lifts;
    return;
  }
  box.hidden=false;
  const spec=row.spec;
  const details=[rowLength(row),spec?.drop?height(spec.drop)+t(' descent',' převýšení'):'',
    spec?.capacity?spec.capacity+t(' people/h',' osob/h'):'',spec?.night?t('Night skiing','Večerní lyžování'):'',
    row.report?.hours&&row.report.hours!=='Night skiing available'?esc(row.report.hours):'',
    !row.selection?t('Route not mapped','Trasa není zmapovaná'):row.boundary?t('Area outline','Obrys plochy'):''];
  box.innerHTML=`${badge(row)}<div><b>${esc(row.name)}</b> ${rowState(row)}<small>${details.filter(Boolean).join(' · ')}</small></div>
    ${button('clear-line',t('Show entire resort','Zobrazit celý areál'),icon('close'))}`;
}
function layerMenu(){
  const rows=[
    ['runs',t('Trails','Sjezdovky')],['lifts',t('Lifts','Lanovky a vleky')],
    ['status',t('Live status','Aktuální stav')],['labels',t('Labels','Popisky')],
    ['details',t('Local details','Místní detaily')],
    ...(map.grid?[['relief',t('Shaded terrain','Stínování terénu')],['contours',t('Contours','Vrstevnice')]]:[])
  ];
  return button('layers',t('Map layers','Vrstvy mapy'),icon('layers',17)+`<span>${t('Layers','Vrstvy')}</span>`,
    'aria-controls="layer-panel" aria-expanded="false"')+
    `<section id="layer-panel" aria-labelledby="layers" hidden>${rows.map(([key,title])=>
      `<label><input type="checkbox" data-layer="${key}">${title}</label>`).join('')}
      <small>${map.tilt?t('Switch to 2D for local details.','Místní detaily se zobrazí ve 2D.'):
        t('Zoom in for paths and places where available.','Přiblížením zobrazíte dostupné cesty a místa.')}</small></section>`;
}
function syncLayers(){
  const panel=$('#layer-panel');
  if(!panel)return;
  for(const control of panel.querySelectorAll('input')){
    const key=control.dataset.layer;
    control.checked=!!map.layers[key];
    control.disabled=(key==='details'&&map.tilt)||(key==='contours'&&!map.layers.relief)||
      (key==='status'&&(!currentOps(active.report)||!Object.values(active.byLine).some(r=>r.state!=='unknown')));
  }
}
function showLayers(visible){
  const panel=$('#layer-panel');
  if(!panel)return;
  panel.hidden=!visible;
  $('#layers').setAttribute('aria-expanded',String(visible));
}
function mapUI(){
  const {a,mapReady,mapFailed}=active;
  const full=$('#trails').classList.contains('large-map');
  $('#map-titlebar').innerHTML=`<h2 id="map-title">${t('Trail map','Mapa areálu')}</h2>
    <div>${mapReady?layerMenu():''}
    ${mapReady&&map.hasAerial?button('aerial',t('Aerial photography','Letecký snímek'),icon('camera',16)+t('Aerial','Ortofoto'),'aria-pressed="'+map.layers.aerial+'"'):''}
    ${mapReady&&map.grid?button('tilt',t('Tilt terrain','Naklonit terén'),'3D','aria-pressed="'+map.tilt+'"'):''}
    ${button('full',full?t('Exit large map','Zmenšit mapu'):t('Expand map','Zvětšit mapu'),icon(full?'close':'fit',17),'aria-pressed="'+full+'"')}</div>`;
  syncLayers();
  $('#controls').innerHTML=mapReady?`<div class="tool-group">
    ${button('plus',t('Zoom in','Přiblížit'),icon('plus'))}${button('minus',t('Zoom out','Oddálit'),icon('minus'))}
    ${button('fit',t('Show entire resort','Zobrazit celý areál'),icon('locate',19))}</div>`:'';
  $('#map').setAttribute('aria-label',t('Trail map. Pan with arrows, zoom with plus and minus, or press Home to refit.','Mapa sjezdovek. Posouvejte šipkami, přibližujte pomocí plus a minus, obnovte pohled klávesou Home.'));
  $('#map-loading').hidden=mapReady;
  $('#map-loading').innerHTML=mapFailed?`${t('Map unavailable','Mapa není dostupná')} ${link(reference(a).map,t('Resort map','Mapa areálu'))}<button id="map-retry">${t('Retry','Zkusit znovu')}</button>`:t('Loading trail map…','Načítám mapu…');
}
function mapSize(toggle){
  $('#trails').classList.toggle('large-map',toggle);
  document.body.classList.toggle('map-expanded',toggle);
  if('inert' in document.body)for(const id of ['mast','summit','outlook','report','plan','footer'])$('#'+id).inert=toggle;
  mapUI();
  $('#full').focus({preventScroll:true});
  map.resize();map.fit();
}
function createMap(){
  const el=$('#map');
  $('#map-titlebar').addEventListener('change',e=>{
    const key=e.target.dataset.layer;
    if(!key||!Object.hasOwn(map.layers,key))return;
    const selected=map.selected;
    if(key==='status'){
      map.layers.status=e.target.checked;map.schedule();
    }else map.toggle(key);
    if(selected&&!map.selected)select(null,'layer');
    else picked();
    if(key==='relief'){
      mapUI();showLayers(true);
      $('#layer-panel [data-layer=relief]').focus({preventScroll:true});
    }
  });
  // Normal scrolling passes over the embedded map. Zoom with the buttons,
  // keyboard, Ctrl + wheel, or the expanded map.
  el.addEventListener('wheel',e=>{
    if(!e.ctrlKey&&!e.metaKey&&!document.body.classList.contains('map-expanded'))e.stopImmediatePropagation();
  },{capture:true,passive:true});
  map=new SkiMap(el,l=>{
    const row=l&&active.rows.find(x=>x.sections.includes(l));
    select(row?.key,'map');
  });
  map.altitude=height;
  map.layers.status=true;
  const hasStatus=()=>active?.mapReady&&map.area===active.a&&map.layers.status&&currentOps(active.report);
  map.operations=line=>hasStatus()?active.byLine[line.id]:null;
  map.features.push(new MapDetails(map),{paint(ctx){
    if(hasStatus())drawStatusMarkers(ctx,map,active.byLine);
  }});
}
async function aerial(){
  const s=active;
  const el=$('#aerial');el.disabled=true;
  try{
    if(!map.layers.aerial&&!(await map.loadAerial()))return;
    if(s!==active)return;
    map.toggle('aerial');mapUI();
  }catch{if(s===active)el.textContent=t('Retry aerial','Zkusit znovu');}
  finally{el.disabled=false;}
}
function plan(){
  const {a}=active,ref=reference(a);
  const links=[
    [ref.map,t('Official trail map','Oficiální mapa')],
    [ref.passSite,t('Ski passes','Skipasy')]
  ];
  if(a.id===KLINOVEC)links.push(
    ['https://klinovec.cz/kde-nas-najdete/',t('Directions & parking','Doprava a parkování')],
    ['https://klinovec.cz/skibus/',t('Ski bus','Skibus')],
    ['https://klinovec.cz/lyzarska-skola/',t('Ski school','Lyžařská škola')]);
  $('#plan').innerHTML=links.some(r=>r[0])?`<h2>${t('Plan your visit','Naplánujte si návštěvu')}</h2><nav>${links.map(([href,title])=>link(href,title)).join('')}</nav>`:'';
  footer();
}
function footer(){
  $('#footer').innerHTML=`<div>${mark}OpenSlopes</div>
    <div>${link('https://open-meteo.com/',t('Weather by Open-Meteo','Počasí od Open-Meteo'))}
    <a target="_blank" rel="noopener" href="./assets/NOTICES.txt">${t('Data credits','Zdroje dat')}</a>
    <a href="./privacy.html${t('','#cs')}">${t('Privacy policy','Ochrana soukromí')}</a>
    ${link('https://github.com/Sh1gure/OpenSlopes',t('Source on GitHub','Zdrojový kód na GitHubu'))}
    <a href="./tracker.html">${t('Open tracker','Otevřít záznamník')} ${icon('arrow',15)}</a></div>`;
}

function rebuild(s){
  const next=directory(s.a,s.lines,s.report);
  if(s.selected&&!next.rows.some(r=>r.key===s.selected&&r.name===s.rows.find(x=>x.key===s.selected)?.name)){
    s.selected=null;
    if(s.mapReady)map.select(null);
  }
  Object.assign(s,next);
  status();map.schedule();
  if(!$('#results').hidden&&!showingSaved&&$('#query').value)suggest($('#query').value,false,true);
}
async function loadMap(s){
  s.linesLoading=true;s.mapFailed=false;mapUI();
  try{
    const lines=await getLines(s.a);
    if(active!==s)return;
    s.lines=lines;
    s.linesLoading=false;
    rebuild(s);
    if(!await map.setSource(s.a)||s!==active)return;
    s.mapReady=true;
    map.setInset(0,20);
    if(s.selected)map.select(s.rows.find(x=>x.key===s.selected)?.selection||null);
  }catch(error){
    if(s!==active)return;
    s.mapFailed=true;s.linesLoading=false;
  }
  mapUI();list(false);
}
function stored(id,type){
  const cache=read(type,[]);
  return Array.isArray(cache)?cache.find(x=>x?.area===id):null;
}
function put(type,data){
  const previous=read(type,[]);
  save(type,[data,...(Array.isArray(previous)?previous:[]).filter(x=>x?.area!==data.area)].slice(0,8));
}
async function refreshWeather(s){
  if(s.weatherLoading||active!==s)return;
  s.weatherLoading=true;s.weatherFailed=false;
  current();outlook();
  try{
    const result=await fetchWeather(s.a,s.controller.signal);
    if(active!==s)return;
    if(freshWeather(s.weather,s.a)&&result.model<s.weather.model)throw Error('Older forecast');
    if(result.days[0]?.date!==s.weather?.days[0]?.date)s.expanded=null;
    s.weather=result;s.wasFresh=freshWeather(s.weather,s.a);scheduleExpiry(s);
    put('forecasts',result);
  }catch{s.weatherFailed=true;}
  if(s!==active)return;
  s.weatherLoading=false;s.checkedWeather=Date.now();
  current();outlook();
}
async function refreshReport(s){
  const direct=operationsURL[s.a.id];
  if(s.opsLoading||s!==active||(!direct&&!europeanArea(s.a)))return;
  s.opsLoading=true;s.opsFailed=false;s.opsError=null;
  status();
  try{
    const result=direct?await fetchPublicOps(s.a.id,s.controller.signal):
      await discoverReport(s.a,readDirectoryJSON,s.controller.signal,true);
    if(active!==s)return;
    if(!result){
      s.opsLoading=false;s.checkedReport=Date.now();
      status();return;
    }
    if(currentOps(s.report)&&(!currentOps(result)||result.issued<s.report.issued))throw Error('Older report');
    s.report=result;s.wasLive=currentOps(s.report);scheduleExpiry(s);
    put('reports',result);
  }catch(error){
    s.opsFailed=true;s.opsError=error;
    if((error.code==='report-expired'||error.code==='no-report')&&active===s){
      if(s.report?.source==='LiftRadar'){
        if(error.checkedAt===s.report.issued)error.updatedAt=s.report.updatedAt;
        s.report=null;s.wasLive=false;
        const reports=read('reports',[]);
        if(Array.isArray(reports))save('reports',reports.filter(r=>r?.area!==s.a.id));
      }
    }
  }
  if(s!==active)return;
  s.opsLoading=false;s.checkedReport=Date.now();
  rebuild(s);
}
// Don't relabel a cached table as freshly checked. Hide expired status before
// attempting another network request, also on return from a suspended tab.
function scheduleExpiry(s){
  clearTimeout(s.timer);
  const now=Date.now(),until=[s.report?.expires,(s.weather?.at??0)+1800000,(s.weather?.model??0)+3600000].filter(x=>x>now);
  if(until.length)s.timer=setTimeout(()=>{if(s===active){tick();scheduleExpiry(s);}},Math.min(7200000,Math.min(...until)-now+10));
}
function tick(force=false){
  if(!active||document.hidden)return;
  clock();
  const s=active,now=Date.now();
  const wf=freshWeather(s.weather,s.a,now),rf=currentOps(s.report,now);
  if(!rf&&s.wasLive)rebuild(s);
  if(!wf&&s.wasFresh){current();outlook();}
  s.wasLive=rf;s.wasFresh=wf;
  if(force||now-s.checkedWeather>(wf?600000:60000))refreshWeather(s);
  const interval=s.report?.source==='LiftRadar'&&rf?hour:rf?300000:60000;
  if(force||now-s.checkedReport>interval||rf&&s.report.refreshAt<=now&&s.checkedReport<s.report.refreshAt)refreshReport(s);
}
function draw(){
  header();banner();current();outlook();overview();mapUI();plan();
  map.schedule();
}
function open(a){
  clearTimeout(active?.timer);active?.controller.abort();
  const w=stored(a.id,'forecasts'),r=stored(a.id,'reports');
  const weather=w&&Array.isArray(w.days)&&Array.isArray(w.hours)&&Date.now()-w.at<86400000?w:null;
  const report=r&&Array.isArray(r.lines)?r:null;
  const s=active={a,weather,report,controller:new AbortController(),lines:[],linesLoading:true,
    checkedReport:report?.issued||0,checkedWeather:weather?.at||0,
    wasLive:currentOps(report),wasFresh:freshWeather(weather,a),expanded:null,lifts:false,onlyOpen:false,query:'',
    ...directory(a,[],report)};
  map.ticket++;map.layers.aerial=false;map.tilt=false;
  draw();tick();scheduleExpiry(s);
  void loadMap(s);
  save('recent',a.id);
}
function navigate(a){
  if(!a)return;
  const url=new URL(location.href);
  url.searchParams.set('resort',a.id===KLINOVEC?'klinovec':a.id);
  url.hash='';
  history.pushState(null,'',url);
  hideResults();open(a);window.scrollTo(0,0);
}
function fromURL(){
  const q=new URLSearchParams(location.search).get('resort')?.trim();
  if(!q)return AREAS.get(read('recent'))||AREAS.get(KLINOVEC);
  return AREAS.get(q)||searchAreas(q.slice(0,100))[0]||AREAS.get(KLINOVEC);
}
function invitation(){
  if(!location.hash.startsWith('#OS2.'))return false;
  location.replace('./tracker.html'+location.hash);
  return true;
}
async function start(){
  if(invitation())return;
  $('#cover').className='klinovec';
  $('#cover').textContent=t('Loading resort…','Načítám areál…');
  header();
  try{await loadCatalog();}catch{
    $('#problem').hidden=false;
    $('#problem').innerHTML=t('Unable to load resort data.','Data areálu se nepodařilo načíst.')+' <a href="">'+t('Reload','Obnovit')+'</a>';
    $('#cover').textContent='OpenSlopes';
    return;
  }
  saved=saved.filter(id=>AREAS.has(id));
  if(search.get('browse')==='1'){
    footer();
    browseResorts({read,save,saved,reconcile,glyph});
    return;
  }
  createMap();
  open(fromURL());
  // The initial URL may be bare. Remember its resort for Back without
  // exposing browser preferences. Add an ID for a returning non-default resort.
  const currentURL=new URL(location.href);
  if(!currentURL.searchParams.get('resort')&&active.a.id!==KLINOVEC)currentURL.searchParams.set('resort',active.a.id);
  history.replaceState({area:active.a.id},'',currentURL);
  addEventListener('hashchange',invitation);
  addEventListener('popstate',e=>{if(!invitation())open(AREAS.get(e.state?.area)||fromURL());});
  setInterval(()=>tick(),30000);
  document.addEventListener('visibilitychange',()=>tick());
  addEventListener('pageshow',()=>tick());
  addEventListener('online',()=>tick(true));
}
document.addEventListener('keydown',e=>{
  if(!active)return;
  if(e.key==='Escape'){
    if($('#layer-panel:not([hidden])')){
      showLayers(false);$('#layers').focus({preventScroll:true});return;
    }
    if(document.body.classList.contains('map-expanded'))mapSize(false);
    hideResults();
  }
  if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&e.target.tagName!=='INPUT'&&!document.body.classList.contains('map-expanded')){
    e.preventDefault();$('#query').focus();$('#query').select();
  }
});
function outside(e){
  if(!e.target.closest('#finder,#saved')&&$('#results'))hideResults();
  if(!e.target.closest('#layers,#layer-panel')&&$('#layer-panel:not([hidden])'))showLayers(false);
}
document.addEventListener('pointerdown',outside);
document.addEventListener('focusin',outside);
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||!active)return;
  const d=b.dataset,s=active;
  if(d.hit)return goToRow(d.hit);
  if(d.area)return navigate(AREAS.get(d.area));
  if(d.day!=null)return openDay(+d.day);
  if(d.list||d.tab)return switchTab((d.list||d.tab)==='lifts',!!d.list);
  if(d.row)return select(s.selected===d.row?null:d.row,'list');
  switch(b.id){
    case 'saved':
      if(showingSaved)hideResults();
      else{$('#query').value='';suggest('',true);}
      break;
    case 'language':{
      const lang=t('cs','en');setLanguage(lang);save('lang',lang);
      const url=new URL(location.href);if(url.searchParams.has('lang')){url.searchParams.set('lang',lang);history.replaceState(history.state,'',url);}
      draw();break;
    }
    case 'units':imperial=!imperial;save('imperial',imperial);draw();break;
    case 'heart':
      saved=saved.includes(s.a.id)?saved.filter(id=>id!==s.a.id):[s.a.id,...saved];
      save('saved',saved);banner();$('#heart').focus({preventScroll:true});break;
    case 'weather-retry':case 'weather-refresh':refreshWeather(s);break;
    case 'ops-refresh':refreshReport(s);break;
    case 'hourly-toggle':openDay(s.expanded??0);break;
    case 'hide-hours':openDay(s.expanded);break;
    case 'clear-line':case 'fit':select(null);break;
    case 'layers':showLayers($('#layer-panel').hidden);break;
    case 'plus':map.zoom(1.45);break;
    case 'minus':map.zoom(1/1.45);break;
    case 'tilt':map.toggle('tilt');mapUI();break;
    case 'full':mapSize(!document.body.classList.contains('map-expanded'));break;
    case 'aerial':aerial();break;
    case 'map-retry':loadMap(s);break;
  }
});
void start();
