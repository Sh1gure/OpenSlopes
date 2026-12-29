import { tr } from './locale.js';
// The session index stays small. Raw tracks are read only when a day is opened.
// Draft points are append-only until a recording is committed or discarded.
const open = new Promise((resolve,reject) => {
  const request = indexedDB.open('openslopes', 4);
  request.onupgradeneeded = event => {
    const db = request.result;
    if(event.oldVersion<4)db.createObjectStore('vitals',{keyPath:['ride','t']});
    if(event.oldVersion>=3)return;
    db.createObjectStore('settings');
    db.createObjectStore('offline');
    if(event.oldVersion>=2)return;
    db.createObjectStore('friends');
    if (event.oldVersion>=1) return;
    db.createObjectStore('days',{keyPath:'id'});
    db.createObjectStore('tracks',{keyPath:'id'});
    db.createObjectStore('recording');
    db.createObjectStore('fixes',{keyPath:'t'});
  };
  request.onsuccess = () => {request.result.onversionchange=()=>request.result.close();resolve(request.result);};
  request.onerror = () => reject(request.error);
});
open.catch(()=>{});

async function transaction(names, mode, action) {
  const db = await open;
  return new Promise((resolve,reject)=>{
    const tx = db.transaction(names,mode);
    let req;
    tx.oncomplete=()=>resolve(req?.result);
    tx.onabort=()=>reject(tx.error || new Error(tr('Storage update cancelled.')));
    try { req = action(...names.map(name=>tx.objectStore(name))); }
    catch (error) { tx.abort(); reject(error); }
  });
}

const read = (table, key) => transaction([table],'readonly',s=>key===undefined?s.getAll():s.get(key));

export const days = async () => (await read('days')).sort((a,b)=>b.date.localeCompare(a.date)||b.start-a.start);
export const sessionById = id => read('tracks', id);
export const allSessions = () => read('tracks');
export const deleteSession = id => transaction(['days','tracks','vitals'],'readwrite',(days,tracks,vitals)=>{
  days.delete(id);tracks.delete(id);vitals.delete(heartRange(id));
});

export function putSessions(sessions, {merge=false, finish=false}={}) {
  const names = finish?['days','tracks','recording','fixes']:['days','tracks'];
  return transaction(names,'readwrite',(days, tracks, rec, fixes)=>{
    for (const session of sessions) {
      const { points, ...summary } = session;
      if (merge) { days.add(summary); tracks.add(session); }
      else { days.put(summary); tracks.put(session); }
    }
    if (finish) {rec.clear(); fixes.clear();}
  });
}

export const draft = async () => transaction(['recording','fixes'],'readonly',(recording,fixes)=>{
  const holder = {};
  const descriptor = recording.get(0), samples = fixes.getAll();
  descriptor.onsuccess=()=>{ holder.result={meta:descriptor.result,points:[]}; };
  samples.onsuccess=()=>{holder.result.points=samples.result;};
  return holder;
});
export const saveDraft = meta => transaction(['recording'],'readwrite',s=>s.put(meta,0));
export const appendFix = point => transaction(['fixes'],'readwrite',s=>s.put(point));
export const discardDraft = () => transaction(['recording','fixes'],'readwrite',(rec,fixes)=>{
  rec.clear(); fixes.clear();
});

export function uid() {
  const v=crypto.getRandomValues(new Uint32Array(4));
  return [...v].map(x=>x.toString(16).padStart(8,'0')).join('');
}

export const readFriendState = () => read('friends','device');
export const saveFriendState = state => transaction(['friends'],'readwrite',f=>f.put(state,'device'));
export const readSetting = key=>read('settings',key);
export const saveSetting = (key,value)=>transaction(['settings'],'readwrite',s=>s.put(value,key));
export const readPack = key=>read('offline',key);
export const setPack = (key,value)=>transaction(['offline'],'readwrite',s=>value==null?s.delete(key):s.put(value,key));
export const packKeys = ()=>transaction(['offline'],'readonly',s=>s.getAllKeys());

