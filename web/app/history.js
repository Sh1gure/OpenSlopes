import { tr,localCountry,decimal } from './locale.js';
import { $, esc, dateLabel, duration, sportName, stat } from './ui.js';
import { action, choices, select, field, check, form, line, note } from './controls.js';
import { modal, close } from './sheets.js';
import { AREAS, normalize } from './atlas.js';
import { totals, seasonOf, DEG, deltaLon } from './analysis.js';
import continents from './continents.json' with { type:'json' };

const areasOf=d=>[...new Set([d.areaId,...(d.areaIds||[])].filter(Boolean))].map(id=>AREAS.get(id)).filter(Boolean);
const namesOf=(d,friends)=>(d.riders||[]).map(id=>friends.find(x=>x.id===id)?.name||'').join(' ');
const tripDays=(day,trips)=>trips.filter(t=>t.days?.includes(day.id)||(!t.days?.length&&t.start<=day.date&&day.date<=t.end&&(!t.areas?.length||t.areas.includes(day.areaId))));
export function matchesDay(d,filter,people=[],trips=[]){
  if(filter.star && !d.favorite) return false;
  if(filter.source && (d.source||'Phone')!==filter.source)return false;
  if(filter.friend && !d.riders?.includes(filter.friend))return false;
  if(filter.area && !areasOf(d).some(a=>a.id===filter.area||a.country===filter.area))return false;
  const labels=[d.title,d.date,d.notes,d.cat?tr('cat skiing'):'',sportName(d.sport),d.condition,d.source,namesOf(d,people),
    ...tripDays(d,trips).map(t=>t.name),...areasOf(d).map(a=>a.search)].join(' ');
  return normalize(filter.query||'').split(/\s+/).every(word=>normalize(labels).includes(word));
}
function dayFilter(ctx) {
  const {filter:fl,items,friends}=ctx;
  const places=[...new Set(items.flatMap(areasOf))];
  const people=friends.mesh?.friends||[];
  const sources=[...new Set(items.map(x=>x.source||'Phone'))];
  form(tr('Find days'),field('logQuery',tr('Name, note, conditions, trip or date'),fl.query||'','search')+
    select('logArea',tr('Resort or country'),[['',tr('Everywhere')],...[...new Set(places.map(a=>a.country).filter(Boolean))].map(c=>[c,localCountry(places.find(a=>a.country===c))]),...places.map(a=>[a.id,a.title])],fl.area)+
    select('logPerson',tr('Rode with'),[['',tr('Anyone')],...people.map(p=>[p.id,p.name])],fl.friend)+
    select('logSource',tr('Recorded with'),[['',tr('All sources')],...sources.map(v=>[v,['Phone','Browser','Watch','Manual'].includes(v)?tr(v):v])],fl.source)+
    check('logStar',tr('Favorites only'),fl.star),tr('Show matching days'),()=>{
    Object.assign(fl,{query:$('#logQuery').value.trim(),area:$('#logArea').value,friend:$('#logPerson').value,source:$('#logSource').value,star:$('#logStar').checked});
    close();ctx.showLibrary(ctx.view);
  },action('clearLogFilter',tr('Clear filters'),'','quiet'));
}
const yearName=(y,m)=>m===1?String(y):y+' / '+String(+y+1).slice(-2);
const yearsOf=(items,m)=>[...new Set(items.map(d=>seasonOf(d.date,m)))].sort((a,b)=>b-a);
function seasonStats(days) {
  const dates=[...new Set(days.map(d=>d.date))].sort();
  let streak=0,run=0,prev;
  for(const date of dates){
    const t=Date.parse(date);run=t-prev===86400000?run+1:1;streak=Math.max(streak,run);prev=t;
  }
  const shared=new Set(days.filter(d=>d.riders?.length).map(d=>d.date)).size;
  return {...totals(days),streak,shared,solo:dates.length-shared,
    best:dates.reduce((m,date)=>Math.max(m,totals(days.filter(d=>d.date===date)).vertical),0)};
}
function compareSeasons(ctx){
  const {items,prefs,f}=ctx;
  const start=prefs.startMonth,years=yearsOf(items,start),opts=years.map(y=>[y,yearName(y,start)]);
  modal(tr('Season comparison'),`<div class="grid2">${select('season1',tr('Season'),opts,years[0])}${select('season2',tr('Compare with'),[...opts,['all',tr('Lifetime')]],years[1]||'all')}</div>
    <div id="trend" class="flow"></div>`,'wide');
  function show(){
    const a=$('#season1').value,b=$('#season2').value;
    const series=[a,b].map(y=>items.filter(d=>y==='all'||seasonOf(d.date,start)===+y));
    const sums=series.map(seasonStats);
    const rows=[[tr('Days'),'days'],[tr('Vertical'),'vertical',v=>f.height(v)+' '+f.m],[tr('Distance'),'distance',v=>f.dist(v)+' '+f.km],
      [tr('Runs'),'runs'],[tr('Time on snow'),'moving',duration],[tr('Longest streak'),'streak'],[tr('Best day'),'best',v=>f.height(v)+' '+f.m],
      [tr('Solo days'),'solo'],[tr('Days together'),'shared'],[tr('Top speed'),'top',v=>f.speed(v)+' '+f.kph]];
    const months=Array.from({length:12},(_,i)=>(i+start-1)%12+1);
    const ymax=Math.max(1,...sums.map(t=>t.vertical));
    const lines=series.map((days,i)=>{
      let sum=0;
      const coords=months.map((m,j)=>{
        for(const day of days)if(+day.date.slice(5,7)===m)sum+=day.summary.vertical||0;
        return [25+j*50,160-146*sum/ymax];
      });
      return `<polyline fill="none" stroke-width="4" stroke="${i?'#dd7838':'#1471ff'}" points="${coords.join(' ')}"/>`;
    });
    $('#trend').innerHTML=`<h3>${tr("Cumulative vertical")}</h3><svg class="os-chart" viewBox="0 0 600 198" role="img" aria-label="${tr("Cumulative vertical by season month")}">
      ${lines.join('')}${months.map((m,i)=>`<text x="${25+i*50}" y="185" text-anchor="middle" fill="currentColor" font-size="16">${new Date(2026,m-1,1).toLocaleDateString(document.documentElement.lang,{month:'short'})}</text>`).join('')}</svg>
      <div class="os-table"><table><thead><tr><th>${tr("Season")}</th><th><span style="color:#1471ff">●</span> ${yearName(a,start)}</th><th><span style="color:#dd7838">●</span> ${b==='all'?tr('Lifetime'):yearName(b,start)}</th></tr></thead>
      <tbody>${rows.map(([t,key,format=String])=>`<tr><td>${t}</td>${sums.map(s=>`<td>${format(s[key])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      ${note(tr('Days with a tagged friend count as shared. Each date counts once. Season starts can be changed in Settings.'))}`;
  }
  $('#season1').onchange=$('#season2').onchange=show;show();
}

function historyGlobe(ctx){
  const places=[...new Set(ctx.items.flatMap(areasOf))];
  const people=ctx.friends.mesh?.friends||[];
  const visited=people.filter(p=>ctx.items.some(d=>d.riders?.includes(p.id)));
  const countries=[...new Set(places.map(a=>a.country).filter(Boolean))].sort();
  modal(tr('Your mountains'),`<canvas class="os-chart" id="historyGlobe" width="780" height="470" aria-label="${tr("Visited mountains. Use the list below to select a place.")}"></canvas>
    <div class="row"><label for="spinWorld">${tr("Longitude")}</label><input id="spinWorld" type="range" min="-180" max="180" style="min-width:0;flex:1"></div>
    <small>${tr("Land outlines · Natural Earth")}</small>
    <h3>${countries.length} ${tr("countries ·")} ${places.length} resorts</h3>
    <div class="sheet-tab">${countries.map(c=>action('visitFilter',c,c,'quiet')).join('')}</div>
    <div class="rows">${places.map(a=>line('visitFilter',a.title,a.country+' · '+totals(ctx.items.filter(d=>areasOf(d).includes(a))).days+' days',a.id)).join('')||note(tr('A resort tag adds a pin to your globe.'))}</div>
    ${visited.length?`<h3>${tr("Riding partners")}</h3>`+visited.map(p=>line('visitFriend',p.name,tr('Show days together'),p.id)).join(''):''}`);
  const c=$('#historyGlobe'),g=c.getContext('2d'),spin=$('#spinWorld');
  const lat=(places[0]?.lat||30)*DEG;
  spin.value=places[0]?.lon||0;
  let markers=[];
  function project(lon,phi){
    const l=deltaLon(lon,+spin.value)*DEG,t=phi*DEG;
    const co=Math.cos(t)*Math.cos(l);
    return [390+215*Math.cos(t)*Math.sin(l),235-215*(Math.cos(lat)*Math.sin(t)-Math.sin(lat)*co),Math.sin(lat)*Math.sin(t)+Math.cos(lat)*co];
  }
  function draw(){
    markers=[];g.clearRect(0,0,780,470);g.fillStyle='#153e70';g.beginPath();g.arc(390,235,216,0,Math.PI*2);g.fill();
    g.fillStyle='#5584a7';g.strokeStyle='#9dc4db';g.lineWidth=1;
    for(const shape of continents) {
      let visible=false;g.beginPath();
      for(const [lon,t] of shape){
        const [x,y,z]=project(lon,t);
        if(z>0){visible?g.lineTo(x,y):g.moveTo(x,y);visible=true;}
        else visible=false;
      }
      g.stroke();g.fill();
    }
    for(const a of places){
      const [x,y,z]=project(a.lon,a.lat);if(z<=0)continue;
      markers.push({a,x,y});g.beginPath();g.fillStyle='#ffbf4b';g.arc(x,y,7,0,Math.PI*2);g.fill();
    }
  }
  spin.oninput=draw;draw();
  c.onclick=e=>{
    const rect=c.getBoundingClientRect();
    const m=markers.find(m=>Math.hypot(m.x-(e.clientX-rect.left)*780/rect.width,m.y-(e.clientY-rect.top)*470/rect.height)<15);
    if(m)visit(ctx,{area:m.a.id});
  };
}
function visit(ctx,change) {
  Object.assign(ctx.filter,{year:'all',sport:'all',query:'',area:'',friend:'',source:'',star:false},change);
  close();ctx.showLibrary('logbook');
}
export function passCalculator(ctx) {
  const {prefs,items}=ctx,m=prefs.startMonth,years=yearsOf(items,m);
  const old=prefs.pass||{};
  modal(tr('Season pass value'),select('passYear',tr('Season'),years.map(y=>[y,yearName(y,m)]),old.year)+
    field('passPrice',tr('What you paid for the pass'),old.price??'','number','min="0" max="1000000" step=".01"')+
    field('currency',tr('Currency'),old.currency||'EUR','text','maxlength="3"')+
    note(tr('Enter a regular ticket price for each covered resort. Zero excludes it. For multiple visits on one day, the highest price counts once.'))+
    '<div id="tickets" class="flow"></div><div class="small-info" role="status" id="passResult"></div>'+
    action('savePass',tr('Save prices'),'','primary'));
  let places,days;
  function show(){
    const year=+$('#passYear').value;
    days=items.filter(d=>seasonOf(d.date,m)===year);
    places=[...new Set(days.map(d=>AREAS.get(d.areaId)?.title||d.title))];
    $('#tickets').innerHTML=places.map((p,i)=>field('price'+i,p,old.prices?.[p]||'','number','min="0" max="1000000" step=".01"')).join('');
    update();
  }
  const prices=()=>Object.fromEntries(places.map((p,i)=>[p,Math.max(0,+$('#price'+i).value||0)]));
  function update(){
    const cost=+$('#passPrice').value,values=prices(),cur=$('#currency').value.toUpperCase();
    const dates=new Map();
    for(const day of days){
      const value=values[AREAS.get(day.areaId)?.title||day.title];
      if(value)dates.set(day.date,Math.max(dates.get(day.date)||0,value));
    }
    const estimate=[...dates.values()].reduce((a,b)=>a+b,0);
    $('#passResult').textContent=dates.size+tr(' covered days · ')+decimal(estimate,2)+' '+cur+tr(' in tickets · ')+decimal(Math.abs(estimate-cost),2)+' '+cur+(estimate>=cost?' saved':tr(' more spent'))+(dates.size?' · '+decimal(cost/dates.size,2)+tr(' per day'):'');
  }
  $('#passYear').onchange=show;
  $('#sheet').querySelector('[data-act=savePass]').removeAttribute('data-act');
  const button=$('#sheet .primary');
  button.onclick=()=>{
    if(![...document.querySelectorAll('#sheet input')].every(x=>x.reportValidity()))return;
    prefs.pass={price:+$('#passPrice').value,currency:$('#currency').value,year:+$('#passYear').value,prices:prices()};
    ctx.savePrefs();ctx.notify(tr('Pass prices saved'));close();
  };
  $('#sheet').addEventListener('input',function recalc(){
    if(!button.isConnected){$('#sheet').removeEventListener('input',recalc);return;}update();
  });
  show();
}
export const historyActions={dayFilter,compareSeasons,historyGlobe,passCalculator,
  clearLogFilter:ctx=>visit(ctx,{}),visitFilter:(ctx,v)=>visit(ctx,{area:v}),visitFriend:(ctx,v)=>visit(ctx,{friend:v})};
