import { tr,isCzech,decimal,localCountry,userLocale,numberLocale } from './locale.js';
import { icon, mark } from './icons.js';
import { distance } from './analysis.js';
import { lineColor,KLINOVEC } from './atlas.js';

export const $ = sel => document.querySelector(sel);
export const esc = (s='') => String(s).replace(/[&<>'"]/g, ch => ({
  '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'
}[ch]));

export const button = (action, symbol, label, cls='icon-btn', size=21, data='') =>
  `<button class="${cls}" data-act="${action}" title="${esc(label)}" aria-label="${esc(label)}" ${data}>${icon(symbol,size)}</button>`;

export function flag(area) {
  const code=area?.iso;
  if (code==='CH') return `<span class="swiss" aria-label="${tr("Switzerland")}"></span>`;
  return code && /^[A-Z]{2}$/.test(code) ? `<span class="flag">${String.fromCodePoint(...[...code].map(c=>127397+c.charCodeAt(0)))}</span>` : '';
}
export function place(area) {
  return area ? [area.region, localCountry(area)].filter(Boolean).map(esc).join(', ') : tr('Outside mapped areas');
}
export const sportName = sport=>sport==='ski'?tr('Skiing'):tr('Snowboarding');
export const pad = x => String(x).padStart(2,'0');
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
export const dateLabel = x => new Date(x+'T12:00:00').toLocaleDateString(userLocale(),{month:'short',day:'numeric',year:'numeric'});
export const num = n=>Math.round(n).toLocaleString(numberLocale());
export function duration(seconds,exact=false) {
  const t = Math.max(0,Math.floor(seconds)), h=Math.floor(t/3600), m=Math.floor(t/60)%60,s=t%60;
  if (exact) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  if(isCzech())return h?`${h} h ${pad(m)} min`:m?`${m} min ${pad(s)} s`:s+' s';
  return h ? `${h}h ${pad(m)}m` : m ? `${m}m ${pad(s)}s` : s+'s';
}

export class Format {
  constructor(units) {
    this.mi = units==='imperial';
    this.km=this.mi?'mi':'km';
    this.m=this.mi?'ft':'m';
    this.kph=this.mi?'mph':'km/h';
    this.d=this.mi ? 1609.344 : 1000;
    this.h=this.mi ? 0.3048 : 1;
    this.v=this.mi ? 0.44704 : 1/3.6;
  }
  dist(value,dp=1) { return decimal(value/this.d,dp); }
  height(value) { return value==null?'—':num(value/this.h); }
  speed(value) { return decimal(value/this.v); }
  scale(value) {
    if (!this.mi) return value < 1000 ? value+' m' : num(value/1000)+' km';
    return value < 800 ? this.height(value)+' ft' : this.dist(value)+' mi';
  }
}

export function header(active, live = false) {
  const tabs=[['map','map',live?tr('Record'):tr('Map')],['logbook','book',tr('Logbook')],['stats','stats',tr('Stats')],['friends','friends',tr('Friends')]];
  const nav = `<nav aria-label="${tr("Main")}">${tabs.map(([key,sym,text])=>`<button data-act="${key}" ${active===key?'aria-current="page"':''}>${live && key==='map'?'<i class="live-dot"></i>':icon(sym,20)}${text}</button>`).join('')}</nav>`;
  $('#bar').innerHTML=`<button class="brand" data-act="map">${mark}OpenSlopes</button>
    ${nav}
    <div class="top-tools"><button data-act="import" class="import-btn" title="${tr('Import recordings')}" aria-label="${tr('Import recordings')}">${icon('upload',18)}<span>${tr('Import GPX')}</span></button>
    <div class="rule"></div>${button('settings','settings',tr('Settings'),'icon-btn',22)}</div>`;
  $('#mobileNav').innerHTML = nav;
}

export function resortSearch() {
  return `<div id="resortSearch" class="float">
    <button data-act="areas">${icon('search',21)}<span>${tr("Search")}</span><kbd>/</kbd></button>
    <button data-act="guide">${tr("Guide")} ${icon('right',16)}</button></div>`;
}

export function sportPicker(sport) {
  return `<div class="sport-picker" role="group" aria-label="${tr("Activity type")}">${['ski','snowboard'].map(s=>`<button data-act="sport" data-value="${s}" aria-pressed="${s===sport}">${icon(s,23)}${sportName(s)}</button>`).join('')}</div>`;
}

