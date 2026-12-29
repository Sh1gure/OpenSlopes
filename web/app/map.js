import { placePins,pinsAt,routeOffset } from './pin-layout.js';
import { AerialView,aerialYear } from './aerial.js';
import { DEG, METRES, deltaLon } from './analysis.js';
import { bounds, bestGrid, getLines, HOME, KLINOVEC } from './atlas.js';
import { shade, BASE, TILT, gridPaper } from './terrain.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const TAU = Math.PI * 2;
const named = [
  ['Zermatt', 7.747,46.022,1620,'town'],
  ['Gornergrat',7.7842,45.9832,3089,'peak'],
  ['Matterhorn',7.6586,45.9764,4478,'peak'],
  ['Rothorn',7.7977,46.0217,3103,'peak'],
  ['Klein Matterhorn',7.7302,45.938,3883,'peak'],
  ['Breuil-Cervinia',7.6297,45.9362,2050,'town'],
  ['Schwarzsee',7.7089,45.9921,2583],
  ['Sunnegga',7.7701,46.0173,2288],
  ['Furi',7.7321,46.0017,1867],
  ['Trockener Steg',7.7222,45.9712,2939],
  ['Riffelberg',7.7545,45.9934,2582],
  ['Hohtälli',7.8021,45.989,3286,'peak'],
  ['Blauherd',7.7863,46.017,2571],
  ['Riffelalp',7.753,46.003,2211],
  ['Gant',7.788,46.0086,2223],
  ['Theodulpass',7.709,45.943,3295,'peak'],
  ['Riffelhorn',7.7664,45.9789,2928,'peak'],
  ['Rote Nase',7.8112,45.9868,3247,'peak'],
  ['Furgg',7.7106,45.9875,2432],
  ['Plan Maison',7.6562,45.9414,2545],
  ['Findeln',7.7644,46.0085,2051]
];

const klinovec=[
  ['Klínovec',12.96797,50.3962,1244,'peak'],
  ['Boží Dar',12.92445,50.40973,1028,'town'],
  ['Loučná pod Klínovcem',12.98142,50.41884,865,'town'],
  ['Jáchymov · A',12.94293,50.38509,755],
  ['Neklid',12.93816,50.40465,1118],
  ['Dámská',12.98326,50.40319,1003],
  ['Přemostěná',12.97211,50.4066,998]
];

function linePath(projected) {
  const path = new Path2D();
  for (let i=0; i<projected.length; i++) {
    const [x,y] = projected[i];
    if (!i) path.moveTo(x,y);
    else path.lineTo(x,y);
  }
  return path;
}
function circle(ctx, x,y,r,color,border,width=1.5) {
  ctx.beginPath();
  ctx.arc(x,y,r,0,TAU);
  ctx.fillStyle = color;
  ctx.fill();
  if (border) { ctx.strokeStyle = border; ctx.lineWidth = width; ctx.stroke(); }
}
function stroke(ctx, path, color, width, dash=[]) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke(path);
  ctx.setLineDash([]);
}

