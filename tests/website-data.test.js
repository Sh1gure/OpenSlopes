import test from 'node:test';
import assert from 'node:assert/strict';
import { KLINOVEC } from '../web/app/atlas.js';
import { DAY, HOUR, statusFeed } from '../web/app/weather.js';
import { condition, freshWeather, readWeather, weatherURL } from '../web/app/outlook.js';
import { directory, matchesRow } from '../web/app/resort-rows.js';

const resort={id:KLINOVEC,scheme:'europe',lat:50.395628,lon:12.966893};
const midnight=Date.parse('2026-12-27T23:00Z'); // 28 December in Prague
const now=midnight+10*HOUR+15*60000;

function forecast(start=midnight,firstDayHours=24,at=now){
  const firstDay=firstDayHours*HOUR;
  const days=Array.from({length:7},(_,i)=>(i?start+firstDay+(i-1)*DAY:start)/1000);
  const times=Array.from({length:firstDayHours+144},(_,i)=>(start+i*HOUR)/1000);
  const units={temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h'};
  return {
    elevation:1186,timezone:'Europe/Prague',
    current_units:{...units,apparent_temperature:'°C'},
    hourly_units:{...units,snowfall:'cm',freezing_level_height:'m'},
    daily_units:{temperature_2m_max:'°C',temperature_2m_min:'°C',snowfall_sum:'cm',wind_speed_10m_max:'km/h'},
    current:{time:at/1000,temperature_2m:-5,apparent_temperature:-9,is_day:1,weather_code:71,
      wind_speed_10m:14,wind_gusts_10m:27,wind_direction_10m:270},
    hourly:{time:times,temperature_2m:times.map(()=>-4),snowfall:times.map(()=>1),
      weather_code:times.map(()=>71),wind_speed_10m:times.map(()=>14),wind_gusts_10m:times.map(()=>25),
      freezing_level_height:times.map(()=>780),is_day:times.map(()=>0)},
    daily:{time:days,temperature_2m_min:days.map(()=>-8),temperature_2m_max:days.map(()=>-2),
      snowfall_sum:days.map(()=>6),weather_code:days.map(()=>73),wind_speed_10m_max:days.map(()=>27),
      sunrise:days.map(t=>t+8*3600),sunset:days.map(t=>t+16*3600)}
  };
}

test('website requests only resort coordinates, local time and public forecast fields',()=>{
  const url=new URL(weatherURL({...resort,token:'private',position:{lat:1,lon:2},friend:'private'}));
  assert.equal(url.origin+url.pathname,'https://api.open-meteo.com/v1/forecast');
  const q=url.searchParams;
  assert.deepEqual(['latitude','longitude','timezone','forecast_days','timeformat'].map(k=>q.get(k)),
    ['50.3956','12.9669','Europe/Prague','7','unixtime']);
  assert.ok(q.get('current').split(',').includes('apparent_temperature'));
  assert.ok(q.get('hourly').split(',').includes('freezing_level_height'));
  assert.ok(q.get('daily').split(',').includes('snowfall_sum'));
  assert.doesNotMatch(url.href,/private|token|position|friend/);
});

test('Klínovec weather keeps current, seven-day and next-24-hour snowfall readings distinct',()=>{
  const data=forecast();
  // The hour stamped 10:00 is over. At 10:15 the next 24 sums end at 11:00 through 10:00.
  data.hourly.snowfall[10]=80;
  data.hourly.snowfall[11]=0;
  data.hourly.snowfall[34]=3;
  data.hourly.snowfall[35]=90;
  const w=readWeather(data,resort,now);
  assert.deepEqual([w.area,w.elevation,w.model,w.day,w.temp,w.feels,w.wind,w.gusts,w.direction],
    [KLINOVEC,1186,now,true,-5,-9,14,27,270]);
  assert.deepEqual([condition(w.code,false),condition(w.code,true)],['Light snow','Slabé sněžení']);
  assert.equal(w.snow,25);
  assert.equal(w.days.length,7);
  assert.deepEqual([w.days[0].date,w.days.at(-1).date],['2026-12-28','2027-01-03']);
  const day=w.days[0];
  assert.deepEqual([day.min,day.max,day.snow,day.rise,day.set],[-8,-2,6,midnight+8*HOUR,midnight+16*HOUR]);
  assert.deepEqual([w.hours[0].time,w.hours[0].day,w.hours[0].freeze],[midnight,false,780]);
});

test('an incomplete snow window stays unknown while an observed zero remains zero',()=>{
  const data=forecast();
  data.hourly.snowfall.fill(0);
  data.current.wind_speed_10m=-1;
  data.daily.snowfall_sum[0]=-1;
  data.daily.sunset[0]=null;
  const w=readWeather(data,resort,now);
  assert.equal(w.snow,0);
  assert.deepEqual([w.wind,w.days[0].snow,w.days[0].set],[null,null,null]);
  for(const sample of [null,-1,NaN,'0']){
    data.hourly.snowfall[15]=sample;
    assert.equal(readWeather(data,resort,now).snow,null);
  }
  data.hourly.snowfall[15]=0;
  data.hourly.time.length=34; // just 23 future intervals
  assert.equal(readWeather(data,resort,now).snow,null);
  const delayed=forecast();
  for(const field of Object.keys(delayed.hourly))delayed.hourly[field].splice(0,12);
  assert.equal(readWeather(delayed,resort,now).snow,null);
});

test('Prague clock changes have 23 or 25 local hours and still sum 24 unique forecast intervals',()=>{
  for(const [stamp,firstDate,size] of [
    ['2026-03-28T23:00Z','2026-03-29',23],
    ['2026-10-24T22:00Z','2026-10-25',25]
  ]){
    const start=Date.parse(stamp);
    const data=forecast(start,size,start);
    data.hourly.snowfall[0]=30;
    data.hourly.snowfall[24]=2;
    data.hourly.snowfall[25]=40;
    const w=readWeather(data,resort,start);
    assert.equal(w.days[0].date,firstDate);
    assert.equal(w.hours.filter(h=>h.date===firstDate).length,size);
    assert.equal(w.snow,25);
  }
});

test('an old, mistimed, oversized, mixed-unit or discontinuous forecast is rejected',()=>{
  for(const change of [
    d=>d.current.time-=3600, d=>d.current.time+=3601, d=>d.current.temperature_2m=null,
    d=>d.current_units.temperature_2m='°F', d=>d.current_units.wind_speed_10m='mph',
    d=>d.current_units.apparent_temperature='°F', d=>d.current_units.wind_gusts_10m='kn',
    d=>d.hourly_units.temperature_2m='°F', d=>d.hourly_units.wind_speed_10m='mph',
    d=>d.daily_units.temperature_2m_min='°F', d=>d.daily_units.wind_speed_10m_max='m/s',
    d=>d.hourly_units.freezing_level_height='ft', d=>d.daily_units.sunset='iso8601',
    d=>d.daily_units.snowfall_sum='in', d=>d.hourly_units.snowfall='mm',
    d=>d.daily.time[1]+=86400, d=>d.daily.time.length=8,
    d=>d.hourly.time.splice(5,1), d=>d.hourly.time[4]=d.hourly.time[3],
    d=>d.hourly.time.length=176
  ]){
    const data=forecast();
    change(data);
    assert.throws(()=>readWeather(data,resort,now),Error,String(change));
  }
});

test('weather freshness ends on resort change, at 30 minutes, at model age one hour or at local midnight',()=>{
  const w=readWeather(forecast(),resort,now);
  assert.ok(freshWeather(w,resort,now+30*60000-1));
  assert.equal(freshWeather(w,resort,now+30*60000),false);
  assert.equal(freshWeather(w,resort,now-60001),false);
  assert.equal(freshWeather(w,{...resort,id:'other'},now),false);
  const old=readWeather(forecast(midnight,24,now-50*60000),resort,now);
  assert.ok(freshWeather(old,resort,now+10*60000-1));
  assert.equal(freshWeather(old,resort,now+10*60000),false);
  const end=midnight+DAY,late=end-10*60000;
  const night=readWeather(forecast(midnight,24,late),resort,late);
  assert.ok(freshWeather(night,resort,end-1));
  assert.equal(freshWeather(night,resort,end),false);
});

const line=(id,ref,name,lift=false)=>({
  id,ref,name,label:name,lift,length:800,points:[{lat:50.4,lon:12.96},{lat:50.401,lon:12.965}]
});
const lines=[
  line('slope','2','Dámská'),line('chair','D','Dámská',true),
  line('red','3','Pařezovka'),{...line('bridge','C','Přemostěná',true),former:'Suzuki'},
  line('upper','24','Rondo'),line('lower','24','Rondo')
];
const report=(ref,name,state,lift=false)=>({ref,name,state,lift});
const feed=statusFeed({area:KLINOVEC,issued:now,expires:now+30*60000,lines:[
  report('2','Dámská','open'),report('D','Dámská','hold',true),report('24','Rondo','closed'),
  report('C','LD Přemostěná','open',true),report('I','Hugo I.','open',true),report('22','Hranice','closed')
]},KLINOVEC,now);

test('Klínovec separates lifts and trails, groups Rondo, preserves outlines and never invents missing geometry',()=>{
  const {rows,byLine}=directory(resort,lines,feed,now);
  const get=ref=>rows.find(r=>r.key===ref);
  assert.equal(rows.filter(r=>r.ref==='24').length,1);
  assert.equal(get('24').selection.grouped,true);
  assert.deepEqual(get('24').sections.map(l=>l.id),['upper','lower']);
  assert.equal(get('24').length,5200);
  assert.equal(byLine.upper,byLine.lower);
  assert.deepEqual([byLine.upper.state,byLine.slope.state,byLine.chair.state],['closed','open','hold']);
  assert.equal(get('I').report.state,'open');
  assert.equal(get('I').selection,null);
  assert.equal(get('22').report.state,'closed');
  assert.ok(get('22').boundary&&get('22').selection.points.length>2);
  assert.equal(get('3').report,undefined);
  assert.equal(byLine.red,undefined);
  assert.ok(matchesRow(get('3'),'  PAREZOVKA   3 '));
  assert.ok(matchesRow(get('C'),'suzuki premostena'));
  assert.ok(matchesRow(get('22'),'bozi dar'));
  assert.equal(matchesRow(get('2'),'Damska 3'),false);
});

test('expired, missing and wrong-resort reports leave a searchable map without live statuses',()=>{
  for(const value of [null,{...feed,area:'other'},{...feed,expires:now}]){
    const {rows,byLine}=directory(resort,lines,value,now);
    assert.deepEqual(byLine,{});
    assert.ok(rows.every(r=>!r.report));
    assert.ok(rows.some(r=>r.key==='3'&&matchesRow(r,'parezovka')&&r.selection));
  }
});

test('outside Klínovec, an unmatched or ambiguous operator entry stays off the map',()=>{
  const a={id:'other'};
  const map=[line('a','','South'),line('b','','South'),line('c','','West')];
  const entries=[report('','South','open'),report('','West','open'),report('','West','closed'),report('','East','open')];
  const data=statusFeed({area:a.id,issued:now,lines:entries},a.id,now);
  const {rows,byLine}=directory(a,map,data,now);
  assert.equal(rows.length,4);
  assert.equal(rows[0].sections.length,2);
  assert.equal(rows[0].length,null);
  assert.deepEqual(Object.keys(byLine),['a','b']);
  assert.ok(rows.slice(1).every(row=>!row.selection));
  const fallback=directory(a,map,null,now);
  assert.equal(fallback.rows.length,3);
  assert.ok(fallback.rows.every(r=>r.selection&&r.report==null));
});
