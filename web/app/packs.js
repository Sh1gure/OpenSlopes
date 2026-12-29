import { tr,userLocale } from './locale.js';
import { $,esc,dateKey } from './ui.js';
import { modal,close } from './sheets.js';
import { action,select,field,line,check,group,form,note,prettyBytes } from './controls.js';
import { tileURL,planPack,matchingPacks,terrainWithPack,extent,verifyPack,checksum,makeGrid,decodeTiles } from './tiles.js';
import { AREAS,KLINOVEC,getLines,bestGrid } from './atlas.js';
import { resource } from './resource.js';
import { uid } from './storage.js';

const limit=128*1024*1024;
const savedDate=meta=>new Date(meta.saved).toLocaleDateString(userLocale());
const detailText=m=>`~${m.spacing} ${tr("m grid ·")} ${m.imagery?tr('Satellite ')+m.date+' · ':''}${prettyBytes(m.size)} · ${savedDate(m)}`;
const center=b=>({lon:(b.west+b.east)/2,lat:(b.north+b.south)/2});
const recent=()=>dateKey(new Date(Date.now()-3*86400000));
async function fetchLayer(plan,date,progress,signal){
  const tiles=new Map(),pending=plan.tiles.slice();
  const next=async()=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const g=canvas.getContext('2d',{willReadFrequently:true});
    while(pending.length){
      if(signal.aborted)throw new Error(tr('Download cancelled.'));
      const tile=pending.shift();
      const raw=await resource(tileURL(tile,date),900000,signal);
      const img=await createImageBitmap(new Blob([raw],{type:date?'image/jpeg':'image/png'}),{colorSpaceConversion:'none'});
      if(img.width!==256||img.height!==256){img.close();throw new Error(tr('The map source returned an invalid tile size.'));}
      g.clearRect(0,0,256,256);g.drawImage(img,0,0);img.close();
      tiles.set(tile.x*plan.n+tile.y,g.getImageData(0,0,256,256).data);
      progress();
    }
  };
  await Promise.all([next(),next(),next()]);
  if(signal.aborted)throw new Error(tr('Download cancelled.'));
  return decodeTiles(plan,tiles,!!date);
}
export class Packs {
  constructor(c){
    this.c=c;this.map=c.map;this.index=[];this.active=null;
    this.map.packs=this;
  }
  async init(){this.index=await this.c.db.readSetting('terrain-index')||[];}
  get size(){return this.index.reduce((s,p)=>s+p.size,0);}
  async verified(p,a){
    for(const meta of matchingPacks(this.index,p,a,this.map.lines,this.preferred)){
      try{
        const grid=meta===this.active?this.current:await this.load(meta);
        return {meta,grid};
      }catch{this.c.notify(tr('Offline pack failed verification. Using the bundled map.'));}
    }
    return {};
  }
  async load(meta){
    const pack=await this.c.db.readPack('terrain-'+meta.id);
    await verifyPack(pack);
    const grid=makeGrid(pack);
    if(pack.photo)grid.imagery={w:meta.pw,h:meta.ph,pixels:pack.photo};
    return grid;
  }
  async gridFor(p){
    const {grid}=await this.verified(p);
    if(!grid)return;
    return terrainWithPack(await bestGrid(p),grid,p);
  }
  async activate(a,p,ticket){
    const {meta,grid:next}=await this.verified(p,a);
    if(this.map.ticket!==ticket)return;
    this.active=next?meta:null;this.current=next;
    const base=this.map.baseGrid;
    // Opening a specific downloaded region remains an explicit override.
    this.map.grid=this.preferred&&next&&meta.area!==KLINOVEC?next:terrainWithPack(base,next,p);
    if(!this.active?.imagery)this.map.layers.satellite=false;
  }
  async refresh(){
    const m=this.map;
    await this.activate(m.area,m.focus||m.area||m,m.ticket);
    if(!m.grid)m.tilt=false;
    m.restyle();m.schedule();
  }
  async list(id){
    const c=this.c,a=AREAS.get(id)||c.area,free=await navigator.storage?.estimate?.().catch(()=>null);
    const myArea=a&&this.index.find(p=>p.area===a.id);
    const papers=(await c.db.packKeys()).filter(key=>String(key).startsWith('paper-'));
    const summary=prettyBytes(this.size)+tr(' of 128 MB in terrain packs')+(free?' · '+prettyBytes(Math.max(0,free.quota-free.usage))+tr(' browser storage available'):'');
    modal(tr('Offline maps'),(a?.id===KLINOVEC?note(tr('Klínovec already includes a 5 m grid from ČÚZK. Additional packs can add satellite imagery or extend coverage.')):'')+note(tr('The base atlas, resort search and saved routes are built in. Download higher resolution terrain for profiles, overlays and hillshade. Add a dated satellite layer if you like.'))+
      group(a?action('packArea',myArea?tr('Refresh ')+a.title:tr('Download ')+a.title,a.id,'primary'):'',
      action('packDraw',tr('Draw region')),action('packCenter',tr('Around map center')),action('mapLibrary',tr('Use a saved route')))+
      note(summary)+
      (this.index.length?'<div class="rows">'+this.index.map(m=>line('packCard',m.name,detailText(m),m.id)).join('')+'</div>':note(tr('No additional regions saved.')))+
      (papers.length?`<h3>${tr("Offline trail maps")}</h3>`+papers.map(p=>line('paperMap',AREAS.get(p.slice(6))?.title||p.slice(6),tr('Manage copy'),p.slice(6))).join(''):'')+
      note(tr('Mapzen via AWS · NASA EOSDIS GIBS. Terrain grids are estimates. Satellite images can show clouds or missing coverage.')));
  }
  find(id){
    const meta=this.index.find(m=>m.id===id);
    if(!meta)throw new Error(tr('Region no longer available.'));
    return meta;
  }
  card(id){
    const m=this.find(id);
    modal(m.name,note(detailText(m))+note(tr('Verified on download and every time the region loads.'))+
      group(action('packShow',tr('Open map'),id,'primary'),m.imagery?action('packImage',tr('View satellite'),id):'',action('packUpdate',tr('Refresh'),id),action('packVerify',tr('Check now'),id))+
      action('packRemove',tr('Remove download'),id,'text-btn danger'));
  }
  async show(id,photo=false){
    const m=this.find(id),p=center(m),c=this.c;
    this.preferred=id;
    try{
      close();
      if(c.recording.meta)await c.showRecording(p);
      else await c.home(m.area||null,p);
      if(this.active?.id!==id)throw new Error(tr('Could not open this map. Verify or refresh the download.'));
      this.map.layers.satellite=photo&&m.imagery;
      this.map.layers.relief=true;
      this.map.restyle();
      this.map.fitPoints([{lat:m.north,lon:m.west},{lat:m.south,lon:m.east}]);
      this.map.userPan=true;this.map.schedule();
      if(photo)c.notify('NASA GIBS · '+m.date+tr(' · regional imagery'));
    }finally{this.preferred=null;}
  }
  async area(id){
    const a=AREAS.get(id),existing=this.index.find(p=>p.area===id);
    const lines=await getLines(a),box=extent([a,...lines.flatMap(l=>l.points)],1300);
    this.prepare({...box,area:id,name:a.title,...existing});
  }
  prepare(config){
    const {name,detail=13,imagery=false,date}=config;
    form(tr('Download region'),field('packName',tr('Name'),name,'text','required maxlength="100"')+
      select('packZoom',tr('Terrain detail'),[[13,tr('High')],[12,tr('Standard')],[11,tr('Compact')]],detail)+
      check('packPhoto',tr('Include regional satellite imagery'),imagery)+
      field('packDate',tr('Satellite date'),date||recent(),'date','min="2001-01-01" max="'+dateKey()+'" required')+
      '<div id="packPlan" class="small-info"></div><progress id="downloadProgress" hidden></progress>'+
      note(tr('Requested tiles reveal the approximate region to AWS and, when selected, NASA. Older images can be clearer. No recording is sent. The grid spacing is approximate and can exceed the resolution of the original survey.')),
      config.id?tr('Refresh and verify'):tr('Download and verify'),async el=>{
        const plan=update();
        if(this.downloading)throw new Error(tr('Wait for the other region to finish.'));
        const fresh={...config,imagery:$('#packPhoto').checked,date:$('#packDate').value,detail:+$('#packZoom').value,name:$('#packName').value.trim()};
        if(!fresh.name)throw new Error(tr('Use a name for this region.'));
        const progress=$('#downloadProgress');
        progress.max=plan.count;progress.value=0;progress.hidden=false;
        const id=fresh.id||uid(),controller=this.downloading=new AbortController();
        const onClose=()=>controller.abort();
        $('#sheet').addEventListener('close',onClose);
        const advance=()=>{if(!el.isConnected)controller.abort();progress.value++;};
        try{
          const next=this.index.filter(m=>m.id!==id);
          const quotas=await navigator.storage?.estimate?.().catch(()=>null);
          if(next.reduce((v,m)=>v+m.size,0)+plan.estimated>limit||(quotas&&quotas.quota-quotas.usage<plan.estimated*1.1))
            throw new Error(tr('Not enough storage. Remove a download or reduce the detail.'));
          const z=await fetchLayer(plan.dem,null,advance,controller.signal);
          const photo=plan.photo?await fetchLayer(plan.photo,fresh.date,advance,controller.signal):null;
          const {w,h,spacing}=plan.dem;
          const meta={...fresh,id,w,h,spacing,pw:plan.photo?.w,ph:plan.photo?.h,size:z.byteLength+(photo?.byteLength||0),
            saved:Date.now(),hash:await checksum(z),photoHash:photo?await checksum(photo):null};
          const pack={meta,z,photo};
          await verifyPack(pack);
          if(controller.signal.aborted||!el.isConnected)throw new Error(tr('Download cancelled.'));
          const index=[meta,...next];
          await this.c.db.storeTerrain(id,pack,index);
          this.index=index;
          await this.refresh();
          if(el.isConnected)this.card(id);
        }catch(e){if(!controller.signal.aborted)throw new Error(tr('Could not save this region. ')+e.message+tr(' Existing maps are unchanged.'));}
        finally{
          $('#sheet').removeEventListener('close',onClose);controller.abort();this.downloading=null;progress.hidden=true;
        }
      },action('packStop',tr('Cancel'),'','quiet full'));
    const update=()=>{
      const plan=planPack(config,+$('#packZoom').value,$('#packPhoto').checked);
      $('#packDate').parentElement.hidden=!plan.photo;
      $('#packPlan').textContent=`${plan.count} ${tr("tiles · ~")}${plan.dem.spacing} ${tr("m grid · about")} ${prettyBytes(plan.transfer)} ${tr("to transfer ·")} ${prettyBytes(plan.estimated)} ${tr("on this device.")}`;
      return plan;
    };
    $('#packPhoto').onchange=$('#packZoom').onchange=update;update();
  }
  async remove(id){
    if(this.downloading)throw new Error(tr('Wait for the download to finish.'));
    const next=this.index.filter(m=>m.id!==id);
    await this.c.db.storeTerrain(id,null,next);this.index=next;
    await this.refresh();await this.list();
  }
}
export const packActions={
  packs:(c,id)=>c.packs.list(id),
  packCard:(c,id)=>c.packs.card(id),
  packPlace(c,id){const p=c.library.get(id);return c.packs.prepare({...extent(p.points,p.type==='place'?3300:650),name:p.name});},
  packArea:(c,id)=>c.packs.area(id),
  packCenter:c=>c.packs.prepare({...extent([c.map],4500),name:tr('Map region')}),
  async packDraw(c){await c.library.start('area');c.notify(tr('Save the outline, then select Offline region.'));},
  packShow:(c,id)=>c.packs.show(id),
  packImage:(c,id)=>c.packs.show(id,true),
  packUpdate:(c,id)=>c.packs.prepare(c.packs.find(id)),
  packRemove:(c,id)=>c.packs.remove(id),
  async packVerify(c,id){await c.packs.load(c.packs.find(id));c.notify(tr('Map data verified'));},
  packStop(c){c.packs.downloading?.abort();close();}
};
