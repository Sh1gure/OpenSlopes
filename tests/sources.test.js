import test from 'node:test';
import assert from 'node:assert/strict';
import {allowedPublic} from '../tools/public-patterns.mjs';
import {sources,sourceURL,additionalOperatorURLs,operationsURL} from '../relay/sources.mjs';
import {tileURL} from '../web/app/tiles.js';
import {forecastURL,phoneOperationsURL,operatorPage,currentOps} from '../web/app/weather.js';
import {detailURL,radarIndex} from '../web/app/discovery.js';
import {hubURL} from '../web/app/czech-hub.js';

test('European discovery only reads fixed public paths and never follows index-supplied URLs',()=>{
  const allowed=allowedPublic.map(s=>new RegExp('^'+s+'$'));
  const row={country:'cz',id:'spindleruv-mlyn',details:'json/cz/spindleruv-mlyn.details.json'};
  const url=detailURL(row);
  assert.equal(url,'https://liftradar.eu/'+row.details);
  for(const src of [radarIndex,url,hubURL]){
    assert.ok(allowed.some(p=>p.test(src)));
    assert.ok(!allowed.some(p=>p.test(src+'?extra')));
    assert.equal(sourceURL(src),null);
  }
  for(const path of ['https://unrelated.example/file','json/cz/other.details.json','json/cz/../de/test.details.json']){
    assert.equal(detailURL({...row,details:path}),null);
  }
  for(const id of ['../test','room/abc','%2e','bad?param','a#hash']){
    const details='json/cz/'+id+'.details.json';
    assert.equal(detailURL({...row,id,details}),null);
    assert.ok(!allowed.some(p=>p.test('https://liftradar.eu/'+details)));
  }
});

test('phone allowlist follows official data feeds and rejects arbitrary requests',()=>{
  const list=allowedPublic.map(s=>new RegExp('^'+s+'$'));
  const check=u=>list.some(r=>r.test(u));
  for(const [id,url] of Object.entries(additionalOperatorURLs)){
    assert.ok(check(url),id);
    assert.equal(phoneOperationsURL[id],url);
    assert.equal(check(url+'?token=secret'),false);
    assert.equal(check(url.replace('https://','https://relay.example@')),false);
    assert.equal(sourceURL(id),null);
    assert.equal(operationsURL[id],undefined);
  }
  for(const s of [...Object.keys(sources),'cz-11420-202611','cz-11430-202612','cz-11301156001-202612','bc-2A52P','AT-07','AT-02','IT-32-BZ','IT-32-TN']){
    const url=sourceURL(s);assert.ok(url,s);assert.ok(check(url),s);
    assert.equal(check(url+(url.includes('?')?'&':'?')+'token=secret'),false,s);
    assert.equal(check(url.replace('https://','https://relay.example@')),false);
  }
  for(const u of [tileURL({zoom:13,x:1011,y:7343}),tileURL({zoom:9,x:11,y:7},'2026-12-27'),
    forecastURL({lat:50.33,lon:12.9}),forecastURL({lat:-48.7,lon:-107.17})])assert.ok(check(u),u);
  for(const u of ['http://127.0.0.1/','https://klinovec.cz/','https://s3.amazonaws.com/other','https://app.openslopes.invalid/'])assert.equal(check(u),false);
});

test('phone-only resorts read the same official status format and expire by publication time',()=>{
  const now=Date.now();
  const input={IsSuccessful:true,Date:'/Date('+now+')/',Lifts:[{Name:'Chair 1',Status:2}],
    GroomingAreas:[{Trails:[{Name:'Upper',IsOpen:true},{Name:'Lower',IsOpen:false},{Name:'Base'}]}]};
  for(const [id,url] of Object.entries(additionalOperatorURLs)){
    const report=operatorPage('FR.TerrainStatusFeed = '+JSON.stringify(input)+';</script>',id,now);
    assert.equal(report.source,new URL(url).hostname);
    assert.deepEqual(report.lines.map(row=>row.state),['hold','open','closed','unknown']);
    assert.equal(currentOps(report,now),true);
    assert.equal(currentOps(report,now+7200000),false);
  }
});
