// One public SkiResort Černá Hora – Pec snapshot covers its member areas.
// Request Czech names even on English devices to match the local map labels.
export const hubURL='https://data.skiresort.cz/api/v2/status?lang=cs';

export function inHubRegion(area){
  if(area?.iso!=='CZ'||area.custom)return false;
  const lon=area.lon??area.center?.[0],lat=area.lat??area.center?.[1];
  return Number.isFinite(lon)&&Number.isFinite(lat)&&lon>=15.69&&lon<=15.825&&lat>=50.62&&lat<=50.75;
}

const key=s=>typeof s==='string'?s.normalize('NFD').replace(/\p{Diacritic}/gu,'')
  .toLowerCase().trim().replace(/^ski\s*areal\s+/,'').replace(/\s+/g,' '):'';
const instant=s=>typeof s==='string'?Date.parse(s):NaN;
const clock=s=>typeof s==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);

function credits(meta){
  const list=[
    {name:'Data Hub SkiResort ČERNÁ HORA – PEC (MEGA PLUS s.r.o.), data.skiresort.cz',url:'https://data.skiresort.cz/status'},
    {name:'Zdroj dat: www.holidayinfo.cz, (c) Sitour CZ',url:'https://www.holidayinfo.cz/'}
  ];
  // Keep the published credits, but never accept navigation targets from the feed.
  if(Array.isArray(meta.attributions))for(const item of meta.attributions.slice(0,20)){
    const name=typeof item?.text==='string'&&item.text.trim().slice(0,200);
    if(name&&!list.some(c=>c.name.includes(name)))list.push({name,url:'https://data.skiresort.cz/docs/licence'});
  }
  return list;
}

export function hubReport(area,json,now=Date.now()){
  if(!inHubRegion(area)||!area.id||!Array.isArray(json?.data)||!json.meta||json.meta.stale)return null;
  const issued=instant(json.meta.snapshotAt??json.meta.generatedAt);
  let expires=issued+30*60000;
  if(!Number.isFinite(issued)||issued>now+120000||expires<=now)return null;
  // A town can precede the ski area in the atlas. Never choose by distance
  // alone or allow a neighbouring area's report to overwrite this one.
  const names=new Set([area.title,area.name].flatMap(s=>typeof s==='string'?s.split(/\s+[-–—·]\s+/).map(key):[]).filter(Boolean));
  const matches=json.data.filter(a=>/^area:[a-z0-9-]+$/.test(a?.areaId)&&names.has(key(a.name)));
  if(matches.length!==1)return null;
  const {areaId,items,seasonPhase}=matches[0];
  if(!Array.isArray(items)||items.length>4500||seasonPhase!=='in-season')return null;
  const lines=[],seen=new Set();
  for(const item of items){
    // Day and night sessions may disagree. Never use scheduled hours, a
    // summer lift or lastKnown to infer that a winter slope is open.
    if(item?.session!=='day'||!['lift','slope'].includes(item.entityType))continue;
    const {entityId,entityType,name,status,todayHours:h}=item;
    if(typeof entityId!=='string'||!entityId.startsWith(entityType+':'+areaId.slice(5)+':')||
      seen.has(entityId)||typeof name!=='string'||!name.trim())return null;
    seen.add(entityId);
    const until=instant(item.validUntil);
    const valid=!item.stale&&until>Math.max(issued,now);
    if(valid)expires=Math.min(expires,until);
    const state=valid&&['open','closed','scheduled','hold'].includes(status)?status:'unknown';
    const hours=valid&&h&&!h.conflict&&clock(h.opens)&&clock(h.closes)?h.opens+' – '+h.closes:'';
    // The operator's piste code follows the two scoped prefixes (5a, 1a2).
    // Lift identifiers can differ from the map, so match those by name.
    const code=entityId.slice((entityType+':'+areaId.slice(5)+':').length);
    const ref=entityType==='slope'&&/^[1-9]\d?[a-e]\d?$/.test(code)?code:'';
    lines.push({name:name.trim().slice(0,160),lift:entityType==='lift',ref,state,groomed:false,hours});
  }
  if(!lines.some(l=>!l.lift&&l.state!=='unknown'))return null;
  return {area:area.id,issued,expires,retrievedOnly:true,source:'SkiResort ČERNÁ HORA – PEC',lines,credits:credits(json.meta)};
}
