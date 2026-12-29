import {exercise} from './harness.mjs';
import assert from 'node:assert/strict';
await exercise('native',async({page,click,root,seen,submit})=>{
  await page.addInitScript(()=>{
    const real=Date.now.bind(Date);let now=0;
    Date.now=()=>real()+now;
    let meta,points=[],heart=[],connected=false;
    window.calls=[];
    window.append=(i,bpm)=>{
      now+=3000;
      const t=Date.now();
      if(!meta?.pausedAt){
        points.push({t,lat:50.398+i*.000092,lon:12.963+i*.000045,z:1185-i*3.1,acc:4,v:4});
        if(connected){
          const sample={t,bpm,ride:meta.id,source:'ble'};heart.push(sample);window.onSlopesHeart(sample);
        }
      }
    };
    function route(m){
      if(!Number.isSafeInteger(m.id))throw Error('Missing callback ID');
      calls.push(m);
      switch(m.op){
        case 'ready':return {action:'resort',area:'bcdeff232b'};
        case 'status':return {meta,points:points.slice(m.since)};
        case 'start':return meta=m.meta;
        case 'pause':meta.pausedAt=Date.now();return meta;
        case 'resume':meta.pausedAt=0;return meta;
        case 'discard':meta=null;return {};
        case 'diagnostics':return {location:'granted',camera:'prompt',battery:84,freeBytes:1000000000};
        case 'health':{
          switch(m.method){
            case 'status':return {available:true};
            case 'read':return {samples:[{bpm:115,t:m.from+1000},{bpm:111,t:m.from+2000}]};
            case 'sessions':return {workouts:[{start:m.to-20000000,end:m.to-19000000,sport:'ski',own:false}]};
            case 'save':return {duplicate:calls.filter(x=>x.method==='save').length>1};
          }
          return {};
        }
        case 'sensor':{
          if(m.method==='discover')return {devices:[{name:'Test HRS',id:'device-key'}]};
          if(m.method==='connect')connected=true;
          if(m.method==='disconnect')connected=false;
          if(m.method==='clear')heart=[];
          if(m.method==='read')return {samples:heart.filter(s=>s.t>m.after).slice(0,12),more:heart.filter(s=>s.t>m.after).length>12};
          return {};
        }
      }
    }
    window.OpenSlopes={postMessage:s=>{
      const m=JSON.parse(s),result=structuredClone(route(m));
      setTimeout(()=>window.onSlopesResponse(m.id,result,null),0);
    }};
  });
  await page.goto(root);await seen('Klínovec','.panel');
  await click('start');await seen('Waiting for GPS','#signal');await click('liveSensor');await click('pairHeart');
  await click('chooseMonitor');await page.locator('#sheet').waitFor({state:'hidden'});
  await page.evaluate(()=>{for(let i=0;i<36;i++)append(i,93+i)});
  await seen('128 bpm','#liveHeart');await click('pause');await seen('Paused','.status');
  await page.evaluate(()=>window.onSlopesCommand({action:'resume',ride:calls.find(m=>m.op==='start').meta.id}));
  await seen('Recording','.status');
  await page.evaluate(()=>{for(let i=36;i<56;i++)append(i,92+i)});
  await page.evaluate(()=>window.onSlopesCommand({action:'finish',ride:calls.find(m=>m.op==='start').meta.id}));
  await page.fill('#editDay [name=title]','Klínovec');await page.click('#editDay [type=submit]');
  await seen('Klínovec','.detail-body');await click('dayMore');await click('fitness');await seen('56 samples');
  await click('saveWorkout');await page.check('#writeBpm');await submit();await seen('Workout saved','#toast');
  await click('dayMore');await click('fitness');await click('readHealth');await seen('2 samples');
  await click('saveWorkout');await submit();await seen('already saved','#toast');
  const log=await page.evaluate(()=>calls);
  assert.equal(new Set(log.map(c=>c.id)).size,log.length);
  assert.equal(log.find(c=>c.method==='connect').device,'device-key');
  assert.equal(log.filter(c=>c.op==='sensor'&&c.method==='read').length,5);
  const saves=log.filter(m=>m.method==='save');
  assert.equal(saves[0].samples.length,56);
  assert.equal(saves[1].samples.length,0);
  assert.match(saves[0].workoutId,/^os-ski-\d+$/);
  for(const s of saves)assert.doesNotMatch(JSON.stringify(s),/"(?:lat|lon|notes|title|ride|name|email|address)"|Klínovec/);
  assert.deepEqual(log.filter(c=>c.method==='authorize').map(m=>m.types),[
    ['readWorkout','writeWorkout','writeDistance','writeHeart'],['readHeart'],['readWorkout','writeWorkout','writeDistance']
  ]);
  assert.equal(saves[0].workoutId,saves[1].workoutId);
  console.log('Isolated bridge IDs, sensor paging, notification actions, scoped health permissions and private workout fields passed.');
});
