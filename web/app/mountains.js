import { tr } from './locale.js';
import { normalize,decode,lineColor } from './atlas.js';
import { distance, DEG } from './analysis.js';
import { bearing,compass } from './mountain.js';

export const resorts={
  bcdeff232b:{
    passes:['Klínovec','InterSkiRegion'],
    map:'https://klinovec.cz/mapa/',operations:'https://klinovec.cz/aktualne-z-klinovce/',
    passSite:'https://klinovec.cz/propojeny-interskiregion/',
    centers:[['Loučná · Dámská',12.981,50.403],['Klínovec · Sever',12.971,50.402],['Jáchymov',12.947,50.385],['Neklid',12.938,50.401],['Boží Dar',12.924,50.410]]
  },
  '6d58238a76':{passes:['InterSkiRegion'],passSite:'https://klinovec.cz/propojeny-interskiregion/',
    operations:'https://othal.de/winter/skigebiet/betriebszeiten/'},
  fc76f378a2:{
    passes:['Zermatt','International (Zermatt-Cervinia)'],
    passSite:'https://www.matterhornparadise.ch/en/information/tickets-prices/ski-passes',
    map:'https://www.matterhornparadise.ch/ZBAG/13-trade/01-downloads/03-prospekte-broschueren/panoramic-map-winter.pdf',
    operations:'https://www.matterhornparadise.ch/en/information/lifts-and-pistes',
    centers:[['Sunnegga / Rothorn',7.800,46.019],['Gornergrat',7.777,45.994],['Schwarzsee / Matterhorn',7.720,45.974],['Cervinia',7.649,45.948],['Valtournenche',7.640,45.892]]
  },
  d4086b2e9d:{passes:['Mountain Collective'],passSite:'https://mountaincollective.com/resort/big-sky-resort/',
    map:'https://www.bigskyresort.com/trail-maps',operations:'https://www.bigskyresort.com/current-conditions'},
  '19291bcc85':{passes:['Epic Pass'],map:'https://www.whistlerblackcomb.com/-/aemasset/digital-experience-assets-library/destination-resorts/whistler-blackcomb/mountain-operations/winter-2026-2027/20261123_WB_winter-trail_map_001.pdf',
    operations:'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx'},
  '88a22ba234':{passes:['Epic Pass']},'27206747b0':{passes:['Epic Pass']},'3dad9d62b1':{passes:['Epic Pass']},
  '180faeea32':{passes:['Ski Alpin Card'],passSite:'https://www.saalbach.com/en/winter/skitickets/ski-alpin-card',
    map:'https://www.saalbach.com/de/winter/skigebiet/pistenplan'},
  c2fba992cc:{passes:['Mountain Collective'],passSite:'https://mountaincollective.com/resort/chamonix-france/'},
  '7467b4b92b':{passes:['Mountain Collective'],passSite:'https://mountaincollective.com/resort/niseko-united/'},
  '3ab7375c47':{passes:['Les 3 Vallées'],passSite:'https://www.les3vallees.com/en/skipass',
    operations:'https://www.les3vallees.com/en/live/lifts-and-trails-opening/val-thorens'}
};
export const reference=a=>resorts[a?.id]||{};
export const passes=(a,custom={})=>[...new Set([...(reference(a).passes||[]),...(custom[a.id]||[])])];
export const titleCase=s=>s[0]?.toUpperCase()+s.slice(1).replaceAll('_',' ');
export const categories={
  'Restaurants & huts':'restaurant bar pub fast_food cafe drinking_water alpine_hut wilderness_hut',
  'Toilets & lockers':'toilets locker luggage_locker',
  'Patrol & first aid':'first_aid ambulance_station mountain_rescue rescue_station hospital clinic pharmacy',
  'Rentals & shops':'sports ski outdoor ski_rental rental',
  'Tickets & information':'ticket information',
  'Peaks, bowls & passes':'peak saddle valley cirque basin bowl',
  'Stations & trailheads':'station gate lift_gate parking shelter base trailhead'
};
export const category=kind=>Object.keys(categories).find(t=>categories[t].split(' ').includes(kind))||'Other';
export const landmark=([name,kind,lon,lat])=>({name:name||titleCase(kind),kind,lon,lat});
export function queryPoint(q){
  const pair=q.trim().match(/^([+-]?\d+(?:\.\d+)?)°?\s*[,;\s]\s*([+-]?\d+(?:\.\d+)?)°?$/);
  if(!pair||Math.abs(+pair[1])>90||Math.abs(+pair[2])>180)return null;
  return {lat:+pair[1],lon:+pair[2]};
}
export function sector(a,line){
  const p=line.points[Math.floor(line.points.length/2)];
  if(a.id==='bcdeff232b'){
    const n=String(line.ref);
    if(n==='7')return 'Klínovec · Sever';
    if(['D','2','2a','T','U'].includes(n))return 'Loučná · Dámská';
    if(['A','1','12','I','J','25','26','28'].includes(n))return 'Jáchymov';
    if(['P','K','N','15','16','17','18','19','20','21','27'].includes(n))return 'Neklid';
    if(['L','R','S','V','13','14','22','23'].includes(n))return 'Boží Dar';
    if(n==='24')return 'Rondo';
  }
  if(!p)return tr('Section not confirmed');
  const centers=reference(a).centers;
  if(!centers)return compass(bearing(a,p))+tr(' sector');
  return centers.reduce((best,[name,lon,lat])=>{
    const d=distance(p,{lon,lat});
    return !best||d<best.d?{name,d}:best;
  },null).name;
}

