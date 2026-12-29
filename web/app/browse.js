import { $,esc } from './ui.js';
import { mark,icon } from './icons.js';
import { AREAS,KLINOVEC,normalize } from './atlas.js';
import { counted,isCzech,localCountry,userLocale } from './locale.js';
import { localClock,resortZone } from './sun-time.js';
import { currentOps } from './weather.js';
import { europeanArea } from './discovery.js';
import { BrowseReports } from './browse-reports.js';

const t=(en,cs)=>isCzech()?cs:en;
const lang=()=>t('en','cs');
const countryKey=a=>a.iso||'ZZ';
const countryName=a=>localCountry(a)||t('Unspecified','Neuvedeno');
const resortLink=id=>'?resort='+(id===KLINOVEC?'klinovec':id)+'&amp;lang='+lang();
const flag=iso=>iso?String.fromCodePoint(...[...iso].map(s=>s.charCodeAt(0)+127397)):icon('mountain',21);
const pageSize=40;
const terms=s=>normalize(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const link=({name,url})=>`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)}</a>`;

function row(a,entry,expired,saved,checking){
  const valid=currentOps(entry?.feed);
  const known=valid&&(!entry.preview||!!entry.trails);
  const {trails,lifts}=known?entry:{};
  const reason=expired&&!valid?t('Report expired','Hlášení vypršelo'):!known&&(checking||valid)?t('Checking…','Ověřuji…'):
    lifts?t('Lifts only','Jen vleky'):t('No report','Bez hlášení');
  const area=[a.region,countryName(a)].filter(Boolean).join(' · ');
  const ratio=pair=>`<b>${pair.open}</b> / ${pair.total}`;
  const scope=known&&entry.feed.reportName&&entry.feed.reportName!==a.title?entry.feed.reportName:'';
  const zone=resortZone(a.id);
  const time=known?localClock(entry.feed.issued,zone).time:'';
  const changed=known&&Number.isFinite(entry.feed.updatedAt)?new Date(entry.feed.updatedAt):null;
  const change=changed?`<small class="last-change">${t('Last change ','Poslední změna ')}<time datetime="${changed.toISOString()}">${changed.toLocaleString(userLocale(),{
    timeZone:zone,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  })}</time></small>`:'';
  const star=saved.includes(a.id)?icon('heart',15,true):'';
  return `<a data-resort="${a.id}" href="${resortLink(a.id)}">
    <span class="resort-place"><span aria-hidden="true" class="country-flag">${flag(a.iso)}</span><span>
      <strong>${esc(a.title)} ${star}</strong><small>${esc(area)}</small></span></span>
    <span class="trail-count">${trails?`<span>${ratio(trails)}</span><i><i style="width:${100*trails.open/trails.total}%"></i></i>`:`<small>${reason}</small>`}</span>
    <span class="lift-count">${lifts?ratio(lifts):'—'}</span>
    <span class="check-time">${known?`<span><span class="check-label">${t('Checked ','Ověřeno ')}</span><time datetime="${new Date(entry.feed.issued).toISOString()}">${time}</time><small class="report-name"> · ${esc(scope||entry.feed.source)}</small></span> ${change}`:'—'}</span>
    ${icon('right',17)}</a>`;
}

export function browseResorts({read,save,saved,reconcile,glyph}){
  const areas=[...AREAS.values()];
  const byName=new Intl.Collator(userLocale(),{sensitivity:'base',numeric:true});
  const countries=new Map(areas.map(a=>[countryKey(a),countryName(a)]));
  const options=[...countries].sort((a,b)=>byName.compare(a[1],b[1]));
  const keys=new Map(areas.map(a=>[a.id,terms(a.search+' '+countryName(a))]));
  const recent=AREAS.get(read('recent'))||AREAS.get(KLINOVEC);
  const url=new URL(location.href),state=history.state||{};
  const title=t('Browse resorts','Procházet areály');
  const placeholder=t('Search resorts or regions','Hledat areál nebo oblast');
  document.title=title+' · OpenSlopes';
  document.body.classList.add('browsing');
  $('#bar').innerHTML=`<a class="brand" href="./">${mark}OpenSlopes</a>
    <div id="options"><a class="return-resort" href="${resortLink(recent.id)}">${icon('back',17)}<span>${esc(recent.title)}</span></a>
      <button id="language" aria-label="${t('Čeština','English')}">${glyph('globe',17)}${t('EN','CS')}</button></div>`;
  $('#content').innerHTML=`<section class="browse-head"><h1>${title}</h1>
    <p>${t('Compare open trails and lifts.','Porovnejte otevřené sjezdovky a vleky.')}</p></section>
    <section class="browse-body" aria-label="${title}">
      <div class="browse-controls">
        <label class="browse-field">${icon('search',19)}<input type="search" autocomplete="off" id="browse-query" aria-label="${placeholder}" placeholder="${placeholder}" maxlength="100"></label>
        <label class="browse-field">${glyph('globe',18)}<select id="browse-country" aria-label="${t('Country','Země')}">
        <option value="">${t('All countries','Všechny země')}</option>${options.map(([iso,name])=>`<option value="${iso}">${esc(name)}</option>`).join('')}</select>${icon('down',16)}</label>
        <label class="live-filter"><input type="checkbox" id="browse-live"><span>${t('Live trail status only','Jen s aktuálním stavem sjezdovek')}</span></label>
      </div>
      <div class="browse-sort">
        <span id="browse-total" role="status"></span>
        <label>${icon('swap',17)}<select aria-label="${t('Sort resorts','Řazení areálů')}" id="browse-sort">
          <option value="open">${t('Most trails open','Nejvíc otevřených sjezdovek')}</option>
          <option value="name">${t('Name A–Z','Název A–Z')}</option>
        </select>${icon('down',15)}</label>
      </div>
      <p id="browse-warning" hidden></p>
      <div class="browse-labels"><span>${t('Resort','Areál')}</span>
        <span>${icon('route',16)}${t('Open trails','Otevřené sjezdovky')}</span>
        <span>${icon('lift',16)}${t('Open lifts','Vleky v provozu')}</span>
        <span>${icon('clock',15)}${t('Checked','Ověřeno')}</span></div>
      <div id="browse-list"></div>
      <div id="browse-empty" hidden><p></p><button id="browse-reset">${t('Clear filters','Zrušit filtry')}</button></div>
      <div class="browse-paging" hidden>
        <button id="browse-prev">${icon('left',16)}${t('Previous','Předchozí')}</button>
        <span></span><button id="browse-next">${t('Next','Další')}${icon('right',16)}</button>
      </div>
      <details class="browse-sources"><summary>${t('Sources and update times','Zdroje a čas aktualizace')}</summary>
        <p>${t('Times are local to each resort. We check reports as you scroll and remove expired entries from the live list. Reports may cover only one sector. Zero means no trails were reported open. A missing report tells us nothing about closures.','Časy jsou místní pro každý areál. Při procházení ověřujeme hlášení a ze seznamu aktuálních hlášení vyřazujeme ta neplatná. Hlášení může platit jen pro část areálu. Nula znamená, že žádná sjezdovka nebyla hlášena jako otevřená. Chybějící údaje neznamenají uzavření.')}</p><div></div>
      </details>
    </section>`;
  const query=$('#browse-query'),country=$('#browse-country'),live=$('#browse-live'),sort=$('#browse-sort');
  const list=$('#browse-list'),paging=$('.browse-paging');
  const selected=url.searchParams.get('country')?.toUpperCase();
  country.value=countries.has(selected)?selected:'';
  query.value=typeof state.query==='string'?state.query.slice(0,100):'';
  live.checked=url.searchParams.get('live')==='1';
  if(url.searchParams.get('sort')==='name')sort.value='name';
  let page=Number.isInteger(state.page)?state.page:0,redraw,checkTimer,expiryTimer;
  const reports=new BrowseReports(read('reports',[]),()=>{
    if(!redraw)redraw=requestAnimationFrame(render);
  });
  const renderKey=el=>el.dataset.resort;
  function verifyVisible(){
    clearTimeout(checkTimer);
    checkTimer=setTimeout(()=>{
      const visible=[...list.children].filter(el=>{
        const box=el.getBoundingClientRect();
        return box.bottom>0&&box.top<innerHeight+85;
      });
      reports.verify(visible.map(renderKey));
    },160);
  }
  function persist(){
    for(const [key,value] of [['country',country.value],['live',live.checked?'1':''],['sort',sort.value==='name'?'name':'']]){
      if(value)url.searchParams.set(key,value);else url.searchParams.delete(key);
    }
    // Search terms stay in the local history entry, never the request URL.
    history.replaceState({query:query.value,page},'',url);
  }
  function render(){
    redraw=0;
    const now=Date.now(),words=terms(query.value).split(' ').filter(Boolean);
    const entries=reports.feeds;
    const open=a=>entries.get(a.id)?.trails?.open??-1;
    const matches=areas.filter(a=>{
      if(country.value&&countryKey(a)!==country.value)return false;
      const item=entries.get(a.id);
      if(live.checked&&(!currentOps(item?.feed,now)||!item.trails&&!item.preview))return false;
      if(!words.length)return true;
      const name=keys.get(a.id)+' '+terms(item?.feed.reportName||'');
      return words.every(w=>name.includes(w));
    }).sort((a,b)=>(sort.value==='open'?open(b)-open(a):0)||byName.compare(a.title,b.title));
    const loading=reports.pending.size>0;
    const pages=Math.ceil(matches.length/pageSize);
    if(!loading)page=Math.max(0,Math.min(page,pages-1));
    const start=page*pageSize,shown=matches.slice(start,start+pageSize);
    const provisional=live.checked&&matches.some(a=>!entries.get(a.id)?.trails);
    $('#browse-total').textContent=(provisional?t('Up to ','Až '):'')+counted(matches.length,'ski area')+
      (loading?t(' · Checking reports…',' · Ověřuji hlášení…'):'');
    const warning=$('#browse-warning');
    warning.hidden=![...reports.failed].some(key=>!country.value||
      (key==='regional'?country.value==='CZ':key==='directory'?europeanArea({iso:country.value}):AREAS.get(key)?.iso===country.value));
    if(!warning.hidden)warning.textContent=t('Some reports could not be loaded. Counts may be missing.','Některá hlášení se nepodařilo načíst. Počty nemusí být úplné.');
    const credits=new Map();
    const markup=shown.map(a=>{
      const item=entries.get(a.id);
      for(const src of item?.feed.credits||[])if(/^https:\/\//.test(src?.url))credits.set(src.url,src);
      const checking=reports.pending.has(a.id)||reports.pending.has('directory')&&europeanArea(a)||
        reports.pending.has('regional')&&reports.regional.includes(a);
      return row(a,item,reports.expired.has(a.id),saved,checking);
    }).join('');
    reconcile(list,markup,renderKey);
    const empty=$('#browse-empty');
    empty.hidden=matches.length>0;
    empty.querySelector('p').textContent=loading?t('Checking reports…','Ověřuji hlášení…'):
      live.checked?t('No current trail reports match these filters.','Žádná aktuální hlášení neodpovídají filtrům.'):t('No matching resorts.','Žádné odpovídající areály.');
    $('#browse-reset').hidden=loading;
    paging.hidden=pages<=1;
    paging.querySelector('span').textContent=`${start+1}–${start+shown.length} / ${matches.length}`;
    $('#browse-prev').disabled=!page;
    $('#browse-next').disabled=page>=pages-1;
    $('.browse-sources div').innerHTML=[...credits.values()].map(link).join(' ');
    verifyVisible();
    clearTimeout(expiryTimer);
    let next=now+30000;
    for(const {feed} of entries.values())next=Math.min(next,feed.expires);
    expiryTimer=setTimeout(refresh,Math.max(1,next-Date.now()+10));
  }
  function filter(){
    page=0;reports.verify([]);persist();
    reports.refresh(country.value);
  }
  query.oninput=live.onchange=sort.onchange=country.onchange=filter;
  $('#browse-reset').onclick=()=>{query.value=country.value='';live.checked=false;filter();query.focus();};
  function turn(delta){
    page+=delta;persist();render();
    $('.browse-controls').scrollIntoView();
    list.firstElementChild?.focus({preventScroll:true});
  }
  $('#browse-prev').onclick=()=>turn(-1);
  $('#browse-next').onclick=()=>turn(1);
  $('#language').onclick=()=>{
    url.searchParams.set('lang',t('cs','en'));save('lang',t('cs','en'));persist();location.reload();
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='/'&&!e.metaKey&&!e.ctrlKey&&document.activeElement!==query){e.preventDefault();query.focus();}
  });
  const refresh=()=>reports.refresh(country.value);
  window.addEventListener('scroll',verifyVisible,{passive:true});
  window.addEventListener('resize',verifyVisible);
  window.addEventListener('pageshow',refresh);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  refresh();
}
