import { tr,counted,localCountry } from './locale.js';
import { $, dateKey, esc, dateLabel } from './ui.js';
import { form, field, check, note, choices, select, binary } from './controls.js';
import { prepare, readGpx, estimateAltitude, restore, distinct } from './transfer.js';
import { modal, close } from './sheets.js';
import { saveArchive } from './save-archive.js';
import { restoredSettings } from './restore-library.js';
import { previewParts } from './portable.js';
import { uid } from './storage.js';
import { inspectTrack } from './snowday.js';
import { skiArchive, archiveInfo, localArchiveDate, toKmz } from './ski-files.js';
import { decryptArchive } from './encrypted.js';
import { analyze } from './analysis.js';
import { AREAS,searchAreas } from './atlas.js';

async function readArchive(file,defaultSport){
  const archive=skiArchive(new Uint8Array(await file.arrayBuffer()));
  const meta=archiveInfo(archive.metadata),p=archive.points;
  const tags=await inspectTrack(p),terrain=await estimateAltitude(p);
  const title=meta.title||AREAS.get(tags.areaId)?.title||file.name.replace(/\.[^.]+$/,'');
  const date=localArchiveDate(p[0].t,meta.tz);
  const raw={title,date,id:uid(),source:archive.source,sport:meta.sport||defaultSport,...tags,...terrain,notes:meta.notes||''};
  const data=analyze(raw.points,{},raw),corrections={};
  let used=0;
  for(const leg of data.legs){
    const from=data.points[leg.from].t,to=data.points[leg.to].t;
    const match=meta.actions?.find(a=>Math.min(to,a.end)-Math.max(from,a.start)>(to-from)*.55);
    if(match){corrections[leg.key]=match.kind;used++;}
  }
  const warnings=[counted(data.points.length,'fix'),archive.skipped?counted(archive.skipped,'invalid row skipped','invalid rows skipped'):'',
    meta.invalid?tr('Could not read the extra details'):null,meta.sport?'':tr('Confirm equipment'),used?counted(used,'matching run or lift label'):tr('Sections recalculated'),
    ].filter(Boolean).join(' · ');
  return {day:prepare({...raw,corrections}),warnings};
}

export function portablePrefs(prefs) {
  const clean={};
  if(['metric','imperial'].includes(prefs.units))clean.units=prefs.units;
  if(['ski','snowboard'].includes(prefs.sport))clean.sport=prefs.sport;
  if(Number.isInteger(prefs.startMonth)&&prefs.startMonth>=1&&prefs.startMonth<=12)clean.startMonth=prefs.startMonth;
  if(Array.isArray(prefs.favorites))clean.favorites=prefs.favorites.filter(id=>AREAS.has(id)).slice(0,3950);
  if(['system','en','cs'].includes(prefs.language))clean.language=prefs.language;
  if(['normal','large','largest'].includes(prefs.size))clean.size=prefs.size;
  if(['light','dark','system'].includes(prefs.theme))clean.theme=prefs.theme;
  if(prefs.pass&&typeof prefs.pass==='object')clean.pass={price:Number(prefs.pass.price)||0,year:Number(prefs.pass.year)||0,
    currency:String(prefs.pass.currency||'EUR').slice(0,3),prices:Object.fromEntries(Object.entries(prefs.pass.prices||{}).filter(([k,v])=>k.length<=90&&Number.isFinite(v)&&v>=0))};
  for(const key of ['large','contrast','gloves','cat','drive','haptics'])if(typeof prefs[key]==='boolean')clean[key]=prefs[key];
  return clean;
}
async function* libraryRows(ctx,one){
  const days=one?[ctx.session]:await ctx.db.days();
  const places=one?[]:ctx.library?.own()||[];
  const trips=one?[]:ctx.tripVault?.own()||[];
  for(const d of days){
    const value=one?d:await ctx.db.sessionById(d.id);
    if(!value||value.updated!==d.updated)throw new Error(tr('Your library changed. Start the backup again.'));
    yield ['sessions',prepare({...value,riders:[]})];
  }
  for(const p of places)yield ['places',p];
  for(const t of trips)yield ['trips',t];
}
export function localArchive(ctx,one=false,password=null){
  return saveArchive('OpenSlopes-'+(one?ctx.session.date:dateKey()),libraryRows(ctx,one),
    one?null:portablePrefs(ctx.prefs),password);
}
function backupOptions(ctx,one){
  const single=one==='day';
  form(single?tr('Back up this day'):tr('Back up library'),
    note(single?tr('Includes your GPS track, notes and adjustments.'):tr('Includes your days, saved routes, personal trip plans, favorites and appearance. Friend IDs, sharing permissions, health records and downloaded maps stay on this device.'))+
    check('protectBackup',tr('Protect with a password'),true)+
    `<div class="flow" id="newPassword">${field('backupPwd',tr('Passphrase (10+ characters)'),'','password','autocomplete="new-password"') }
    ${field('backupAgain',tr('Repeat passphrase'),'','password','autocomplete="new-password"')}
    ${note(tr('Keep this password somewhere safe. The app cannot recover it.'))}</div>`,
    tr('Save backup'),async()=>{
      const protect=$('#protectBackup').checked,password=$('#backupPwd').value;
      if(protect&&password!==$('#backupAgain').value)throw new Error(tr('Passphrases must match.'));
      if(await localArchive(ctx,single,protect?password:null))close();
    });
  $('#protectBackup').onchange=e=>$('#newPassword').hidden=!e.target.checked;
}

