import { tr } from './locale.js';
import { unzipSync,zipSync,strFromU8,strToU8 } from 'fflate';
import { validPoint, MAX_GAP } from './analysis.js';
import { esc } from './ui.js';

export function skiArchive(bytes) {
  let total=0,members=0;
  const files=unzipSync(bytes,{filter:file=>{
    if(++members>5000)throw new Error(tr('Too many files in this archive.'));
    if(!/(^|\/)(rawgps\.csv|gps\.csv|metadata\.xml|nodes\.csv|track\.xml)$/i.test(file.name))return false;
    total+=file.originalSize;
    if(total>60000000 || file.originalSize<1 && file.size>2048)throw new Error(tr('Oversized ski archive.'));
    return true;
  }});
  const folders=new Set(Object.keys(files).filter(name=>/(^|\/)(?:rawgps|gps|nodes)\.csv$/i.test(name)).map(name=>name.slice(0,name.lastIndexOf('/')+1)));
  if(folders.size>1)throw new Error(tr('Select individual ski archives. This file contains multiple tracks.'));
  const get=key=>{
    const f=Object.keys(files).find(k=>folders.has(k.slice(0,k.lastIndexOf('/')+1))&&k.split('/').pop().toLowerCase()===key);
    return f?strFromU8(files[f]):'';
  };
  const nodes=get('nodes.csv'),skiz=!!nodes;
  const csv=nodes||get('gps.csv')||get('rawgps.csv');
  if(!csv)throw new Error(tr('No supported GPS table. For older database backups export a timed GPX instead.'));
  const metadata=skiz?get('track.xml'):get('metadata.xml');
  if(metadata.length>3000000||/<!DOCTYPE|<!ENTITY/i.test(metadata))throw new Error(tr('Unsupported metadata.'));
  const points=[];let skipped=0;
  for(const row of csv.split(/\r?\n/)){
    const parts=row.trim().replaceAll('"','').split(',');
    if(!parts[0]||/^#|^time/i.test(parts[0]))continue;
    const t=+parts[0],z=parts[3]?.trim()?+parts[3]:null;
    const p={t:Math.round(t>1e11?t:t*1000),lat:+parts[1],lon:+parts[2],z};
    if(!parts[1]?.trim()||!parts[2]?.trim()||!validPoint(p)||p.t<315532800000||p.t<=(points.at(-1)?.t??0)){
      skipped++;continue;
    }
    const v=+parts[5],acc=+parts[6];
    if(parts[5]&&v>=0&&v<65)p.v=v;
    if(!skiz&&acc>0&&acc<=500)p.acc=acc;
    points.push(p);
    if(points.length>180000)throw new Error(tr('Import one day of at most 180,000 fixes.'));
  }
  if(points.length<2)throw new Error(tr('No usable timed GPS points in this ski archive.'));
  return {source:skiz?'Ski Tracks':'Slopes',points,metadata,skipped};
}
export function archiveInfo(xml) {
  if(!xml)return {};
  const root=new DOMParser().parseFromString(xml,'application/xml').documentElement;
  if(root.localName==='parsererror')return {invalid:true};
  const attr=(...keys)=>keys.map(k=>root.getAttribute(k)||root.getElementsByTagName(k)[0]?.textContent?.trim()).find(Boolean);
  const type=attr('sport','equipment','activityType','activity')||'';
  const suffix=attr('start')?.match(/[+-]\d\d:?\d\d$/)?.[0];
  const actions=[];
  for(const node of root.getElementsByTagName('Action')){
    const parse=attr=>Date.parse((node.getAttribute(attr)||'').replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) ([+-]\d\d)(\d\d)$/, '$1T$2$3:$4'));
    const start=parse('start'),end=parse('end'),kind=node.getAttribute('type')?.toLowerCase();
    if(['run','lift'].includes(kind)&&Number.isFinite(start)&&end>start)actions.push({start,end,kind});
  }
  return {title:attr('locationName','name','Name','title'),notes:attr('notes','Notes','note','description'),
    tz:attr('timeZoneOffset','tz')||suffix,actions,sport:/snow[ -]?board/i.test(type)?'snowboard':/ski/i.test(type)?'ski':null};
}
export function localArchiveDate(t,offset){
  const m=/^([+-])(\d\d):?(\d\d)$/.exec(offset||'');
  const mins=m&&Number(m[2])<=14&&Number(m[3])<=59?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3])):0;
  return new Date(t+mins*60000).toISOString().slice(0,10);
}
export function toKmz(day){
  const parts=[];
  let last;
  for(const p of day.points){
    if(day.driveCut&&p.t>day.driveCut)continue;
    if(!last||p.break||p.t-last.t>MAX_GAP)parts.push([]);
    parts.at(-1).push(p);
    last=p;
  }
  const lines=parts.filter(p=>p.length>1).map(pts=>{
    const alt=pts.every(p=>Number.isFinite(p.z));
    const path=pts.map(p=>[p.lon,p.lat,...(alt?[p.z]:[])].join(',')).join(' ');
    return `<LineString><altitudeMode>${alt?'absolute':'clampToGround'}</altitudeMode><coordinates>${path}</coordinates></LineString>`;
  });
  if(!lines.length)throw new Error(tr('This day has no continuous GPS route.'));
  const kml=`<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>${esc(day.title)}</name><Style><LineStyle><color>fffa6206</color><width>4</width></LineStyle></Style><MultiGeometry>${lines.join('')}</MultiGeometry></Placemark></Document></kml>`;
  return zipSync({'doc.kml':strToU8(kml)});
}
