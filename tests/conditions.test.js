import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AREAS,loadCatalog,KLINOVEC,getLines } from '../web/app/atlas.js';
import { klDirectory,klSelection,klSpec } from '../web/app/ore.js';
import { parseKlinovec,czSites,czReadings } from '../web/app/klinovec.js';
import { forecast,localDay,currentForecast,rankSnow,HOUR,DAY,statusFeed,currentOps,mapOps,recentReports } from '../web/app/weather.js';
import { activeBulletin,applies,alongRoute,czechBulletins,rated,serviceFor,caaml,avalancheMap } from '../web/app/bulletin.js';
import { sourceURL } from '../relay/sources.mjs';
import { officialData } from '../relay/mountain.mjs';

const now=Date.parse('2026-12-24T11:00Z');
const winter='24. prosince 2026, 07:25';
const position=czSites[0];
function operator(date,openB='v provozu'){
  const rows=[['B','LD CineStar Express','v provozu'],['B','LD CineStar Express',openB],
    ['3','Pařezovka','Zavřená'],['C','LD Přemostěná','pozastaveno'],['T','MAX I.','Neznámý údaj']];
  return '<b>Aktualizováno:</b> '+date+' Sníh: 50 cm <table>'+rows.map(([ref,name,status])=>
    '<tr>'+[ref,name,1500,status,1050,2400,'ne'].map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</table>';
}
test('Klínovec report uses retrieval time, handles Prague daylight time and withholds conflicting states',()=>{
  const winterStatus=parseKlinovec(operator(winter),now);
  assert.equal(winterStatus.lines.length,4);
  assert.equal(winterStatus.published,Date.parse('2026-12-24T06:25Z'));
  assert.equal(winterStatus.reportedDepth,50);
  assert.equal(winterStatus.lines[0].state,'open');
  assert.equal(winterStatus.lines[1].state,'closed');
  assert.equal(winterStatus.lines[2].state,'hold');
  assert.equal(winterStatus.lines[3].state,'unknown');
  assert.equal(currentOps(winterStatus,now+30*60000-1),true);
  assert.equal(currentOps(winterStatus,now+30*60000),false);
  assert.equal(parseKlinovec(operator('24. července 2026, 07:25')).published,Date.parse('2026-07-24T05:25Z'));
  assert.equal(parseKlinovec(operator(winter,'mimo provoz')).lines[0].state,'unknown');
  assert.throws(()=>parseKlinovec('No report'));
});
test('directory preserves all 31 runs and 18 lifts with separate line sections, outlines and reference-only entries',async t=>{
  globalThis.readBundledMap=async key=>(await readFile('web/maps/'+key+'.gz')).toString('base64');
  t.after(()=>delete globalThis.readBundledMap);
  await loadCatalog();
  const a=AREAS.get(KLINOVEC),lines=await getLines(a),dir=klDirectory(a,lines);
  const entry=key=>dir.find(x=>x.ref===key);
  assert.equal(dir.filter(x=>x.lift).length,18);
  assert.equal(dir.filter(x=>!x.lift).length,31);
  assert.equal(new Set(dir.map(x=>x.ref)).size,49);
  assert.equal(lines.length,73);
  assert.deepEqual(dir.filter(x=>x.boundary).map(x=>x.ref),['22','27']);
  assert.deepEqual(dir.filter(x=>!x.sections.length&&!x.boundary).map(x=>x.ref),['7','12','I','J','T','U']);
  assert.equal(klSpec(a,entry('3')).drop,285);
  assert.deepEqual(dir.filter(x=>x.spec.night).map(x=>x.ref),['2','D']);
  assert.equal(dir.filter(x=>x.spec.snowmaking).length,22);
  assert.equal(entry('3a').spec.snowmaking,false);
  assert.equal(entry('3b').spec.snowmaking,true);
  assert.deepEqual(dir.filter(x=>x.spec.grade==='advanced').map(x=>x.ref),['4','20','25','26']);
  assert.equal(klSelection(entry('3')).label,'Pařezovka');
  assert.equal(entry('24').length,5200);
  assert.equal(klSelection(entry('24')).sections.length,3);
  assert.equal(entry('A').spec.capacity,2400);
  assert.equal(klSelection(entry('T')),null);
  const report=mapOps(parseKlinovec(operator(winter)),lines);
  assert.equal(report[entry('C').id].state,'hold');
  assert.equal(report[entry('3').id].state,'closed');
  assert.ok(!Object.values(report).some(x=>x.ref==='T'));
  assert.equal(klDirectory(a,lines.filter(l=>l.ref!=='3')).length,48);
});
test('ČHMÚ measurements separate snow depth, new snow and water. Missing and rejected values remain absent',()=>{
  const measurement=(code,n,flag='')=>['0-203-0-11420',code,'','2026-12-24T06:00:00',n,flag];
  const values=[measurement('SCE',60,'A'),measurement('SNO',0),measurement('SVH',65),measurement('SCE',90,'Z'),
    measurement('SNO',100,'U'),measurement('SVH',-999),measurement('SCE',null),['0-203-0-11430','SCE','','2026-12-24',42]];
  const rows=czReadings(position,[{data:{data:{values}}}]);
  assert.equal(rows.length,1);assert.equal(rows[0].meters,0);
  const v=rows[0].values[0];
  assert.deepEqual([v.newSnow,v.depth,v.swe,v.artificial],[0,60,65,true]);
  assert.deepEqual([v.depthMedian,v.depthYears,v.normal,v.count],[32,21,72.7,18]);
});
test('status uploads require the selected mountain, a finite timestamp and a short validity window',()=>{
  const r={area:KLINOVEC,issued:now,expires:now+5*HOUR,lines:[{name:'B',lift:true,groomed:true,state:'scheduled'}]};
  assert.throws(()=>statusFeed(r,'elsewhere',now));
  assert.throws(()=>statusFeed({...r,issued:now+3*60000},KLINOVEC,now));
  assert.throws(()=>statusFeed({...r,expires:now-HOUR},KLINOVEC,now));
  assert.throws(()=>statusFeed({...r,lines:[null]},KLINOVEC,now));
  const ok=statusFeed(r,KLINOVEC,now);
  assert.equal(ok.expires,now+2*HOUR);assert.equal(ok.lines[0].groomed,false);
  const surface='Groomed';
  assert.deepEqual(recentReports([{surface,time:now-DAY},{surface,time:now+1},{surface,time:now}],now),[{surface,time:now}]);
});

function weatherData(day='2026-12-24'){
  const time=Array.from({length:37*24},(_,i)=>Date.parse(day+'T00:00Z')/1000+(i-31*24-1)*3600);
  const values=n=>time.map(()=>n);
  return {timezone:'Europe/Prague',elevation:1240,hourly_units:{temperature_2m:'°C',snowfall:'cm',wind_speed_10m:'km/h'},
    hourly:{time,temperature_2m:values(-5),snowfall:values(1),wind_speed_10m:values(17),wind_gusts_10m:values(33),
      wind_direction_10m:values(28),freezing_level_height:values(879)}};
}
test('weather uses the preceding hour of snow, daily extremes, simultaneous gust bearing and 30 local dates',()=>{
  const data=weatherData(),h=data.hourly;
  const i=h.time.indexOf(Date.parse('2026-12-24T05:00Z')/1000);
  h.snowfall[i]=5;h.snowfall[i+1]=2;
  h.temperature_2m[i]=2;h.wind_speed_10m[i+1]=24;
  h.wind_gusts_10m[i+1]=61;h.wind_direction_10m[i+1]=287;h.freezing_level_height[i]=1100;
  const w=forecast(data,now),d=w.days[0];
  assert.equal(w.history.length,30);
  assert.deepEqual([w.history[0].date,w.history.at(-1).date,w.history.at(-1).snow],['2026-11-24','2026-12-23',24]);
  assert.deepEqual([d.day,d.night,d.snow,w.next,w.recent],[13,16,29,125,72]);
  assert.deepEqual([d.min,d.max,d.gusts,d.direction],[-5,2,61,287]);
  assert.deepEqual(d.flags,['Freeze / thaw','Gusts ≥50 km/h']);
  assert.deepEqual(d.wind,[17,24]);assert.deepEqual(d.freezing,[879,1100]);
  assert.equal(w.days[1].flags[0],'Below freezing');
  assert.equal(localDay(now,w.timezone),w.today);
  h.snowfall[i]=null;h.wind_gusts_10m=[];
  const missing=forecast(data,now);
  assert.equal(missing.days[0].night,null);
  assert.equal(missing.days[0].direction,null);
  assert.equal(missing.next,null);
  h.time.splice(i,1);assert.throws(()=>forecast(data,now));
});
test('23 and 25 hour Czech ski days count every interval once in forecasts and history',()=>{
  for(const [date,hours] of [['2026-03-29',23],['2026-10-25',25]]){
    const t=Date.parse(date+'T09:00Z');
    const data=weatherData(date),w=forecast(data,t);
    assert.deepEqual([w.days[0].day,w.days[0].night,w.next],[12,hours-12,hours+96]);
    assert.deepEqual(forecast(data,t+DAY).history.at(-1),{date,snow:hours});
  }
});
test('favorites ranks exclude missing, future, stale and previous-day forecasts',()=>{
  const w=forecast(weatherData(),now),row=(title,data)=>({a:{title},data});
  assert.deepEqual(rankSnow([row('C',null),row('A',w),row('B',{...w,next:151})],'next',now).map(r=>r.value),[151,120,null]);
  assert.equal(currentForecast(w,now-120000),false);
  assert.equal(currentForecast(w,now+12*HOUR),false);
  assert.equal(currentForecast(w,now+11*HOUR),true);
  const evening=forecast(weatherData(),now+10*HOUR);
  assert.equal(evening.expires,Date.parse('2026-12-24T23:00Z'));
  assert.equal(rankSnow([row('Klínovec',evening)],'recent',evening.expires)[0].value,null);
});

const box=(x,y,n)=>[[x,y],[x+n,y],[x+n,y+n],[x,y+n],[x,y]];
const zone=(id='CZ-04')=>({properties:{id},geometry:{type:'Polygon',coordinates:[box(15,50,1),box(15.4,50.4,.2)]}});
const areas={features:[zone()]};
const czHTML=(day='24. 12. 2026, 07:25',ref=2)=>`<h1>Krkonoše</h1>
<div class="avalancheForecastPanel"><h2>Lavinová předpověď ${day}</h2>
<div class="avalancheDayPart"><img alt="2. stupeň lavinového nebezpečí - mírné"><a href="#level_${ref}"></a>
<table><tr><td><img class="warningCaptionIcon" alt="Navátý sníh"><img alt="Nebezpečná expozice SV, V">nad 1200 m n. m.</td></tr></table></div></div>
<div class="avalancheWeatherPanel">`;
test('Horská služba reports stay within matching EAWS zones and have a conservative display cutoff',()=>{
  const [b]=czechBulletins([czHTML(),null],areas,now);
  assert.equal(serviceFor(position),'cz');
  assert.equal(serviceFor({iso:'CA',lat:50.1,lon:-122}),'ca');
  assert.equal(b.issued,Date.parse('2026-12-24T06:25Z'));
  assert.equal(b.publishedOnly,true);
  assert.deepEqual(b.problems,[{text:'Navátý sníh',context:'SV, V · nad 1200 m n. m.'}]);
  assert.equal(applies(b,position),false);assert.equal(rated(b,now),2);
  assert.equal(rated(b,b.end),0);assert.equal(b.end,b.issued+8*HOUR);
  const [late]=czechBulletins([czHTML('24. 12. 2026, 20:10')],areas,now+10*HOUR);
  assert.equal(late.end,Date.parse('2026-12-24T23:00Z'));
  for(const body of [czHTML('32. 11. 2026, 08:00'),czHTML('25. 12. 2026, 07:30'),
    czHTML(undefined,4),czHTML().replace('Krkonoše','Jeseníky'),czHTML().replace('<table>','<div class="avalancheDayPart"><table>')]){
    assert.throws(()=>czechBulletins([body],areas,now));
  }
});
test('route intersections include a narrow crossing and respect polygon holes and pauses',()=>{
  const rows=czechBulletins([czHTML()],areas,now),point=(lon,lat=50.55)=>({lat,lon});
  assert.equal(alongRoute([point(14),point(17)],rows).length,1);
  assert.equal(alongRoute([point(14),{...point(17),break:true}],rows).length,0);
  assert.equal(alongRoute([point(15.45),point(15.55)],rows).length,0);
  assert.equal(alongRoute([point(15.55),point(15.9)],rows).length,1);
  assert.equal(alongRoute([position],rows).length,0);
  assert.equal(alongRoute([],rows).length,0);
});
test('CAAML elevation bands, problems and validity remain distinct. Invalid dates and old downloads hide ratings',()=>{
  const row={publicationTime:'2026-12-24T06:00:00Z',
    validTime:{startTime:'2026-12-24T07:00:00+01:00',endTime:'2026-12-25T07:00:00+01:00'},
    regions:[{regionID:'AT-07-01'},{regionID:'AT-07-02'}],dangerRatings:[
      {mainValue:'moderate',elevation:{upperBound:2100}},
      {mainValue:'considerable',elevation:{lowerBound:2100}}],
    avalancheProblems:[{problemType:'wind_slab',aspects:['N','NE'],validTimePeriod:'later'}]};
  const read=r=>caaml({bulletins:[r]},[{features:[zone('AT-07-01')]}],'east',now);
  const [b]=read(row);
  assert.equal(read(row).length,1);
  assert.equal(rated(b,now),3);
  assert.equal(b.danger[0].context,'below 2100 m');assert.equal(b.danger[1].context,'above 2100 m');
  assert.equal(b.problems[0].context,'later · N, NE');
  assert.equal(activeBulletin(b,now+8*HOUR),false);
  assert.equal(activeBulletin(read({...row,publicationTime:'bad'})[0],now),false);
  assert.equal(activeBulletin(read({...row,validTime:{}})[0],now),false);
  assert.equal(activeBulletin(read({...row,publicationTime:'2026-12-24T12:00Z'})[0],now),false);
  assert.throws(()=>read({...row,regions:[]}));
});
test('US map feed is relay-only and disabled by default. Off-season areas have no active level',async t=>{
  const old=process.env.AVALANCHE_ORG_PERMISSION;
  t.after(()=>{if(old==null)delete process.env.AVALANCHE_ORG_PERMISSION;else process.env.AVALANCHE_ORG_PERMISSION=old;});
  delete process.env.AVALANCHE_ORG_PERMISSION;
  assert.equal(sourceURL('usAvalanche'),null);
  let fetched=false;const fake=async()=>{fetched=true;return new Response('{}');};
  await assert.rejects(officialData('usAvalanche',fake),RangeError);assert.equal(fetched,false);
  process.env.AVALANCHE_ORG_PERMISSION='1';
  await officialData('usAvalanche',fake);assert.equal(fetched,true);
  delete process.env.AVALANCHE_ORG_PERMISSION;
  await assert.rejects(officialData('usAvalanche',fake),RangeError);
  const properties={danger_level:4,start_date:'2026-12-24T06:00Z',end_date:'2026-12-25T06:00Z',off_season:true};
  const get=()=>avalancheMap({features:[{...zone(),properties}]},now)[0];
  assert.equal(rated(get(),now),0);properties.off_season=false;
  assert.equal(rated(get(),now),4);properties.danger_level=7;
  assert.equal(rated(get(),now),0);
});