export async function prepareFiles(ctx,files,password=null) {
  if(!files.length)return;
  if(files.length>250 || files.reduce((s,f)=>s+f.size,0)>125*1024*1024)throw new Error(tr('Choose at most 250 files or 125 MB per batch.'));
  const raw=[],info=new Map(),skip=[],extras=[],parts=[];
  let fixes=0;
  for(const file of files) {
    try {
      if(file.size>100*1024*1024)throw new Error(tr('Choose a file under 100 MB.'));
      if(/\.(skiz|slopes)$/i.test(file.name)){
        const {day,warnings}=await readArchive(file,ctx.prefs.sport);
        info.set(day.id,warnings);raw.push(day);fixes+=day.points.length;
      }else{
        let text=await file.text();
        if(file.name.toLowerCase().endsWith('.json')||text.trimStart().startsWith('{')){
          let data=JSON.parse(text);
          if(data.format==='OpenSlopes private'){
            if(password===null){
              form(tr('Unlock backup'),field('archivePassword',tr('Passphrase'),'','password','required autocomplete="off"'),
                tr('Preview import'),()=>prepareFiles(ctx,files,$('#archivePassword').value));
              return;
            }
            text=await decryptArchive(data,password);data=JSON.parse(text);
          }
          const days=restore(data);
          for(const d of days)d.riders=[];
          if(data.batch)parts.push(data.batch);
          fixes+=days.reduce((n,d)=>n+d.points.length,0);
          raw.push(...days);
          if(data.places||data.preferences||data.trips)extras.push({places:data.places,preferences:data.preferences,trips:data.trips});
        }else{
          const day=await readGpx(text,file.name,ctx.prefs.sport);
          fixes+=day.points.length;raw.push(day);
        }
      }
    }catch(error){skip.push(file.name+' · '+error.message);}
    if(fixes>1200000||raw.length>20000)throw new Error(tr('Please divide your library into smaller batches.'));
  }
  const pending=distinct(await ctx.db.days(),raw);
  review(ctx,pending,raw.length-pending.length,info,skip,extras,parts);
}

