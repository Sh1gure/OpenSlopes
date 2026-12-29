import { tr,decimal,userLocale } from './locale.js';
import { $,esc,duration } from './ui.js';
import { note } from './controls.js';
import { modal } from './sheets.js';
import { DEG,METRES } from './analysis.js';
import { arcData,progressPath,racePosition } from './laps.js';
import { AREAS,getGrid,getLines,gridAt,nearby } from './atlas.js';
import { clockZone } from './sun-time.js';
import { gridPaper } from './terrain.js';

const inks=['#1266e9','#d74721','#007762','#953cca','#826106','#435b74'];
const W=1180,H=620;
const elapsedText=t=>duration(t/1000,true);
function frame(points,left,width){
  const box=arcData(points);
  const dx=width-110,dy=H-136;
  const scale=Math.min(dx/Math.max(1,box.w),dy/Math.max(1,box.h));
  return {left,width,box,scale,point:p=>box.project(p,left+55,58,dx,dy)};
}

// Render just the visible raster once. This works independently of the
// active map's camera, so the two sides can show different mountains.
function relief(g,view,grid,dark) {
  const {left,width,box,scale}=view;
  const w=Math.ceil(width/2),h=H/2;
  const tile=document.createElement('canvas');tile.width=w;tile.height=h;
  const ctx=tile.getContext('2d'),img=ctx.createImageData(w,h);
  const mx=METRES*Math.max(.01,Math.cos(box.lat*DEG)),step=2/scale;
  const d=Math.min(80,Math.max(6,step*2)),interval=grid.interval||50;
  const terrain=(x,y)=>grid.elevation(x,y)??grid.background?.elevation(x,y);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=box.lon+(i+.5-w/2)*step/mx,y=box.lat-((j+.5)*2-(H/2-10))/scale/METRES;
    const z=terrain(x,y);if(z==null)continue;
    const dz=((terrain(x+d/mx,y-d/METRES)??z)-z)/d;
    const level=Math.abs(z-Math.round(z/interval)*interval);
    const contour=Math.max(0,1-level/Math.max(1,step*.6))*21;
    const l=Math.max(-48,Math.min(32,dz*67))-contour;
    const k=4*(w*j+i);
    img.data[k]=(dark?42:208)+l;
    img.data[k+1]=(dark?70:234)+l;
    img.data[k+2]=(dark?80:228)+l;
    img.data[k+3]=255;
  }
  ctx.putImageData(img,0,0);
  g.drawImage(tile,left,0,width,H);
}
function baseMap(g,view,f,context,dark){
  const {left,width,scale,point}=view;
  g.save();g.beginPath();g.rect(left,0,width,H);g.clip();
  g.fillStyle=dark?'#182d40':'#edf3f7';g.fillRect(left,0,width,H);
  gridPaper(g,W,H,left+width/2,H/2-10,scale,dark);
  if(context.grid)relief(g,view,context.grid,dark);
  g.save();g.globalAlpha=dark?.44:.33;g.lineJoin=g.lineCap='round';
  for(const l of context.lines){
    const pts=l.points.map(point);
    if(pts.every(p=>p[0]<left)||pts.every(p=>p[0]>left+width)||pts.every(p=>p[1]<0)||pts.every(p=>p[1]>H))continue;
    g.beginPath();for(const p of pts)g.lineTo(...p);
    g.strokeStyle=l.lift?(dark?'#dce8f4':'#47536b'):'#fff';
    g.lineWidth=l.lift?3:8;g.setLineDash(l.lift?[16,10]:[]);g.stroke();
    if(!l.lift){g.strokeStyle=l.color||'#68859e';g.lineWidth=3;g.stroke();}
  }
  g.restore();
  const color=dark?'#fff':'#20304c',halo=dark?'#132842':'#ffffff';
  const base=Math.min(width*.38,200)/scale/f.h,pow=10**Math.floor(Math.log10(base));
  const size=([5,2,1].find(n=>n*pow<=base)||1)*pow*f.h;
  const span=size*scale;
  g.font='bold 28px system-ui';g.lineJoin='round';
  const text=(s,x,y)=>{g.lineWidth=7;g.strokeStyle=halo;g.strokeText(s,x,y);g.fillStyle=color;g.fillText(s,x,y);};
  g.beginPath();g.moveTo(left+26,H-29);g.lineTo(left+26,H-16);g.lineTo(left+26+span,H-16);g.lineTo(left+26+span,H-29);
  g.strokeStyle=halo;g.lineWidth=9;g.stroke();g.strokeStyle=color;g.lineWidth=4;g.stroke();
  text(size<1?decimal(size/f.h)+' '+f.m:f.scale(Math.round(size)),left+26,H-36);
  text('↑ '+tr('N'),left+width-78,48);
  g.restore();
}