export function areaPanel(area,lines,prefs,format) {
  const ready=`<div class="ready">
      ${sportPicker(prefs.sport)}
      <button class="primary start" data-act="start"><i class="record-icon"></i>${tr("Start recording")}</button>
      <div class="row extras">
        <button class="sample" data-act="sample">${icon('circlePlay',18)}${tr("Try a sample day")}</button>
        <button class="sample" data-act="recordOptions">${prefs.cat?tr('Cat skiing'):tr('Options')}</button>
      </div>
    </div>`;
  if (!area) return `<div class="panel-body"><div class="outside-area">
    <div class="row"><h3>${tr("Outside mapped areas")}</h3>${button('map','close',tr('Return to ski area'))}</div>
    <p>${tr("GPS recording works here. The map shows a distance grid where terrain is unavailable.")}</p>
    </div>${ready}</div>`;
  const saved=prefs.favorites.includes(area.id);
  const runs=lines.filter(l=>!l.lift);
  const km=runs.reduce((a,l)=>a+l.length,0);
  const high=Math.max(...lines.map(l=>l.high)),low=Math.min(...lines.map(l=>l.low));
  const vertical=lines.length?high-low:null;
  const stats=area.id===KLINOVEC?[['route',format.dist(31500,1),format.km,tr('Slopes')],['lift',18,'',tr('Lifts & belts')],['vertical',format.height(vertical),format.m,tr('Map drop')]]:[['route',format.dist(km,km<10000?1:0),format.km,tr('Trails')],['lift',lines.length-runs.length,'',tr('Lifts')],['vertical',format.height(vertical),format.m,tr('Vertical')]];
  return `<div class="panel-top${area.id===KLINOVEC?' ore':''}">
    <button class="hero-title" data-act="browse" title="${tr("Browse trails and lifts")}">
      <strong class="name ${area.title.length>20?'long':''}">${esc(area.title)} ${icon('right',22)}</strong>
      <span class="sub">${flag(area)}${place(area)}</span>
    </button>
    <button class="fav ${saved?'saved':''}" data-act="favorite" aria-label="${saved?tr('Remove from favorites'):tr('Add to favorites')}" aria-pressed="${saved}">${icon('heart',20,saved)}</button>
  </div>
  <div class="panel-body">
    <button class="area-stats" data-act="browse" aria-label="${tr("Browse mapped trails and lifts")}">
      ${stats.map(([sym,n,unit,text])=>`<span>${icon(sym,21)}<b>${n}<small>${unit}</small></b><em>${text}</em></span>`).join('')}
    </button>
    ${ready}
  </div>`;
}

export function mapControls(available,tilted,selected=false) {
  $('#controls').innerHTML=`<div class="tool-group float">
    ${button('layers','layers',tr('Map layers'),'map-button',22)}
    ${available?`<button class="map-button ${tilted?'blue':''}" data-act="tilt" aria-label="${tr(tilted?'Switch to 2D view':'Switch to 3D view')}">${tilted?'2D':'3D'}</button>`:''}
    </div>
    <div class="tool-group float">
    ${button('locate','locate',tr('My location'),'map-button',23)}
    ${button('fit','fit',selected?tr('Fit route'):tr('Recenter ski area'),'map-button',20)}
    </div>
    <div class="tool-group float zoom">
    ${button('in','plus',tr('Zoom in'),'map-button',23)}
    ${button('out','minus',tr('Zoom out'),'map-button',23)}
    </div>`;
}
export function legend(scheme, layers, area) {
  const grades = ['easy','intermediate','advanced'];
  const labels = scheme==='north_america'?[tr('Easiest'),tr('Intermediate'),tr('Advanced')]:[tr('Easy'),tr('Intermediate'),tr('Advanced')];
  if(area?.id===KLINOVEC)grades.push('freeride'),labels.push('Freeride');
  return `<button class="key float" data-act="layers" aria-label="${tr("Map legend and layers")}">${layers.runs?grades.map((g,i)=>`<span><i style="--dot:${lineColor(g,scheme)}"></i>${labels[i]}</span>`).join(''):''}${layers.lifts?`<span><i class="lift-key"></i>${tr("Lifts")}</span>`:''}</button>`;
}

export function stat(symbol,label,value,unit='',cls='') {
  return `<div class="metric ${cls}"><span>${icon(symbol,16)}${label}</span><b>${value} <small>${unit}</small></b></div>`;
}

