import { tr,counted,userLocale,decimal,localCountry } from './locale.js';
import { klDirectory,klSelection,klSpec } from './ore.js';
import {meetings,arrivalIndex,arrivals,meetingCard,contextFor,drawMeeting} from './arrivals.js';
import { MapDetails,resortPlaces } from './map-details.js';
import { $,esc,featRow,lineCard,gradeName,place,stat,flag,dateLabel } from './ui.js';
import { action,field,select,group,note,line,form,check,pickFiles,prettyBytes,binary } from './controls.js';
import { modal,close,areasDialog } from './sheets.js';
import { AREAS,KLINOVEC,DISCOVER,nearby,normalize,bytes,getLines,bounds } from './atlas.js';
import { bearing,compass } from './mountain.js';
import { distance } from './analysis.js';
import { reference,passes,titleCase,category,categories,queryPoint,sector,lineStats,distributions,stations,applyMapReview,correctionKey,makeIndex } from './mountains.js';
import { native,call,download } from './recorder.js';
import { uid } from './storage.js';
import { labels } from './weather.js';

const orePlaces=[...meetings,...resortPlaces];
const data=name=>bytes(name).then(r=>r.json());
const all=(v,label)=>[['',label],...[...new Set(v.filter(Boolean))].sort().map(k=>[k,k])];
const center=m=>({lat:m.lat,lon:m.lon});
const at=p=>p.lat.toFixed(5)+', '+p.lon.toFixed(5);
const featureType=k=>k==='peak'&&document.documentElement.lang==='cs'?'Vrchol':tr(titleCase(k));
const nearLabel=(p,q,f)=>{const d=distance(p,q);return(d<900?f.height(d)+' '+f.m:f.dist(d,1)+' '+f.km)+' '+compass(bearing(p,q));};
const asHeight=(f,z)=>f.height(z)+' '+f.m;
const operations=(c,a,l)=>c.conditions?.label(a,l)||'';
function facilities(spec,onReport=false){
  if(!spec)return '';
  return [spec.night&&!onReport?tr('Night skiing · check times'):'',
    spec.snowmaking?tr('Snowmaking'):''].filter(Boolean).join(' · ');
}
function resortDetail(spec,line,report){
  const grade=spec?.grade&&spec.grade!==line.grade?tr('Resort grade')+' · '+gradeName(spec):'';
  const text=[grade,facilities(spec,report?.hours==='Night skiing available')].filter(Boolean).join(' · ');
  return text?note(text):'';
}
const href=(url,text)=>url?action('link',text,url,'quiet'):'';
export async function external(url) {
  const u=new URL(url);
  if(u.protocol!=='https:'||u.username||u.password)throw new Error(tr('Choose a secure website.'));
  if(native)return call('external',{url:u.href});
  const link=document.createElement('a');link.href=u.href;link.rel='noopener noreferrer';link.target='_blank';link.referrerPolicy='no-referrer';link.click();
}
const locationRow=(a,act='choose',extra='')=>`<button class="feat-row" data-act="${act}" data-value="${a.id}">
  <span class="flag-wrap">${flag(a)}</span><span><b>${esc(a.title)}</b><small>${place(a)}${extra?' · '+esc(extra):''}</small></span></button>`;