async function backdrop(view,id,guide){
  const {box}=view;
  if(box.w>80000||box.h>80000)return {lines:[]};
  const area=AREAS.get(id)||nearby(box,14000)[0]?.area;
  const [lines,grid]=await Promise.all([getLines(area).catch(()=>[]),getGrid(gridAt(box,area)).catch(()=>null)]);
  return {area,lines:guide&&area?guide.lines(area,lines):lines,grid};
}

export function compareTracks(series,{sync=false,separate=null,guide=null}={}) {
  const origin=Math.min(...series.map(s=>s.points[0].t)),pair=!sync&&series.length===2;
  const maxMs=Math.max(...series.map(s=>s.points.at(-1).t-(sync?origin:s.points[0].t)));
  if(!maxMs)throw new Error(tr('Select two runs with continuous GPS points.'));
  const rows=series.map(({name,points,f,area},i)=>({
    name,points,f,area,path:progressPath(points),ink:inks[i%inks.length],end:points.at(-1).t-points[0].t
  }));
  const common=frame(rows.flatMap(r=>r.points),0,W);
  const individual=pair?rows.map((r,i)=>frame(r.points,i*W/2,W/2)):[];
  let split=pair&&(separate??Math.max(...individual.map(s=>s.scale))>common.scale*2);
  const dark=document.documentElement.dataset.theme==='dark';
  const zone=clockZone(series[0].points[0],AREAS.get(series[0].area));
  const clock=new Intl.DateTimeFormat(userLocale(),{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  modal(sync?tr('Group replay'):tr('Compare runs'),`<div class="race-view">
    ${pair?`<div class="segments" id="raceViews"><button>${tr('One map')}</button><button>${tr('Side by side')}</button></div>`:''}
    <canvas class="os-chart" width="${W}" height="${H}" id="raceMap" aria-label="${tr('Routes at the selected time')}"></canvas>
    <div class="row replay-controls"><button id="racePlay" class="quiet">${tr('Play')}</button><input id="raceTime" aria-label="${tr('Elapsed time')}" type="range" min="0" value="0" max="${maxMs}" step="1" style="flex:1"><b id="raceClock"></b></div>
    <div id="raceStats">${rows.map(({name,ink,end},i)=>{
      const delta=(end-rows[0].end)/1000;
      return `<div class="lap-meter" style="--ink-route:${ink}">
        <div class="row"><b><i></i>${esc(name)}</b><span>${elapsedText(end)}${i&&!sync?' ('+(delta>0?'+':'')+decimal(delta)+' s)':''}</span></div>
        <div class="race-track"><i></i></div><div class="row"><small class="lap-live"></small><small class="lap-distance"></small></div>
      </div>`;
    }).join('')}</div>
    ${note(sync?tr('Positions use the original recording times. Markers disappear outside shared sections and at GPS gaps.')+' · '+zone:tr('Runs start at the first movement. Stops during a run count toward its time.'))}
    <small id="raceCredit"></small>
  </div>`,'wide');
  const canvas=$('#raceMap'),g=canvas.getContext('2d'),seek=$('#raceTime'),button=$('#racePlay');
  const stamp=$('#raceClock'),credit=$('#raceCredit');
  const views=Array.from(document.querySelectorAll('#raceViews button'));
  const elements=Array.from(document.querySelectorAll('.lap-meter'));
  const base=document.createElement('canvas');base.width=W;base.height=H;
  const b=base.getContext('2d');
  let timer=0,layout=0;
  const current=i=>split?individual[i]:common;
  function paint(){
    const elapsed=Number(seek.value);
    g.clearRect(0,0,W,H);g.drawImage(base,0,0);
    stamp.textContent=sync?clock.format(origin+elapsed):elapsedText(elapsed);
    seek.setAttribute('aria-valuetext',stamp.textContent);
    const pins=[];
    for(const [i,{points,path,f,ink}] of rows.entries()){
      const p=racePosition(points,path,(sync?origin:points[0].t)+elapsed,sync);
      const el=elements[i],total=path.at(-1);
      const progress=total?p.length/total:0;
      el.querySelector('.race-track i').style.width=progress*100+'%';
      el.querySelector('.lap-live').textContent=p.before?tr('Not started'):p.gap?tr('Gap'):p.done?tr('Finished'):
        (p.v==null?'—':f.speed(p.v)+' '+f.kph)+' · '+(p.z==null?'—':f.height(p.z)+' '+f.m);
      el.querySelector('.lap-distance').textContent=f.dist(p.length,2)+' / '+f.dist(total,2)+' '+f.km;
      if(p.visible){
        const [x,y]=current(i).point(p);
        pins.push({x,y,ink});
      }
    }
    // A colored ring per colocated rider keeps both visible at a shared
    // start or finish. Never move a marker off the recorded route.
    for(const [i,p] of pins.entries()){
      const count=pins.slice(i+1).filter(q=>Math.hypot(q.x-p.x,q.y-p.y)<17).length;
      g.beginPath();g.arc(p.x,p.y,16+count*13,0,Math.PI*2);
      g.fillStyle=p.ink;g.fill();g.lineWidth=5;g.strokeStyle='white';g.stroke();
    }
  }
  function draw(contexts){
    const panels=split?individual:[common];
    panels.forEach((v,i)=>baseMap(b,v,rows[i].f,contexts[i],dark));
    if(split){b.fillStyle=dark?'#121e30':'#fff';b.fillRect(W/2-3,0,6,H);}
    b.save();b.lineJoin=b.lineCap='round';
    rows.forEach((r,i)=>{
      const view=current(i);
      b.beginPath();
      r.points.forEach((p,k)=>b[!k||p.break?'moveTo':'lineTo'](...view.point(p)));
      b.lineWidth=14;b.strokeStyle='#ffffffed';b.stroke();
    });
    rows.forEach((r,i)=>{
      const view=current(i);
      b.beginPath();
      r.points.forEach((p,k)=>b[!k||p.break?'moveTo':'lineTo'](...view.point(p)));
      b.lineWidth=8;b.strokeStyle=r.ink;
      b.setLineDash(!split&&i?[20,21]:[]);b.lineDashOffset=9*i;b.stroke();
    });
    b.restore();paint();
    const names=[...new Set(contexts.map(c=>c.area?.title).filter(Boolean))];
    const sources=contexts.some(c=>c.grid?.key==='klinovec')?['ČÚZK DMR 5G']:[];
    if(contexts.some(c=>c.grid))sources.push('Mapzen');
    if(contexts.some(c=>c.lines.length))sources.push('© OpenStreetMap contributors','OpenSkiMap');
    credit.textContent=[...names,...sources].join(' · ');
  }
  async function render(){
    const ticket=++layout;
    views.forEach((v,i)=>v.setAttribute('aria-pressed',String(i===Number(split))));
    const panels=split?individual:[common];
    draw(panels.map(()=>({lines:[]})));
    const contexts=await Promise.all(panels.map((v,i)=>backdrop(v,rows[i].area,guide)));
    if(ticket===layout&&canvas.isConnected&&$('#sheet').open)draw(contexts);
  }
  function stop(){clearInterval(timer);timer=0;button.textContent=tr('Play');}
  views.forEach((v,i)=>v.onclick=()=>{split=!!i;render();});
  seek.oninput=()=>{stop();paint();};
  seek.onkeydown=e=>{
    const jump={ArrowLeft:-1,ArrowDown:-1,ArrowUp:1,ArrowRight:1}[e.key];
    if(!jump)return;
    e.preventDefault();stop();
    seek.value=Math.max(0,Math.min(maxMs,+seek.value+jump*1000));paint();
  };
  button.onclick=()=>{
    if(timer){stop();return;}
    if(+seek.value>=maxMs)seek.value=0;
    const rate=Math.max(1,maxMs/28000);
    const start=performance.now()-Number(seek.value)/rate;button.textContent=tr('Pause');
    timer=setInterval(()=>{
      if(!canvas.isConnected||!$('#sheet').open){stop();return;}
      seek.value=Math.min(maxMs,(performance.now()-start)*rate);
      paint();if(+seek.value>=maxMs)stop();
    },40);
  };
  render();
}
