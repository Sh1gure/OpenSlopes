import { tr,counted } from './locale.js';
import { $,esc,profile,stat,button } from './ui.js';
import { action,select,field,check,choices,line,form,note,group,pickFiles } from './controls.js';
import { modal,close } from './sheets.js';
import { geometry,pieces,snapPath,routeStats,importGeometry,exportGeometry,symbols,colors } from './geo.js';
import { distance } from './analysis.js';
import { download } from './recorder.js';
import { AREAS,nearby,normalize,getGrid,gridAt } from './atlas.js';
import { uid } from './storage.js';

const typeNames={route:'Route',area:'Area',place:'Place'};
const minPoints={place:1,route:2,area:3};
const formatLength=(len,f)=>len>=800?f.dist(len,2)+' '+f.km:f.height(len)+' '+f.m;
const newLabel=kind=>tr('New '+(kind==='measure'?'route':kind));
const nameOf=item=>tr(typeNames[item.type])+(item.collection?' · '+item.collection:'');
const paintPath=(map,g,points)=>{
  g.beginPath();
  points.forEach((p,i)=>{
    const [x,y]=map.point(p);if(!i||p.break)g.moveTo(x,y);else g.lineTo(x,y);
  });
};
const pin=(g,x,y,color,r=5)=>{
  g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=color;g.fill();g.strokeStyle='white';g.lineWidth=2;g.stroke();
};

