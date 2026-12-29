import {distance} from '../web/app/analysis.js';
import {readFile} from 'node:fs/promises';
import {AREAS,getLines,KLINOVEC,loadCatalog,sampleDay} from '../web/app/atlas.js';

// Test input comes from the same reference geometry used by the app. Do
// not replace fetch, since browser drivers and the relay need it too.
async function withCatalog(read){
  const previous=globalThis.readBundledMap;
  globalThis.readBundledMap=async key=>(await readFile(new URL('../web/maps/'+key+'.gz',import.meta.url))).toString('base64');
  try{
    await loadCatalog();
    return await read();
  }finally{
    if(previous)globalThis.readBundledMap=previous;
    else delete globalThis.readBundledMap;
  }
}
export function parezovka(){
  return withCatalog(async()=>{
    const lines=await getLines(AREAS.get(KLINOVEC));
    return lines.find(l=>l.name==='Pařezovka').points;
  });
}
export function klinoDay(){return withCatalog(()=>sampleDay(KLINOVEC));}
export {KLINOVEC};

// Android samples the location provider independently from our injection
// clock. Feed it a position each second, not one irregular map vertex per
// tick. Preserve the true extent and bend of each continuous section.
export const knots=15;
export function simulatorTrack(vertices,speed=knots*1852/3600){
  if(vertices.length<2||!Number.isFinite(speed)||speed<=0)throw new Error('Invalid simulator route');
  const offsets=[0];
  for(let i=1;i<vertices.length;i++)offsets.push(offsets.at(-1)+distance(vertices[i-1],vertices[i]));
  const total=offsets.at(-1),ticks=Math.max(1,Math.round(total/speed));
  if(!total||ticks>86400)throw new Error('Invalid simulator duration');
  const out=[vertices[0]];
  let j=0;
  for(let tick=1;tick<ticks;tick++){
    const at=total*tick/ticks;
    while(offsets[j+1]<=at)j++;
    const t=(at-offsets[j])/(offsets[j+1]-offsets[j]);
    const a=vertices[j],b=vertices[j+1],mix=k=>a[k]+(b[k]-a[k])*t;
    out.push({lat:mix('lat'),lon:mix('lon'),z:mix('z')});
  }
  out.push(vertices.at(-1));
  return out;
}

// A full day of mapped skiing with a 40 minute lunch interruption. Retain the
// waits at each station. The sample starts and ends at the same valley lift.
export async function fullDay(){
  const {points:sample}=await klinoDay(),points=[];
  const seconds=Math.round((sample.at(-1).t-sample[0].t)/1000);
  const start=Date.parse('2026-02-14T07:15:00Z'),pausedMs=2400000;
  let resumedAt;
  for(let n=0;n<8;n++){
    let j=1;
    for(let i=0;i<seconds;i++){
      const cursor=sample[0].t+i*1000;
      while(j<sample.length-1&&sample[j].t<cursor)j++;
      const a=sample[j-1],b=sample[j];
      const dt=b.t-a.t,ratio=(cursor-a.t)/dt;
      const at=k=>a[k]+(b[k]-a[k])*ratio;
      const t=start+(n*seconds+i)*1000+(n>=4?pausedMs:0);
      const fix={lat:at('lat'),lon:at('lon'),z:at('z'),t,acc:4,v:1000*distance(a,b)/dt};
      if(i===0&&n===4){fix.break=true;resumedAt=t;}
      points.push(fix);
    }
  }
  const meta={id:'os_klino_recovery_2026',sport:'ski',areaId:KLINOVEC,units:'metric',
    cat:false,drive:true,remind:false,start,pausedMs,resumedAt,pausedAt:0};
  return {meta,points};
}
