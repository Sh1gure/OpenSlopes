import { tr } from './locale.js';
import { distance } from './analysis.js';
const valid=v=>v!=null&&v!==''&&Number.isFinite(+v)&&+v>=0;
const near=(p,rows)=>rows.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)).map(r=>({...r,meters:distance(p,r)})).filter(r=>r.meters<120000).sort((a,b)=>a.meters-b.meters).slice(0,4);
export function imisStations(p,sites,daily){
  const rows=near(p,sites.filter(s=>s.type?.includes('SNOW')).map(s=>({code:s.code,name:s.label,lat:s.lat,lon:s.lon,elevation:s.elevation})));
  return rows.map(s=>({...s,values:daily.filter(t=>t.station_code===s.code&&valid(t.HS)).map(t=>({
    date:t.measure_date.slice(0,10),depth:+t.HS,newSnow:valid(t.HN_1D)?+t.HN_1D:null
  })).sort((a,b)=>a.date.localeCompare(b.date))})).filter(s=>s.values.length);
}
export function bcStations(p,siteData){
  return near(p,siteData.features.filter(s=>s.properties.STATUS==='Active'&&/^[1-9][A-Z]\d\dP$/.test(s.properties.LOCATION_ID)).map(s=>{
    const r=s.properties;
    return {code:r.LOCATION_ID,name:r.LOCATION_NAME,lat:r.LATITUDE,lon:r.LONGITUDE,elevation:r.ELEVATION};
  }));
}
function samples(csv,codes,fn){
  const [header,...lines]=csv.trim().split(/\r?\n/);
  const fields=header.split(',').map(d=>d.trim().split(' ')[0]);
  if(fields[0]!=='DATE(UTC)')throw new Error(tr('The snow water archive is unavailable.'));
  const columns=codes.map(c=>fields.indexOf(c));
  for(const line of lines){
    const row=line.split(','),date=row[0].slice(0,10);
    if(!/^\d{4}-\d\d-\d\d$/.test(date))continue;
    columns.forEach((column,i)=>{if(column>=1&&valid(row[column]))fn(i,date,+row[column]);});
  }
}
// One reading per date. Where a station has enough years, use the median
// water equivalent on the same calendar date in the 1991–2020 baseline.
export function bcNormals(archive,stations){
  const byYear=stations.map(()=>new Map()),codes=stations.map(s=>s.code);
  samples(archive,codes,(i,date,v)=>{if(date>='1991-01-01'&&date<'2021-01-01')byYear[i].set(date,v);});
  return Object.fromEntries(byYear.map((values,i)=>{
    const groups=new Map();
    for(const [date,v] of values){
      const key=date.slice(5);
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key).push(v);
    }
    return [codes[i],Object.fromEntries([...groups].filter(([,v])=>v.length>=10).map(([k,all])=>{
      const sorted=all.sort((a,b)=>a-b),n=sorted.length;
      return [k,[(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2,n]];
    }))];
  }));
}
export function bcReadings(stations,season,normals,recent){
  const raw=stations.map(()=>new Map());
  samples(season,stations.map(s=>s.code),(i,date,swe)=>raw[i].set(date,{date,swe}));
  return stations.map((s,i)=>{
    for(const line of (recent[i]||'').trim().split(/\r?\n/).slice(1)){
      const [code,,,,,,t,value,u,,sd,unit]=line.split(',');
      if(code!==s.code||!Number.isFinite(Date.parse(t)))continue;
      const date=t.slice(0,10),row=raw[i].get(date)||{date};
      if(valid(value)&&u==='mm')row.swe=+value;
      if(valid(sd)&&unit==='cm')row.depth=+sd;
      if(row.depth!=null||row.swe!=null)raw[i].set(date,row);
    }
    return {...s,values:[...raw[i].values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-90).map(r=>{
      const [normal,count]=normals?.[s.code]?.[r.date.slice(5)]||[];
      return {...r,normal,count};
    })};
  }).filter(s=>s.values.length);
}