const bars=(stats,f)=>{
  const total=stats.reduce((v,r)=>v+r[1],0)||1;
  return '<div class="mix">'+stats.map(([name,value,color])=>`<div><div class="row"><b>${esc(tr(name))}</b><span>${f.dist(value)} ${f.km} · ${Math.round(100*value/total)}%</span></div>
    <div><i style="background:${color};width:${100*value/total}%"></i></div></div>`).join('')+'</div>';
};
function keepInside(box,p){return p.lon>=box.west&&p.lon<=box.east&&p.lat>=box.south&&p.lat<=box.north;}
function canopy(places){
  if(!places?.length)return null;
  let west=180,east=-180,north=-90,south=90;
  for(const p of places){west=Math.min(west,p.west);east=Math.max(east,p.east);south=Math.min(south,p.south);north=Math.max(north,p.north);}
  const dx=Math.max(.00005,(east-west)/1200),dy=Math.max(.00005,(north-south)/1200);
  const c=document.createElement('canvas');
  c.width=Math.ceil((east-west)/dx)+1;c.height=Math.ceil((north-south)/dy)+1;
  const g=c.getContext('2d',{willReadFrequently:true});g.fillStyle='black';
  for(const area of places){
    if(area.points.length<3)continue;
    g.beginPath();for(const p of area.points)g.lineTo((p.lon-west)/dx,(north-p.lat)/dy);
    g.closePath();g.fill();
  }
  const pixels=g.getImageData(0,0,c.width,c.height).data;
  return (lon,lat)=>lon>=west&&lon<=east&&lat>=south&&lat<=north&&pixels[4*(Math.floor((north-lat)/dy)*c.width+Math.floor((lon-west)/dx))+3]>96;
}
export class Guide extends MapDetails {
  constructor(c){
    super(c.map);
    this.c=c;this.info={};this.userPasses={};this.reviews=[];this.index=null;
    this.map.onOverlap=items=>{
      if(items.length===1)return this.trail(items[0]);
      modal(tr('Lines here'),'<div class="rows">'+items.map(l=>featRow(l,c.f)).join('')+'</div>');
    };
    this.map.features.push(this);
  }
  async init(){
    [,this.info,this.userPasses,this.reviews]=await Promise.all([
      this.loadRegions().catch(()=>{}),data('guide').catch(()=>({})),
      this.c.db.readSetting('passes').then(x=>x||{}),this.c.db.readSetting('reviews').then(x=>x||[])
    ]);
    this.installAreas();
    for(const a of AREAS.values())a.search+=' '+normalize(Object.values(this.info[a.id]?.towns||{}).join(' '));
  }
  installAreas(){
    for(const [key,a] of AREAS)if(a.custom)AREAS.delete(key);
    for(const r of this.reviews)if(r.state==='active'&&r.kind==='area'){
      AREAS.set(r.id,{...r.point,name:r.name,title:r.name,id:r.id,region:tr('Local addition'),country:'',iso:'',search:normalize(r.name),custom:true,runs:0,lifts:0});
    }
  }
  lines(a,lines){return applyMapReview(a,lines,this.reviews);}
  source(a){
    this.mask=null;this.mark=null;
    this.map.lines=this.lines(a,this.map.lines);
    this.bases=stations(this.map.lines);
    return super.source(a);
  }
  loadFailed(){this.c.notify(tr('Additional local map details could not load.'));}
  wood(lon,lat){
    if(!this.data?.trees.length)return false;
    this.mask??=canopy(this.data.trees);
    return this.mask?.(lon,lat)||false;
  }
  priorities(){
    const c=this.c,fix=c.map.here||c.recording.points.at(-1),favorites=c.prefs.favorites;
    const planned=(c.trips||[]).filter(t=>t.end>=new Date().toISOString().slice(0,10)).flatMap(t=>t.areas);
    const local=fix?nearby(fix,35000).map(n=>n.area.id):[];
    const featured=DISCOVER.map(q=>[...AREAS.keys()].find(id=>id.startsWith(q)));
    const ids=[...new Set([...favorites,...local,...planned,...featured])].filter(id=>AREAS.has(id));
    const badge=a=>[favorites.includes(a.id)?tr('Favorite'):'',planned.includes(a.id)?tr('Trip'):'',local.includes(a.id)?nearLabel(fix,a,c.f):''].filter(Boolean).join(' · ');
    return {ids,badge};
  }
  search(){
    const c=this.c,areas=[...AREAS.values()],{ids,badge}=this.priorities();
    const regions=all(areas.map(a=>a.region),tr('Any region'));
    const cards=all(areas.flatMap(a=>passes(a,this.userPasses)),tr('Any pass'));
    modal(tr('Search'),`<label class="find"><input id="areaQuery" type="search" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="${tr("Search the mountain")}" placeholder="${tr("Resort, trail, town, day or lat, lon")}"></label>
      <details class="filters"><summary>${tr("Region, pass & favorites")}</summary><div class="grid2">${select('searchRegion',tr('Region'),regions,'')}${select('searchPass',tr('Pass'),cards,'')}</div>${check('onlyFav',tr('Only favorites'))}</details>
      <div id="areaResults" class="rows"></div>`,'search-sheet');
    const input=$('#areaQuery'),results=$('#areaResults');
    let limit=32,more=25;
    const render=()=>{
      if(!input.isConnected)return;
      const q=normalize(input.value.trim()),words=q.split(/\s+/),point=queryPoint(input.value);
      const region=$('#searchRegion').value,pass=$('#searchPass').value,fav=$('#onlyFav').checked;
      const match=a=>!!a&&(!region||a.region===region)&&(!pass||passes(a,this.userPasses).includes(pass))&&(!fav||c.prefs.favorites.includes(a.id));
      const allowed=new Set(areas.filter(match).map(a=>a.id));
      const priority=a=>(ids.includes(a.id)?ids.indexOf(a.id):999);
      const score=a=>normalize(a.title)===q?0:a.search.startsWith(q)?1:normalize(a.title).includes(q)?2:3;
      const found=q||region||pass||fav?areas.filter(a=>allowed.has(a.id)&&words.every(w=>a.search.includes(w))).sort((a,b)=>score(a)-score(b)||priority(a)-priority(b)):ids.map(id=>AREAS.get(id));
      const matches=k=>words.every(w=>normalize(k).includes(w));
      let html=point?line('mapQuery',at(point),tr('Go to coordinates'),at(point)):'';
      html+='<div class="eyebrow">'+(q||region||pass||fav?counted(found.length,'ski area'):tr('Favorites & featured'))+'</div>'+
        found.slice(0,limit).map(a=>locationRow(a,'choose',badge(a))).join('')+
        (found.length>limit?`<button class="quiet full" id="moreAreas">${tr("More resorts")}</button>`:'');
      if(q){
        const saved=(c.library?.list||[]).filter(p=>matches([p.name,p.notes,p.collection,p.symbol].join(' '))&&
          (!(fav||pass||region)||nearby(p.points[0],25000).some(x=>allowed.has(x.area.id))));
        const days=c.items.filter(d=>matches([d.title,d.date,d.notes,AREAS.get(d.areaId)?.title].join(' '))&&(!(fav||region||pass)||allowed.has(d.areaId)));
        if(saved.length||days.length)html+=`<div class="eyebrow">${tr("Saved on this device")}</div>`+
          saved.slice(0,more).map(p=>line('placeCard',p.name,p.type,p.id)).join('')+days.slice(0,more).map(d=>line('day',d.title,d.date,d.id)).join('');
        if(q.length>=2&&this.index){
          const rank=a=>a.id===c.area?.id?0:ids.includes(a.id)?1:2;
          const direct=new Set(found.map(a=>a.id));
          const rows=this.index.filter(v=>allowed.has(v.id)&&
            (direct.has(v.id)?words.every(w=>v.key.includes(w)):
            words.every(w=>v.key.includes(w)||AREAS.get(v.id).search.includes(w))&&words.some(w=>v.key.includes(w))));
          rows.sort((a,b)=>rank(a)-rank(b)||Number(!a.key.startsWith(q))-Number(!b.key.startsWith(q)));
          if(rows.length){
            html+=`<div class="eyebrow">${tr("Trails, lifts & places ·")} `+rows.length+'</div>';
            this.found=rows;
            html+=rows.slice(0,more).map((r,i)=>{
              const a=AREAS.get(r.id),status=r.directory?operations(c,a,r.directory):r.line==null?'':operations(c,a,{id:r.line,label:r.label,lift:r.kind==='Lift'});
              return line('searchHit',r.label,[a.title,tr(r.kind),status].filter(Boolean).join(' · '),i);
            }).join('');
          }
          if(Math.max(rows.length,saved.length,days.length)>more)html+=`<button class="quiet full" id="moreHits">${tr("Show more matches")}</button>`;
          if(!rows.length&&!found.length&&!point&&!days.length&&!saved.length)html+=note(tr('No matches in the offline index. You can still record anywhere.'));
        }else if(!this.index)html+=note(tr('Loading trail and landmark index…'));
      }
      results.innerHTML=html;
      if($('#moreAreas'))$('#moreAreas').onclick=()=>{limit+=42;render();};
      if($('#moreHits'))$('#moreHits').onclick=()=>{more+=45;render();};
    };
    for(const el of [input,$('#searchRegion'),$('#searchPass'),$('#onlyFav')])el.oninput=()=>{limit=32;more=25;render();results.scrollTop=0;};
    input.onkeydown=e=>{if(e.key==='Enter')results.querySelector('button')?.click();};
    render();if(innerWidth>760)input.focus();
    if(!this.index){
      const revisions=this.reviews;
      this.loading??=Promise.all([data('search'),data('landmarks')]).then(async([a,b])=>{
        // Use the same reviewed geometry as the map. A numeric line ID
        // alone can refer to another line after a catalog update.
        const edited=new Set([KLINOVEC,...revisions.filter(r=>r.state==='active'&&r.target).map(r=>r.area)]);
        let local=[];
        for(const id of edited){
          const area=AREAS.get(id);
          if(!area||area.custom)continue;
          const rows=this.lines(area,await getLines(area));
          if(revisions!==this.reviews)return;
          if(id===KLINOVEC)local=rows;
          a[id]=rows.filter(l=>l.name||l.ref).map(l=>[l.id,l.lift,l.label,l.ref,l.grade,l.former]);
        }
        this.index=makeIndex(a,b);
        const kl=AREAS.get(KLINOVEC);
        const listing=klDirectory(kl,local);
        // A named run appears once. Its card lists any separately mapped sections.
        const combined=new Set(listing.filter(x=>x.sections.length>1).flatMap(x=>x.sections.map(l=>l.id)));
        this.index=this.index.filter(r=>r.id!==KLINOVEC||!combined.has(r.line));
        for(const entry of listing.filter(x=>x.sections.length!==1)){
          const {ref,label,grade,lift}=entry;
          this.index.push({id:kl.id,directory:entry,label:ref+' · '+label,kind:lift?'Lift':'Trail',
            key:normalize([ref,label,grade,entry.former,lift?'lift vlek pás lanovka':'trail sjezdovka'].join(' '))});
        }
        for(const p of orePlaces.filter(p=>!p.ref))this.index.push({id:KLINOVEC,point:p,label:p.name,kind:p.ref?'Ski area boundary':titleCase(p.kind),key:normalize([p.name,p.kind,p.alias].join(' '))});
        this.index.push(...arrivalIndex.map(p=>({...p,key:normalize(p.key)})));
      });
      this.loading.then(render).catch(()=>{this.loading=null;if(input.isConnected)c.notify(tr('Landmark search unavailable.'));});
    }
  }
  async hit(r){
    close();
    if(r.arrival!=null)return arrivals(this.c,r.arrival);
    if(r.point?.meeting)return this.point(r.point);
    if(r.point)return this.focus(r.point,r.id);
    if(r.directory)return this.oreLine(r.directory.ref);
    await this.c.home(r.id);
    const l=this.map.lines.find(x=>x.id===r.line);
    if(l)this.c.pick(l);
  }
  async focus(p,id){
    const c=this.c;
    close();
    if(c.recording.meta){c.followGps(false);this.map.center(p);}
    else if(c.area?.id!==id||c.view!=='home')await c.home(id||nearby(p,14000)[0]?.area.id||null,p);
    if(this.map.selected&&c.view==='home')c.pick(null);
    this.mark=p;
    if(p.meeting){
      // Show the whole meeting area on short phones. The map grip still
      // expands the resort sheet or recording controls on demand.
      if(this.map.frame.h<185&&!$('#mapView').classList.contains('folded')&&$('.grip')?.offsetWidth)
        await c.act('fold');
      this.map.ppm=Math.max(.88,this.map.ppm);
    }
    this.map.center(p);this.map.schedule();
  }
  async view(resort){
    const c=this.c,f=c.f,a=AREAS.get(resort)||c.area;
    if(!a)return modal(tr('Explore'),group(action('areas',tr('Find a resort')),action('mapLibrary',tr('Map library')),action('patrol',tr('Coordinates')),action('explore',tr('Terrain')),action('packs',tr('Offline maps')),action('correctMap',tr('Map corrections'))));
    const rows=this.lines(a,await getLines(a)),info=this.info[a.id]||{},r=reference(a);
    const current=c.area?.id===a.id;
    const high=Math.max(...rows.map(l=>l.high)),low=Math.min(...rows.map(l=>l.low));
    const passesHere=passes(a,this.userPasses);
    const visits=c.items.filter(d=>d.areaId===a.id||d.areaIds?.includes(a.id));
    const sectors=[...new Set(rows.map(l=>sector(a,l)))].sort();
    const town=info.towns?.[document.documentElement.lang]||a.locality||'';
    const details=this.regions[a.id];
    const site=info.site||r.operations||r.passSite;
    const kl=a.id===KLINOVEC;
    const ore=kl?`<section class="ore-guide"><b>Krušné hory · ${f.height(1244)} ${f.m}</b><span>Klínovec · Neklid · Boží Dar</span></section>`:'';
    modal(a.title,`<div class="flow" id="guideData" data-area="${esc(a.id)}">
      ${ore}<div class="caption">${flag(a)} ${esc([town,kl?'':a.region,localCountry(a)].filter(Boolean).join(' · '))}</div>
      ${rows.length?`<div class="grid2">${stat('peak',kl?tr('Mapped base'):tr('Base'),f.height(low),f.m)}${stat('peak',kl?tr('Top of trails'):tr('Top'),f.height(high),f.m)}</div>`:''}
      ${group(action('conditions',tr('Conditions'),a.id,'primary'),action('patrol',tr('Ski patrol'),a.id,'outline'),
        current?action('browse',tr('Trails & lifts')):action('choose',tr('Show on map'),a.id),current?action('amenities',tr('Places & paths')):'',
        action('paperMap',tr('Trail maps'),a.id),action('packs',tr('Offline maps'),a.id),action('compareAreas',tr('Compare'),a.id),action('explore',tr('Terrain & history')))}
      ${kl&&current?line('sample',tr('Ride a Klínovec sample day'),tr('Six simulated runs on mapped trails')):''}
      ${current?group(action('mapLibrary',tr('Map library')),action('tripNew',tr('Plan trip'),a.id),action('correctMap',tr('Map corrections')),kl?action('arrivals',tr('Meeting points & parking')):''):''}
      ${details?note(tr('Includes local paths, landmarks and forests where mapped.')):note(tr('Lift stations and trails only. Additional local features unavailable here.'))}
      <div id="guideReport" style="display:contents">${c.conditions?.teaser(a)||''}</div>
      ${kl?`<h3>${tr("Plan a visit")}</h3>`+note(tr('The operator lists ')+f.dist(31500)+' '+f.km+tr(' of slopes, five chairlifts, eight tows and five conveyors. Mapped lengths and lines can differ. The pass includes Fichtelberg in Germany from 1½ days. Check the current terms and shuttle schedule.'))+
        group(href('https://klinovec.cz/skibus/',tr('Ski bus')),href('https://klinovec.cz/teplota/',tr('Temperatures')),href('https://klinovec.cz/zive-vysilani-webkamer/',tr('Webcams')),action('choose',tr('Fichtelberg map'),'6d58238a76','quiet')):''}
      ${rows.length?`<h3>${tr("Trail mix")}</h3>`+bars(distributions(a,rows).grades,f)+note(tr('Approximate map sectors · ')+sectors.join('  /  ')):''}
      <h3>${tr("Passes")}</h3>${note(passesHere.length?passesHere.join(' · ')+tr('. Confirm availability, dates and restrictions with the operator.'):tr('No verified pass details saved for this area.'))}
      ${group(href(r.passSite||(passesHere.includes('Epic Pass')?'https://www.epicpass.com/regions/destination.aspx':''),tr('Check access')),action('customPass',tr('My passes'),a.id),href(site,tr('Resort website')))}
      ${c.conditions?.banner(a)||''}
      <h3>${tr("Visits ·")} ${counted(new Set(visits.map(v=>v.date)).size,'day')}</h3>
      <div class="rows">${visits.map(d=>line('day',d.title,dateLabel(d.date),d.id)).join('')||note(tr('Recorded days at this mountain will appear here.'))}</div></div>`);
  }
  refreshStatus(){
    const root=$('#sheet');
    if(!root.open)return;
    const search=root.querySelector('#trailQuery, #areaQuery');
    if(search?.oninput) {
      const results=root.querySelector('#areaResults, #trails'),top=results?.scrollTop||0;
      search.oninput();
      if(results)results.scrollTop=top;
    }else if(root.querySelector('#oreEntry')){
      this.oreLine($('#oreEntry').dataset.ref).catch(()=>{});
    }else if(root.querySelector('.trail-extra')&&this.activeLine){
      this.trail(this.activeLine);
    }else if(root.querySelector('#guideData')){
      this.view($('#guideData').dataset.area).catch(()=>{});
    }
  }
  browse(){
    const a=this.c.area,rows=this.map.lines,c=this.c;
    if(!a)return this.search();
    const listing=klDirectory(a,rows),kl=listing.length>0;
    const every=kl?rows.concat(listing):rows;
    const sectors=all(every.map(l=>sector(a,l)),tr('All sectors'));
    const kinds=all(every.map(gradeName),tr('Any grade or type'));
    const state=[['',tr('Any status')],['open',tr('Open')],['closed',tr('Closed')],['scheduled',tr('Scheduled')],['hold',tr('On hold')],['groomed',tr('Groomed')]];
    modal(tr('Trails & lifts'),`<label class="find"><input type="search" id="trailQuery" placeholder="${tr("Trail number, name or difficulty")}" aria-label="${tr("Find a line")}"></label>
      <div id="filter" class="segments"><button aria-pressed="true">${tr("Trails")}</button><button aria-pressed="false">${tr("Lifts")}</button></div>
      ${kl?'<div class="row ore-selector"><small id="oreCount"></small>'+action('sectionMode',tr('Map sections'),'','quiet')+'</div>':''}
      <details class="filters"><summary>${tr("Sector, grade & status")}</summary><div class="grid2">${select('sector',tr('Sector'),sectors,'')}${select('grade',tr('Type'),kinds,'')}</div>${select('ops',tr('Conditions'),state,'')}
        ${kl?select('klFeature',tr('Resort facilities'),[['',tr('All')],['night',tr('Night skiing · check times')],['snowmaking',tr('Snowmaking')]],''):''}</details>
      <div id="trails" class="rows"></div>${group(action('guide',tr('Resort guide'),'','quiet'),action('conditions',tr('Conditions'),a.id,'quiet'))}`,'search-sheet');
    let lift=false,sections=false;
    const show=()=>{
      const q=normalize($('#trailQuery').value.trim()),grade=$('#grade').value,place=$('#sector').value,ops=$('#ops').value;
      const useList=kl&&!sections,source=useList?listing:rows;
      const feature=kl?$('#klFeature').value:'';
      const terms=q.split(/\s+/).filter(Boolean);
      const matches=source.filter(l=>{
        const spec=klSpec(a,l);
        if(feature&&!spec?.[feature])return false;
        if(l.lift!==lift||grade&&gradeName(l)!==grade&&(!spec?.grade||gradeName(spec)!==grade)||place&&sector(a,l)!==place||ops&&!c.conditions?.matches(a,l,ops))return false;
        if(!terms.length)return true;
        // Keep the report source and times visible without matching them as trail numbers.
        const report=c.conditions?.state(a,l);
        const text=normalize([l.label,l.former,l.ref,gradeName(l),spec?.grade?gradeName(spec):'',facilities(spec),sector(a,l),
          report?tr(labels[report.state]):'',report?.groomed?tr('Groomed'):''].join(' '));
        return terms.every(t=>text.includes(t));
      });
      if(kl){
        const text=useList?tr('Resort lengths'):tr('Mapped lengths');
        $('#oreCount').textContent=matches.length+' / '+source.filter(l=>l.lift===lift).length+' · '+text;
        $('[data-act="sectionMode"]').textContent=useList?tr('Map sections'):tr('Resort list');
      }
      matches.sort((l,r)=>String(l.ref||l.name).localeCompare(String(r.ref||r.name),userLocale(),{numeric:true}));
      const root=$('#trails');
      root.innerHTML=matches.map(l=>{
        const parts=l.sections,extra=!parts?'':parts.length>1?counted(parts.length,'section'):
          l.boundary?tr('Area boundary'):!parts.length?tr('No verified map line'):'';
        const details=[extra,operations(c,a,l)].filter(Boolean).join(' · ');
        return parts?.length===1?featRow(l,c.f,details,'line',parts[0].id):
          parts?featRow(l,c.f,details,'oreLine',l.ref):featRow(l,c.f,details);
      }).join('')||note(ops?tr('No matches with current data. Refresh Conditions or check the resort.'):tr('No matches.'));
      root.scrollTop=0;
    };
    if(kl)$('[data-act="sectionMode"]').onclick=e=>{e.stopPropagation();sections=!sections;show();};
    [...$('#filter').children].forEach((el,i)=>el.onclick=()=>{
      for(const b of $('#filter').children)b.setAttribute('aria-pressed',String(b===el));
      lift=!!i;$('#grade').value='';if(kl&&lift&&$('#klFeature').value==='snowmaking')$('#klFeature').value='';show();
    });
    for(const id of ['trailQuery','section','sector','grade','ops','klFeature'])if($('#'+id))$('#'+id).oninput=show;
    show();
  }
  async oreLine(ref){
    const c=this.c,a=AREAS.get(KLINOVEC),f=c.f;
    if(c.area?.id!==a.id&&!c.recording.meta)await c.home(a.id);
    const current=c.area?.id===a.id;
    const rows=current?this.map.lines:this.lines(a,await getLines(a));
    const r=klDirectory(a,rows).find(p=>p.ref===ref);
    if(!r)return;
    const selected=klSelection(r);
    if(current&&selected){close();return c.pick(selected);}
    const status=operations(c,a,r);
    modal(r.ref+' · '+r.label,note(a.title+' · '+gradeName(r))+
      `<div class="grid2" id="oreEntry" data-ref="${esc(ref)}">`+stat('route',tr('Full length'),f.height(r.length),f.m)+
      (r.lift?stat('lift',tr('Capacity'),r.spec.capacity,tr('riders/h')):
        stat('vertical',tr('Vertical'),f.height(r.spec.drop),f.m))+'</div>'+
      resortDetail(r.spec,r,c.conditions?.state(a,r))+
      (ref==='7'?note(tr('The resort places its skicross course in MiniAreál.'))+href('https://klinovec.cz/snowpark/',tr('Parks and skicross')):'')+
      (status?note(status):'')+
      (r.boundary&&current?action('boundary',tr('Show area boundary'),r.ref,'primary full'):
        note(current?tr('No verified map line. Use the resort map to check the location.'):tr('This trail is outside your recording map.')))+
      (current?contextFor(ref,rows):'')+
      group(action('paperMap',tr('Official trail map'),a.id),action('ops',tr('Status'),a.id))+
      href(reference(a).map,tr('Skiareál Klínovec · December 2026'))+
      (current?action('browse',tr('All trails and lifts'),'','outline full'):''));
  }
  trail(l){
    this.activeLine=l;
    modal(l.label,lineCard(l,this.c.f,this.trailInfo(l),klSpec(this.map.area,l)).replace('data-act="deselect"','data-act="close"'));
  }
  trailInfo(l){
    this.activeLine=l;
    const a=this.map.area,c=this.c,f=c.f;
    if(!a)return '';
    const spec=klSpec(a,l),op=operations(c,a,l);
    if(l.grouped){
      const parts=l.sections.map(s=>line('line',f.dist(s.length,2)+' '+f.km+' · '+gradeName(s),
        asHeight(f,s.high)+' → '+asHeight(f,s.low),s.id)).join('');
      const sectorName=l.ref==='24'?'Klínovec → Neklid → Jáchymov':sector(a,l);
      return '<div class="trail-extra">'+note([counted(l.sections.length,'section'),sectorName,op].filter(Boolean).join(' · '))+
        resortDetail(spec,l,c.conditions?.state(a,l))+
        note(tr('The resort lists the full route. The map highlights separate sections and leaves gaps where the route is unclear.'))+
        '<h3>'+tr('Map sections')+'</h3><div class="rows">'+parts+'</div>'+
        group(action('ops',tr('Status'),a.id),action('paperMap',tr('Official trail map'),a.id))+
        href(reference(a).map,tr('Skiareál Klínovec · December 2026'))+'</div>';
    }
    const x=lineStats(l.points),d=this.info[a.id]?.details?.[l.id]||[];
    const [seats,capacity,seconds,bubble,heated,detach,operator]=d;
    const report=c.conditions?.state(a,l);
    const details=[sector(a,l)+tr(' (approx.)'),op,operator].filter(Boolean).join(' · ');
    const full=report?.length||spec?.length;
    const groupEntry=spec&&this.map.lines.filter(row=>String(row.ref)===spec.ref&&row.lift===l.lift).length>1;
    const lift=[seats?seats+tr(' seats'):'',(report?.capacity||spec?.capacity||capacity)?(report?.capacity||spec?.capacity||capacity)+tr(' riders/h'):'',seconds?decimal(seconds/60)+' min':'',bubble?tr('Bubble'):'',heated?tr('Heated'):'',detach?tr('Detachable'):''].filter(Boolean);
    return `<div class="trail-extra">
      ${full?note(tr('Operator length · ')+asHeight(f,full)+(spec?.drop?' · '+tr('Vertical')+' '+asHeight(f,spec.drop):'')):''}
      ${resortDetail(spec,l,report)}
      ${l.lift?note(lift.join(' · ')||tr('Lift capacity unavailable.')):''}
      ${note(details)}
      ${l.former?note(tr('Also mapped as ')+l.former):''}
      ${groupEntry?action('oreLine',tr('Show all mapped sections'),spec.ref,'quiet full'):''}
      ${l.lift?'':`<div class="data-list">
        <span>${tr("Average / steepest")}</span><b>${x.angle==null?'—':decimal(x.angle)}° / ${decimal(x.steep)}°</b>
        <span>${tr("Flat sections (&lt;3°)")}</span><b>${asHeight(f,x.flat)}</b>
      </div>`}
      ${group(action('mapProfile',tr('Terrain & sun'),l.id,'quiet'),action('correctMap',tr('Correction'),l.id,'quiet'),action('ops',tr('Status'),a.id,'quiet'))}
      ${spec?href(reference(a).map,tr('Skiareál Klínovec · December 2026')):''}
      </div>`;
  }
  compare(first,id){
    const c=this.c,a=AREAS.get(first)||c.area;
    if(!id){this.compareFirst=a.id;return areasDialog(c.prefs,'secondArea');}
    const b=AREAS.get(id);
    return Promise.all([a,b].map(async area=>{
      const lines=this.lines(area,await getLines(area)),mix=distributions(area,lines);
      return `<section class="flow"><h3>${esc(area.title)}</h3>
        <b>${tr("Trail angle")}</b>${bars(mix.angles,c.f)}
        <b>${tr("Local grades ·")} ${esc(tr(titleCase(area.scheme||'local')))}</b>${bars(mix.grades,c.f)}</section>`;
    })).then(([left,right])=>modal(tr('Compare mountains'),note(tr('Shares of mapped length. Path angles use sections around 40 m. Ratings are local and overlapping trails can count twice.'))+
      '<div class="grid2 compare-mix">'+left+right+'</div>'+action('compareAreas',tr('Compare another resort'),a.id),'wide'));
  }
  async amenities(){
    await this.ready;
    const list=[...(this.map.area?.id===KLINOVEC?orePlaces:[]),...(this.data?.poi||[]),...this.bases,...(this.data?.ways||[]).filter(p=>p.name||p.kind==='cliff').map(p=>({...p.points[Math.floor(p.points.length/2)],kind:p.kind,name:p.name||titleCase(p.kind),path:p.points}))];
    const c=this.c,origin=this.map.here||center(this.map);
    this.places=list.map(p=>({...p,group:p.meeting?tr('Meeting points'):p.ref?tr('Ski area boundaries'):p.path?tr('Roads, paths & cliffs'):tr(category(p.kind)),d:distance(p,origin)})).sort((a,b)=>a.d-b.d);
    modal(tr('Mountain places'),field('poiQuery',tr('Find a place or path'),'','search')+
      select('poiKind',tr('Category'),all(this.places.map(p=>p.group),tr('All categories')),'')+
      note((this.map.area?.id===KLINOVEC?tr('Local map features and Klínovec ski-school meeting areas.'):this.data?tr('Local OpenStreetMap landmarks.'):tr('Only mapped lift stations available here.'))+tr(' Sorted from ')+(this.map.here?tr('your fix.'):tr('map center.')))+
      '<div class="rows" id="amenities"></div>','search-sheet');
    const render=()=>{
      const q=normalize($('#poiQuery').value.trim()),kind=$('#poiKind').value;
      const results=this.places.map((p,i)=>!kind||p.group===kind?normalize([p.name,p.kind,p.group,p.alias].join(' ')).includes(q)?
        line('poi',p.name,featureType(p.kind)+' · '+nearLabel(origin,p,c.f),i):'':'').filter(Boolean);
      $('#amenities').innerHTML=results.join('')||note(tr('No mapped places for this search.'));
    };
    $('#poiQuery').oninput=$('#poiKind').onchange=render;render();
  }
  point(p){
    if(p.meeting)return meetingCard(this,p);
    this.c.focusPoint=p;
    this.pointShown=p;
    modal(p.name||featureType(p.kind),note(featureType(p.kind)+' · '+at(p))+
      note(tr('Map labels may be incomplete or out of date. Use Ski patrol for verified contacts.'))+
      group(action('showPoi',tr('Show on map'),'','primary'),action('savePoi',tr('Save place')),action('pointInfo',tr('Terrain')),action('patrol',tr('Ski patrol'))));
  }
  correct(value){
    const c=this.c,a=this.map.area,active=value==null||value===''?null:this.map.lines.find(l=>l.id===+value);
    const l=active?.original||active;
    const kinds=l?[['name',tr('Correct a name')],['lift',tr('Mark as a lift')],['piste',tr('Mark as a ski trail')],['hide',tr('Hide incorrect line')]]:[['area',tr('Missing ski area at map center')]];
    const point=center(this.map);
    form(tr('Map corrections'),note(l?l.label+' · '+a.title:tr('Center the map on a missing ski area before adding it. For a wrong lift or piste, select the line first.'))+
      select('mapKind',tr('Change'),kinds,kinds[0][0])+field('fixName',tr('Name'),active?.label||'','text','maxlength="100"')+
      field('mapReason',tr('Source or reason'),'','text','maxlength="400"')+note(l?tr('Review before applying.'):tr('Map center · ')+at(point)),
      tr('Save for review'),async()=>{
        const name=$('#fixName').value.trim(),kind=$('#mapKind').value;
        if(!name&&['name','area'].includes(kind))throw new Error(tr('Add the correct name.'));
        const item={id:uid(),state:'pending',area:a?.id,point,old:l?.label||'',name,kind,line:l?.id,
          target:l?correctionKey(a.id,l):null,note:$('#mapReason').value,time:Date.now()};
        await this.saveReviews([...this.reviews,item]);this.review();
      },line('mapReview',tr('Review corrections'),this.reviews.length+tr(' saved on this device')));
  }
  async saveReviews(list){
    await this.c.db.saveSetting('reviews',list);this.reviews=list;this.installAreas();this.index=this.loading=null;
  }
  review(){
    modal(tr('Review corrections'),note(tr('Review and apply to this device. Export sends nothing automatically. Include only information you have rights to share.'))+
      this.reviews.map(r=>`<div class="small-info"><b>${esc(tr(r.state)+' · '+tr(r.kind)+' · '+(r.old||at(r.point)))}</b>
      <p>${esc([AREAS.get(r.area)?.title,r.name,r.note].filter(Boolean).join(' · '))}</p>
      ${group(r.state==='active'?'':action('mapApprove',tr('Apply locally'),r.id,'primary'),action('removeFix',r.state==='active'?tr('Undo & remove'):tr('Discard'),r.id))}</div>`).join('')+
      (this.reviews.length?action('exportFixes',tr('Export reports as JSON')):note(tr('There are no reports.'))));
  }
  async apply(id,on){
    const item=this.reviews.find(r=>r.id===id);
    if(!item)return;
    const current=this.map.area?.id;
    const list=this.reviews.filter(r=>r!==item&&(!on||!item.target||r.target!==item.target||r.state!=='active'));
    if(on)list.push({...item,state:'active'});
    await this.saveReviews(list);
    if(this.c.view==='home'){
      const id=item.kind==='area'?(on?item.id:current===item.id?item.area:current):current;
      await this.c.home(id);
    }
    else if(this.c.view==='record')await this.c.showRecording();
    this.review();
  }
  async paper(id){
    const a=AREAS.get(id)||this.map.area;
    const info=this.info[a.id]||{},r=reference(a);
    const doc=await this.c.db.readPack('paper-'+a.id);
    modal(tr('Trail maps'),note(a.title+tr(' · Map links open the publisher or archive. Check the season and the current signs on the mountain.'))+
      group(href(r.map,tr('Official trail map')),href(info.site,tr('Resort website')),info.maps?href('https://skimap.org/skiareas/view/'+Number(info.maps),tr('SkiMap.org archive')):'')+
      (!r.map&&!info.site&&!info.maps?note(tr('No publisher link is listed. Select your own copy below.')):'')+
      (doc?note(doc.name+' · '+prettyBytes(doc.bytes.length)+' · '+new Date(doc.saved).toLocaleDateString(userLocale()))+
        group(action('paperShow',tr('Open offline'),a.id,'primary'),action('paperDelete',tr('Remove'),a.id,'danger text-btn')):'')+
      note(tr('Import a PDF, PNG or JPEG up to 24 MB that you are allowed to keep. The copy stays on this device.'))+
      action('paperAdd',doc?tr('Replace offline copy'):tr('Save a permitted copy'),a.id));
  }
  async paperAdd(id){
    const [file]=await pickFiles('.png,.jpg,.jpeg,.pdf,application/pdf,image/jpeg,image/png');
    if(!file)return;
    if(file.size>24000000)throw new Error(tr('Use a trail map up to 24 MB.'));
    const bytes=new Uint8Array(await file.arrayBuffer());
    const type=bytes[0]===255&&bytes[1]===216?'jpeg':bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'png':
      String.fromCharCode(...bytes.slice(0,5))==='%PDF-'?'pdf':null;
    if(!type)throw new Error(tr('Choose a PDF, PNG or JPEG.'));
    await this.c.db.setPack('paper-'+id,{name:file.name,bytes,type,saved:Date.now()});return this.paper(id);
  }
  async paperShow(id){
    const doc=await this.c.db.readPack('paper-'+id),pdf=doc.type==='pdf';
    if(pdf)return binary('Trail-map.pdf',doc.bytes,'application/pdf');
    const url=URL.createObjectURL(new Blob([doc.bytes],{type:'image/'+doc.type}));
    modal(tr('Offline map'),`<div class="paper-map"><img alt="${tr("Saved trail map")}" id="paperImage" src="${url}"></div>`+
      field('paperZoom',tr('Zoom'),'1','range','min="1" max="6" step=".1"')+action('paperMap',tr('Back to trail maps'),id),'wide');
    const image=$('#paperImage');
    image.onload=image.onerror=()=>URL.revokeObjectURL(url);
    $('#paperZoom').oninput=e=>image.style.width=e.target.value*100+'%';
  }
  course(fix,points=[]){
    let degrees=fix?.heading;
    if(!Number.isFinite(degrees)||degrees<0){
      const from=points.slice(-14).reverse().find(p=>fix.t-p.t<90000&&distance(p,fix)>Math.max(8,fix.acc||0));
      degrees=from?bearing(from,fix):null;
    }
    this.gpsHeading=degrees;
    if(!this.orient)this.indicate(degrees);
  }
  indicate(angle){
    this.map.heading=angle;
    const el=$('#compass');
    if(!el)return;
    el.querySelector('i').style.transform='rotate('+(angle||0)+'deg)';
    el.querySelector('b').textContent=Number.isFinite(angle)?compass(angle):compass(0);
    el.setAttribute('aria-label',tr('Orientation · ')+(Number.isFinite(angle)?Math.round(angle)+'°':tr('North up')));
    this.map.schedule();
  }
  orientDialog(){
    const a=this.map.heading;
    modal(tr('Orientation'),note(tr('North is up. The arrow shows ')+(this.orient?tr('device heading'):Number.isFinite(a)?tr('your last GPS course'):tr('north until a heading is available'))+'.')+
      (Number.isFinite(a)?'<h2>'+Math.round(a)+'° · '+compass(a)+'</h2>':'')+
      group(action('orient',this.orient?tr('Use GPS course'):tr('Use device compass')),action('north',tr('North up')),action('restoreArea',tr('Resort view')),action('locate',this.c.recording.meta?tr('Follow recording'):tr('My location'))));
  }
  async sensor(){
    if(this.orient){this.stopSensor();return this.orientDialog();}
    if(!window.DeviceOrientationEvent)throw new Error(tr('No device compass available. Record a track for GPS course.'));
    if(typeof DeviceOrientationEvent.requestPermission==='function'&&await DeviceOrientationEvent.requestPermission()!=='granted')throw new Error(tr('Motion permission is needed to show the compass.'));
    let last=0;
    this.orient=e=>{
      if(performance.now()-last<140)return;
      const a=e.webkitCompassHeading??(e.absolute&&e.alpha!=null?360-e.alpha:null);
      if(!Number.isFinite(a))return;
      this.indicate((a+(screen.orientation?.angle||0)+360)%360);last=performance.now();
    };
    for(const ev of ['deviceorientationabsolute','deviceorientation'])window.addEventListener(ev,this.orient);
    const current=this.orient;
    setTimeout(()=>{if(!last&&this.orient===current){this.stopSensor();this.c.notify(tr('No compass reading. Using GPS course.'));}},5000);
    close();
  }
  stopSensor(){
    if(this.orient)for(const ev of ['deviceorientationabsolute','deviceorientation'])window.removeEventListener(ev,this.orient);
    this.orient=null;this.indicate(this.gpsHeading);
  }
  paintExtras(g,boxes,show){
    drawMeeting(this,g,boxes);
    if(this.mark&&!this.mark.meeting){
      if(this.mark.path){
        g.beginPath();for(const p of this.mark.path)g.lineTo(...m.point(p));g.strokeStyle='#923cce';g.lineWidth=4;g.stroke();
      }
      show(this.mark,this.mark.name||at(this.mark),'#943857',false,true);
    }
  }
  tap(x,y){
    if(this.c.explore?.opts.layers.length)return false;
    const target=this.targets.find(hit=>Math.abs(x-hit.x)<=hit.w/2&&Math.abs(y-hit.y)<=hit.h+3);
    if(!target)return false;
    if(target.p.kind)this.point(target.p);else this.map.onHold(target.p);
    return true;
  }
}
export const guideActions={
  guide:(c,id)=>c.guide.view(id),
  link:(_,url)=>external(url),
  mapQuery:(c,str)=>c.guide.focus(queryPoint(str)),
  oreLine:(c,id)=>c.guide.oreLine(id),
  arrivals:c=>arrivals(c),
  parking:(c,i)=>arrivals(c,+i),
  meeting:(c,i)=>c.guide.point(meetings[+i-1]),
  clearMeeting(c){close();c.guide.mark=null;c.map.schedule();},
  searchHit:(c,i)=>c.guide.hit(c.guide.found[+i]),
  mapProfile:(c,i)=>c.explore.profile(c.map.lines.find(l=>l.id===+i)),
  compareAreas:(c,id)=>c.guide.compare(id),
  secondArea:(c,id)=>c.guide.compare(c.guide.compareFirst,id),
  amenities:c=>c.guide.amenities(),
  poi:(c,i)=>c.guide.point(c.guide.places[+i]),
  boundary(c,id){const p=orePlaces.find(t=>t.ref===id);if(p)c.guide.point(p);},
  showPoi:c=>c.guide.focus(c.guide.pointShown,c.guide.pointShown.meeting?KLINOVEC:c.area?.id),
  savePoi(c){
    const p=c.guide.pointShown;
    const name=p.meeting?p.name+' · '+tr('Approximate area'):p.name;
    return c.library.edit({type:'place',name,points:[{lat:p.lat,lon:p.lon,...(Number.isFinite(p.z)?{z:p.z}:{})}]},true);
  },
  customPass(c,id){
    const g=c.guide;
    form(tr('My passes'),field('myPasses',tr('Pass names separated by commas'),(g.userPasses[id]||[]).join(', '),'text','maxlength="260"')+
      note(tr('These personal entries appear in resort search. No account connection is used.')),tr('Save'),async()=>{
        g.userPasses[id]=[...new Set($('#myPasses').value.split(',').map(p=>p.trim()).filter(Boolean))];
        await c.db.saveSetting('passes',g.userPasses);await g.view(id);
      });
  },
  paperMap:(c,id)=>c.guide.paper(id),
  paperAdd:(c,id)=>c.guide.paperAdd(id),
  paperShow:(c,id)=>c.guide.paperShow(id),
  async paperDelete(c,id){await c.db.setPack('paper-'+id,null);return c.guide.paper(id);},
  correctMap:(c,value)=>c.guide.correct(value),
  mapReview:c=>c.guide.review(),
  mapApprove:(c,id)=>c.guide.apply(id,true),
  removeFix:(c,id)=>c.guide.apply(id,false),
  exportFixes:c=>download('OpenSlopes-map-reports.json',JSON.stringify({format:'OpenSlopes map reports',version:1,reviews:c.guide.reviews},null,2),'application/json'),
  compass:c=>c.guide.orientDialog(),
  orient:c=>c.guide.sensor(),
  north(c){close();if(c.map.tilt)c.map.toggle('tilt');c.guide.stopSensor();c.guide.indicate(null);},
  restoreArea(c){
    close();c.followGps(false);
    if(c.view==='home')return c.home(c.area?.id||c.prefs.areaId);
    if(c.map.lines.length){c.map.fitPoints(c.map.lines.flatMap(l=>l.points),true);c.map.userPan=true;c.map.schedule();}
    else c.map.fit();
  }
};
