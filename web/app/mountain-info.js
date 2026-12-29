import { tr,decimal } from './locale.js';
import { $,esc,stat,profile } from './ui.js';
import { note,action,group,line,select,copyText } from './controls.js';
import { modal } from './sheets.js';
import { native,call,locate } from './recorder.js';
import { AREAS,nearby } from './atlas.js';
import { localDay } from './weather.js';
import { advisoryLinks,applies,caaml,czechBulletins,avalancheMap,serviceFor,swiss,activeBulletin,rated,alongRoute,europeanRegions,ratingColors } from './bulletin.js';
import { readSource } from './resource.js';
import { imisStations,bcStations,bcNormals,bcReadings } from './snowpack.js';
import { czReadings,czSites } from './klinovec.js';
import { uid } from './storage.js';

export const stamp=(t,timeZone)=>Number.isFinite(t)?new Intl.DateTimeFormat(document.documentElement.lang==='cs'?'cs-CZ':'en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone,timeZoneName:'short'}).format(t):tr('No time published');
export const ageText=t=>{
  const seconds=Math.round((Date.now()-t)/1000);
  return seconds< -60?tr('check phone time'):seconds<60?tr('just now'):seconds<3600?Math.floor(seconds/60)+tr(' min ago'):seconds<86400?Math.floor(seconds/3600)+tr(' h ago'):Math.floor(seconds/86400)+tr(' d ago');
};
export const link=(url,title)=>url?.startsWith('https://')?action('link',title,url,'quiet'):'';
export const snow=(n,f)=>Number.isFinite(n)?decimal(n/(f.mi?2.54:1))+(f.mi?' in':' cm'):'—';
const water=(n,f)=>Number.isFinite(n)?decimal(n/(f.mi?25.4:1),f.mi?2:0)+(f.mi?' in':' mm'):'—';
const slfCredit=()=>link('https://www.slf.ch/',swiss);
const cc=()=>link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0');
const krusne={
  source:'https://www.horskasluzba.cz/cz/oblasti/krusne-hory',
  phones:[['Horská služba ČR · emergency','+4201210'],['Klínovec station','+420353542486'],['Boží Dar station','+420353815140']]
};
const directory={
  bcdeff232b:krusne,'3cc92c542d':krusne,'75cec6f46c':krusne,'6f7c7fb1fb':krusne,
  fc76f378a2:{source:'https://www.matterhornparadise.ch/en/experience/skiing/commandments-freerider',phones:[['Zermatt mountain rescue · Swiss side only','+41279660144']]},
  d4086b2e9d:{source:'https://www.bigskyresort.com/policies/safety',phones:[['Big Sky ski patrol','+14069955880']]},
  '19291bcc85':{source:'https://www.whistlerblackcomb.com/the-mountain/more-options/safety.aspx',phones:[['Whistler Blackcomb patrol','+16049355555']]},
  '180faeea32':{source:'https://www.saalbach.com/de/service/info/notrufnummern',phones:[['Saalbach lift company','+4365416271'],['Hinterglemm lift company','+4365416321'],['Leogang lift company','+4367688219224'],['Fieberbrunn lift company','+4353545633315']]}
};
const fixText=(p,f)=>`${p.lat.toFixed(6)}, ${p.lon.toFixed(6)} · GPS ±${f.height(p.acc)} ${f.m} · ${new Date(p.t).toISOString()}`;
const contactFor=c=>directory[c.patrolID];
export function patrol(c,id){
  const p=[c.recording.points.at(-1),c.lastFix,c.map.here].filter(v=>v&&Number.isFinite(v.t)).sort((a,b)=>b.t-a.t)[0];
  const a=AREAS.get(id)||c.area||nearby(p||c.map,10000)[0]?.area;
  c.patrolID=a?.id;c.patrolFix=p;
  const entry=contactFor(c);
  modal(tr('Ski patrol & coordinates'),`<h3>${esc(a?.title||tr('Outside a mapped resort'))}</h3>
    ${note(tr('Confirm the resort and sector before calling. The selected map is not proof of your location. For an emergency use local emergency services.'))}
    ${entry?'<div class="rows">'+entry.phones.map(([label,phone],i)=>line('dial',tr(label),phone+tr(' · Open dialer'),i)).join('')+'</div>'+
      group(link(entry.source,tr('Rescue directory')))+note(tr('Numbers checked 28 Dec 2026. Confirm current signs locally.')):
      note(tr('No verified patrol contact stored for this resort. Check local signs or ask the lift operator.'))+
      group(link(c.guide.info[a?.id]?.site,tr('Resort website')))}
    <h3>${tr("Latest GPS fix")}</h3>
    ${p?`<div class="small-info"><strong>${Date.now()-p.t>120000?tr('Last known · '):''}${ageText(p.t)}</strong><p>${fixText(p,c.f)}</p></div>`:note(tr('No GPS fix yet. The center of the map is never used as your position.'))}
    ${group(action('getFix',tr('Refresh GPS'),'','primary'),p?action('copyFix',tr('Copy fix')):'',p?action('shareFix',tr('Share coordinates')):'')}
    ${note(tr('Nothing is sent unless you choose to share. Location accuracy is an estimate.'))}`);
}
export const patrolActions={
  patrol,
  async getFix(c){c.lastFix=await locate();patrol(c,c.patrolID);},
  async dial(c,i){
    const number=contactFor(c)?.phones[+i]?.[1];
    if(!number||!/^\+\d{7,15}$/.test(number))return;
    if(native)return call('external',{url:'tel:'+number});
    location.href='tel:'+number;
  },
  copyFix:c=>copyText(fixText(c.patrolFix,c.f),c.notify),
  async shareFix(c){
    const text=fixText(c.patrolFix,c.f);
    if(native)return call('shareText',{text});
    if(navigator.share){try{await navigator.share({text});}catch(e){if(e.name!=='AbortError')throw e;}}
    else await copyText(text,c.notify);
  }
};

const packType=a=>a.iso==='CH'?'swiss':a.iso==='CA'&&a.lon< -113&&a.lon> -141?'bc':
  (a.iso==='CZ'||a.iso==='DE')&&Math.abs(a.lon-12.97)<.6&&Math.abs(a.lat-50.39)<.4?'cz':'other';
export async function collectStations(c,a){
  const type=packType(a);
  let rows=[];
  if(type==='swiss'){
    const [sites,daily]=await Promise.all(['imis','imisDaily'].map(k=>readSource(c,k)));
    rows=imisStations(a,sites,daily);
  }
  if(type==='cz'){
    const now=localDay(Date.now(),'Europe/Prague');
    const month=now.slice(0,7).replace('-','');
    const d=new Date(now+'T12:00Z');d.setUTCDate(0);
    const previous=d.toISOString().slice(0,7).replace('-','');
    const packages=await Promise.all(czSites.map(async s=>{
      const all=await Promise.all([month,previous].map(m=>readSource(c,'cz-'+s.code+'-'+m).catch(()=>null)));
      return {data:{data:{values:all.flatMap(x=>x?.data?.data?.values||[])}}};
    }));
    rows=czReadings(a,packages);
  }
  if(type==='bc'){
    const [sites,daily]=await Promise.all([readSource(c,'bcSites'),readSource(c,'bcDaily',false)]);
    const stations=bcStations(a,sites);
    if(!stations.length)throw new Error(tr('No stations within 120 km.'));
    const saved=await c.db.readSetting('bc-reference')||{};
    const missing=stations.filter(r=>!saved[r.code]);
    const reference=async()=>{
      if(!missing.length)return;
      const archive=await readSource(c,'bcHistory',false);
      Object.assign(saved,bcNormals(archive,missing));await c.db.saveSetting('bc-reference',saved);
    };
    const [recent]=await Promise.all([Promise.all(stations.map(s=>readSource(c,'bc-'+s.code,false).catch(()=>''))),reference().catch(()=>{})]);
    rows=bcReadings(stations,daily,saved,recent);
  }
  if(!rows.length)throw new Error(tr('No recent measured values available.'));
  return {type,rows,time:Date.now()};
}
export function stationSheet(c,a,report){
  const f=c.f,type=packType(a);
  const title=type==='bc'?tr('British Columbia automated snow weather stations'):type==='cz'?'ČHMÚ · Krušné hory':tr('IMIS stations · Switzerland');
  const unavailable=type==='other';
  const agency=type==='swiss'?group(slfCredit(),cc()):type==='bc'?group(link('https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/','Province of British Columbia · ASWS'),link('https://catalogue.data.gov.bc.ca/dataset/archive-automated-snow-weather-station-data',tr('Water archive')),link('https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc','Open Government Licence – British Columbia')):
    type==='cz'?group(link('https://www.chmi.cz/w/l3klin01-klinovec','ČHMÚ · Klínovec'),link('https://opendata.chmi.cz/meteorology/climate/',tr('Open measurements')),cc()):'';
  const provider=unavailable?note(tr('No supported station network here. Station coverage includes Switzerland, British Columbia and the Klínovec region.'))+
      (a.iso==='US'?group(link('https://www.nrcs.usda.gov/resources/data-and-reports/snow-and-water-interactive-map',tr('NRCS snow & water stations'))):''):
    note(title+tr(' · Stations within 120 km of the mapped resort center. Preliminary readings can differ sharply from conditions at the resort.'))+
    (report?note(tr('Retrieved ')+stamp(report.time)):'')+action('fetchStation',tr('Update stations'),a.id,'primary');
  modal(tr('Snowpack · ')+a.title,provider+(report?.rows||[]).map(r=>{
    const v=[...r.values].reverse().find(x=>x.depth!=null);
    const sw=[...r.values].reverse().find(x=>x.swe!=null);
    const span=sw?.normal!=null?note((sw.normal>0?Math.round(sw.swe/sw.normal*100)+tr('% of median · '):'')+sw.count+tr(' reference years. Water content is the depth of water after melting the snow.')):'';
    const plotted=r.values.filter(e=>(type==='bc'?e.swe:e.depth)!=null);
    const table=`<details class="filters"><summary>${tr("Readings ·")} `+r.values.length+`</summary><div class="os-table"><table><thead><tr><th>${tr("Date")}</th><th>${tr("Depth")}</th><th>${tr("Median")}</th><th>${tr("Water")}</th><th>${tr("Median")}</th></tr></thead><tbody>`+
      [...r.values].reverse().map(v=>`<tr><td>${esc(v.date)}</td><td>${snow(v.depth,f)}</td><td>${snow(v.depthMedian,f)}</td><td>${water(v.swe,f)}</td><td>${water(v.normal,f)}</td></tr>`).join('')+'</tbody></table></div></details>';
    return `<section class="flow"><h3>${esc(r.name)} · ${esc(r.code)}</h3>
      ${note(f.dist(r.meters)+' '+f.km+tr(' from center · ')+f.height(r.elevation)+' '+f.m)}
      ${v?note(tr('Snow depth · ')+v.date+(v.artificial?tr(' · Artificial snow influence'):''))+'<div class="grid2">'+stat('layers',tr('Depth'),snow(v.depth,f))+
        (v.depthMedian!=null?stat('layers',tr('Median'),snow(v.depthMedian,f)):v.newSnow!=null?stat('layers',tr('New snow · 24 h'),snow(v.newSnow,f)):'')+'</div>':''}
      ${sw?note(tr('Water equivalent · ')+sw.date)+'<div class="grid2">'+stat('layers',tr('Snow water'),water(sw.swe,f))+
        (sw.normal!=null?stat('layers',tr('Median'),water(sw.normal,f)):'')+'</div>'+span:''}
      ${plotted.length>1?note((type==='bc'?tr('Water equivalent'):tr('Snow depth'))+' · '+plotted[0].date+' – '+plotted.at(-1).date)+profile(plotted.map(e=>type==='bc'?e.swe:e.depth)).replace(tr('Elevation profile'),tr('Station trend')):''}
      ${table}</section>`;
  }).join('')+
    (type==='bc'||type==='cz'?note(tr('OpenSlopes computes 1991–2020 same-date medians from at least 10 available years.')+(type==='cz'?tr(' Weekly water readings use the closest value within three days.'):'')):'')+
    agency+action('conditions',tr('Back to conditions'),a.id));
}
export async function fetchBulletins(c,iso){
  if(iso==='cz'){
    const [areas,...pages]=await Promise.all([readSource(c,'czZones'),
      ...['czGiants','czJeseniky'].map(key=>readSource(c,key,false).catch(()=>null))]);
    return czechBulletins(pages,areas);
  }
  if(iso==='us')return avalancheMap(await readSource(c,'usAvalanche'));
  if(!['ch','east'].includes(iso))throw new Error(tr('Select a supported forecast service.'));
  const areas=iso==='ch'?['chAreas']:europeanRegions;
  const [report,...zones]=await Promise.all([iso==='ch'?'chAvalanche':'eaAvalanche',...areas].map(k=>readSource(c,k)));
  return caaml(report,zones,iso);
}
function band(b,now){
  const valid=activeBulletin(b,now);
  const formatRow=r=>esc(r.text)+(r.context?' · '+esc(r.context):'');
  const danger=valid?b.danger.map(r=>`<div class="risk"><i style="background:${ratingColors[r.level]}"></i><b>${r.level||'—'} · ${formatRow(r)}</b></div>`).join(''):'';
  return `<section class="flow">
    <h3>${esc(b.name)} · ${esc(b.id)}</h3>
    ${note(b.agency)}
    ${note(tr('Issued ')+stamp(b.issued)+(b.publishedOnly?
      tr(' · No end time supplied. The app hides the rating at ')+stamp(b.end):
      tr(' · Valid ')+stamp(b.start)+' – '+stamp(b.end)))}
    ${!valid?note(b.start>now?tr('Not yet valid. Check the original bulletin.'):tr('Expired, unavailable or due for refresh. Check the original bulletin.')):
      (b.warning?`<b>${tr("Warning issued · open the full forecast")}</b>`:'')+danger+
      (b.problems.length?`<b>${tr("Avalanche problems")}</b>`+b.problems.map(q=>'<div class="small-info">'+formatRow(q)+'</div>').join(''):note(tr('Problem details are available from the forecasting service.')))}
    ${group(link(b.url,tr('Open full forecast')))}
  </section>`;
}
export class Bulletins {
  constructor(c){this.c=c;this.groups={};this.map=c.map;this.show=false;this.visible=[];this.map.features.push(this);}
  async init(){
    for(const k of ['ch','east','cz','us']){
      const rows=await this.c.db.readSetting('advisory-'+k);
      if(rows)this.groups[k]=rows;
    }
  }
  get rows(){return Object.values(this.groups).flat();}
  async install(iso){
    if(iso==='other')throw new Error(tr('Choose a reporting service.'));
    const rows=await fetchBulletins(this.c,iso);
    await this.c.db.saveSetting('advisory-'+iso,rows);this.groups[iso]=rows;
    this.show=true;this.map.schedule();
  }
  banner(p,ps=[p]){
    const rows=alongRoute(ps,this.rows),valid=rows.filter(b=>activeBulletin(b));
    const name=valid.length?tr('Current forecast areas')+' · '+valid.length:tr('No current local forecast loaded');
    const code=uid();
    if(!this.routeCache)this.routeCache=new Map();
    if(this.routeCache.size>=10)this.routeCache.delete(this.routeCache.keys().next().value);
    this.routeCache.set(code,{p,ps});
    return line('routeBulletin',tr('Avalanche bulletins'),name+tr(' · Review before travel'),code);
  }
  sheet(p,ps=[p],iso=serviceFor(p)){
    const c=this.c,now=Date.now();
    const local=directory[p.id]===krusne||(!p.id&&Math.abs(p.lat-50.39)<.05&&Math.abs(p.lon-12.97)<.1);
    this.last={p,ps,iso};
    const numbers=(this.groups[iso]||[]).length;
    const matches=alongRoute(ps,this.rows);
    const nearest=matches.length?matches:this.rows.filter(b=>applies(b,p));
    const options=[['cz','Horská služba ČR · Krkonoše, Jeseníky'],['ch',tr('Switzerland · SLF')],
      ['east',tr('Tyrol, Carinthia, South Tyrol & Trentino')],['us',tr('United States · Avalanche.org')],['ca','Avalanche Canada']];
    if(iso==='other')options.unshift(['other',tr('Choose a service')]);
    const detail=ps.length>1?tr('Forecast areas along the route. Gaps, nearby slopes and boundary crossings can be missed.'):tr('Selected area at ')+p.lat.toFixed(4)+', '+p.lon.toFixed(4)+'.';
    const label=iso==='cz'?'Horská služba ČR':iso==='ca'?'Avalanche Canada':iso==='us'?tr('Avalanche.org · regional center ratings'):iso==='ch'?'WSL Institute for Snow and Avalanche Research SLF':'avalanche.report · Avalanche Warning Services';
    const update=iso==='us'?
      (c.friends.link?.config?action('updateWarnings',tr('Refresh via relay'),iso,'primary'):''):
      ['ch','cz','east'].includes(iso)?action('updateWarnings',tr('Refresh bulletins'),iso,'primary'):'';
    const selection=select('warningSource',tr('Forecast service'),options,iso);
    modal(tr('Avalanche bulletins'),
      note(tr('Regional forecasts cannot establish that a slope or route is safe. Always read the current full bulletin, local warnings and on-site signs.'))+
      (local?note(tr('No integrated rating for Klínovec. Check the local mountain rescue service.'))+
        group(link('https://www.horskasluzba.cz/cz/oblasti/krusne-hory','Horská služba · Krušné hory')):'')+
      selection+(iso==='us'?note(tr('US map data needs an authorized relay. Open Avalanche.org for the current forecast.')):'')+
      group(link(advisoryLinks[iso],iso==='other'?tr('Find an avalanche service'):label),update,
        this.rows.length?action('drawZones',this.show?tr('Hide zones'):tr('Show zones')):'')+
      note(detail+tr(' Times on this device. Refresh before travel. No color or a missing rating never means safe.'))+
      (nearest.length?note(tr('Selected fields from public forecasts. OpenSlopes formats the published ratings and omits the full analysis.'))+nearest.map(b=>band(b,now)).join(''):
        local&&ps.length===1?(numbers?note(tr('No zone at these points. Check the local service.')):''):
        note(numbers||!update?tr('No zone at these points. Check the local service.'):tr('No bulletin loaded here. Choose a service and refresh.')))+
      (iso==='cz'||nearest.some(x=>x.iso==='cz')?group(iso==='cz'?'':link(advisoryLinks.cz,tr('Selected bulletin fields · Horská služba ČR')),
        link('https://creativecommons.org/licenses/by-sa/4.0/','CC BY-SA 4.0'),link('https://regions.avalanches.org/',tr('EAWS forecast areas'))):'')+
      (iso==='ch'||nearest.some(x=>x.iso==='ch')?group(slfCredit(),link('https://pro.slf.ch/',tr('SLF feedback'))):'')+
      (iso==='east'||nearest.some(x=>x.iso==='east')?group(link(advisoryLinks.east,'avalanche.report'),link('https://avalanche.report/content/more/open-data/en.html',tr('Sources and terms'))):'')+
      (['east','ch'].includes(iso)||nearest.some(x=>['ch','east'].includes(x.iso))?group(cc()):'')+
      note(tr('Map colors show the highest active rating in the downloaded regional bulletin. Temporal and elevation bands can differ. The app hides expired ratings and asks for a refresh after eight hours.')));
    $('#warningSource').onchange=e=>this.sheet(p,ps,e.target.value);
    this.openPanel=$('#warningSource');
  }
  redrawSheet(){if(this.last)this.sheet(this.last.p,this.last.ps,this.last.iso);}
  under(g){
    this.visible=[];
    const m=this.map;if(!this.show||m.tilt)return;
    const a=m.coordinate(0,0),b=m.coordinate(m.w,m.h);
    const now=Date.now();
    g.save();
    for(const row of this.rows){
      if(row.west>b.lon||row.east<a.lon||row.south>a.lat||row.north<b.lat)continue;
      this.visible.push(row);
      const n=rated(row,now),valid=activeBulletin(row,now);
      g.beginPath();
      for(const polygon of row.shapes)for(const ring of polygon){
        ring.forEach(([lon,lat],i)=>{const [x,y]=m.point({lon,lat});if(!i)g.moveTo(x,y);else g.lineTo(x,y);});g.closePath();
      }
      if(valid){g.fillStyle=ratingColors[n]+'60';g.fill('evenodd');}
      g.strokeStyle=n===5?'#e4273d':n===0&&valid?'#155ccc':'#161619';g.lineWidth=n===5?4:1;g.stroke();
    }
    g.restore();
  }
  tap(x,y){
    if(!this.show||this.map.tilt||this.c.explore?.opts.layers.length)return false;
    const p=this.map.coordinate(x,y);
    if(!this.visible.some(b=>applies(b,p)))return false;
    this.sheet(p);return true;
  }
}