export function featRow(line,f,status='',key='line',value=line.id) {
  return `<button class="feat-row" data-act="${key}" data-value="${esc(value)}">
    <span class="badge" style="--color:${line.color}">${line.lift?icon('lift',17):esc(String(line.ref).slice(0,4))||icon('route',17)}</span>
    <span><b>${line.lift&&line.ref?esc(line.ref)+' · ':''}${esc(line.label)}</b><small>${esc(gradeName(line))} · ${f.dist(line.length,2)} ${f.km}${status?' · '+esc(status):''}</small></span>${icon('right',18)}</button>`;
}

export function gradeName(line) {
  const label=line.grade.replaceAll('_',' ') || (line.lift?'lift':'unrated');
  return tr(label[0].toUpperCase()+label.slice(1));
}
// Preserve extrema, endpoints and gaps, even on a long day. Binning
// by horizontal position keeps a short fast section visible when the
// time between fixes varies.
export function profile(values, cls='profile',distances=null,breaks=null,label=tr('Elevation profile')) {
  const count=values.length,total=distances?.at(-1);
  let high=-Infinity,low=Infinity;
  for(const z of values)if(Number.isFinite(z)){high=Math.max(high,z);low=Math.min(low,z);}
  if(low>high)return '';
  const x=i=>330*(total>0?distances[i]/total:i/Math.max(1,count-1));
  const xy=i=>x(i).toFixed(2)+' '+(73-(values[i]-low)/Math.max(high-low,1)*64).toFixed(2);
  let strokes='',fills='',line='',start=-1,last=-1,bin=-1,min=-1,max=-1;
  function flush(){
    if(min===-1)return;
    for(const i of [Math.min(min,max),Math.max(min,max)])if(i!==last){
      line+=(line?'L':'M')+xy(i);last=i;
    }
    min=max=-1;
  }
  function finish(end){
    if(start<0)return;
    flush();
    if(last!==end)line+='L'+xy(end);
    strokes+=line;
    fills+=line+'L'+x(end).toFixed(2)+' 80H'+x(start).toFixed(2)+'Z';
    line='';start=last=bin=-1;
  }
  for(let i=0;i<count;i++){
    const valid=Number.isFinite(values[i]);
    if(!valid||breaks?.[i])finish(i-1);
    if(!valid)continue;
    if(start<0){start=last=i;line='M'+xy(i);continue;}
    const next=count>660?Math.floor(x(i)):i;
    if(next!==bin){flush();bin=next;}
    if(min<0||values[i]<values[min])min=i;
    if(max<0||values[i]>values[max])max=i;
  }
  finish(count-1);
  return `<svg class="${cls}" viewBox="0 0 330 80" preserveAspectRatio="none" aria-label="${esc(label)}" role="img"><path d="${fills}" fill="#e0edff"/><path d="${strokes}" stroke="#176aff" stroke-width="2.3" stroke-linejoin="round" fill="none"/></svg>`;
}

export function lineCard(line, f, info='',spec=null) {
  const coords=line.points[0].z < line.points.at(-1).z !== line.lift ? [...line.points].reverse() : line.points;
  const along=[0];
  if(!line.grouped)for(let i=1;i<coords.length;i++)along.push(along.at(-1)+distance(coords[i-1],coords[i]));
  const lengthLabel=spec?line.grouped?tr('Full length'):tr('Map length'):tr('Distance');
  const dropLabel=line.lift?tr('Rise'):spec&&!line.grouped?tr('Map drop'):tr('Vertical');
  return `<div class="pad">
    <div class="row"><span class="grade" style="--dot:${line.color}"><i></i>${esc(gradeName(line))} ${esc(line.ref)}</span>${button('deselect','close',tr('Close trail details'))}</div>
    <h2>${esc(line.label)}</h2>
    <div class="grid2">${stat('route',lengthLabel,f.dist(line.length,2),f.km)}${stat('vertical',dropLabel,f.height(line.grouped?line.spec.drop:line.high-line.low),f.m)}</div>
    ${line.grouped?'':profile(coords.map(p=>p.z),'profile',along)+
    `<div class="row caption"><span>${f.height(coords[0].z)} ${f.m}</span><span>${f.height(coords.at(-1).z)} ${f.m}</span></div>`}
    ${info}
    <button class="outline full" data-act="browse">${icon('list')}${tr("All trails and lifts")}</button>
  </div>`;
}