export class SkiMap {
  constructor(canvas, onPick, onView) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', {alpha:false});
    this.onView = onView;
    this.onPick = onPick;
    this.ppm = .1;
    this.lat = 46;
    this.lon = 7.75;
    this.lines = [];
    this.pointers = new Map();
    this.features=[];
    this.layers = { runs:true, lifts:true, labels:true, contours:true, relief:true, heat:false, details:true, satellite:false, aerial:false };
    this.tilt = false;
    this.target = null;
    this.ticket = 0;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.base = document.createElement('canvas');
    this.resize();
    this.bind();
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    if (!width || !height) return;
    this.dpr = Math.min(2.5, window.devicePixelRatio || 1, Math.sqrt(9000000/(width*height)));
    this.w = width;
    this.h = height;
    // Resizing an opaque display canvas clears it to black. Keep displaying
    // the previous frame until the replacement map is ready to copy.
    this.base.width = Math.round(width*this.dpr);
    this.base.height = Math.round(height*this.dpr);
    if (!this.userPan) this.fit(false);
    this.schedule();
  }

  setInset(left = 0, bottom = 0, top = 0) {
    this.inset = {left,bottom,top};
    if (!this.userPan) this.fit(false);
    this.schedule();
  }
  get frame() {
    const { left=0, bottom=0, top=0 } = this.inset || {};
    const w = Math.max(100, this.w-left), h = Math.max(100, this.h-top-bottom);
    return { x:left+w/2, y:top+h/2, w, h };
  }
  async setSource(area, data = null, focus = null) {
    const ticket = ++this.ticket;
    const active = focus || area || data?.points[0];
    const [lines, grid] = await Promise.all([getLines(area), bestGrid(active,area)]);
    if (ticket !== this.ticket) return false;
    this.area = area;
    this.lines = lines;
    this.data = data;
    this.focus = focus;
    this.baseGrid=grid;
    this.grid = grid;
    if(this.packs)await this.packs.activate(area,active,ticket);
    if(ticket!==this.ticket)return false;
    for(const f of this.features) f.source?.(area,active);
    if(!this.grid)this.tilt=false;
    this.selected = null;
    this.leg = null;
    this.cursor = null;
    this.restyle();
    this.fit();
    return true;
  }
  get hasAerial(){
    return !!this.grid?.key.startsWith('klinovec');
  }
  async loadAerial(){
    if(!this.hasAerial)return false;
    const token=this.ticket;
    const image=await new AerialView().load();
    if(token!==this.ticket||!this.hasAerial){image.release();return false;}
    this.aerial?.release();
    this.aerial=image;
    return true;
  }
  restyle() {
    if(!this.hasAerial||!this.layers.relief||this.layers.satellite||!this.aerial)this.layers.aerial=false;
    if(!this.layers.aerial&&this.aerial){this.aerial.release();this.aerial=null;}
    const projected=this.tilt&&this.layers.aerial;
    const key = this.grid && this.layers.relief ? [this.grid.key,this.tilt,this.layers.contours,!!this.dark,this.layers.satellite,projected].join() : '';
    if (this.rasterKey !== key) {
      const base=projected?{...this.grid,imagery:this.aerial.texture()}:this.grid;
      this.raster = key ? shade(base,this.tilt,this.layers.contours,this.dark,this.layers.satellite||projected) : null;
      const backdrop=this.grid?.background||this.baseGrid?.background;
      this.surround=key&&backdrop?{grid:backdrop,...shade(backdrop,this.tilt,this.layers.contours,this.dark,false)}:null;
      this.rasterKey = key;
    }
  }
  toggle(name) {
    if (name === 'tilt') {
      if (!this.grid) return;
      this.tilt = !this.tilt;
      if (this.tilt) this.layers.relief = true;
    } else {
      this.layers[name] = !this.layers[name];
      if(name==='aerial'&&this.layers.aerial){this.layers.relief=true;this.layers.satellite=false;}
      if (!this.layers.relief){this.tilt=false;this.layers.satellite=false;}
      if (this.selected && !this.layers[this.selected.lift ? 'lifts' : 'runs']) this.selected = null;
    }
    this.restyle();
    if (!this.userPan) this.fit(false);
    this.schedule();
  }
  get paths() {
    if (this.selected) return this.selected.points;
    if (this.leg) return this.data.points.slice(this.leg.from, this.leg.to+1);
    if (this.data?.points.length) return this.data.points;
    return null;
  }
  fit(explicit = true) {
    if (!this.w) return;
    this.userPan = false;
    const { w,h } = this.frame;
    const special = this.paths;
    if (special) this.fitPoints(special);
    else if (this.focus) {
      this.lon = this.focus.lon; this.lat = this.focus.lat;
      this.ppm = clamp(Math.min(w,h)/2400, .04, 1.4);
    } else if (this.area?.id === HOME) {
      this.lat = 46.0003;
      this.lon = 7.749;
      this.ppm = Math.max(w/12200, h/10200, Math.min(w/9000, h/6800));
      if (w < 560) { this.lon=7.76; this.lat=46.006; this.ppm=Math.max(w/6400,h/6700); }
    } else if (this.lines.length) this.fitPoints(this.lines.flatMap(l=>l.points),true);
    if (explicit) this.schedule();
  }
  fitPoints(points, overview=false) {
    if (!points.length) return;
    const { w,h } = this.frame;
    const b = bounds(points);
    this.lat=b.lat; this.lon=b.lon;
    let height=b.h;
    if (this.tilt && this.grid) {
      let top=Infinity,bottom=-Infinity;
      for (const p of points) {
        const y=this.dy(p);
        top=Math.min(y,top);
        bottom=Math.max(y,bottom);
      }
      this.lat -= (top+bottom)/(2*METRES*Math.cos(TILT));
      height=bottom-top;
    }
    // On a phone the frame already excludes the search field and day card.
    // Let the trail network use that space, keeping the right tools clear.
    const narrow=overview && w<680;
    const horizontal=narrow?w-98:w-65, vertical=narrow?h-15:h-56;
    this.ppm=clamp(Math.min(horizontal/Math.max(150,b.w),vertical/Math.max(150,height)) * (narrow?.98:.88),0.000002,3);
    if(narrow) this.lon+=Math.max(0,Math.min(22,72-(w-b.w*this.ppm)/2))/this.scaleX;
    if(!overview&&!this.live&&(this.selected||this.data?.points.length)){
      const boxes=this.controlBoxes(),original=this.ppm;
      for(const ratio of [1,.92,.82]){
        this.ppm=original*ratio;
        const ends=[this.point(points[0]),this.point(points.at(-1))];
        const move=routeOffset(ends,boxes,(w-b.w*this.ppm)/2-14,(h-height*this.ppm)/2-14);
        if(!move)continue;
        this.lon=deltaLon(this.lon-move[0]/this.scaleX,0);
        this.lat=clamp(this.lat+move[1]/this.scaleY,-89,89);
        return;
      }
      this.ppm=original;
    }
  }
  center(point, keepZoom = false) {
    this.lon=point.lon;
    this.lat=point.lat;
    if (this.tilt) this.lat -= this.dy(point)/(METRES*Math.cos(TILT));
    if (!keepZoom) this.ppm = Math.max(.18,this.ppm);
    this.userPan=true;
    this.schedule();
  }
  get scaleX() { return METRES*Math.cos(clamp(this.lat,-89.5,89.5)*DEG)*this.ppm; }
  get scaleY() { return METRES*this.ppm*(this.tilt ? Math.cos(TILT) : 1); }
  dy(p) {
    const dy=(this.lat-p.lat)*METRES;
    if (!this.tilt) return dy;
    const z = this.grid?.elevation(p.lon,p.lat) ?? BASE;
    return dy*Math.cos(TILT) - (z-BASE)*Math.sin(TILT);
  }
  point(p) {
    const {x,y} = this.frame;
    return [x+deltaLon(p.lon,this.lon)*this.scaleX, y+this.dy(p)*this.ppm];
  }
  coordinate(x,y){
    const lon=deltaLon(this.lon+(x-this.frame.x)/this.scaleX,0);
    const base=this.lat-(y-this.frame.y)/this.scaleY;
    let lat=base;
    if(this.tilt)for(let i=0;i<7;i++)lat=base-((this.grid?.elevation(lon,lat)??BASE)-BASE)*Math.tan(TILT)/METRES;
    return {lat:clamp(lat,-90,90),lon,z:this.grid?.elevation(lon,lat)??null};
  }
  zoom(factor, x=this.frame.x, y=this.frame.y) {
    const old = this.ppm;
    const next = clamp(old*factor, Math.min(.002, this.minZoom || .002),4);
    // Keep the geographic point under a pinch centre or pointer stationary.
    const dx=x-this.frame.x, dy=y-this.frame.y;
    const anchorLon=this.lon+dx/this.scaleX;
    this.lat=clamp(this.lat-dy*(1-old/next)/this.scaleY,-89,89);
    this.ppm=next;
    this.lon=deltaLon(anchorLon-dx/this.scaleX,0);
    this.userPan=true;
    this.schedule();
  }
  pan(dx,dy) {
    this.lon = deltaLon(this.lon-dx/this.scaleX,0);
    this.lat = clamp(this.lat+dy/this.scaleY,-89,89);
    this.userPan=true;
    this.schedule();
  }
  select(line) {
    this.selected=line;
    this.fit();
  }
  focusLeg(leg) {
    this.leg=leg; this.cursor=null;
    this.fit();
  }
  updateTrack(data, recenter) {
    this.data=data;
    this.cursor=data.points.length-1;
    if (recenter && this.cursor>=0) this.center(data.points[this.cursor],true);
    this.schedule();
  }
  setCursor(index) {
    this.cursor=index;
    if (!this.pending) this.overlay();
  }
  schedule() {
    if (!this.pending) this.pending=requestAnimationFrame(() => { this.pending=null; this.draw(); });
  }
  bind() {
    const el = this.canvas;
    const local=e=>{ const r=el.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top]; };
    const gesture=()=>{
      const [a,b]=this.pointers.values();
      if (!b) return a ? [...a,0] : null;
      return [(a[0]+b[0])/2,(a[1]+b[1])/2,Math.hypot(a[0]-b[0],a[1]-b[1])];
    };
    el.addEventListener('pointerdown', e=>{
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId,local(e));
      const [x,y]=local(e);
      if(this.pointers.size===1&&this.editor?.begin(x,y)){
        this.drawing=e.pointerId;this.clickStart=null;return;
      }
      if(this.drawing!=null){this.editor?.end();this.drawing=null;}
      this.downAt=performance.now();this.gesture=gesture();
      this.clickStart=this.pointers.size===1 ? this.gesture : null;
    });
    el.addEventListener('pointermove', e=>{
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId,local(e));
      if(this.drawing===e.pointerId){this.editor?.move(...local(e));return;}
      if(!this.gesture)return;
      const [x,y,r]=gesture(), [px,py,pr]=this.gesture;
      if (this.clickStart && Math.hypot(x-this.clickStart[0],y-this.clickStart[1])<4) return;
      this.clickStart=null;
      this.pan(x-px,y-py);
      if (pr && r) this.zoom(r/pr,x,y);
      this.gesture=[x,y,r];
    });
    const up = e=>{
      this.pointers.delete(e.pointerId);
      if(this.drawing===e.pointerId){this.editor?.end();this.drawing=null;}
      else if(this.clickStart && e.type==='pointerup'){
        const [x,y]=local(e);
        if(performance.now()-this.downAt>550 && !this.editor && this.onHold)this.onHold(this.coordinate(x,y));
        else this.pick(x,y);
      }
      this.clickStart=null;
      this.gesture=gesture();
    };
    el.addEventListener('pointerup',up);
    el.addEventListener('pointercancel',up);
    el.addEventListener('wheel',e=>{
      e.preventDefault();
      this.zoom(Math.exp(clamp(-e.deltaY*.0025,-.5,.5)),...local(e));
    },{passive:false});
    el.addEventListener('dblclick',e=>this.zoom(1.7,...local(e)));
    el.addEventListener('keydown',e=>{
      const delta = {ArrowUp:[0,65], ArrowDown:[0,-65], ArrowRight:[-65,0], ArrowLeft:[65,0]}[e.key];
      if (delta) this.pan(...delta);
      else if (e.key==='+' || e.key==='=') this.zoom(1.5);
      else if (e.key==='-') this.zoom(1/1.5);
      else if (e.key==='Home') this.fit();
      else return;
      e.preventDefault();
    });
  }
  pick(x,y) {
    if(this.editor){this.editor.tap(x,y);return;}
    const hits=pinsAt(this.friendTargets||[],x,y);
    if(hits.length){this.onFriend?.(hits[0],hits);return;}
    for(const f of this.features)if(f.tap?.(x,y))return;
    if (this.data && !this.live) return;
    let best = 15, found = null;
    const matches=new Map();
    for (const { line, points } of this.visible || []) {
      for (let i=1;i<points.length;i++) {
        const [ax,ay]=points[i-1],[bx,by]=points[i];
        const dx=bx-ax,dy=by-ay;
        const t=clamp(((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy || 1),0,1);
        const d=Math.hypot(x-ax-t*dx,y-ay-t*dy);
        if(d<15)matches.set(line,Math.min(matches.get(line)??Infinity,d));
        if (d < best) { found=line;best=d; }
      }
    }
    const near=[...matches].filter(([l,d])=>d<best+5).sort((a,b)=>a[1]-b[1]).map(([l])=>l);
    if((near.length>1||this.live)&&found&&this.onOverlap)this.onOverlap(near);
    else if(found || this.selected)this.onPick?.(found);
    else this.onBlank?.(this.coordinate(x,y));
  }
  draw() {
    if (!this.w || !this.h || !this.ppm) return;
    const ctx=this.base.getContext('2d');
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    ctx.lineJoin='round';ctx.lineCap='round';
    ctx.fillStyle=this.dark?'#1a2e3e':'#edf3f7';ctx.fillRect(0,0,this.w,this.h);
    const {x,y} = this.frame;
    gridPaper(ctx,this.w,this.h,x-this.lon*this.scaleX,y+this.lat*this.scaleY,this.ppm,this.dark);
    const relief=(g,{canvas,pad})=>{
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(canvas,x+deltaLon(g.west,this.lon)*this.scaleX,y+(this.lat-g.north-pad)*this.scaleY,
        (g.east-g.west)*this.scaleX,(g.north-g.south+pad*2)*this.scaleY);
    };
    if(this.surround)relief(this.surround.grid,this.surround);
    if(this.grid&&this.raster)relief(this.grid,this.raster);
    if(this.layers.aerial&&!this.tilt)this.aerial.draw(ctx,this);
    for(const f of this.features)f.under?.(ctx);
    this.visible=[];
    const threshold = this.ppm<.04 ? 9 : 1;
    const sx=this.scaleX, sy=this.ppm;
    for (const line of this.lines) {
      const selected=this.selected===line||this.selected?.sections?.includes(line);
      if (line.length*sy < threshold && !selected) continue;
      if (!this.layers[line.lift?'lifts':'runs'] && !selected) continue;
      const points=line.points.map(p=>[x+deltaLon(p.lon,this.lon)*sx,y+this.dy(p)*sy]);
      if (points.every(p=>p[0]<-70) || points.every(p=>p[0]>this.w+70) ||
          points.every(p=>p[1]<-70) || points.every(p=>p[1]>this.h+70)) continue;
      this.visible.push({line,points,path:linePath(points)});
    }
    const muted = !!(this.data?.points.length || this.selected);
    const width=clamp(2.6+Math.log2(this.ppm/.11)*.72,1.3,5.5);
    const setOpacity=r=>{ctx.globalAlpha=(muted?.27:.94)*(this.operations?.(r.line)?.state==='closed'?.29:1);};
    const runs=this.visible.filter(v=>!v.line.lift);
    for (const r of runs) {setOpacity(r);stroke(ctx,r.path,'#ffffffea',width+2.6);}
    for (const r of runs) {setOpacity(r);stroke(ctx,r.path,r.line.color,width,r.line.grade==='freeride'?[5,4]:[]);}
    for (const r of this.visible.filter(v=>v.line.lift)) {
      setOpacity(r);stroke(ctx,r.path,'#ffffffc0',3.3);
      stroke(ctx,r.path,'#364354',1.55,[5,3]);
      for (const [px,py] of [r.points[0],r.points.at(-1)]) circle(ctx,px,py,2.7,'#37465b','#fff',1.25);
    }
    ctx.globalAlpha=1;
    if (this.selected) {
      const chosen=this.visible.filter(r=>r.line===this.selected||this.selected.sections?.includes(r.line));
      for(const r of chosen) stroke(ctx,r.path,'white',9);
      for(const r of chosen) {
        stroke(ctx,r.path,r.line.color,5,r.line.grade==='freeride'?[5,4]:[]);
        for (const [px,py] of [r.points[0],r.points.at(-1)]) circle(ctx,px,py,6,r.line.color,'white',2.5);
      }
    }
    const obstacles=this.layers.labels||this.friends?.length?this.controlBoxes():[];
    if (this.layers.labels) this.labels(ctx,muted,obstacles);
    for(const f of this.features)f.paint?.(ctx);
    if (this.data) this.track(ctx);
    if(this.meetingObstacle)obstacles.push(this.meetingObstacle);
    this.drawFriends(ctx,obstacles);
    this.overlay();
    const scale = [5,10,20,50,100,200,500,1000,2000,5000,10000,50000,100000,500000,1000000,5000000].find(n=>n*this.ppm>=34) || 10000000;
    const source=document.getElementById('sourceLabel');
    if(source){
      const label=[this.grid?.imagery&&this.layers.satellite?'NASA GIBS · '+this.grid.date:'',this.layers.aerial?'ČÚZK · Ortofoto '+aerialYear+' · DMR 5G':this.hasAerial?'ČÚZK · DMR 5G · Mapzen':''].filter(Boolean).join(' · ');
      if(source.textContent!==label)source.textContent=label;
      source.hidden=!label;
    }
    this.onView?.({scale,px:scale*this.ppm,pan:this.userPan,tilt:this.tilt,available:!!this.grid});
  }
  setFriends(pins,visible){
    // Expiration and consent changes also arrive while a different tab is
    // open. Drop inactive controls immediately without repainting a hidden map.
    this.friends=pins;
    const valid=new Set(pins.map(p=>p.id));
    this.friendTargets=(this.friendTargets||[]).filter(p=>valid.has(p.id));
    for(const [id,el] of this.friendButtons||[]){
      if(valid.has(id))continue;
      el.remove();
      this.friendButtons.delete(id);
    }
    if(visible)this.schedule();
  }
  drawFriends(ctx,obstacles) {
    const layer=document.getElementById('friendLabels');
    this.friendTargets=[];
    if(!layer)return;
    const pins=[];
    const existing=this.friendButtons??=new Map();
    if((!this.data||this.live)&&this.friends?.length){
      const size=document.documentElement.dataset.size;
      const scale=size==='largest'?1.3:size==='large'?1.14:1;
      const h=Math.max(Math.ceil(44*scale),document.documentElement.classList.contains('gloves')?54:0);
      for(const p of this.friends) {
        if(p.expires<=Date.now())continue;
        const [x,y]=this.point(p);
        if(x<0||x>this.w||y<0||y>this.h)continue;
        this.friendTargets.push({id:p.id,x,y,w:40,h:40,expires:p.expires});
        ctx.font=`800 ${13*scale}px Manrope, sans-serif`;
        const name=Math.ceil(ctx.measureText(p.name).width)+26;
        ctx.font=`750 ${11*scale}px Manrope, sans-serif`;
        const minimum=Math.ceil(ctx.measureText(p.age).width)+24;
        pins.push({...p,x,y,h,minimum,w:Math.max(minimum,Math.min(244*scale,name))});
      }
    }
    const rider=this.data?.points[this.cursor]||this.here;
    const xy=rider?this.point(rider):null;
    const labels=placePins(pins,this.w,this.h,obstacles,xy?{x:xy[0],y:xy[1]}:null);
    const shown=new Set();
    ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
    for(const {pin,x,y,w,h,endX,endY} of labels){
      shown.add(pin.id);
      ctx.beginPath();ctx.moveTo(pin.x,pin.y);ctx.lineTo(endX,endY);
      ctx.strokeStyle='#ffffffed';ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle=pin.recent?'#7326dd':'#995720';ctx.lineWidth=1.6;ctx.stroke();
      let el=existing.get(pin.id);
      if(!el){
        el=document.createElement('button');el.type='button';
        el.append(document.createElement('b'),document.createElement('small'));
        const id=pin.id;
        el.onclick=()=>{if(el.expires>Date.now())this.onFriend?.(id);};
        layer.append(el);existing.set(pin.id,el);
      }
      el.expires=pin.expires;
      el.classList.toggle('old',!pin.recent);
      const name=el.firstElementChild,age=el.lastElementChild;
      if(name.textContent!==pin.name)name.textContent=pin.name;
      if(age.textContent!==pin.age)age.textContent=pin.age;
      Object.assign(el.style,{left:Math.round(x-w/2)+'px',top:Math.round(y-h/2)+'px',width:Math.ceil(w)+'px',height:h+'px'});
    }
    for(const [id,el] of existing)if(!shown.has(id)){el.remove();existing.delete(id);}
    for(const {x,y,name,recent} of pins){
      circle(ctx,x,y,11,recent?'#7326dd':'#995720','#fff',3);
      ctx.font='800 12px Manrope, sans-serif';ctx.fillStyle='#fff';
      ctx.fillText([...name][0]?.toUpperCase()||'•',x,y);
    }
    ctx.restore();
  }
  controlBoxes(){
    const taken=[],origin=this.canvas.getBoundingClientRect();
    for (const control of document.querySelectorAll('#controls .tool-group,#resortSearch,#compass,#conditionKey,#terrainKey,#sunBar,#credits button,#scale,#sourceLabel,#legend button,.panel')) {
      const rect=control.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      taken.push({x:rect.left+rect.width/2-origin.left,y:rect.top+rect.height/2-origin.top,w:rect.width,h:rect.height});
    }
    return taken;
  }
  labels(ctx,muted,obstacles) {
    const taken=obstacles.slice();this.labelBoxes=taken;
    if (muted && this.paths) {
      // Keep labels clear of the active track, including on narrow screens.
      const active=this.paths, stride=Math.max(1,Math.floor(active.length/400));
      for (let i=0;i<active.length;i+=stride) {
        const [x,y]=this.point(active[i]);
        taken.push({x,y,w:10,h:8});
      }
    }
    const book=(x,y,w,h)=>{
      if (x-w/2<0 || y-h/2<0 || x+w/2>this.w || y+h/2>this.h-(this.inset?.bottom||0)+22 ||
          taken.some(t=> Math.abs(x-t.x)*2<(w+t.w) && Math.abs(y-t.y)*2<(h+t.h))) return false;
      taken.push({x,y,w,h}); return true;
    };
    ctx.textAlign='center';ctx.textBaseline='middle';
    const halo=(label,x,y,size,weight=800,color='#253651')=>{
      ctx.font=`${weight} ${size}px Manrope, sans-serif`;
      ctx.strokeStyle='#fffffff5';ctx.lineWidth=3.8;
      ctx.strokeText(label,x,y);
      ctx.fillStyle=color;ctx.fillText(label,x,y);
    };
    if (this.area?.id===HOME||this.area?.id===KLINOVEC) {
      for (const [label,lon,lat,height,type] of this.area.id===HOME?named:klinovec) {
        const [anchor,y]=this.point({lon,lat});
        const isTown=type==='town',isPeak=type==='peak';
        const near=this.area?.id===KLINOVEC;
        const x=near&&isTown&&anchor>-5&&anchor<this.w?clamp(anchor,50,this.w-50):anchor;
        if (muted && !isTown && this.ppm<.055) continue;
        if (!isTown && this.ppm < .038 && !isPeak) continue;
        const size=isTown?(this.frame.w<680?14:18):isPeak?14:this.frame.w<680?12:13;
        const dy=isTown?(near&&this.frame.w<680?22:0):near&&this.frame.w<680&&label.startsWith('Jáchymov')?33:19;
        if (!book(x,y-dy,label.length*size*.61+(near&&isTown?9:19),isPeak?51:36)) continue;
        if (isPeak) {
          ctx.beginPath();ctx.moveTo(x,y-6);ctx.lineTo(x-5,y+3);ctx.lineTo(x+5,y+3);ctx.closePath();
          ctx.strokeStyle='white';ctx.lineWidth=2.5;ctx.stroke();
          ctx.fillStyle='#334a64';ctx.fill();
          halo(label,x,y-33,size);
          halo(this.altitude?.(height) || height+' m',x,y-18,11,700,'#465d77');
        } else {
          if (!isTown) circle(ctx,x,y,3,'#334259','white',1.4);
          halo(label,x,y-dy,size);
        }
      }
    }
    if (muted) return;
    const refs = new Set();
    for (const {line,points} of this.visible) {
      const len=line.length*this.ppm;
      if (len < 28) continue;
      const at = points[Math.floor(points.length*.5)];
      let x=at[0],y=at[1];
      const first=points[0],last=points.at(-1);
      const ref=String(line.ref).split(/[;,\s]/)[0];
      if (line.lift && len>78) {
        x=(first[0]+last[0])/2;y=(first[1]+last[1])/2;
        if (!book(x,y,38,38)) continue;
        ctx.save();ctx.translate(x,y);
        circle(ctx,0,0,10,'#354459','white',1.5);
        if(this.area?.id===KLINOVEC&&ref){
          ctx.fillStyle='white';ctx.font='800 12px Manrope, sans-serif';ctx.fillText(ref,0,1);ctx.restore();continue;
        }
        ctx.strokeStyle='#fff';ctx.lineWidth=1.2;
        ctx.beginPath();ctx.moveTo(-5,-4);ctx.lineTo(5,-6);ctx.moveTo(0,-5);ctx.lineTo(0,-2);
        ctx.roundRect(-4,-2,8,7,2);ctx.moveTo(-4,2);ctx.lineTo(4,2);ctx.moveTo(0,-2);ctx.lineTo(0,2);ctx.stroke();ctx.restore();
      } else if (!line.lift && ref && ref.length<5 && !refs.has(ref)) {
        const width=Math.max(21,ref.length*7+9);
        if (!book(x,y,width+20,39)) continue;
        refs.add(ref);
        ctx.beginPath();ctx.roundRect(x-width/2,y-9.5,width,19,9.5);
        ctx.strokeStyle='white';ctx.lineWidth=2.6;ctx.stroke();
        ctx.fillStyle=line.color;ctx.fill();
        ctx.font='800 11px Manrope, sans-serif';ctx.fillStyle='white';
        ctx.fillText(ref,x,y+.5);
      }
    }
    for (const {line,points} of this.visible) {
      if ((!line.name || line.name.length>36) || line.length*this.ppm < 100) continue;
      if (this.area?.id===HOME && this.ppm<.19) continue;
      const i=Math.round((points.length-1)*.34);
      const x=points[i][0]+2,y=points[i][1]-16;
      const w=line.name.length*7+16;
      if (book(x,y,w,28)) halo(line.name,x,y,12,700,line.lift?'#495a72':'#263d5a');
    }
  }
  track(ctx) {
    const { points,speeds,legs,summary } = this.data;
    const paths = legs.map(leg=>({leg, coords:points.slice(leg.from,leg.to+1).map(p=>this.point(p))}));
    for (const {leg,coords} of paths) {
      const faded = this.leg && leg !== this.leg;
      ctx.globalAlpha=faded?.16:1;
      const path=linePath(coords);
      const lift=leg.kind==='lift';
      stroke(ctx,path,'#fff',lift?5:7);
      if (this.layers.heat && !lift && leg.kind !== 'rest') {
        for (let i=1;i<coords.length;i++) {
          const ratio=clamp(speeds[i+leg.from]/(summary.top||1),0,1);
          stroke(ctx,linePath([coords[i-1],coords[i]]),`hsl(${210-208*ratio} 85% 47%)`,4.2);
        }
      } else stroke(ctx,path,lift?'#ed821a':leg.kind==='rest'?'#7d889d':'#0062fa',lift?3:4.2,lift?[6,4]:[]);
    }
    ctx.globalAlpha=1;
    const path = this.paths || [];
    if (path.length>1) {
      circle(ctx,...this.point(path[0]),5,'#0cb27d','#fff',2);
      circle(ctx,...this.point(path.at(-1)),5,'#151e35','#fff',2);
    }
  }
  overlay() {
    const ctx=this.ctx;
    if (this.canvas.width!==this.base.width) this.canvas.width=this.base.width;
    if (this.canvas.height!==this.base.height) this.canvas.height=this.base.height;
    ctx.setTransform(this.dpr,0,0,this.dpr,0,0);
    ctx.drawImage(this.base,0,0,this.w,this.h);
    const p=this.data?.points[this.cursor] || this.here;
    if (p) {
      const [x,y]=this.point(p);
      circle(ctx,x,y,19,'#0064fe28','#096bf454',1);
      circle(ctx,x,y,8,'#0666ff','white',3);
      if(Number.isFinite(this.heading)&&(!this.data||this.live)){
        ctx.save();ctx.translate(x,y);ctx.rotate(this.heading*DEG);
        ctx.beginPath();ctx.moveTo(-7,-12);ctx.lineTo(0,-29);ctx.lineTo(7,-12);ctx.closePath();
        ctx.fillStyle='#0964fa';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();ctx.restore();
      }
    }
  }
}