export class Library {
  constructor(ctx){this.ctx=ctx;this.map=ctx.map;this.list=[];this.visible=true;this.hits=[];}
  async init(){this.list=await this.ctx.db.readSetting('places')||[];this.map.features.push(this);}
  own(){return this.list.filter(p=>!p.owner);}
  get(id){const item=this.list.find(x=>x.id===id);if(!item)throw new Error(tr('This map item is unavailable.'));return item;}
  async save(list){
    if(list.length>3000||list.reduce((s,x)=>s+x.points.length,0)>1200000)throw new Error(tr('Library storage limit reached. Export a collection first.'));
    await this.ctx.db.saveSetting('places',list);this.list=list;this.map.schedule();
    this.ctx.onContent?.('places');
  }
  async merge(items){
    const changes=new Map(this.list.map(i=>[i.id,i]));
    for(const input of items){
      const id=/^[a-f0-9]{32}$/.test(input.id)?input.id:uid();
      if(changes.has(id))continue;
      changes.set(id,{...geometry(input),id,updated:Date.now()});
    }
    await this.save([...changes.values()]);
  }
  async syncFrom(owner,items){
    const changed=items.map(p=>({...geometry(p),owner,id:owner+'_'+String(p.id).slice(0,40),updated:p.updated}));
    await this.save([...this.list.filter(x=>x.owner!==owner),...changed]);
  }
  collections(){return [...new Set(this.list.map(x=>x.collection).filter(Boolean))].sort();}
  show(selected=''){
    const options=[['',tr('All collections')],...this.collections().map(c=>[c,c])];
    modal(tr('Map library'),group(action('newMap',tr('Drop pin'),'place','quiet','pin'),action('newMap',tr('Draw route'),'route','quiet','route'),action('newMap',tr('Draw area'),'area','quiet'),action('newMap',tr('Measure'),'measure','quiet'))+
      group(action('mapImport',tr('Import files')),action('mapExport',tr('Export')),action('mapShare',tr('Share')),action('mapHidden',this.visible?tr('Hide on map'):tr('Show on map')))+
      field('placeSearch',tr('Find places, routes and areas'),'','search')+
      select('mapGroup',tr('Collection'),options,selected)+
      '<div class="rows" id="placeList"></div>','wide');
    const render=()=>{
      const q=normalize($('#placeSearch').value),c=$('#mapGroup').value;
      const results=this.list.filter(d=>(!c||d.collection===c)&&normalize([d.name,d.type,d.notes,d.collection].join(' ')).includes(q));
      $('#placeList').innerHTML=results.map(p=>line('placeCard',p.name,(p.owner?tr('Shared · '):'')+nameOf(p)+(p.hidden?tr(' · Hidden'):''),p.id)).join('')||
        note(this.list.length?tr('No matches.'):tr('Drop a pin, plan a route, or import GPX, GeoJSON or KML. Places stay private until you choose to share them.'));
    };
    $('#placeSearch').oninput=$('#mapGroup').onchange=render;render();
  }
  async card(id){
    const item=this.get(id),f=this.ctx.f,pt=item.points[0];
    const grid=await this.ctx.packs?.gridFor(pt)||await getGrid(gridAt(pt,nearby(pt,16000)[0]?.area));
    const s=routeStats(pieces(item).flat(),grid);
    const editable=!item.owner;
    modal(item.name,`<div class="row"><small>${esc(nameOf(item))}</small><small>${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)}</small></div>
      ${item.notes?`<p class="notes">${esc(item.notes)}</p>`:''}
      ${item.type!=='place'?`<div class="grid2">${stat('route',tr('Distance'),f.dist(s.length,2),f.km)}
      ${stat('peak',tr('Highest'),f.height(s.max),f.m)}${stat('vertical',tr('Climb'),s.max==null?'—':f.height(s.up),f.m)}
      ${stat('vertical',tr('Descent'),s.max==null?'—':f.height(s.down),f.m)}</div>${profile(s.elevation)}`:stat('peak',tr('Elevation'),f.height(s.max),f.m)}
      ${this.ctx.conditions?.banner(pt,s.sampled)||''}
      ${group(action('showPlace',tr('Show on map'),id,'primary'),action('routeProfile',tr('Terrain & sun'),id,'quiet'))}
      ${group(editable?action('editPlace',tr('Details'),id):'',editable?action('planPlace',item.type==='place'?tr('Move pin'):tr('Edit path'),id):'',action('copyPlace',tr('Duplicate'),id),action('hidePlace',item.hidden?tr('Unhide'):tr('Hide'),id))}
      ${item.type==='route'?action('measurePart',tr('Measure a section'),id,'outline full'):''}
      ${group(action('mapExport',tr('Export'),id),editable?action('mapShare',tr('Share'),id):'',action('packPlace',tr('Offline region'),id))}
      ${editable?action('deletePlace',tr('Delete item'),id,'text-btn danger'):note(tr('Shared copy. Duplicate it to make your own edits.'))}
      ${action('mapLibrary',tr('Back to library'),'','text-btn blue')}`);
  }
  async focus(item){
    const point=item.points[0],area=nearby(point,14000)[0]?.area;
    close();
    if(this.ctx.recording.meta)await this.ctx.showRecording(point);
    else await this.ctx.home(area?.id??null,point);
    this.visible=true;this.highlight=item.id;
    if(item.hidden)await this.save(this.list.map(p=>p.id===item.id?{...p,hidden:false}:p));
    if(item.type==='place')this.map.center(point);
    else{this.map.fitPoints(item.points);this.map.userPan=true;this.map.schedule();}
  }
  edit(item,creating=false){
    const groups=this.collections();
    form(creating?tr('Save '+item.type):tr('Details'),
      field('geoTitle',tr('Name'),item.name||'','text','required maxlength="100"')+
      field('geoGroup',tr('Collection'),item.collection||'','text','maxlength="80" list="knownGroups"')+
      `<datalist id="knownGroups">${choices(groups.map(s=>[s,s]))}</datalist>
      <label class="field">${tr("Notes")}<textarea id="geoNotes" rows="3" maxlength="2000">${esc(item.notes||'')}</textarea></label>`+
      select('geoSymbol','Symbol',symbols.map(s=>[s,tr(s)]),item.symbol)+
      field('geoColor',tr('Map color'),item.color||colors[0],'color')+
      check('geoShow',tr('Show on the map'),!item.hidden),tr('Save'),async()=>{
        const value={...geometry({...item,name:$('#geoTitle').value,collection:$('#geoGroup').value,
          notes:$('#geoNotes').value,color:$('#geoColor').value,symbol:$('#geoSymbol').value,hidden:!$('#geoShow').checked}),
          id:creating?uid():item.id,updated:Date.now()};
        await this.save([value,...this.list.filter(p=>p.id!==value.id)]);
        if(this.draft)this.cancel(true);
        await this.card(value.id);
      });
  }
  async importer(){
    const files=await pickFiles('.gpx,.kml,.geojson,.json,.xml',true);
    if(!files.length)return;
    const items=[];
    for(const file of files) {
      if(file.size>20000000)throw new Error(tr('Use a smaller map file.'));
      items.push(...importGeometry(await file.text()));
    }
    form(tr('Import map items'),note(items.length+tr(' items · ')+items.slice(0,6).map(p=>p.name).join(' · '))+
      field('toGroup',tr('Collection (optional)'),'','text','maxlength="80"'),tr('Add to library'),async()=>{
      await this.merge(items.map(i=>({...i,collection:$('#toGroup').value||i.collection})));
      this.show();
    });
  }
  selection(id){
    if(id)return [this.get(id)];
    const group=$('#mapGroup')?.value;
    return this.own().filter(p=>!group||p.collection===group);
  }
  exporter(id){
    const list=this.selection(id);
    if(!list.length)throw new Error(tr('Add your own map item first.'));
    form(tr('Export map items'),note(list.length+tr(' items. Files include coordinates and notes. GPX areas become closed paths.'))+
      select('geoFileFormat',tr('Format'),[['geojson','GeoJSON'],['kml','KML'],['gpx',tr('GPX tracks')],['route',tr('GPX routes')]]),tr('Export'),async()=>{
        const f=$('#geoFileFormat').value;
        await download('OpenSlopes-map.'+(f==='route'?'gpx':f),exportGeometry(list,f),f==='geojson'?'application/geo+json':'application/xml');close();
      });
  }
  async start(type,item=null,seed=null){
    if(this.ctx.recording.meta)throw new Error(tr('Finish recording before drawing a plan. You can still view saved routes.'));
    if(item)await this.focus(item);
    else if(this.ctx.view!=='home')await this.ctx.home();
    close();if(this.map.tilt)this.map.toggle('tilt');
    this.map.selected=null;
    this.ctx.emitView('plan');
    const points=item?[...item.points]:seed?[seed]:[];
    this.draft={type,points,item,undo:[],redo:[],mode:'tap',moving:-1,snap:false};
    this.map.editor=this;this.render();
  }
  render(){
    const d=this.draft,single=d.type==='place',measure=d.type==='measure';
    this.ctx.showPanel(`<div class="planner pad">
      <div class="row"><h3>${measure?tr('Measure'):d.item?tr('Edit path'):newLabel(d.type)}</h3>${button('cancelPlan','close',tr('Close editor'))}</div>
      <div id="routeTotals" class="caption"></div>
      <div class="sheet-tab">${(single?['tap']:['tap','draw','move','pan']).map(m=>`<button data-act="planMode" data-value="${m}" aria-pressed="${m===d.mode}">${({tap:tr('Tap'),draw:tr('Draw'),move:tr('Move'),pan:tr('Pan')})[m]}</button>`).join('')}</div>
      ${single?note(tr('Tap the map to place the pin.')):`<div class="plan-row">
       ${action('planStep',tr('Undo'),'undo','blue')+action('planStep',tr('Redo'),'redo','blue')}
       ${!measure?action('planStep',tr('Loop'),'loop','blue')+action('planStep',tr('Return'),'return','blue'):''}</div>
       ${!measure?check('snap',tr('Snap taps to paths and roads'),d.snap):''}`}
      ${group(!single?action('planStats',tr('Profile'),'','outline'):action('cancelPlan',tr('Cancel')),action('planSave',measure?tr('Save route'):tr('Save'),'','primary'))}
      <small id="planHint"></small></div>`,false);
    if($('#snap'))$('#snap').onchange=e=>{d.snap=e.target.checked;};
    this.redraw();
  }
  redraw(){
    const d=this.draft;if(!d)return;
    const f=this.ctx.f,stats=routeStats(d.points,this.map.grid);
    $('#routeTotals').textContent=counted(d.points.length,'point')+' · '+formatLength(stats.length,f)+(stats.max==null?'':' · ↑ '+f.height(stats.up)+' '+f.m+' · ↓ '+f.height(stats.down)+' '+f.m);
    $('#planHint').textContent=d.message||(d.mode==='draw'?tr('Draw with a finger or stylus. Pan to change the view.'):d.mode==='move'?tr('Drag a vertex to move it.'):'');
    for(const b of document.querySelectorAll('[data-act=planStep]'))b.disabled=['undo','redo'].includes(b.dataset.value)?!d[b.dataset.value].length:d.points.length<2;
    $('[data-act=planSave]').disabled=d.points.length<(minPoints[d.type]||2);
    if($('[data-act=planStats]'))$('[data-act=planStats]').disabled=d.points.length<2;
    this.map.schedule();
  }
  checkpoint(){
    const d=this.draft;
    d.message='';d.undo.push(d.points.slice());if(d.undo.length>40)d.undo.shift();d.redo=[];
  }
  step(which){
    const d=this.draft;
    if(['undo','redo'].includes(which)){
      if(!d[which].length)return;
      d[which==='undo'?'redo':'undo'].push(d.points);
      d.points=d[which].pop();
    }else{
      this.checkpoint();
      d.points=d.points.concat(which==='loop'?[d.points[0]]:d.points.slice(0,-1).reverse());
    }
    this.redraw();
  }
  add(x,y){
    const d=this.draft,p=this.map.coordinate(x,y);
    if(d.type==='place')d.points=[p];
    else if(d.snap&&d.mode==='tap'&&d.points.length){
      const paths=[...(this.ctx.guide?.data?.ways||[]).filter(r=>r.kind!=='cliff'),...this.own().filter(p=>p.type==='route'&&p.id!==d.item?.id)];
      const line=snapPath(d.points.at(-1),p,paths);
      if(line){
        d.points.splice(-1,1,...line);d.message=tr('Following connected mapped paths. Check local access.');
      }else{d.points.push(p);d.message=tr('No connected path here. Added a straight segment.');}
    }else d.points.push(p);
    this.redraw();
  }
  tap(x,y){
    if(!this.draft||this.draft.mode!=='tap')return;
    this.checkpoint();this.add(x,y);
  }
  begin(x,y){
    const d=this.draft;
    if(d.mode==='draw'){this.checkpoint();this.add(x,y);return true;}
    if(d.mode!=='move')return false;
    let best=26;
    d.moving=-1;
    d.points.forEach((p,i)=>{const [a,b]=this.map.point(p);const dist=Math.hypot(a-x,b-y);if(dist<best){best=dist;d.moving=i;}});
    if(d.moving<0)return false;
    this.checkpoint();return true;
  }
  move(x,y){
    const d=this.draft;
    if(d.mode==='move'&&d.moving>=0)d.points[d.moving]=this.map.coordinate(x,y);
    else if(d.mode==='draw'){
      const [a,b]=this.map.point(d.points.at(-1));
      if(Math.hypot(a-x,b-y)>9)d.points.push(this.map.coordinate(x,y));
    }
    this.redraw();
  }
  end(){if(this.draft)this.draft.moving=-1;}
  cancel(returnHome=false){
    if(!this.draft)return;
    this.draft=null;this.map.editor=null;this.map.schedule();
    if(returnHome){this.ctx.emitView('home');this.ctx.pick(null);}
  }
  paint(g){
    this.hits=[];g.save();
    const render=(item,active=false)=>{
      if(!item.points.length)return;
      const paint=item.color||colors[0];
      if(item.type!=='place'){
        paintPath(this.map,g,item.points);
        if(item.type==='area'){g.closePath();g.fillStyle=paint+'35';g.fill();}
        g.lineWidth=active?7:5;g.strokeStyle='white';g.stroke();g.lineWidth=active?4:3;g.strokeStyle=paint;g.stroke();
      }
      if(active){
        for(const [i,p] of item.points.entries())if(!(i%Math.max(1,Math.floor(item.points.length/260))))pin(g,...this.map.point(p),paint,5);
      }
      const [x,y]=this.map.point(item.points[0]);
      if(x<0||y<0||x>this.map.w||y>this.map.h||active)return;
      const r=item.type==='place'?11:6;
      pin(g,x,y,paint,r);
      if(item.type==='place'){
        g.font='800 12px Manrope';g.textAlign='center';g.fillStyle='white';g.fillText(item.symbol.slice(0,1),x,y+4);
      }
      if(this.map.ppm>.07||this.highlight===item.id){
        g.textAlign='center';g.font='800 13px Manrope';g.lineWidth=4;g.strokeStyle='white';g.fillStyle='#182842';
        g.strokeText(item.name,x,y-r-5,165);g.fillText(item.name,x,y-r-5,165);
      }
      this.hits.push({x,y,id:item.id});
    };
    if(this.visible)for(const item of this.list)if(!item.hidden&&item.id!==this.draft?.item?.id)render(item);
    if(this.draft)render(this.draft,true);
    g.restore();
  }
  hit(x,y){
    const m=this.hits.find(p=>Math.hypot(p.x-x,p.y-y)<17);
    if(m){this.card(m.id).catch(this.ctx.handle);return true;}
    return false;
  }
}

