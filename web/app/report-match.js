import { distance } from './analysis.js';

// Whole names only. Remove common resort labels on either side of a name,
// but never look for a substring in a resort, village, region or URL slug.
function words(text){
  return text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
    .replace(/ß/g,'ss').replace(/ø/g,'o').replace(/ł/g,'l').replace(/æ/g,'ae')
    .replace(/[^\p{L}0-9]+/gu,' ').trim()
    .replace(/^(?:ski ?(?:areal?|arena|centrum|park|gebiet|zentrum|region|resort|center|centar|station|lifte|liftkarussell)|ski) /,'')
    .replace(/^(?:lyzarsky areal|horsky resort|domaine skiable|area sciistica|smucisca|olympic center|wintersportgebiet|bergbahn(?:en)?|stacja narciarska|osrodek narciarski|kompleks narciarski|snow park) /,'')
    .replace(/^estacion? (?:de? esqui|invernal|de muntanya)(?: (?:y|i) (?:de )?(?:montana|muntanya))? (?:de )?/,'')
    .replace(/ (?:sport relax resort|ski resort|ski center|ski centre|skisenter|skisenteret|alpinsenter|skitrekk|skisystem|ski ?arena|skiheiser|skilifte|ski|alpin|fjellpark|fjellheisar|vrch)$/,'')
    .split(' ');
}
const separator=/[,/·()–—]|\s+-\s+/;
function names(primary,aliases=[]){
  const keys=new Map();
  function add(text,rank){
    // The atlas and operator sometimes list the same towns in reverse order.
    const value=text.split(separator).flatMap(words).filter(Boolean).sort().join(' ');
    if(value.length<3||!/\p{L}/u.test(value)||/^(ski|skiarena|skiareal|arena|resort|areal|park|centrum|center|station)$/.test(value))return;
    keys.set(value,Math.max(keys.get(value)||0,rank));
  }
  for(const name of new Set(primary)){
    if(typeof name!=='string'||name.length>300)continue;
    add(name,3);
    for(const part of name.split(separator)){
      add(part,1);
      if(part.includes('-'))for(const token of part.split('-'))add(token,1);
    }
  }
  if(Array.isArray(aliases)){
    for(const alias of aliases.slice(0,32)){
      if(typeof alias==='string'&&alias.length<=200)add(alias,2);
    }
  }
  return keys;
}
function valid(point){
  return Number.isFinite(point?.lat)&&Math.abs(point.lat)<=90&&
    Number.isFinite(point.lon)&&Math.abs(point.lon)<=180;
}
function consider(best,id,candidate,score){
  const prev=best.get(id);
  if(!prev||score>prev.score)best.set(id,{candidate,score});
  else if(score===prev.score&&prev.candidate!==candidate)prev.candidate=null;
}
function compatible(area,r,score,metres){
  const a=area.lifts,b=r.lifts?.total;
  if(b!=null&&!Number.isSafeInteger(b))return false;
  // A small hill inside a large pass is not the whole pass. Maps and
  // operators can still disagree on conveyors and split lift sections.
  const small=Math.min(a,b),large=Math.max(a,b);
  if(small>0&&large>(score===6?small*2.5+1:small*2))return false;
  // Large interlinked ski areas can have widely separated centres. Allow
  // extra distance there only on a full name or explicit alias match.
  if(score===6)return metres<=(small>=30?15000:8000);
  if(score===5){
    const own=words(r.name),label=words(area.name||area.title);
    if(own.some(word=>word.length>=4&&label.includes(word)))return metres<=(small>=30?13000:5500);
    return metres<=2200;
  }
  return metres<=4500;
}

// A report must have a unique best match in both directions. In particular,
// one resort group's report cannot silently become every sector's report.
export function matchReports(areas,resorts){
  const index=new Map(),bestArea=new Map(),bestReport=new Map();
  for(const area of areas){
    if(!area)continue;
    const point={lat:area.lat??area.center?.[1],lon:area.lon??area.center?.[0]};
    if(!area.id||typeof area.iso!=='string'||!/^[A-Z]{2}$/i.test(area.iso)||!valid(point))continue;
    const iso=area.iso.toLowerCase();
    for(const [name,rank] of names([area.name,area.title])){
      const k=iso+' '+name;
      if(!index.has(k))index.set(k,[]);
      index.get(k).push({area,point,rank});
    }
  }
  const reports=new Map(),owners=new Map();
  for(const r of resorts){
    if(!valid(r?.location)||typeof r.id!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(r.id)||
       typeof r.country!=='string'||!/^[a-z]{2}$/.test(r.country)||
       typeof r.name!=='string'||!r.name.trim()||r.name.length>200)continue;
    const keys=names([r.name],r.aliases);
    const id=r.country+'/'+r.id;
    reports.set(id,reports.has(id)?null:{r,keys});
    for(const [name,rank] of keys){
      if(rank===1)continue;
      const k=r.country+' '+name;
      owners.set(k,(owners.get(k)||0)+1);
    }
  }
  for(const report of reports.values()){
    if(!report)continue; // Conflicting records at the same details URL.
    const {r,keys}=report;
    for(const [name,rank] of keys){
      const k=r.country+' '+name;
      // Aliases can be names of whole ski passes or regions.
      if(rank===2&&owners.get(k)>1)continue;
      for(const {area,point,rank:areaRank} of index.get(k)||[]){
        const score=rank+areaRank;
        // At least one side must be a complete primary name.
        if(score<4||!compatible(area,r,score,distance(point,r.location)))continue;
        consider(bestArea,r,area.id,score);
        consider(bestReport,area.id,r,score);
      }
    }
  }
  const matches=new Map();
  for(const [id,{candidate}] of bestReport){
    if(bestArea.get(candidate)?.candidate===id)matches.set(id,candidate);
  }
  return matches;
}
