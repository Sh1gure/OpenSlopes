// Synthetic responses for offline coverage of the information site.
const ski='bcdeff232b',vail='88a22ba234';
const instant=Date.parse('2026-02-14T09:15:00Z');
const minute=60000,day=86400;
const report='<section>Sníh: 72 cm</section><table>'+[
  ['2','Dámská','Zavřená'],['3','Pařezovka','Otevřená'],['D','LD Dámská','v provozu']
].map(([ref,name,state])=>'<tr>'+[ref,name,1120,state,1140,2200,'ne'].map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')+'</table>';
const vailReport='FR.TerrainStatusFeed = '+JSON.stringify({
  IsSuccessful:true,Date:'/Date('+instant+')/',Lifts:[{Name:'Eagle Bahn',Status:1}],
  GroomingAreas:[{Trails:[{Name:'Vail example',IsOpen:true,IsGroomed:true}]}]
})+';\n';
const weather=(time,zone,temp)=>{
  const midnight=Date.parse('2026-02-14T00:00:00Z')/1000+(zone==='America/Denver'?7:-1)*3600;
  const hourly=Array.from({length:168},(_,i)=>midnight+i*3600);
  const daily=Array.from({length:7},(_,i)=>midnight+i*day);
  return {
    timezone:zone,elevation:1200,
    current_units:{temperature_2m:'°C',wind_speed_10m:'km/h'},
    daily_units:{snowfall_sum:'cm'},hourly_units:{snowfall:'cm'},
    current:{temperature_2m:temp,apparent_temperature:temp-2,time:time/1000,
      weather_code:71,is_day:1,wind_speed_10m:18,wind_gusts_10m:36,wind_direction_10m:90},
    hourly:{time:hourly,snowfall:hourly.map(()=>.5),temperature_2m:hourly.map(()=>temp),weather_code:hourly.map(()=>71)},
    daily:{time:daily,weather_code:daily.map(()=>71),snowfall_sum:daily.map(()=>12),
      temperature_2m_min:daily.map(()=>temp-4),temperature_2m_max:daily.map(()=>temp+2),
      sunrise:daily.map(t=>t+7*3600),sunset:daily.map(t=>t+17*3600)}
  };
};
export {ski,vail,instant,minute,day,report,vailReport,weather};
