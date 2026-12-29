// Public mountain coordinates and local time. No user location or account.
import { fetchPublicBytes } from './public-source.js';
import { localDay, addDays, HOUR } from './weather.js';
import { resortZone } from './sun-time.js';

export function weatherURL(a) {
  const params=new URLSearchParams({
    latitude:a.lat.toFixed(4),longitude:a.lon.toFixed(4),
    current:'temperature_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m',
    hourly:'temperature_2m,snowfall,weather_code,is_day,wind_speed_10m,wind_gusts_10m,freezing_level_height',
    daily:'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,snowfall_sum,wind_speed_10m_max',
    timezone:resortZone(a.id),timeformat:'unixtime',forecast_days:7
  });
  return 'https://api.open-meteo.com/v1/forecast?'+params;
}
export async function fetchWeather(a,signal){
  const {bytes}=await fetchPublicBytes(weatherURL(a),140000,signal);
  return readWeather(JSON.parse(new TextDecoder().decode(bytes)),a);
}
const ok=Number.isFinite;
const nonNegative=x=>ok(x)&&x>=0?x:null;
const expectedUnits={
  current_units:{time:'unixtime',temperature_2m:'°C',apparent_temperature:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',wind_direction_10m:'°'},
  hourly_units:{time:'unixtime',temperature_2m:'°C',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',freezing_level_height:'m',snowfall:'cm'},
  daily_units:{time:'unixtime',sunrise:'unixtime',sunset:'unixtime',temperature_2m_min:'°C',temperature_2m_max:'°C',wind_speed_10m_max:'km/h',snowfall_sum:'cm'}
};
function validUnits(data){
  if(!data.current_units?.temperature_2m||!data.current_units?.wind_speed_10m||
     !data.daily_units?.snowfall_sum||!data.hourly_units?.snowfall)return false;
  return Object.entries(expectedUnits).every(([section,units])=>
    Object.entries(units).every(([key,unit])=>!Object.hasOwn(data[section],key)||data[section][key]===unit));
}
export function readWeather(data,a,now=Date.now()){
  const {daily:d,hourly:h,current:c,elevation}=data||{};
  const tz=resortZone(a.id),today=localDay(now,tz);
  // Only accept a model run aligned with this mountain's calendar.
  if(!Number.isSafeInteger(c?.time)||!ok(c.temperature_2m)||Math.abs(c.time*1000-now)>=HOUR||
     !validUnits(data)||
     !Array.isArray(d?.time)||!d.time.length||d.time.length>7||
     !Array.isArray(h?.time)||!h.time.length||h.time.length>175)
    throw Error('Weather missing or out of date');
  const hours=h.time.map((t,i)=>{
    if(!Number.isSafeInteger(t)||i&&t-h.time[i-1]!==3600)throw Error('Missing forecast hours');
    const time=t*1000;
    return {time,date:localDay(time,tz),temp:h.temperature_2m?.[i],snow:nonNegative(h.snowfall?.[i]),
      code:h.weather_code?.[i],day:h.is_day?.[i]!==0,wind:nonNegative(h.wind_speed_10m?.[i]),
      gusts:nonNegative(h.wind_gusts_10m?.[i]),freeze:nonNegative(h.freezing_level_height?.[i])};
  });
  // Hourly snowfall is the sum during the preceding hour. Use 24 complete
  // forecast intervals and leave unknown sums blank, even across a DST change.
  const next=hours.filter(x=>x.time>now).slice(0,24);
  const snow=next.length===24&&next[0].time<=now+HOUR&&next.every(x=>ok(x.snow))?
    next.reduce((s,x)=>x.snow+s,0):null;
  const days=d.time.map((t,i)=>{
    const date=addDays(today,i);
    if(!Number.isSafeInteger(t)||localDay(t*1000+12*HOUR,tz)!==date)throw Error('Wrong forecast date');
    return {date,time:t*1000+12*HOUR,min:d.temperature_2m_min?.[i],max:d.temperature_2m_max?.[i],
      snow:nonNegative(d.snowfall_sum?.[i]),code:d.weather_code?.[i],
      rise:ok(d.sunrise?.[i])?1000*d.sunrise[i]:null,set:ok(d.sunset?.[i])?1000*d.sunset[i]:null,
      wind:nonNegative(d.wind_speed_10m_max?.[i])};
  });
  return {area:a.id,at:now,model:c.time*1000,day:c.is_day!==0,code:c.weather_code,temp:c.temperature_2m,
    feels:c.apparent_temperature,wind:nonNegative(c.wind_speed_10m),gusts:nonNegative(c.wind_gusts_10m),
    direction:c.wind_direction_10m,elevation,snow,days,hours};
}
export function freshWeather(w,a,now=Date.now()){
  return !!w&&w.area===a.id&&now>=w.at-60000&&now<w.at+30*60000&&now<w.model+HOUR&&
    w.days?.[0]?.date===localDay(now,resortZone(a.id));
}

// WMO weather interpretation codes, as reported by Open-Meteo.
const groups=[
  [[0],'Clear','Jasno','sun'],[[1],'Mostly clear','Skoro jasno','sun'],
  [[2],'Partly cloudy','Polojasno','part'],[[3],'Overcast','Zataženo','cloud'],
  [[45,48],'Fog','Mlha','fog'],[[51,53,55],'Drizzle','Mrholení','drizzle'],
  [[56,57],'Freezing drizzle','Mrznoucí mrholení','sleet'],[[61,63,65],'Rain','Déšť','rain'],
  [[66,67],'Freezing rain','Mrznoucí déšť','sleet'],[[71],'Light snow','Slabé sněžení','snow'],
  [[73],'Snow','Sněžení','snow'],[[75],'Heavy snow','Silné sněžení','snow'],
  [[77],'Snow grains','Sněhová zrna','snow'],[[80,81,82],'Showers','Přeháňky','shower'],
  [[85,86],'Snow showers','Sněhové přeháňky','snowy'],[[95,96,99],'Thunderstorms','Bouřky','storm']
];
export function condition(code,cs){
  const g=groups.find(row=>row[0].includes(code));
  return g?g[cs?2:1]:'—';
}
export const flake='<path d="M12 1v22M2.5 6.5l19 11M2.5 17.5l19-11M9 3.5l3 3 3-3M9 20.5l3-3 3 3M3 10.5l4-1-1-4M18 18.5l-1-4 4-1M3 13.5l4 1-1 4M18 5.5l-1 4 4 1"/>';
export function symbol(code,day=true){
  const kind=groups.find(g=>g[0].includes(code))?.[3];
  if(!kind)return '<span class="sky">—</span>';
  const solo=kind==='sun';
  const light=day?
    '<g stroke="#f59b16"><circle cx="32" cy="32" r="13.8" fill="#ffca42"/><path d="M32 5v6M32 53v6M5 32h6M53 32h6M13 13l4 4m30 30 4 4M13 51l4-4m30-30 4-4" stroke-width="4"/></g>':
    '<path d="M38 10A23 23 0 1 0 55 42 23 23 0 0 1 38 10Z" fill="#a2bcfc" stroke="#506ebb"/>';
  const sky=solo?light:['part','shower','snowy'].includes(kind)?'<g transform="translate(-2 -2) scale(.71)">'+light+'</g>':'';
  const cloud='<path d="M17 43a10.5 10.5 0 0 1 .8-21 16 16 0 0 1 30-1.6A11.4 11.4 0 0 1 48 43Z" fill="#e1efff" stroke="#6186b2"/><path d="M10 31a7.5 7.5 0 0 1 9-5M23 23a11.5 11.5 0 0 1 19-4" stroke="#fff" stroke-width="3"/>';
  const ice=(x,y)=>'<g transform="translate('+x+' '+y+') scale(.51)" stroke-width="3.5">'+flake+'</g>';
  const drops={
    storm:'<path d="M31 34h10l-8 12h7L24 62l4-12h-7Z" stroke="#ed9610" fill="#ffc650"/>',
    fog:'<path d="M18 51h36M10 58h30" stroke="#8095b2"/>',
    rain:'<path d="m22 48-5 10m18-10-5 10m18-10-5 10"/>',
    drizzle:'<path d="m22 49-2 4m15-4-3 6m16-6-2 4"/>',
    sleet:ice(27,48)+'<path d="m22 48-5 10m31-10-5 10"/>',
    snow:ice(9,46)+ice(26,51)+ice(43,46)
  };
  return '<svg class="sky" aria-hidden="true" viewBox="0 0 64 66" fill="none" stroke="#247bf0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">'+sky+(solo?'':'<g transform="translate(0 '+(['part','cloud'].includes(kind)?8:0)+')">'+cloud+'</g>')+(drops[kind==='snowy'?'snow':kind==='shower'?'rain':kind]||'')+'</svg>';
}
