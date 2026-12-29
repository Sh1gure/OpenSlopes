// Public local geometry shared by the resort website and the tracker.
// A map needs only its region index and the current resort's vector block.
import { bytes,KLINOVEC } from './atlas.js';
import { decodeLayer,titleCase } from './mountains.js';
import ore from './ore-geometry.json' with {type:'json'};

export const resortPlaces=[...ore.poi,...ore.areas.map(p=>({...p,
  name:p.ref+' · '+p.name,path:p.border.map(([lon,lat])=>({lon,lat}))
}))];

const readJSON=name=>bytes(name).then(r=>r.json());

export class MapDetails {
  constructor(map,read=readJSON){
    this.map=map;this.read=read;
    this.regions={};this.revision=0;this.targets=[];
  }
  loadRegions(){
    this.regionRequest??=this.read('features').then(regions=>this.regions=regions).catch(error=>{
      this.regionRequest=null;
      throw error;
    });
    return this.regionRequest;
  }
  source(area){
    this.data=null;this.targets=[];
    const id=area?.id,revision=++this.revision,ticket=this.map.ticket;
    const active=()=>this.revision===revision&&this.map.ticket===ticket&&this.map.area?.id===id;
    // The base map stays usable while extra features load, including when
    // returning to a cached resort offline. Ignore obsolete results and errors.
    this.ready=id?this.load(id,active).catch(error=>{
      if(active())this.loadFailed?.(error);
    }):Promise.resolve();
    return this.ready;
  }
  async load(id,active){
    const regions=await this.loadRegions(),group=regions[id];
    if(!group||!active())return;
    const key='vector-'+group+'-'+id[0];
    if(this.lastLayer?.key!==key){
      const request=this.read(key).catch(error=>{
        if(this.lastLayer?.request===request)this.lastLayer=null;
        throw error;
      });
      this.lastLayer={key,request};
    }
    const block=await this.lastLayer.request;
    if(!active()||!block[id])return;
    this.data=decodeLayer(block[id]);
    this.revision++;
    this.map.schedule();
  }
  // These two runs have mapped outlines instead of a centerline. Their
  // boundaries also project in 3D and don't depend on a vector download.
  boundaries(g){
    const map=this.map;
    g.save();
    for(const area of ore.areas){
      const selected=map.selected?.boundary&&map.selected.ref===area.ref;
      const color=area.ref==='22'?'#1572d4':'#7645c6';
      const closed=map.operations?.({id:'area-'+area.ref})?.state==='closed';
      g.beginPath();
      for(const [lon,lat] of area.border)g.lineTo(...map.point({lon,lat}));
      g.closePath();
      g.fillStyle=color+(closed?'15':'37');g.fill();
      g.strokeStyle=selected?color:color+(closed?'45':'b0');
      g.lineWidth=selected?4:1.6;g.setLineDash(selected?[]:[4,3]);g.stroke();
    }
    g.restore();
  }
  under(g){
    const map=this.map;
    if(map.area?.id===KLINOVEC&&map.layers.runs)this.boundaries(g);
    if(!this.data||map.tilt||!map.layers.details||map.ppm<.042)return;
    const a=map.coordinate(0,0),b=map.coordinate(map.w,map.h);
    const frame=map.frame,sx=map.scaleX,sy=map.scaleY;
    const path=(p,step=1)=>{
      if(p.north<b.lat||p.south>a.lat||p.east<a.lon||p.west>b.lon)return false;
      if(((p.north-p.south)*sy+(p.east-p.west)*sx)<3)return false;
      g.beginPath();
      for(let j=0;j<p.points.length;j+=step){
        const q=p.points[j];
        g.lineTo(frame.x+(q.lon-map.lon)*sx,frame.y+(map.lat-q.lat)*sy);
      }
      return true;
    };
    g.save();
    if(!map.layers.satellite&&!map.layers.aerial){
      g.fillStyle=map.dark?'#28776059':'#3b975135';
      for(const area of this.data.trees)if(path(area,map.ppm<.09&&area.points.length>120?4:1))g.fill();
    }
    for(const way of this.data.ways){
      const road=['service','tertiary','unclassified'].includes(way.kind),cliff=way.kind==='cliff';
      if(!cliff&&map.ppm<(road?.08:.18))continue;
      if(!path(way))continue;
      g.strokeStyle=cliff?'#84402ea6':map.dark?'#f0fcff88':road?'#555b6080':'#755647a8';
      g.lineWidth=cliff?2:road?1.5:1.05;g.setLineDash(cliff?[2,2]:road?[]:[4,3]);g.stroke();
    }
    g.restore();
  }
  paint(g){
    this.targets=[];
    const m=this.map,boxes=m.layers.labels?[...(m.labelBoxes||[])]:[];
    const show=(p,text,color,centered=false,force=false)=>{
      let [x,y]=m.point(p);
      const w=Math.min(168,text.length*6.5+13),h=19;
      if(!force&&(x-w/2<0||x+w/2>m.w))return;
      if(x<0||x>m.w||y<0||y>m.h)return;
      const ly=centered?y:y-15;
      if(!force&&boxes.some(b=>Math.abs(x-b.x)<(b.w+w)/2+7&&Math.abs(ly-b.y)<(b.h+h)/2+5))return;
      boxes.push({x,y:ly,w,h});
      if(!centered){
        g.fillStyle=color;g.beginPath();g.arc(x,y,4.5,0,Math.PI*2);g.fill();g.strokeStyle='white';g.lineWidth=1.5;g.stroke();
        this.targets.push({x,y:ly,w,h,p});
      }
      g.strokeStyle=m.dark?'#132034d4':'#ffffffe6';g.lineWidth=3.5;g.strokeText(text,x,ly,w);
      g.fillStyle=m.dark?(centered?'#daf1f6':'#fff'):color;g.fillText(text,x,ly,w);
    };
    g.save();g.textAlign='center';g.textBaseline='middle';g.font='800 11px Manrope, sans-serif';
    if(m.layers.labels&&m.layers.details&&m.ppm>.065&&!m.data&&!m.tilt){
      if(m.area?.id===KLINOVEC)for(const p of resortPlaces)if(p.ref||m.ppm>.28)show(p,p.name,'#205048');
      for(const p of this.data?.poi||[])if(p.name!==titleCase(p.kind)&&(m.ppm>.34||['peak','saddle','alpine_hut','trailhead'].includes(p.kind)))show(p,p.name,'#205048');
      const grid=m.grid;
      if(grid&&m.layers.contours&&m.layers.relief){
        const spacing=m.ppm<.28?Math.max(100,grid.interval||100):grid.interval||100;
        const used=[];
        for(let x=69;x<m.w-30;x+=205){
          let prev=null;
          for(let y=10;y<m.h-18;y+=7){
            const p=m.coordinate(x,y),z=p.z;
            if(z!=null&&prev!=null&&Math.floor(z/spacing)!==Math.floor(prev/spacing)){
              const level=Math.ceil(Math.min(z,prev)/spacing)*spacing;
              if(!used.some(t=>t.level===level&&Math.hypot(t.x-x,t.y-y)<275||Math.hypot(t.x-x,t.y-y)<92)){
                const count=boxes.length;
                show(p,m.altitude?.(level)||level+' m','#5c6872',true);
                if(boxes.length>count)used.push({level,x,y});
              }
            }
            prev=z;
          }
        }
      }
    }
    this.paintExtras?.(g,boxes,show);
    if(m.layers.labels)m.labelBoxes=boxes;
    g.restore();
  }
}
