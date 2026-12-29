import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
import {localDay} from '../web/app/weather.js';

const area='bcdeff232b';
const today=localDay(Date.now(),'Europe/Prague');
const time=Array.from({length:37*24},(_,i)=>Date.parse(today+'T00:00Z')/1000+(i-31*24-1)*3600);
const weather={elevation:1230,timezone:'Europe/Prague',hourly_units:{snowfall:'cm',temperature_2m:'°C',wind_speed_10m:'km/h'},
  hourly:{time,temperature_2m:time.map(()=>-2),snowfall:time.map(()=>.1),wind_speed_10m:time.map(()=>10)}};
const lines=[['C','LD Přemostěná','v provozu'],['B','LD CineStar Express','v provozu'],['D','LD Dámská','mimo provoz'],
  ['3','Pařezovka','Otevřená']];
const operator='<table>'+lines.map(([ref,name,status])=>'<tr>'+[ref,name,1120,status,1140,2200,'ne'].map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</table>';
await exercise('watch',async({page,click,root,seen,submit,shot,errors})=>{
  await page.addInitScript(({weather,operator,area})=>{
    const id='watch_A123000',s={pending:[],reachable:true,installed:true};
    let packet,meta,points=[],heart=[],nextId=id;
    window.calls=[];
    window.interrupt=false;
    window.addTransfer=async(suffix='day',next=id)=>{
      const {sampleDay,loadCatalog}=await import('./app/atlas.js');
      await loadCatalog();
      const day=await sampleDay(area),p=day.points.slice(0,suffix==='safe'?410:927),start=p[0].t;
      if(suffix==='handoff')for(const point of p)point.z=null;
      const samples=p.filter((_,i)=>i%20===0).map((v,i)=>({t:v.t,bpm:100+i,source:'watch'}));
      const key=next+'.'+suffix;
      s.pending=[{key,id:next,start,sport:'ski',fixes:p.length,samples:samples.length,area,checkpoint:suffix==='safe',handoff:suffix==='handoff'}];
      packet={meta:{id:next,start,sport:'ski',areaId:area,pausedAt:p.at(-1).t,pausedMs:0,units:'metric'},points:p,samples};
      delete s.live;window.onWatch(structuredClone(s));
    };
    function watch(m){
      if(m.method==='control'){
        if(m.command==='start')s.live={ride:nextId,time:'1:03:28',at:Date.now(),sport:m.sport,paused:false,
          runs:6,distance:'8.46 km',vertical:'1414 m',fixes:927,battery:15};
        else {
          if(m.ride!==s.live.ride)throw Error('Stale action');
          if(['pause','resume'].includes(m.command))s.live.paused=m.command==='pause';
          if(['handoff','finish'].includes(m.command))return window.addTransfer(m.command==='handoff'?'handoff':'day',nextId);
        }
      }
      if(m.method==='read'){
        const {meta,points,samples}=packet,i=m.index,end=i+512;
        if(i&&window.interrupt)throw Error('Incomplete transfer');
        return {meta,points:points.slice(i,end),samples:samples.slice(i,end),next:end<points.length?end:0};
      }
      if(m.method==='clear'||m.method==='continue'){
        if(!s.pending.some(d=>d.key===m.key))throw Error('Unknown transfer');
        s.pending=[];
        if(m.method==='continue'){
          meta=packet.meta;points=packet.points;heart=m.keepHeart?packet.samples:[];return {id:meta.id};
        }
        nextId='watch_B222000';
      }
      if(m.method==='control'){
        window.onWatch(structuredClone(s));
        return new Promise(resolve=>setTimeout(()=>resolve(s),380));
      }
      return s;
    }
    async function route(m){
      if(!Number.isSafeInteger(m.id))throw Error('Missing callback ID');
      calls.push(m);
      switch(m.op){
        case 'ready':return {action:'resort',area};
        case 'mapAsset':{
          const data=new Uint8Array(await(await fetch('./maps/'+m.name+'.gz')).arrayBuffer());
          let str='';
          for(let offset=0;offset<data.length;offset+=8192)str+=String.fromCharCode(...data.subarray(offset,offset+8192));
          return btoa(str);
        }
        case 'resource':return m.url.startsWith('https://api.open-meteo')?weather:operator;
        case 'status':return {meta,points:points.slice(m.since)};
        case 'watch':return watch(m);
        case 'pause':meta.pausedAt=Date.now();return meta;
        case 'resume':meta.pausedMs+=Date.now()-meta.pausedAt;meta.pausedAt=0;return meta;
        case 'discard':meta=null;return {};
        case 'diagnostics':return {location:'granted',camera:'prompt',battery:84,freeBytes:1000000000};
        case 'health':return {available:true,live:true};
        case 'sensor':return m.method==='read'?{samples:heart.filter(s=>s.t>m.after),more:false}:{};
        default:return null;
      }
    }
    window.webkit={messageHandlers:{openSlopes:{postMessage:m=>{
      route(m).then(result=>window.onSlopesResponse(m.id,structuredClone(result),null),
        e=>window.onSlopesResponse(m.id,null,e.message));
    }}}};
  },{area,operator:Buffer.from(operator).toString('base64'),weather:Buffer.from(JSON.stringify(weather)).toString('base64')});
  await page.goto(root);await seen('Klínovec','.panel');
  await click('guide');await click('conditions');await click('getOps');await seen('C Přemostěná');
  await click('close');await click('guide');await click('conditions');await click('getWeather');
  await page.locator('.history-bars').waitFor();await click('close');
  const pref=()=>page.evaluate(()=>calls.filter(m=>m.op==='preferences').at(-1));
  assert.equal((await pref()).zone,'Europe/Prague');assert.equal((await pref()).operations,'2/3 lifts open');
  assert.match((await pref()).temperature,/-2°/);
  await click('settings');await click('watchPanel');await seen('Connected');
  await page.selectOption('#watchDefault','watch');await page.check('#wearLock');await page.check('#batteryCopy');await submit();
  assert.ok((await pref()).watchOptionsAt);
  await click('start');await seen('15%');await click('watchControl','pause');
  await seen('Waiting for Watch');assert.equal(await page.locator('[data-value=resume]').count(),0);
  await seen('Paused');
  await click('watchControl','resume');await seen('Recording ·');await shot('mirrored');
  await page.evaluate(()=>window.addTransfer('safe'));await seen('Safety copy');await click('watchReview');
  await seen('low-battery snapshot');await page.uncheck('#keepWatchPulse');await submit();await seen('Klínovec','.detail-body');
  const db=()=>page.evaluate(async()=>{
    const store=await import('./app/storage.js'),all=await store.allSessions();
    return {days:all.length,fixes:all[0]?.points?.length,readings:(await store.heartSamples('watch_A123000')).length};
  });
  assert.deepEqual(await db(),{days:1,fixes:410,readings:0});
  await click('map');await page.evaluate(()=>window.addTransfer());
  await click('watchPanel');await page.evaluate(()=>window.interrupt=true);
  await click('watchReview');await seen('Incomplete transfer');
  assert.match(errors.shift(),/^Error: Incomplete transfer/);
  assert.deepEqual(await db(),{days:1,fixes:410,readings:0});
  await click('close');await page.evaluate(()=>window.interrupt=false);await click('watchPanel');
  await click('watchReview');await seen('replace the earlier safety copy');await shot('replacement');
  await page.evaluate(async()=>{
    const store=await import('./app/storage.js');
    const d=await store.sessionById('watch_A123000');d.notes='Saved after preview';await store.putSessions([d]);
  });
  await submit();await seen('Recording changed.','#formError');
  assert.deepEqual(await db(),{days:1,fixes:410,readings:0});
  await click('watchPanel');await click('watchReview');await seen('replace the earlier safety copy');
  await submit();await seen('Klínovec','.detail-body');
  assert.equal(await page.evaluate(async()=>(await (await import('./app/storage.js')).sessionById('watch_A123000')).notes),'Saved after preview');
  assert.deepEqual(await db(),{days:1,fixes:927,readings:47});
  await click('map');await page.evaluate(()=>window.addTransfer());await click('watchPanel');await click('watchReview');
  await seen('already saved');await submit();await seen('Klínovec','.detail-body');
  assert.deepEqual(await db(),{days:1,fixes:927,readings:47});
  await click('map');await click('start');await click('watchControl','handoff');await submit();
  await seen('Handoff');await click('watchReview');await seen('estimated from the terrain grid');
  await page.uncheck('#keepWatchPulse');
  await click('continueWatch');await seen('Altitude estimated from terrain.','#signal');
  await seen('Klínovec','#signal');await shot('phone');
  await seen('Paused','.status');await click('resume');await seen('Recording','.status');
  const out=await page.evaluate(()=>calls);
  assert.equal(out.filter(m=>m.op==='relayPlan'&&m.plan||m.op==='meshStart').length,0);
  assert.equal(out.filter(m=>m.method==='continue').length,1);
  assert.equal(out.find(m=>m.method==='continue').keepHeart,false);
  assert.equal(out.filter(m=>m.method==='clear').length,3);
  assert.equal(new Set(out.map(m=>m.id)).size,out.length);
  console.log('Klínovec Watch forecast, mirrored controls, interrupted transfer, safety copy, local pulse consent, replay and paused handoff passed.');
},{context:{viewport:{width:393,height:852}}});
