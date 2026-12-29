import { tr } from './locale.js';
import { $, profile, esc, num, duration } from './ui.js';
import { clockZone } from './sun-time.js';
import { icon } from './icons.js';
const replayLabel=leg=>tr(({run:'Replay run',lift:'Replay lift',rest:'Replay rest',track:'Replay track'})[leg?.kind]||'Replay day');

import { grades } from './snowday.js';
export function nearestSample(times,value){
  let a=0,b=times.length-1;
  while(b-a>1){
    const mid=(a+b)>>1;
    if(times[mid]<=value)a=mid;else b=mid;
  }
  return value-times[a]<=times[b]-value?a:b;
}
export class Playback {
  constructor(map,analysis,f) {
    this.map=map; this.data=analysis; this.f=f;
    this.zone=clockZone(analysis.points[0],map.area);
    this.clock=new Intl.DateTimeFormat('sv-SE',{timeZone:this.zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
    this.speed=60;
    this.frame=0;
    this.mount(null);
  }
  mount(leg) {
    this.stop();
    this.leg=leg;
    this.map.focusLeg(leg);
    const { points,heights }=this.data;
    const start=this.start=leg?.from??0;
    const end=this.end=leg?.to??(points.length-1);
    // Use real elapsed time within segments. Skip interruptions between fixes.
    const times=this.times=new Float64Array(end-start+1);
    const gaps=this.gaps=[];
    let skipped=0;
    for(let i=start+1;i<=end;i++){
      const delta=points[i].t-points[i-1].t;
      if(points[i].break){
        gaps.push({at:i-start,from:points[i-1].t,to:points[i].t});
        skipped+=delta;
      }
      times[i-start]=times[i-start-1]+(points[i].break?1:delta);
    }
    this.length=times.at(-1);
    // Keep every gap navigable even when two dividers share a pixel.
    const marks=[];
    let previous=-Infinity;
    for(const g of gaps){
      const offset=100*times[g.at]/Math.max(1,this.length);
      if(offset-previous<1.6)continue;
      marks.push(`<i aria-hidden="true" class="chart-gap" style="left:${offset}%"></i>`);
      previous=offset;
    }
    const gapsLink=gaps.length?`<button id="gapList" data-act="recordingGaps">
        <span>${tr('Recording gaps')} · ${num(gaps.length)}</span>
        <b>${duration(Math.round(skipped/1000))} ${icon('right',14)}</b></button>`:'';
    const name=leg&&(leg.cat?tr('Snowcat'):tr(({run:'Run',lift:'Lift',rest:'Rest',track:'Track'})[leg.kind]));
    const header=leg?`<div class="row replay-leg"><b>${esc(name)} ${leg.number||''}${leg.near?' · '+esc((leg.ambiguous&&!leg.manualLabel?tr('Possible · Near '):'')+leg.near):''}</b>
      <button class="blue text-btn" data-act="allLegs">${tr('Full day')}</button></div>`:'';
    $('#playback').innerHTML=header+`<div class="row"><button id="play" class="play-btn">${icon('play',16,true)}${replayLabel(leg)}</button>
        <div class="row"><button id="rate" title="${tr("Replay speed")}">${this.speed}×</button>
        <button id="heat" title="${tr("Speed colors")}" aria-label="${tr("Speed colors")}" aria-pressed="${this.map.layers.heat}">${icon('speed',20)}</button></div>
      </div>
      <div class="chart-picker" role="group" aria-label="${tr("Chart")}">
        <button data-graph="0">${tr("Altitude")}</button><button data-graph="1">${tr("Speed")}</button><button data-graph="2">${tr("Grade")}</button><button id="findPeak">${tr("Peak ↗")}</button>
      </div>
      <div class="chart"><div id="graph" style="display:contents"></div>${marks.join('')}<div id="playhead"></div>
        <input aria-label="${tr("Replay position")}" id="scrub" type="range" min="0" max="${Math.max(1,this.length)}" step="1" value="0">
      </div>
      <div class="row now"><span id="stamp"></span><b id="elevation"></b><b id="velocity"></b><b id="gradeNow"></b></div>
      ${gapsLink}<div id="heatScale" ${this.map.layers.heat?'':'hidden'}><small>0</small><span></span><small>${this.f.speed(this.data.summary.top)} ${this.f.kph}</small></div>`;
    const selected=points.slice(start,end+1),breaks=selected.map(p=>!!p.break);
    this.grades=grades(selected,heights.slice(start,end+1));
    const speeds=this.data.speeds.slice(start,end+1);
    // A turn is shared by adjacent legs. Its incoming speed belongs
    // only to the earlier leg. The new leg starts with the first interval.
    if(leg)speeds[0]=speeds[1]||0;
    this.speeds=speeds;
    const series=[heights.slice(start,end+1),speeds,this.grades];
    const titles=[tr('Elevation profile'),tr('Speed profile'),tr('Grade profile')];
    const changeGraph=n=>{
      this.graph=n;
      $('#graph').innerHTML=profile(series[n],'profile',times,breaks,titles[n])||`<small>${tr("Unavailable")}</small>`;
      for(const b of document.querySelectorAll('[data-graph]'))b.setAttribute('aria-pressed',String(+b.dataset.graph===n));
      $('#findPeak').disabled=!series[n].some(Number.isFinite);
    };
    this.changeGraph=changeGraph;
    for(const b of document.querySelectorAll('[data-graph]'))b.onclick=()=>changeGraph(+b.dataset.graph);
    changeGraph(this.graph||0);
    $('#findPeak').onclick=()=>{
      if(this.graph===1&&leg){this.seek(leg.peakAt-start,true);return;}
      const seq=series[this.graph];let max=-Infinity,at=0;
      for(let j=0;j<seq.length;j++){
        const reading=this.graph===2?Math.abs(seq[j]):seq[j];
        if(Number.isFinite(seq[j])&&reading>max){max=reading;at=j;}
      }
      this.seek(at,true);
    };
    const slider=$('#scrub');
    slider.oninput=e=>this.seek(nearestSample(times,+e.target.value));
    slider.onkeydown=e=>{
      const key={ArrowLeft:-1,ArrowDown:-1,ArrowUp:1,ArrowRight:1}[e.key];
      if(!key)return;
      e.preventDefault();
      this.seek(Math.min(times.length-1,Math.max(0,this.index+key)));
    };
    $('#play').onclick=()=>this.frame?this.stop():this.play();
    $('#rate').onclick=()=>{
      const options=[1,5,15,30,60,120,240];
      this.speed=options[(options.indexOf(this.speed)+1)%options.length];
      $('#rate').textContent=this.speed+'×';
    };
    $('#heat').onclick=()=>{
      this.map.toggle('heat');this.syncHeat();
    };
    this.position=0; this.paint(0);
  }
  seek(i,reveal=false){
    this.stop();this.position=this.times[i];this.paint(i);
    if(reveal){
      const fix=this.data.points[this.start+i],frame=this.map.frame;
      const [x,y]=this.map.point(fix);
      if(Math.abs(x-frame.x)>frame.w/2-24 || Math.abs(y-frame.y)>frame.h/2-24)this.map.center(fix,true);
    }
  }
  showPeak(){
    if(!this.leg)return;
    this.changeGraph(1);
    this.seek(this.leg.peakAt-this.start,true);
    this.showControls();
  }
  showControls(){
    const panel=$('.panel'),readings=$('#playback .now');
    const bottom=readings.getBoundingClientRect().bottom+panel.scrollTop-panel.getBoundingClientRect().bottom;
    // Start at a section boundary so compact layouts do not slice through
    // the back row, title or a row of statistics.
    const inset=panel.getBoundingClientRect().top+($('.grip')?.offsetHeight||0);
    const stops=['.detail-body h2','.detail-stats','#playback'].map(selector=>
      $(selector).getBoundingClientRect().top+panel.scrollTop-inset);
    panel.scrollTop=bottom<=-3?0:stops.find(offset=>offset>=bottom+6)??Math.max(0,bottom+6);
    // A long timeline or accessibility font may put the play button even
    // further above the readings. Always leave a tappable replay control.
    const play=$('#play');
    const clipped=inset+4-play.getBoundingClientRect().top;
    if(clipped>0)panel.scrollTop-=clipped;
    play.focus({preventScroll:true});
  }
  syncHeat() {
    $('#heat').setAttribute('aria-pressed',String(this.map.layers.heat));
    $('#heatScale').hidden=!this.map.layers.heat;
  }
  paint(i) {
    const n=this.start+i;
    const p=this.data.points[n];
    this.index=i;
    const t=this.data.heights[n];
    $('#stamp').textContent=this.clock.format(p.t);
    $('#stamp').title=this.zone;
    $('#elevation').textContent=t==null?tr('No altitude'):this.f.height(t)+' '+this.f.m;
    $('#velocity').textContent=this.f.speed(this.speeds[i])+' '+this.f.kph;
    $('#gradeNow').textContent=this.grades[i]==null?'—':Math.round(this.grades[i])+'%';
    $('#scrub').value=String(this.times[i]);
    $('#scrub').setAttribute('aria-valuetext',[$('#stamp').textContent,this.zone,$('#elevation').textContent,$('#velocity').textContent,$('#gradeNow').textContent].join(' · '));
    $('#playhead').style.left=this.times[i]/Math.max(1,this.length)*100+'%';
    this.map.setCursor(n);
  }
  play() {
    if (this.position>=this.length) this.position=0;
    let prev=performance.now(), i=this.position===0?0:this.index, painted=-1;
    $('#play').innerHTML=icon('pause',15,true)+tr('Pause');
    const tick=now=>{
      this.position=Math.min(this.length,this.position+(now-prev)*this.speed);
      prev=now;
      while (i+1<this.times.length && this.times[i+1]<=this.position) i++;
      if (i!==painted) {this.paint(i);painted=i;}
      if (this.position>=this.length) this.stop();
      else this.frame=requestAnimationFrame(tick);
    };
    this.frame=requestAnimationFrame(tick);
  }
  stop() {
    cancelAnimationFrame(this.frame);this.frame=0;
    if ($('#play')) $('#play').innerHTML=icon('play',16,true)+(this.position>0 && this.position<this.length?tr('Resume'):replayLabel(this.leg));
  }
}