// Compare path angles at a common baseline, reducing the effect of rounded
// heights at closely spaced map vertices. Distances are horizontal metres.
export function lineStats(points){
  let flat=0,length=0,weighted=0,steep=0,anchor=points[0],d=0;
  const bins=[0,0,0,0,0];
  for(let i=1;i<points.length;i++){
    const p=points[i];
    d+=distance(points[i-1],p);
    if((d<40&&i!==points.length-1)||!d)continue;
    if(anchor.z!=null&&p.z!=null){
      const angle=Math.atan2(Math.abs(p.z-anchor.z),d)/DEG;
      weighted+=angle*d;length+=d;
      if(d>=20||!steep)steep=Math.max(steep,angle);
      if(angle<3)flat+=d;
      bins[Math.min(4,Math.floor(angle/10))]+=d;
    }
    anchor=p;d=0;
  }
  return {angle:length?weighted/length:null,steep,flat,length,bins};
}
export function distributions(area,lines){
  const grades=new Map(),angles=[0,0,0,0,0];
  for(const l of lines){
    if(l.lift)continue;
    const k=l.grade||'unrated';
    grades.set(k,(grades.get(k)||0)+l.length);
    lineStats(l.points).bins.forEach((v,i)=>{angles[i]+=v;});
  }
  return {grades:[...grades].sort((a,b)=>b[1]-a[1]).map(([label,v])=>[titleCase(label),v,lineColor(label==='unrated'?'':label,area.scheme)]),
    angles:angles.map((v,i)=>[i===4?'40°+':i*10+'–'+(i+1)*10+'°',v,['#26a69a','#3187dc','#d78422','#da5364','#71458b'][i]])};
}
export function decodeLayer(raw){
  const paths=items=>items.map(([name,kind,s])=>{
    const points=decode(s,false);
    let north=-90,south=90,west=180,east=-180;
    for(const p of points){north=Math.max(north,p.lat);south=Math.min(south,p.lat);west=Math.min(west,p.lon);east=Math.max(east,p.lon);}
    return {name,kind,points,west,east,north,south};
  });
  return {poi:raw[0].map(landmark),ways:paths(raw[1]),trees:paths(raw[2])};
}
export function stations(lines) {
  const bases=[];
  for(const l of lines){
    if(!l.lift)continue;
    const a=l.points[0],b=l.points.at(-1),low=a.z<=b.z?a:b;
    bases.push({...low,name:l.label+' · base',kind:'base'});
    bases.push({...low===a?b:a,name:l.label+' · top',kind:'station'});
  }
  return bases;
}
export function inRing(point,ring) {
  let yes=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [xi,yi]=ring[i],[xj,yj]=ring[j];
    if((yi>point.lat)!==(yj>point.lat)&&point.lon<(xj-xi)*(point.lat-yi)/(yj-yi)+xi)yes=!yes;
  }
  return yes;
}
export function correctionKey(id,l){return [id,l.id,l.name,l.ref,l.lift].join('|');}
export function applyMapReview(area,lines,reviews) {
  const actions=new Map(reviews.filter(r=>r.area===area?.id&&r.state==='active').map(r=>[r.target,r]));
  return lines.flatMap(line=>{
    const r=actions.get(correctionKey(area.id,line));
    if(!r)return [line];
    if(r.kind==='hide')return [];
    const lift=r.kind==='lift'?true:r.kind==='piste'?false:line.lift;
    const grade=lift!==line.lift?'':line.grade;
    return [{...line,original:line,lift,grade,color:lineColor(grade,area.scheme,lift),
      label:r.name||line.label,name:r.name||line.name}];
  });
}
export function makeIndex(byArea,landmarks){
  const index=[];
  for(const [id,features] of Object.entries(byArea)){
    for(const [line,lift,name,ref,grade,former] of features){
      const label=[ref,name].filter(Boolean).join(' · ');
      index.push({id,line,label,kind:lift?'Lift':'Trail',key:normalize([name,ref,grade,lift?'lift':'trail',former].join(' '))});
    }
  }
  for(const [id,points] of Object.entries(landmarks)){
    for(const row of points){
      const p=landmark(row);
      index.push({id,point:p,label:p.name,kind:titleCase(p.kind),key:normalize([p.name,p.kind,category(p.kind)].join(' '))});
    }
  }
  return index;
}
