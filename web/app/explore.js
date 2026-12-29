import { tr,decimal,userLocale } from './locale.js';
import { $,esc,dateKey,profile,stat,button } from './ui.js';
import { modal,close } from './sheets.js';
import { field,select,form,note,action,group,check } from './controls.js';
import { getGrid,gridAt,nearby } from './atlas.js';
import { analyze,DEG,METRES } from './analysis.js';
import { routeStats } from './geo.js';
import { icon } from './icons.js';
import { addDays } from './weather.js';
import { clockZone,dayClock,localClock,clockLabel } from './sun-time.js';
import { sunlight,exposure,model,localRelief,compass,slopeLegend,terrainTypes,terrainColor } from './mountain.js';

const when=(t,zone)=>t==null?tr('No direct light'):clockLabel(t,zone);
const deg=x=>x==null?'—':decimal(x)+'°';
const pct=x=>Math.round(x*100)+'%';
const labelAspect=v=>v.aspect==null?tr('Flat'):compass(v.aspect)+' '+deg(v.aspect);
function info(grid,p,values){
  const clock=dayClock(values.date,values.zone);
  const sun=sunlight(p.lat,p.lon,clock.at(values.time,values.instant)??clock.at('12:00'));
  return {sun,schedule:clock.schedule(p),grid};
}
export class Explore {
  constructor(ctx){
    this.ctx=ctx;this.map=ctx.map;
    this.opts={layers:[],date:dateKey(),time:'12:00',clock:'auto',zone:'UTC',wind:315,opacity:.58,heat:false,skipLifts:true};
    ctx.map.features.push(this);
    this.trees=(lon,lat)=>ctx.guide?.wood(lon,lat);
  }
  resolveZone(choice=this.opts.clock){
    const map=this.map;
    return clockZone(map.focus||map.area||map,map.area,choice);
  }
  changeDate(date,time,zone){
    const next=this.resolveZone(zone),v=this.opts;
    if(!/^\d{4}-\d\d-\d\d$/.test(date))throw new Error(tr('Enter a valid date.'));
    const t=dayClock(date,next).at(time,v.instant);
    if(t==null)throw new Error(tr('This time is skipped when clocks change. Choose a different time.'));
    Object.assign(v,{date,time,zone:next,clock:zone,instant:t});
    this.customDate=true;
  }
  inputs(){
    const v=this.opts;
    const zones=[['auto',tr('Map time')+' · '+this.resolveZone('auto')],['UTC','UTC']];
    const device=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(device&&device!=='UTC')zones.push([device,tr('Device time')+' · '+device]);
    const base=this.resolveZone('auto');
    if(['Asia/Shanghai','Asia/Urumqi'].includes(base)&&device!=='Asia/Urumqi')zones.push(['Asia/Urumqi','Asia/Urumqi']);
    if(!zones.some(([key])=>key===v.clock))zones.push([v.clock,v.clock]);
    return select('sunZone',tr('Time zone'),zones,v.clock)+
      '<div class="grid2">'+field('sunDate',tr('Date'),v.date,'date','required')+field('sunTime',tr('Time'),v.time,'time','required')+'</div>';
  }
  applyClock(){
    this.changeDate($('#sunDate').value,$('#sunTime').value,$('#sunZone').value);
  }
  simulator(){
    if(!this.map.grid)throw new Error(tr('Download elevation data for this area first.'));
    const v=this.opts;
    form(tr('Sunlight & shadows'),this.inputs()+
      note(tr('Move the slider on the map in 15-minute steps. Use the arrows to compare days. The local time zone comes from the nearest mapped resort.'))+
      note(tr('Estimated sunlight uses terrain and mapped woods. Clouds and terrain outside this map are omitted.')),
      tr('Show sunlight'),async()=>{
        this.applyClock();
        if(!v.layers.includes('light'))v.layers.push('light');
        if(this.map.tilt)this.map.toggle('tilt');
        this.key=null;close();this.legend();this.map.schedule();
      },group(action('sunOff',tr('Hide sunlight'),'','outline'),action('explore',tr('Adjust layers'),'','quiet')));
  }
  moveDay(delta){
    const v=this.opts,date=addDays(v.date,delta);
    const time=dayClock(date,v.zone).at(v.time)==null?'12:00':v.time;
    this.changeDate(date,time,v.clock);
    this.legend();this.map.schedule();
  }
  sunBar(){
    const el=$('#sunBar'),v=this.opts;
    if(!el)return false;
    const visible=v.layers.includes('light')&&this.map.grid&&!this.map.tilt&&!this.map.editor;
    if(el.hidden===!!visible){
      el.hidden=!visible;
      $('#mapView').classList.toggle('has-sun',!!visible);
      requestAnimationFrame(this.ctx.layout);
    }
    if(!visible)return false;
    const clock=dayClock(v.date,v.zone);
    const lang=document.documentElement.lang;
    if(el.dataset.lang!==lang){
      el.dataset.lang=lang;
      el.innerHTML=`<div class="sun-controls">
        <button data-act="sunDay" data-value="-1" aria-label="${tr('Previous day')}">${icon('left',17)}</button>
        <button data-act="sunSimulator" id="sunMoment"><span>${tr('Sunlight')} · <time></time></span><b></b></button>
        <button data-act="sunDay" data-value="1" aria-label="${tr('Next day')}">${icon('right',17)}</button>
        <button data-act="sunOff" aria-label="${tr('Hide sunlight')}">${icon('close',17)}</button>
      </div>
      <input id="sunSlider" type="range" min="0" step="1" aria-label="${tr('Time of day')}">`;
      const slider=$('#sunSlider');
      slider.oninput=()=>{
        const tick=dayClock(v.date,v.zone).ticks[Number(slider.value)];
        if(!tick)return;
        v.time=tick.time;v.instant=tick.instant;
        this.scrubbing=true;
        this.sunBar();this.map.schedule();
        clearTimeout(this.idle);
        this.idle=setTimeout(()=>{this.scrubbing=false;this.map.schedule();},180);
      };
    }
    const slider=$('#sunSlider');
    const t=clock.at(v.time,v.instant)??clock.at('12:00');
    if(t==null){el.hidden=true;return false;}
    if(el.dataset.instant!==String(t)||el.dataset.zone!==v.zone||el.dataset.language!==lang){
      el.dataset.instant=String(t);el.dataset.zone=v.zone;el.dataset.language=lang;
      const i=Math.floor((t-clock.from)/900000);
      const date=new Intl.DateTimeFormat(userLocale(),{day:'numeric',month:'short',timeZone:v.zone}).format(t);
      const label=clockLabel(t,v.zone);
      $('#sunMoment time').textContent=date;$('#sunMoment b').textContent=label;
      slider.max=clock.ticks.length-1;slider.value=i;
      slider.setAttribute('aria-valuetext',date+' · '+label);
      const a=this.map.area||this.map;
      const sun=clock.ticks.map(s=>sunlight(a.lat,a.lon,s.instant).up>0);
      const first=sun.indexOf(true),last=sun.lastIndexOf(true);
      const active=first<0?'#344470':'linear-gradient(90deg, #344470, #859ada '+first/slider.max*100+'%, #ffc442 '+((first+last)/2)/slider.max*100+'%, #eb9a49 '+last/slider.max*100+'%, #344470)';
      slider.style.setProperty('--sun',active);
    }
    return true;
  }
  setup(){
    const v=this.opts;
    form(tr('Terrain and history'),check('historyHeat',tr('Personal heatmap · all saved days'),v.heat)+check('noLifts',tr('Hide lift travel on heatmap'),v.skipLifts)+
      `<h3>${tr("Terrain layers")}</h3>`+terrainTypes.map(([k,label,descr])=>`<div>${check('layer-'+k,tr(label),v.layers.includes(k))}<small>${tr(descr)}</small></div>`).join('')+
      this.inputs()+
      field('windFrom',tr('Wind from · degrees clockwise from north'),v.wind,'number','min="0" max="360" required')+
      field('overlayAlpha',tr('Opacity'),v.opacity,'range','min=".1" max="1" step=".05"')+
      note(tr('Tap the map for local values. These are terrain estimates. Tree coverage is regional. Shadows exclude clouds and terrain beyond the saved grid. Neither snow nor avalanche conditions are measured.')),
      tr('Apply layers'),async()=>{
        const layers=terrainTypes.filter(([k])=>$('#layer-'+k).checked).map(([k])=>k);
        if(layers.length&&!this.map.grid)throw new Error(tr('Download elevation data for this area first.'));
        this.applyClock();
        Object.assign(v,{layers,heat:$('#historyHeat').checked,skipLifts:$('#noLifts').checked,wind:+$('#windFrom').value,
          opacity:+$('#overlayAlpha').value});
        if(this.map.tilt&&layers.length)this.map.toggle('tilt');
        this.key=null;close();this.map.schedule();this.legend();
        await this.loadHeat();
      },action('noTerrain',tr('Clear layers'),'','quiet'));
  }
  legend(){
    const legend=$('#terrainKey');
    if(!legend)return;
    const {layers,heat}=this.opts;
    const clock=this.sunBar();
    legend.hidden=clock||!layers.length&&!heat;
    legend.textContent=[...(heat?[tr('History')]:[]),...terrainTypes.filter(([k])=>layers.includes(k)).map(([k,t])=>tr(t))].join(' · ');
    if(layers.length&&(!this.map.grid||this.map.tilt))legend.textContent+=tr(' · 2D terrain needed');
  }
  async loadHeat(){
    this.paths=[];
    if(this.opts.heat){
      const days=await this.ctx.db.allSessions();
      for(const day of days){
        if(day.manual)continue;
        const a=analyze(day.points,day.corrections,day);
        for(const leg of a.legs){
          if(leg.kind==='rest'||(leg.kind==='lift'&&this.opts.skipLifts))continue;
          const path=[];
          for(let j=leg.from;j<leg.to;j+=Math.max(1,Math.floor((leg.to-leg.from)/700)))path.push(a.points[j]);
          path.push(a.points[leg.to]);
          this.paths.push(path);
        }
      }
      if(!this.paths.length)this.ctx.notify(tr('Your heatmap needs a saved GPS route.'));
    }
    this.map.schedule();
  }
  source(){
    const v=this.opts;
    v.zone=this.resolveZone();
    if(!this.customDate)v.date=localClock(Date.now(),v.zone).date;
    if(dayClock(v.date,v.zone).at(v.time,v.instant)==null)v.time='12:00';
    this.key=null;this.legend();
  }
  raster(grid){
    const v=this.opts,keys=v.layers;
    const key=[grid.key,...keys,v.wind,v.zone,v.date,v.time,v.instant,this.scrubbing,this.ctx.guide?.revision].join(':');
    if(this.key===key)return this.canvas;
    const c=document.createElement('canvas'),g=c.getContext('2d');
    const full=keys.includes('shade')||keys.includes('first');
    const density=this.scrubbing?(full?83:165):full?213:keys.includes('light')?625:580;
    const step=Math.max(1,Math.ceil(Math.max(grid.w,grid.h)/density));
    c.width=Math.ceil(grid.w/step);c.height=Math.ceil(grid.h/step);
    const {sun,schedule}=info(grid,{lat:(grid.north+grid.south)/2,lon:(grid.east+grid.west)/2},v);
    for(let i=0;i<c.width;i++)for(let j=0;j<c.height;j++){
      const point={lon:grid.west+(i+.5)*(grid.east-grid.west)/c.width,lat:grid.north-(j+.5)*(grid.north-grid.south)/c.height};
      const at=localRelief(grid,point);
      if(!at)continue;
      const p=full||keys.includes('light')||keys.includes('wind')?model(grid,at,schedule,sun,v.wind,this.trees,full):at;
      let layer=0;
      for(const k of keys){
        const color=terrainColor(k,p,schedule);
        if(color){g.globalAlpha=1/(++layer);g.fillStyle=color;g.fillRect(i,j,1,1);}
      }
    }
    this.key=key;this.canvas=c;return c;
  }
  under(g){
    const map=this.map,grid=map.grid;
    this.legend();
    if(grid&&!map.tilt&&this.opts.layers.length){
      const [x,y]=map.point({lon:grid.west,lat:grid.north});
      g.save();g.globalAlpha=this.opts.opacity;
      g.drawImage(this.raster(grid),x,y,(grid.east-grid.west)*map.scaleX,(grid.north-grid.south)*map.scaleY);g.restore();
    }
  }
  paint(g){
    if(!this.opts.heat||!this.paths?.length)return;
    g.save();
    for(const [w,c] of [[11,'#ffd43f48'],[5,'#ff54255b'],[2.2,'#aa035a57']]){
      g.strokeStyle=c;g.lineWidth=w;
      for(const ps of this.paths){
        g.beginPath();
        ps.forEach((p,i)=>{const [x,y]=this.map.point(p);if(!i)g.moveTo(x,y);else g.lineTo(x,y);});g.stroke();
      }
    }
    g.restore();
  }
  tap(x,y){
    if(!this.opts.layers.length||this.map.tilt||this.map.editor)return false;
    this.inspect(this.map.coordinate(x,y));return true;
  }
  inspect(point){
    const grid=this.map.grid,v=this.opts,at=localRelief(grid,point);
    this.ctx.focusPoint=point;
    const {sun,schedule}=info(grid,point,v);
    const atTime=when(sun.instant,v.zone);
    const p=model(grid,at,schedule,sun,v.wind,this.trees);
    const f=this.ctx.f;
    modal(tr('Map point'),note(point.lat.toFixed(6)+', '+point.lon.toFixed(6)+' · '+v.date+' · '+atTime)+
      (p?`<div class="data-list">${[
        [tr('Elevation'),f.height(p.z)+' '+f.m],[tr('Slope'),deg(p.angle)],[tr('Direction'),labelAspect(p)],[tr('Terrain'),tr(slopeLegend(p.angle))],
        [tr('Curvature'),Math.abs(p.ridge)<.02?tr('Even'):p.ridge>0?tr('Ridge'):tr('Gully')],[tr('First sunlight'),when(p.first,v.zone)],[tr('Direct sun'),decimal(p.hours)+' h'],
        [tr('Model at ')+atTime,p.light>0?tr('Sunlit'):tr('Shaded')],[tr('Solar shading index'),pct(p.shade)],[tr('Wind loading index'),pct(p.wind)],[tr('Wind from'),compass(v.wind)],[tr('Grid spacing'),'~'+f.height(p.spacing)+' '+f.m]
      ].map(([label,val])=>`<span>${label}</span><b>${val}</b>`).join('')}</div>`+
      note(tr('Estimated with local terrain. The indices are relative model scores, never danger ratings, actual snow depth or probabilities.')):note(tr('No elevation grid for this point.')))+
      (this.ctx.conditions?.banner(point)||'')+group(action('keepPoint',tr('Save pin')),action('fromPoint',tr('Start route')),action('explore',tr('Adjust layers'))));
  }
  async profile(item) {
    const first=item.points[0];
    const grid=await this.ctx.packs?.gridFor(first)||await getGrid(gridAt(first,nearby(first,20000)[0]?.area));
    const s=routeStats(item.points,grid),f=this.ctx.f;
    const zone=clockZone(first,this.map.area,this.opts.clock),schedule=dayClock(this.opts.date,zone).schedule(first);
    const stamp=i=>when(schedule[i].instant,zone);
    const samples=s.sampled.filter((p,i)=>i%Math.max(1,Math.ceil(s.sampled.length/140))===0);
    const relief=samples.map(p=>localRelief(grid,p)).filter(Boolean);
    const worst=relief.reduce((v,p)=>!v||p.angle>v.angle?p:v,null);
    const strip=(label,data,range)=>`<div><div class="row"><b>${esc(label)}</b><small>${esc(range)}</small></div>${profile(data.map(x=>x??0)).replace(tr('Elevation profile'),label)}</div>`;
    const climb=s.max!=null?`<div class="grid2">${stat('vertical',tr('Ascent'),f.height(s.up),f.m)}${stat('vertical',tr('Descent'),f.height(s.down),f.m)}${stat('peak',tr('Highest'),f.height(s.max),f.m)}${stat('route',tr('Distance'),f.dist(s.length,2),f.km)}</div>`:'';
    const sun=relief.length?schedule.map(t=>relief.reduce((sum,p)=>sum+(exposure(grid,p,t,this.trees)>0?1:0),0)/relief.length):[];
    const firstLit=sun.findIndex(x=>x>0);
    const data=`<div class="flow">${climb}
      ${s.sampled.length>1&&s.max!=null?strip(tr('Elevation'),s.elevation,f.height(s.low)+' – '+f.height(s.max)+' '+f.m)+strip(tr('Path grade'),s.grade,tr('Maximum ')+decimal(s.grade.reduce((m,v)=>Math.max(m,Math.abs(v||0)),0))+'%'):''}
      ${worst?strip(tr('Terrain angle'),relief.map(p=>p.angle),tr('Maximum ')+deg(worst.angle)+' · '+labelAspect(worst)):
        note(tr('Terrain angle and sun need local elevation data.'))}
      ${sun.length?`<div class="row"><b>${tr("Sun exposure")}</b><small>${this.opts.date}</small></div>
        <div class="sun-bars" aria-label="${tr("Fraction of sampled route in direct sun at half-hour intervals")}">${sun.map((v,i)=>`<i style="height:${v*100}%" title="${stamp(i)} · ${pct(v)}"></i>`).join('')}</div>
        <div class="row caption"><span>${stamp(0)}</span><span>${stamp(Math.floor(schedule.length/2))}</span><span>${stamp(schedule.length-1)}</span></div>
        ${note((firstLit<0?tr('No modeled sun'):tr('First modeled sun at ')+stamp(firstLit))+' · '+decimal(sun.reduce((a,b)=>a+b,0)/2)+tr(' h per sample on average. Change date in Terrain and history.'))}`:''}
      ${this.ctx.conditions?.banner(first,s.sampled)||''}
      ${note(tr('Path grade follows your route. Terrain angle measures the steepest direction beneath it. Terrain, trees and sunlight are approximate and cannot establish route safety.'))}
      ${action('explore',tr('Terrain and history'),'','quiet')}</div>`;
    modal(item.name||item.label||tr('Route profile'),data,'wide');
  }
}
export const terrainActions={
  explore:c=>c.explore.setup(),
  sunSimulator:c=>c.explore.simulator(),
  sunDay:(c,value)=>c.explore.moveDay(+value),
  sunOff(c){const v=c.explore.opts;v.layers=v.layers.filter(k=>k!=='light');c.map.schedule();close();},
  noTerrain(c){Object.assign(c.explore.opts,{layers:[],heat:false});c.explore.paths=[];c.map.schedule();close();},
  trailProfile:c=>c.explore.profile(c.map.selected)
};
