import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {KLINOVEC} from '../web/app/atlas.js';
import {MapDetails} from '../web/app/map-details.js';

test('Klínovec loads only its own vector block and reuses it on a return visit',async()=>{
  const calls=[],map={area:{id:KLINOVEC},schedule(){}};
  const layer=new MapDetails(map,async key=>{
    calls.push(key);
    const bytes=await readFile(new URL('../web/maps/'+key+'.gz',import.meta.url));
    return JSON.parse(gunzipSync(bytes));
  });
  await layer.source(map.area);
  for(const key of ['trees','ways','poi'])assert.ok(layer.data[key].length);
  await layer.source(map.area={id:'unlisted'});
  assert.equal(layer.data,null);
  await layer.source(map.area={id:KLINOVEC});
  assert.ok(layer.data.trees.length);
  assert.deepEqual(calls,['features','vector-cz-b']);
});

test('an old response cannot repaint another resort, and a failed block can be retried',async()=>{
  let release,started,attempts=0,painted=0;
  const loading=new Promise(resolve=>started=resolve);
  const map={area:{id:'a'},schedule(){painted++;}};
  const layer=new MapDetails(map,async key=>{
    if(key==='features')return {a:'cz',b:'cz'};
    if(key==='vector-cz-a'){
      started();
      await new Promise(resolve=>release=resolve);
      return {a:[[['Previous','peak',11,47]],[],[]]};
    }
    if(!attempts++)throw Error('offline');
    return {b:[[['Current','peak',12,48]],[],[]]};
  });
  const previous=layer.source(map.area);
  await loading;
  await layer.source(map.area={id:'b'});
  assert.equal(layer.data,null);
  await layer.source(map.area);
  release();
  await previous;
  assert.equal(layer.data.poi[0].name,'Current');
  assert.equal(painted,1);
});

test('contour labels work without local landmarks, use display units and follow layer controls',()=>{
  const labels=[],map={
    area:{id:'6d58238a76'},grid:{interval:25},w:240,h:250,ppm:.15,
    layers:{labels:true,details:true,contours:true,relief:true},
    coordinate:(x,y)=>({x,y,z:950+y}),point:p=>[p.x,p.y],altitude:z=>z+' m'
  };
  const ctx={save(){},restore(){},strokeText(){},fillText(text){labels.push(text);}};
  const layer=new MapDetails(map);
  layer.paint(ctx);
  assert.deepEqual(labels,['1000 m','1100 m']);
  labels.length=0;
  map.altitude=z=>Math.round(z/.3048)+' ft';
  layer.paint(ctx);
  assert.equal(labels.length,0,'avoid existing labels');
  map.labelBoxes=[];
  layer.paint(ctx);
  assert.deepEqual(labels,['3281 ft','3609 ft']);
  labels.length=0;
  map.labelBoxes=[];
  for(const key of Object.keys(map.layers)){
    map.layers[key]=false;
    layer.paint(ctx);
    map.layers[key]=true;
  }
  map.tilt=true;
  layer.paint(ctx);
  assert.deepEqual(labels,[]);
});
