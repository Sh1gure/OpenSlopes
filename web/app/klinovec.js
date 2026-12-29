import { tr } from './locale.js';
import normals from './klinovec-normals.json' with { type:'json' };
import { distance } from './analysis.js';
import { KLINOVEC,normalize } from './atlas.js';
const months=['ledna','února','března','dubna','května','června','července','srpna','září','října','listopadu','prosince'];
export function pragueTime(y,m,d,h,mi){
  const guess=Date.UTC(y,m,d,h,mi);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Prague',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',hourCycle:'h23'}).formatToParts(new Date(guess)).map(x=>[x.type,+x.value]));
  return guess*2-Date.UTC(parts.year,parts.month-1,parts.day,parts.hour,parts.minute);
}
const plain=txt=>txt.replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
export function parseKlinovec(raw,time=Date.now()){
  const out=new Map(),text=plain(raw);
  const date=text.match(/Aktualizováno:\s*(\d{1,2})\.\s*(\p{Letter}+)\s+(\d{4}),?\s+(\d{1,2}):(\d{2})/iu);
  const month=date?months.indexOf(date[2].toLowerCase()):-1;
  const published=month<0?null:pragueTime(+date[3],month,+date[1],+date[4],+date[5]);
  for(const tr of raw.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cols=Array.from(tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),v=>plain(v[1]));
    if(cols.length<6)continue;
    const [ref,title,,status]=cols,lift=/^[A-Z]$/.test(ref);
    if(!title||(!lift&&!/^\d{1,2}[a-c]?$/.test(ref)))continue;
    const state=({'v provozu':'open','mimo provoz':'closed','otevrena':'open','zavrena':'closed','uzavrena':'closed','uzavreno':'closed',
      'v priprave':'scheduled','planovano':'scheduled','pozastaveno':'hold','pozastavena':'hold'})[normalize(status)]||'unknown';
    const name=title.replace(/^(LD |Vlek )/,'');
    const key=(lift?'l':'p')+ref;
    const prior=out.get(key);
    out.set(key,{name,ref,lift,state:prior&&prior.state!==state?'unknown':state,
      hours:cols[6]==='ano'?'Night skiing available':'',length:+cols[lift?4:2]||null,capacity:lift?+cols[5]||null:null});
  }
  if(out.size<3)throw new Error(tr('Klínovec has not published a readable winter report. Check the resort website.'));
  const snow=text.match(/Sníh:\s*(\d{1,3})\s*cm/i);
  // The operator timestamps its news paragraph independently from the status
  // tables. Never imply that the news timestamp verifies the lift state.
  return {area:KLINOVEC,issued:time,expires:time+30*60000,retrievedOnly:true,published,
    source:'Skiareál Klínovec',reportedDepth:snow?+snow[1]:null,lines:[...out.values()]};
}
export const czSites=[
  {code:'11420',lat:50.3948,lon:12.967957,elevation:1236,name:'Klínovec'},
  {code:'11430',lat:50.42936,lon:13.13256,elevation:828,name:'Měděnec'},
  {code:'11301156001',lat:50.3938831,lon:12.6716556,elevation:860,name:'Jelení v Krušných horách'}
];
export function czReadings(origin,packages){
  return czSites.flatMap((s,i)=>{
    const rows=packages[i]?.data?.data?.values;
    if(!Array.isArray(rows))return [];
    const byDate=new Map();
    for(const [code,kind,,timestamp,value,flag] of rows){
      if(code!=='0-203-0-'+s.code||typeof timestamp!=='string'||!Number.isFinite(value)||value<0||['Z','U'].includes(flag))continue;
      if(!['SCE','SVH','SNO'].includes(kind))continue;
      const date=timestamp.slice(0,10),key=date.slice(5);
      const event=byDate.get(date)||{date};
      if(kind==='SCE'){
        event.depth=value;event.artificial=flag==='A';
        [event.depthMedian,event.depthYears]=normals[s.code]?.depth?.[key]||[];
      }
      if(kind==='SVH'){
        event.swe=value;
        [event.normal,event.count]=normals[s.code]?.swe?.[key]||[];
      }
      if(kind==='SNO')event.newSnow=value;
      byDate.set(date,event);
    }
    const values=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date));
    return values.length?[{...s,values,meters:distance(origin,s)}]:[];
  });
}