export const routeActions={
  mapLibrary:c=>c.library.show(),
  placeCard:(c,id)=>c.library.card(id),
  newMap:(c,t)=>c.library.start(t),
  mapHidden(c){c.library.visible=!c.library.visible;c.map.schedule();c.library.show();},
  editPlace:(c,id)=>c.library.edit(c.library.get(id)),
  showPlace:(c,id)=>c.library.focus(c.library.get(id)),
  planPlace(c,id){const item=c.library.get(id);return c.library.start(item.type,item);},
  copyPlace(c,id){const item=c.library.get(id);c.library.edit({...item,name:item.name+tr(' copy')},true);},
  async hidePlace(c,id){await c.library.save(c.library.list.map(x=>x.id===id?{...x,hidden:!x.hidden,updated:Date.now()}:x));return c.library.card(id);},
  deletePlace(c,id){modal(tr('Delete this map item?'),note(c.library.get(id).name+(c.cloud?.s?.erase&&c.cloud.s.selected['place:'+id]?.active?tr(' · The online copy will also be removed at the next sync.'):''))+group(action('placeCard',tr('Keep'),id),action('removePlace',tr('Delete'),id,'danger outline')));},
  async removePlace(c,id){await c.library.save(c.library.list.filter(p=>p.id!==id));c.library.show();},
  mapExport:(c,id)=>c.library.exporter(id),
  mapImport:c=>c.library.importer(),
  planStep:(c,v)=>c.library.step(v),
  planMode(c,v){c.library.draft.mode=v;c.library.render();},
  cancelPlan:c=>c.library.cancel(true),
  planSave(c){
    const d=c.library.draft;
    c.library.edit({...d.item,name:d.item?.name||newLabel(d.type),type:d.type==='measure'?'route':d.type,points:d.points},!d.item);
  },
  planStats:c=>c.explore.profile({points:c.library.draft.points,name:tr('Route preview')}),
  routeProfile:(c,id)=>c.explore.profile(c.library.get(id)),
  measurePart(c,id){
    const item=c.library.get(id),pts=item.points;
    const s=routeStats(pts,c.map.grid),values=[0];
    for(let i=1;i<pts.length;i++)values[i]=values[i-1]+(pts[i].break?0:distance(pts[i-1],pts[i]));
    const bar=(id,t,v)=>`<label class="field">${t}<input type="range" min="0" max="${pts.length-1}" step="1" value="${v}" id="${id}"></label>`;
    modal(tr('Measure along route'),note(item.name)+profile(s.elevation)+bar('fromPoint',tr('Start'),0)+bar('toPoint',tr('End'),pts.length-1)+
      '<div class="small-info" id="interval" role="status"></div>'+group(action('crop',tr('Save section as route'),id),action('placeCard',tr('Back'),id)));
    const paint=()=>{
      const a=+$('#fromPoint').value,b=+$('#toPoint').value;
      $('#interval').textContent=tr('Points ')+(a+1)+tr(' to ')+(b+1)+' · '+formatLength(Math.abs(values[b]-values[a]),c.f)+tr(' along route · ')+formatLength(distance(pts[a],pts[b]),c.f)+tr(' straight line');
    };
    $('#fromPoint').oninput=$('#toPoint').oninput=paint;paint();
  },
  crop(c,id){
    const item=c.library.get(id),a=+$('#fromPoint').value,b=+$('#toPoint').value;
    if(a===b)return c.notify(tr('Choose two different vertices.'));
    c.library.edit({...item,name:item.name+tr(' section'),points:item.points.slice(Math.min(a,b),Math.max(a,b)+1)},true);
  },
  saveRoute(c){
    const a=c.analysis;
    const list=[['all',tr('Whole day')],...a.legs.map((l,i)=>[i,(l.kind==='lift'?tr('Lift '):tr('Run '))+l.number+(l.near?' · '+l.near:'')]).filter(([i])=>['lift','run'].includes(a.legs[i].kind))];
    form(tr('Save a route'),select('part',tr('Part of your day'),list,c.map.leg?a.legs.indexOf(c.map.leg):'all')+
      note(tr('Time, speed, heart rate and day notes are left out.')),tr('Continue'),()=>{
      const i=$('#part').value,l=a.legs[+i];
      const points=i==='all'?a.points:a.points.slice(l.from,l.to+1);
      const step=Math.ceil(points.length/45000);
      c.library.edit(geometry({points:points.filter((p,k)=>!(k%step)||p.break||k===points.length-1),type:'route',name:l?.near||c.session.title}),true);
    });
  }
};
export function setupLibrary(c){
  c.library=new Library(c);
  const original=c.library.tap.bind(c.library);
  c.library.tap=(x,y)=>c.library.draft?original(x,y):c.library.hit(x,y);
  c.map.onHold=p=>{
    if(c.library.draft)return;
    const item={name:tr('Map pin'),points:[p],type:'place'};
    const label=p.lat.toFixed(5)+', '+p.lon.toFixed(5);
    modal(tr('Selected point'),note(label)+group(action('keepPoint',tr('Save pin')),action('fromPoint',tr('Start route')),action('pointInfo',tr('Inspect terrain'))));
    c.focusPoint=p;
  };
  return c.library.init();
}
Object.assign(routeActions,{
  keepPoint:c=>c.library.edit({name:tr('Map pin'),points:[c.focusPoint],type:'place'},true),
  fromPoint:c=>c.library.start('route',null,c.focusPoint),
  pointInfo:c=>c.explore.inspect(c.focusPoint)
});