// The metadata index and the validated pixels change in one transaction.
// An interrupted or failed refresh leaves the previous pack in place.
export function storeTerrain(id,pack,index){
  return transaction(['offline','settings'],'readwrite',(offline,settings)=>{
    const key='terrain-'+id;
    if(pack)offline.put(pack,key);else offline.delete(key);
    settings.put(index,'terrain-index');
  });
}

// Guard a pull against edits made after the last network request began.
// IndexedDB serializes this read and its matching write across tabs.
export async function installRemote(kind,id,before,after){
  let installed=false,places;
  await transaction(kind==='day'?['tracks','days','vitals']:['settings'],'readwrite',(primary,days,vitals)=>{
    const req=primary.get(kind==='day'?id:'places');
    req.onsuccess=()=>{
      const list=kind==='place'?req.result||[]:null;
      const current=list?list.find(x=>x.id===id&&!x.owner):req.result;
      if(JSON.stringify(current||null)!==JSON.stringify(before||null))return;
      if(list){
        places=list.filter(x=>x.id!==id);
        if(after)places.unshift(after);
        if(places.length>3000||places.reduce((s,x)=>s+x.points.length,0)>1200000)return;
        primary.put(places,'places');
      }else if(after){
        const {points,...summary}=after;
        primary.put(after);days.put(summary);
      }else{primary.delete(id);days.delete(id);vitals.delete(heartRange(id));}
      installed=true;
    };
  });
  return {installed,places};
}

export const retryFixes=points=>transaction(['fixes'],'readwrite',s=>{
  for(const p of points)s.put(p);
});

// Independently keyed recordings prevent health data from entering the
// portable logbook, map library, friend snapshots or cloud reconciliation.
const heartRange=id=>IDBKeyRange.bound([id,0],[id,Number.MAX_SAFE_INTEGER]);
export const heartSamples=id=>transaction(['vitals'],'readonly',s=>s.getAll(heartRange(id)));
export const addHeart=(ride,values)=>transaction(['vitals'],'readwrite',s=>{
  for(const {t,bpm,source} of values)s.put({ride,t,bpm,source});
});
export const removeHeart=id=>transaction(['vitals'],'readwrite',s=>s.delete(heartRange(id)));

// Commit the paired Watch day and local measurements together. Reject an
// already saved ID instead of overwriting edits after a duplicate delivery.
export async function installWatchDay(day,samples,expected=null){
  let installed=false;
  await transaction(['days','tracks','vitals'],'readwrite',(days,tracks,heart)=>{
    const read=tracks.get(day.id);
    read.onsuccess=()=>{
      // A download can finish while the review is open. Do not lose edits.
      const current=read.result??null;
      if(JSON.stringify(current)!==JSON.stringify(expected))return;
      const {points,...index}=day;
      days.put(index);tracks.put(day);heart.delete(heartRange(day.id));
      for(const {t,bpm} of samples)heart.put({ride:day.id,t,bpm,source:'watch'});
      installed=true;
    };
  });
  if(!installed)throw new Error(tr('Recording changed. Reopen OpenSlopes.'));
}

// The day metadata, tracks and selected local collections commit together.
// Read the latest collections inside this transaction to preserve other tabs.
export async function importLibrary(sessions,merges={}){
  const saved={};
  let problem;
  try{
    await transaction(['days','tracks','settings'],'readwrite',(days,tracks,settings)=>{
      for(const day of sessions){
        const {points,...index}=day;
        days.add(index);tracks.add(day);
      }
      for(const key of ['places','trips']){
        if(!merges[key])continue;
        const request=settings.get(key);
        request.onsuccess=()=>{
          if(problem)return;
          try{
            saved[key]=merges[key](request.result);
            settings.put(saved[key],key);
          }catch(error){problem=error;settings.transaction.abort();}
        };
      }
    });
  }catch(e){throw problem||e;}
  return saved;
}
