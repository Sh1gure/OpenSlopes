import { tr } from './locale.js';
import { inRing } from './mountains.js';
import { HOUR } from './weather.js';
import { pragueTime } from './klinovec.js';
import { sources } from '../../relay/sources.mjs';

export const advisoryLinks={
  ch:'https://www.slf.ch/en/avalanche-bulletin-and-snow-situation/',
  us:'https://avalanche.org/',
  ca:'https://avalanche.ca/map',
  cz:'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved',
  east:'https://avalanche.report/bulletin/latest',
  other:'https://www.avalanches.org/'
};
export const ratings=['Unrated','Low','Moderate','Considerable','High','Very high'];
export const ratingColors=['#9da6ac','#55b64f','#ffff00','#ff9933','#ef252b','#241616'];
const agencies={
  'AT-07':'Avalanche Warning Service of the Province of Tyrol',
  'AT-02':'Avalanche Warning Service Carinthia, Office of the Carinthian Provincial Government',
  'IT-32-BZ':'Avalanche Warning Service of the Autonomous Province of Bolzano',
  'IT-32-TN':'Avalanche Warning Service of the Autonomous Province of Trento'
};
export const europeanRegions=Object.keys(agencies);
export const swiss='WSL Institute for Snow and Avalanche Research SLF';
export function serviceFor(p){
  if(!p)return 'other';
  const {lon,lat}=p;
  if(p.iso==='CZ'||(!p.iso&&lon>12&&lon<18.93&&lat>=48.55&&lat<51.1))return 'cz';
  if(p.iso==='CA')return 'ca';
  if(p.iso==='US'||(lon<=-65&&lon>=-170&&lat>=25&&lat<=72))return 'us';
  if(p.iso==='CH'||(lon>=5.87&&lon<=10.5&&lat>=45.7&&lat<=47.9&&p.iso!=='AT'))return 'ch';
  if(lon>=9.3&&lon<15.2&&lat>45.4&&lat<48.1)return 'east';
  return 'other';
}
const instant=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(s)?Date.parse(/(?:Z|[+-]\d\d:\d\d)$/i.test(s)?s:s+'Z'):NaN;
const norm=s=>typeof s==='string'?s.replaceAll('_',' ').trim().toLowerCase():'';
function polygons(geometry){
  if(geometry?.type==='Polygon')return [geometry.coordinates];
  if(geometry?.type==='MultiPolygon')return geometry.coordinates;
  return [];
}
function region(feature){
  const shapes=polygons(feature.geometry);
  let west=180,east=-180,south=90,north=-90;
  for(const polygon of shapes)for(const ring of polygon)for(const [x,y] of ring){
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>180||Math.abs(y)>90)throw new Error(tr('Unsupported bulletin boundary.'));
    west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);
  }
  return {shapes,west,east,south,north};
}
export function applies(item,p){
  if(p.lat<item.south||p.lat>item.north||p.lon<item.west||p.lon>item.east)return false;
  return item.shapes.some(rings=>rings.length&&inRing(p,rings[0])&&!rings.slice(1).some(ring=>inRing(p,ring)));
}
// Czech Mountain Rescue publishes a dated morning report for two ranges.
// The page does not provide an end time. Stop showing the rating at the
// earlier of eight hours after publication and the next Prague midnight.
// An unrecognized layout, split levels or a date error leaves the zone blank.
const czechZones=[
  {id:'CZ-04',name:'Krkonoše',url:sources.czGiants},
  {id:'CZ-06',name:'Jeseníky',url:sources.czJeseniky}
];
export function czechBulletins(pages,areas,now=Date.now()){
  const out=[];
  for(const [i,r] of czechZones.entries()){
    const raw=pages[i],area=areas.features?.find(f=>f.properties?.id===r.id);
    if(!area||typeof raw!=='string'||!raw.includes('<h1>'+r.name+'</h1>'))continue;
    const body=raw.match(/<div class="avalancheForecastPanel">([\s\S]*?)<div class="avalancheWeatherPanel">/i)?.[1];
    if(!body)continue;
    const date=body.match(/<h2>\s*Lavinová předpověď\s+(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4}),\s*(\d{1,2}):(\d{2})\s*<\/h2>/i);
    if(!date)continue;
    const [,d,m,y,h,mi]=date.map(Number);
    const issued=pragueTime(y,m-1,d,h,mi);
    const local=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(new Date(issued)).map(x=>[x.type,+x.value]));
    if(y!==local.year||m!==local.month||d!==local.day||h!==local.hour||mi!==local.minute||issued>now)continue;
    const levels=new Set(Array.from(body.matchAll(/alt="([1-5])\.\s*stupeň lavinového nebezpečí\s*-\s*([^"<>]{1,48})"/gi),m=>m[1]+'. '+m[2]));
    if(levels.size!==1||(body.match(/class="avalancheDayPart"/g)||[]).length!==1)continue;
    const label=[...levels][0],level=+label[0];
    const references=Array.from(body.matchAll(/#level_(\d+)/g),m=>Number(m[1]));
    if(!references.length||!references.every(v=>v===level))continue;
    const problems=[];
    for(const entry of body.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)){
      const table=entry[1],problem=table.match(/class="[^"]*warningCaptionIcon[^"]*"[^>]*alt="([^"<>]{1,95})"/i);
      if(!problem)continue;
      const aspects=table.match(/alt="Nebezpečná expozice ([^"<>]{1,75})"/i)?.[1];
      const elevation=table.replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').match(/\b(nad|pod) \d{3,4} m n\. m\./i)?.[0];
      problems.push({text:problem[1],context:[aspects,elevation].filter(Boolean).join(' · ')});
    }
    const end=Math.min(pragueTime(y,m-1,d+1,0,0),issued+8*HOUR);
    out.push({...region(area),...r,iso:'cz',now,issued,start:issued,end,publishedOnly:true,
      agency:'Horská služba ČR',danger:[{level,text:label.slice(3),context:''}],problems});
  }
  if(!out.length)throw new Error(tr('No matching avalanche bulletins. Check the original publication.'));
  return out;
}
function elevationText(e){
  const range=[e?.lowerBound,e?.upperBound].filter(v=>v!=null);
  if(!range.length)return '';
  const meters=range.every(v=>Number.isFinite(+v));
  return (range.length===1?(e.lowerBound!=null?'above ':'below '):'')+range.join('–')+(meters?' m':'');
}
function context(row){
  return [row.validTimePeriod==='all_day'?'':norm(row.validTimePeriod),elevationText(row.elevation),
    Array.isArray(row.aspects)&&row.aspects.length?row.aspects.join(', '):''].filter(Boolean).join(' · ');
}
export function caaml(payload,areas,iso,now=Date.now()){
  const byID=new Map();
  for(const area of areas)for(const feature of area.features||[]){
    const q=feature.properties;
    if(q?.end_date)continue;
    const id=q?.sector_id?'CH-'+q.sector_id:q?.id;
    if(id)byID.set(id,region(feature));
  }
  const out=[];
  for(const b of payload.bulletins||[]){
    const issued=instant(b.publicationTime),start=instant(b.validTime?.startTime),end=instant(b.validTime?.endTime);
    for(const entry of b.regions||[]){
      const id=entry.regionID,boundary=byID.get(id);
      if(!boundary)continue;
      const agency=iso==='ch'?swiss:agencies[europeanRegions.find(k=>id.startsWith(k+'-'))];
      if(!agency)continue;
      const danger=(b.dangerRatings||[]).map(d=>({
        text:norm(d.mainValue)||'unrated',level:Math.max(0,ratings.map(x=>x.toLowerCase()).indexOf(norm(d.mainValue))),context:context(d)
      }));
      const problems=(b.avalancheProblems||[]).map(d=>({text:norm(d.problemType)||'unspecified',context:context(d)}));
      out.push({...boundary,id,issued,start,end,now,name:entry.name||id,agency,danger,problems,
        url:advisoryLinks[iso]+(iso==='east'?'?region='+encodeURIComponent(id):''),iso});
    }
  }
  if(!out.length)throw new Error(tr('No matching avalanche bulletins. Check the original publication.'));
  return out;
}
export function avalancheMap(payload,now=Date.now()){
  if(!payload?.features?.length)throw new Error(tr('Forecast boundaries unavailable.'));
  return payload.features.map(f=>{
    const p=f.properties,level=Number.isInteger(p.danger_level)&&p.danger_level>=1&&p.danger_level<=5?p.danger_level:0;
    const start=instant(p.start_date);
    const url=[p.link,p.center_link].find(s=>typeof s==='string'&&s.startsWith('https://'))||advisoryLinks.us;
    return {...region(f),iso:'us',id:'US-'+f.id,name:p.name,agency:p.center,issued:start,start,end:instant(p.end_date),now,
      url,warning:!!p.warning?.product,off:!!p.off_season,danger:[{level,text:p.danger||'No rating',context:''}],problems:[]};
  });
}
export function activeBulletin(b,now=Date.now()){
  return !b.off&&b.start<=now&&b.end>now&&b.issued<=now&&now>=b.now-60000&&now-b.now<8*HOUR;
}
export const rated=(b,now=Date.now())=>activeBulletin(b,now)?Math.max(0,...b.danger.map(r=>r.level)):0;
function intersects(a,b,region){
  const west=Math.min(a.lon,b.lon),east=Math.max(a.lon,b.lon);
  const south=Math.min(a.lat,b.lat),north=Math.max(a.lat,b.lat);
  if(east-west>180||east<region.west||west>region.east||north<region.south||south>region.north)return false;
  const dx=b.lon-a.lon,dy=b.lat-a.lat;
  for(const poly of region.shapes)for(const ring of poly){
    for(let i=0,j=ring.length-1;i<ring.length;j=i++){
      const [x,y]=ring[j],[u,v]=ring[i];
      if(Math.max(x,u)<west||Math.min(x,u)>east||Math.max(y,v)<south||Math.min(y,v)>north)continue;
      const side1=dx*(y-a.lat)-dy*(x-a.lon),side2=dx*(v-a.lat)-dy*(u-a.lon);
      const side3=(u-x)*(a.lat-y)-(v-y)*(a.lon-x),side4=(u-x)*(b.lat-y)-(v-y)*(b.lon-x);
      if(side1*side2<=0&&side3*side4<=0)return true;
    }
  }
  return false;
}
export function alongRoute(points,rows){
  let west=180,east=-180,south=90,north=-90;
  for(const p of points){
    west=Math.min(west,p.lon);east=Math.max(east,p.lon);north=Math.max(north,p.lat);south=Math.min(south,p.lat);
  }
  return rows.filter(b=>east>=b.west&&west<=b.east&&north>=b.south&&south<=b.north&&
    points.some((p,i)=>applies(b,p)||i>0&&!p.break&&intersects(points[i-1],p,b)));
}