function review(ctx,pending,duplicates,info,skip,extras,parts){
  const count=pending.length,perPage=16;
  const mergeable=extras.some(x=>x.places?.length||x.trips?.length);
  const prefs=extras.slice().reverse().find(x=>x.preferences)?.preferences;
  const edits=pending.map(d=>({title:d.title,date:d.date,notes:d.notes,sport:d.sport,areaId:d.areaId,skip:false}));
  let first=0;
  const chooseArea=(query,area)=>{
    const current=AREAS.get(area);
    const list=new Set([current,...(query?searchAreas(query):[])].filter(Boolean));
    return choices([['',tr('Unmapped')],...[...list].slice(0,14).map(r=>[r.id,r.title+' · '+localCountry(r)])],area||'');
  };
  const entry=(d,i)=>{
    const x=edits[i];
    return `<div class="import-card" id="fileEntry${i}">
      <div class="import-head"><span>${esc(d.source)}</span><small>${esc(AREAS.get(x.areaId)?.title||tr('Unmapped'))}</small></div>
      <b>${esc(x.title)}</b>
      <div class="import-data">${esc(x.date?dateLabel(x.date):tr('Check date'))} · ${ctx.f.dist(d.summary.distance)} ${ctx.f.km} · ${x.sport==='ski'?tr('Skiing'):tr('Snowboarding')}</div>
      ${info.has(d.id)?`<small>${esc(info.get(d.id))}</small>`:''}<details><summary>${tr("Review details")}</summary>
        ${field('fileTitle'+i,tr('Title'),x.title,'text','maxlength="90"')+field('fileDay'+i,tr('Date'),x.date,'date')}
        ${select('fileSport'+i,tr('Equipment'),[['ski',tr('Skiing')],['snowboard',tr('Snowboarding')]],x.sport)}
        ${field('resortFilter'+i,tr('Search resorts'),'','search','autocomplete="off"')}
        <label class="field">${tr('Resort')}<select id="fileArea${i}">${chooseArea('',x.areaId)}</select></label>
        <label class="field">${tr('Notes')}<textarea id="fileNotes${i}" maxlength="3000">${esc(x.notes)}</textarea></label>
        ${check('skip'+i,tr('Skip this recording'),x.skip)}</details></div>`;
  };
  const navigation=count>perPage?
    `<div class="row"><button id="prevFiles" class="outline">${tr('Previous')}</button><span id="filePage"></span><button id="moreFiles" class="outline">${tr('Next')}</button></div>`:'';
  modal(tr('Import recordings'),`<p>${counted(count,'new day')}${duplicates?' · '+duplicates+tr(' already present or repeated'):''}. ${tr('Your existing days will stay as they are.')}</p>
    ${previewParts(parts).map(note).join('')}
    ${skip.length?`<div class="hint import-skip">${esc(tr('Skipped · ')+skip.join(' · '))}</div>`:''}
    ${pending.some(d=>d.estimated)?note(tr('Missing elevations were estimated from the terrain grid.')):''}
    ${navigation}<div class="flow" id="reviewFiles"></div>
    ${info.size?note(tr('Photos, medical data and proprietary fields omitted')):''}
    ${mergeable?check('alsoPlaces',tr('Merge saved places and personal trip plans')):''}
    ${prefs?check('alsoPrefs',tr('Restore favorites and display settings')):''}
    <p id="formError" role="alert"></p>
    <button class="primary full" id="doImport" data-act="${count||mergeable||prefs?'confirmImport':'close'}">${count||mergeable||prefs?tr('Add to logbook'):tr('Done')}</button>`);
  const list=$('#reviewFiles'),btn=$('#doImport'),sheet=$('#sheet');
  function capture(){
    for(let i=first;i<Math.min(first+perPage,count);i++){
      edits[i]={title:$('#fileTitle'+i).value,date:$('#fileDay'+i).value,sport:$('#fileSport'+i).value,
        notes:$('#fileNotes'+i).value,areaId:$('#fileArea'+i).value||null,skip:$('#skip'+i).checked};
    }
  }
  function show(start){
    first=start;
    list.innerHTML=pending.slice(first,first+perPage).map((d,i)=>entry(d,i+first)).join('');
    for(let i=first;i<Math.min(first+perPage,count);i++){
      const input=$('#resortFilter'+i),options=$('#fileArea'+i);
      input.oninput=()=>{options.innerHTML=chooseArea(input.value.trim(),options.value);};
    }
    if(navigation){
      $('#filePage').textContent=(first+1)+'–'+Math.min(count,first+perPage)+' / '+count;
      $('#prevFiles').disabled=!start;$('#moreFiles').disabled=start+perPage>=count;
      sheet.scrollTop=0;
    }
  }
  if(navigation){
    $('#prevFiles').onclick=()=>{capture();show(first-perPage);};
    $('#moreFiles').onclick=()=>{capture();show(first+perPage);};
  }
  show(0);
  const confirm=async()=>{
    if(!btn.isConnected||!sheet.open)return;
    capture();
    const days=[];
    for(const [i,d] of pending.entries()){
      const {skip:ignore,...x}=edits[i];
      if(ignore)continue;
      if(x.areaId!==d.areaId)x.areaIds=x.areaId?[x.areaId]:[];
      try{days.push(prepare({...d,...x,updated:Date.now()}));}
      catch(e){
        show(i-i%perPage);
        const row=$('#fileEntry'+i);row.querySelector('details').open=true;
        const err=document.createElement('p');err.className='error';err.setAttribute('role','alert');err.textContent=e.message;
        row.prepend(err);err.scrollIntoView({block:'center'});return;
      }
    }
    const settings=$('#alsoPrefs')?.checked?portablePrefs(prefs):null;
    const merges=$('#alsoPlaces')?.checked?restoredSettings(extras):{};
    const restored=await ctx.db.importLibrary(days,merges);
    if(restored.places){ctx.library.list=restored.places;ctx.map.schedule();}
    if(restored.trips){ctx.trips=restored.trips.trips;ctx.tripVault.notices=restored.trips.notices;}
    if(settings){Object.assign(ctx.prefs,settings);ctx.savePrefs();ctx.applyPrefs();}
    ctx.confirmImport=null;
    await ctx.reload();close();
    Object.assign(ctx.filter,{year:'all',sport:'all',query:'',source:'',star:false,area:'',friend:''});
    ctx.showLibrary('logbook');
    if(days.length===1)await ctx.act('day',days[0].id);
    ctx.notify(tr('Import complete'));
  };
  ctx.confirmImport=confirm;
  sheet.addEventListener('close',()=>{
    if(sheet.open&&btn.isConnected)return;
    if(ctx.confirmImport===confirm)ctx.confirmImport=null;
    list.replaceChildren();
  },{once:true});
}
export const importActions={backupOptions,confirmImport:ctx=>ctx.confirmImport?.(),
  kmz:ctx=>binary('OpenSlopes-'+ctx.session.date+'.kmz',toKmz(ctx.session),'application/vnd.google-earth.kmz')};
