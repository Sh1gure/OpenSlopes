import { tr,counted } from './locale.js';
import { $, duration, dateLabel } from './ui.js';
import { binary, check, field, note, select } from './controls.js';
import { modal } from './sheets.js';
import { DEG, METRES, distance } from './analysis.js';
import { AREAS, KLINOVEC } from './atlas.js';
import { combined } from './sharing.js';
import { arcData } from './laps.js';

// One-time photo data stays in this dialog. Canvas export omits metadata.
export function shareCard(ctx){
  const {session:day,analysis:a,f,map}=ctx,s=day.summary||a.summary;
  const metrics=[[tr('Vertical'),f.height(s.vertical)+' '+f.m],[tr('Distance'),f.dist(s.distance)+' '+f.km],[tr('Runs'),s.runs],
    [tr('On snow'),duration(s.moving)],[tr('Top speed'),f.speed(s.top)+' '+f.kph],[tr('Lifts'),s.lifts]];
  const history=day.areaId?ctx.items.filter(d=>!d.manual&&(d.areaId===day.areaId||d.areaIds?.includes(day.areaId))):[];
  // Never infer permission to make a card from regular summary sharing.
  const allowed=id=>{
    const d=ctx.social.s.data[id],channel=ctx.social.s.channels[id],person=ctx.friends.mesh?.get(id);
    if(!person||person.temp||channel?.validUntil<=Date.now()||!d?.cards||day.sample)return;
    const value=combined(d.days||[],day.date);
    if(value)return person.name+'  /  '+counted(value.runs,'run')+'  ·  '+f.height(value.vertical)+' '+f.m+'  ·  '+f.dist(value.distance)+' '+f.km;
  };
  const eligible=(ctx.friends.mesh?.friends||[]).filter(p=>allowed(p.id)).map(p=>[p.id,p.name]);
  const styles=[['plain',tr('Mountain illustration')],['photo',tr('Photo from this device')]];
  if(a?.points.length){
    styles.push(['route',tr('GPS route')],['speed',tr('Speed colors')]);
    if(map.grid)styles.push(['terrain',tr('Terrain and GPS route')]);
  }
  if(history.length)styles.push(['history',tr('My history at this resort')]);
  modal(tr('Share a day'),`<canvas width="1080" height="1080" class="os-chart" style="max-width:380px;margin:auto" id="shareCanvas" aria-label="${tr("Preview of the exported stat card")}"></canvas>
    ${field('cardTitle',tr('Heading'),day.title,'text','maxlength="64"')}
    <div class="grid2">${metrics.map(([l,v],i)=>check('metric'+i,l,i<3)).join('')}</div>
    ${select('cardStyle',tr('Background'),styles,'plain')}
    <label class="field" id="photoPick" hidden>${tr("Choose a photo")}<input id="cardPhoto" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif"></label>
    ${eligible.length?select('cardPeer',tr('Approved daily totals'),[['',tr('Just me')],...eligible],''):''}
    ${note(tr('Review this preview before saving. Routes and history can reveal private locations. Photos are used for this image only.'))}
    <p id="cardStatus" role="status"></p><div class="grid2"><button class="outline" id="previewCard">${tr("Preview")}</button><button class="primary" id="saveCard">${tr("Save image")}</button></div>`);
  const c=$('#shareCanvas'),g=c.getContext('2d'),save=$('#saveCard'),status=$('#cardStatus');
  let photo=null,historyMap=null,request=0,displayed=null;
  async function collect(seq){
    const paths=[];
    for(const entry of history){
      const d=await ctx.db.sessionById(entry.id);
      if(!c.isConnected||request!==seq)return;
      if(!d?.points?.length)continue;
      // Use only recorded portions at this resort. Respect intersections
      // between the original stream, GPS gaps and a user-approved drive cut.
      const centre=AREAS.get(day.areaId);
      const points=[];
      let gap=true;
      for(const p of d.points){
        if(d.driveCut&&p.t>d.driveCut)break;
        if(!centre||distance(centre,p)>18000){gap=true;continue;}
        points.push({lat:p.lat,lon:p.lon,break:gap||p.break});gap=false;
      }
      if(points.length>1)paths.push(points);
    }
    if(!paths.length)throw new Error(tr('No recorded routes here yet.'));
    historyMap=document.createElement('canvas');historyMap.width=1080;historyMap.height=590;
    const q=historyMap.getContext('2d'),box=arcData(paths.flat());
    q.globalCompositeOperation='lighter';q.lineCap=q.lineJoin='round';
    for(const [w,color] of [[18,'rgba(45,133,255,.14)'],[5,'rgba(63,195,255,.5)']]){
      q.lineWidth=w;q.strokeStyle=color;
      for(const pts of paths){
        q.beginPath();
        for(const p of pts)q[p.break?'moveTo':'lineTo'](...box.project(p,80,209,920,335));
        q.stroke();
      }
    }
  }
  function paint(){
    if(!c.isConnected)return;
    const style=$('#cardStyle').value,terrain=style==='terrain'&&map.grid;
    $('#photoPick').hidden=style!=='photo';
    save.disabled=(style==='photo'&&!photo)||(style==='history'&&!historyMap);
    const grad=g.createLinearGradient(0,0,1080,660);grad.addColorStop(0,'#1b59a6');grad.addColorStop(1,'#061d3d');
    g.fillStyle=grad;g.fillRect(0,0,1080,1080);
    if(style==='photo'){
      if(photo){
        const scale=Math.max(1080/photo.width,590/photo.height),w=photo.width*scale,h=photo.height*scale;
        g.drawImage(photo,(1080-w)/2,(590-h)/2,w,h);
        const shade=g.createLinearGradient(0,0,0,395);
        shade.addColorStop(0,'rgba(2,14,48,.85)');shade.addColorStop(1,'rgba(5,13,31,0)');
        g.fillStyle=shade;g.fillRect(0,0,1080,395);
      }
    }else if(style==='history'){
      if(historyMap)g.drawImage(historyMap,0,0);
    }else if(a&&style!=='plain'){
      const box=arcData(a.points),scale=METRES*Math.cos(box.lat*DEG);
      if(terrain) {
        const step=Math.max(box.w/840,box.h/344,1/344);
        for(let y=0;y<590;y+=3)for(let x=0;x<1080;x+=3){
          const lon=box.lon+(x-540)*step/scale,lat=box.lat-(y-383)*step/METRES;
          const z=terrain.elevation(lon,lat),z2=terrain.elevation(lon+.0005,lat+.0005);
          if(z!=null&&z2!=null){g.fillStyle='rgba(190,227,255,'+Math.max(0,Math.min(.6,.20+(z-z2)*.008))*Math.min(1,y/250)+')';g.fillRect(x,y,3,3);}
        }
      }
      g.lineWidth=7;g.lineCap='round';g.lineJoin='round';
      a.points.forEach((p,i)=>{
        if(!i||p.break)return;
        g.beginPath();g.moveTo(...box.project(a.points[i-1],120,211,840,344));g.lineTo(...box.project(p,120,211,840,344));
        g.strokeStyle=style==='speed'?'hsl('+(188-178*Math.min(1,a.speeds[i]/(s.top||1)))+' 100% 69%)':'#8ef6f3';g.stroke();
      });
    }else{
      const path=(color,points)=>{
        g.beginPath();for(const [x,y] of points)g.lineTo(x,y);g.closePath();g.fillStyle=color;g.fill();
      };
      g.fillStyle='#ffdeae';g.beginPath();g.arc(810,273,95,0,Math.PI*2);g.fill();
      path('#3875ad',[[0,490],[284,312],[400,370],[617,193],[1080,512],[1080,590],[0,590]]);
      path('#b5e3ff',[[425,350],[617,193],[785,310],[618,255],[570,331],[540,296]]);
      path('#72add9',[[118,422],[284,312],[370,362],[270,340],[227,394],[215,376]]);
      path('#1a497c',[[0,550],[315,392],[621,530],[858,366],[1080,514],[1080,590],[0,590]]);
      path('#12335c',[[0,490],[266,574],[520,479],[762,552],[1080,429],[1080,590],[0,590]]);
      if(day.areaId===KLINOVEC){
        g.fillStyle='#ecf7ff';g.fillRect(611,109,9,92);g.fillRect(603,137,25,32);g.fillRect(607,124,17,5);
        g.fillStyle='#ff9577';g.fillRect(612,84,7,30);g.fillRect(603,150,25,10);
      }
    }
    const text=(s,x,y,sz,width,fg='white')=>{g.fillStyle=fg;g.font='800 '+sz+'px Manrope, sans-serif';g.fillText(s,x,y,width)};
    text($('#cardTitle').value,65,112,64,style==='plain'&&day.areaId===KLINOVEC?510:960);text(dateLabel(day.date),66,168,34,518,'#d7eaff');
    g.fillStyle='#0a2445';g.fillRect(0,590,1080,490);
    metrics.filter((m,i)=>$('#metric'+i).checked).forEach(([l,v],i)=>{
      const x=65+327*(i%3),y=665+138*Math.floor(i/3);
      text(l,x,y,31,309,'#98c6ff');text(v,x,y+58,47,310);
    });
    const peer=$('#cardPeer')?.value;
    displayed=peer?allowed(peer):null;
    if(displayed)text(displayed,65,947,35,950);
    else if(peer){save.disabled=true;status.textContent=tr('That comparison is no longer available. Choose Just me.');}
    text(day.sample?'OpenSlopes   /   Sample day':'OpenSlopes',65,1024,31,450,'#98c6ff');
    if(terrain)text(day.areaId===KLINOVEC?'ČÚZK DMR 5G · Mapzen':'Mapzen Terrain Tiles',661,1024,22,360,'#98c6ff');
    if(style==='history'&&historyMap)text(tr('My resort history'),700,1024,27,317,'#98c6ff');
  }
  const input=$('#cardPhoto'),picker=$('#cardStyle');
  $('#sheet').querySelectorAll('input:not([type=file]),select').forEach(el=>el.oninput=paint);
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    const seq=++request;
    try{
      photo?.close();photo=null;paint();
      if(file.size>35e6||!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type))throw new Error(tr('Choose a supported photo under 35 MB.'));
      const next=await createImageBitmap(file);
      if(!c.isConnected||seq!==request){next.close();return;}
      photo=next;status.textContent=tr('Photo cropped to fit the preview.');paint();
    }catch{status.textContent=tr('Choose a readable JPEG, PNG or WebP under 35 MB.');}
    finally{input.value='';}
  };
  picker.onchange=async()=>{
    const seq=++request;status.textContent='';
    if(picker.value==='history'&&!historyMap){
      status.textContent=tr('Drawing your recorded routes…');
      try{await collect(seq);if(seq===request)status.textContent='';}
      catch(e){if(seq===request)status.textContent=e.message;}
    }
    paint();
  };
  const dialog=$('#sheet');
  const cleanup=()=>{request++;photo?.close();photo=null;historyMap=null;dialog.removeEventListener('close',cleanup);};
  dialog.addEventListener('close',cleanup,{once:true});
  $('#previewCard').onclick=()=>{paint();dialog.scrollTop=0;};
  save.onclick=()=>{
    const id=$('#cardPeer')?.value;
    if(id&&(!displayed||allowed(id)!==displayed)){paint();return;}
    save.disabled=true;
    c.toBlob(async blob=>{
      try{
        if(!blob)throw new Error(tr('Image encoding failed.'));
        if(!c.isConnected||!dialog.open||id&&allowed(id)!==displayed)return;
        await binary('OpenSlopes-'+day.date+'.png',new Uint8Array(await blob.arrayBuffer()),'image/png');
      }catch(e){ctx.notify(e.message);}
      finally{save.disabled=false;}
    },'image/png');
  };
  paint();
}
