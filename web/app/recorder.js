import { tr } from './locale.js';
import { accepts } from './analysis.js';
import { appendFix, retryFixes, saveDraft, discardDraft, draft, uid } from './storage.js';

const ios = window.webkit?.messageHandlers?.openSlopes;
const android = window.OpenSlopes;
export const native = !!(ios || android);
if (ios) window.readBundledMap=name=>call('mapAsset',{name});
const callbacks = new Map();
let serial = 0;
window.onSlopesResponse = (id, value, error) => {
  const callback=callbacks.get(id);
  if (!callback) return;
  callbacks.delete(id);
  if (error) callback.reject(Object.assign(new Error(tr(error)),{nativeReason:error}));
  else callback.resolve(value);
};
export function call(op,body={}) {
  return new Promise((resolve,reject)=>{
    const id=++serial;
    const message = {...body,id,op};
    callbacks.set(id,{resolve,reject});
    try {
      if (ios) ios.postMessage(message);
      else android.postMessage(JSON.stringify(message));
    } catch (error) {callbacks.delete(id);reject(error);}
  });
}

export async function download(filename,text,mime) {
  if (native) return call('export',{filename,text,mime});
  const url=URL.createObjectURL(new Blob([text],{type:mime}));
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),20000);
}

const options={ enableHighAccuracy:true,maximumAge:0,timeout:25000 };
function fromBrowser(position) {
  const {latitude:lat,longitude:lon,accuracy:acc,altitude,altitudeAccuracy,speed:v,heading}=position.coords;
  const z = altitudeAccuracy!=null && altitudeAccuracy>75 ? null : altitude;
  return {lat,lon,t:Math.round(position.timestamp),acc,z,v,heading};
}
function positioningError(error) {
  if (error.code===1) return tr('Location access is off. Allow precise location for OpenSlopes, then try again.');
  if (error.code===3) return tr('Still looking for GPS. Move to a spot with a clear view of the sky.');
  return tr('GPS is unavailable. Check location services and try again.');
}
function geo() {
  if (!isSecureContext || !navigator.geolocation) throw new Error(tr('GPS needs a secure connection. Open OpenSlopes over HTTPS or localhost.'));
  return navigator.geolocation;
}
export async function locate() {
  if (native) return call('locate');
  const pos = await new Promise((ok,fail)=>geo().getCurrentPosition(ok,err=>fail(new Error(positioningError(err))),options));
  return fromBrowser(pos);
}

export class Recorder {
  constructor(changed, warning) {
    this.changed=changed;
    this.warning=warning;
    this.meta=null;
    this.points=[];
    this.rawCount=0;
    this.error='';
    this.needBreak=false;
    this.subscription=0;
    this.queue=Promise.resolve();
    const refresh=()=>{
      if (!document.hidden && this.meta && !this.changing) {
        if (native) this.poll();
        else if (!this.paused) this.awake();
      }
    };
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('openslopesresume',refresh);
    this.tick=setInterval(()=>{
      if (!document.hidden && this.meta && !this.changing && native) this.poll();
    },1800);
  }
  get paused() { return !!this.meta?.pausedAt; }
  elapsed(now=Date.now()) {
    if (!this.meta) return 0;
    return Math.max(0, ((this.meta.pausedAt||now)-this.meta.start-this.meta.pausedMs)/1000);
  }
  async lock() {
    if (native || this.unlock || !navigator.locks) return;
    await new Promise((ok,fail)=>{
      navigator.locks.request('openslopes-gps',{ifAvailable:true},lock=>{
        if (!lock) return fail(new Error(tr('A different tab is recording. Return to that tab to finish the day.')));
        return new Promise(release=>{ this.unlock=release;ok(); });
      }).catch(fail);
    });
  }
  async recover() {
    if (native) {
      await this.poll(true);
    } else {
      const current=await draft();
      if (!current.meta) return;
      await this.lock();
      this.meta=current.meta;
      this.points=current.points;
      if (!this.paused) {
        this.meta.pausedAt = this.points.at(-1)?.t || this.meta.start;
        await this.persistPause();
      }
    }
    if (this.meta) this.changed(true);
  }
  async poll(initial=false) {
    if (this.syncing) return this.syncing;
    this.syncing=(async()=>{
      try {
        let more;
        do {
          const info=await call('status',{since:this.rawCount});
          if (!info.meta) {
            if (initial&&info.error) this.warning(tr(info.error));
            if (this.meta) throw new Error(tr('Recording has stopped. Save the points already received.'));
            return;
          }
          if (this.meta && info.meta.id!==this.meta.id) throw new Error(tr('Recording changed. Reopen OpenSlopes.'));
          const oldStatus=this.paused,oldError=this.error;
          const changedSession=!!this.meta&&(oldStatus!==!!info.meta.pausedAt||
            (info.meta.resumedAt||0)!==(this.meta.resumedAt||0));
          this.meta=info.meta;
          this.error=info.error?tr(info.error):'';
          const fresh=info.points||[];
          this.rawCount+=fresh.length;
          for (const p of fresh) {
            if (p.break) this.needBreak=true;
            if (this.needBreak) p.break=true;
            if (accepts(this.points.at(-1),p)) {
              this.points.push(p);
              this.needBreak=false;
            }
          }
          if (info.more && !fresh.length) throw new Error(tr('Incomplete GPS data. Try finishing the day again.'));
          more=!!info.more;
          if (changedSession||!initial&&!more&&(fresh.length||oldError!==this.error)) this.changed(true);
        } while (more);
      } catch (error) {
        if (initial) throw error;
        this.error=error.message;
        this.changed(false);
      } finally { this.syncing=null; }
    })();
    return this.syncing;
  }
  async start(sport,areaId,settings={}) {
    if (this.meta) throw new Error(tr('Finish your current recording first.'));
    const meta={id:uid(),start:Date.now(),sport,areaId,units:settings.units==='imperial'?'imperial':'metric',cat:!!settings.cat,remind:!!settings.remind,drive:settings.drive!==false,pausedAt:0,pausedMs:0};
    this.draftWarning=false;
    this.error='';this.points=[];this.rawCount=0;this.needBreak=false;this.unsaved=false;this.retryAt=0;
    try {
      if (native) this.meta=await call('start',{meta});
      else {
        geo();
        await this.lock();
        if ((await draft()).meta) throw new Error(tr('A recording was recovered. Reopen the app to continue it.'));
        await saveDraft(meta);
        this.meta=meta;
        try{this.watch();}
        catch(error){
          this.stopWatch();this.meta=null;
          await discardDraft();
          throw error;
        }
      }
    } catch(error) {
      this.release();
      throw error;
    }
  }
  watch() {
    this.awake();
    const token=++this.subscription;
    this.watchId=geo().watchPosition(position=>{
      if (token!==this.subscription || !this.meta || this.paused) return;
      const p=fromBrowser(position);
      if (p.t < this.meta.start-1500) return;
      if (this.needBreak) p.break=true;
      if (!accepts(this.points.at(-1),p)) {
        if (p.acc>60) {
          this.error=tr('Weak signal. Waiting for a more precise fix.');
          this.changed(false);
        }
        return;
      }
      this.needBreak=false;
      this.error='';
      this.points.push(p);
      const index=this.points.length-1;
      this.queue=this.queue.then(async()=>{
        if(this.unsaved){
          if(Date.now()>=this.retryAt){
            this.retryAt=Date.now()+15000;
            await retryFixes(this.points.slice(this.firstPending,index+1));
            this.unsaved=false;this.changed(false);
          }
        }else await appendFix(p);
      }).catch(()=>{
        if(!this.unsaved){
          this.unsaved=true;this.firstPending=index;this.retryAt=Date.now()+15000;
          this.warning(tr('Storage is full. Save a GPX safety copy before closing the app.'));
          this.changed(false);
        }
      });
      this.changed(true);
    },async error=>{
      if(token!==this.subscription||!this.meta||this.paused)return;
      this.error=positioningError(error);
      if (error.code===1 && this.meta && !this.paused) {
        try { await this.pause(); } catch { this.stopWatch(); }
      }
      this.changed(false);
    },options);
  }
  async awake() {
    try {
      if (!this.wake || this.wake.released) {
        const lease=await navigator.wakeLock?.request('screen');
        if (!this.meta || this.paused) await lease?.release();
        else this.wake=lease;
      }
    } catch { /* The recording UI also asks web users to keep the screen awake. */ }
  }
  stopWatch() {
    this.subscription++;
    if (this.watchId!=null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId=null;
    this.wake?.release().catch(()=>{});
    this.wake=null;
  }
  async persistPause(){
    try{await saveDraft(this.meta);this.draftWarning=false;}
    catch{
      // Pausing always stops GPS and withdraws sharing, even with no space.
      // An older on-disk draft is also reopened in the paused state.
      this.draftWarning=true;
    }
  }
  async pause() {
    if (!this.meta) return;
    if (native) {
      // Drain the native journal after the phone has stopped writing. If a
      // batch fails, a second finish retries it before saving or deleting.
      this.changing=true;
      try {
        await this.syncing;
        if (!this.paused) {
          const meta=await call('pause');
          if (meta?.id!==this.meta.id || !meta.pausedAt) throw new Error(tr('Could not pause this recording.'));
          this.meta=meta;
        }
        await this.poll(true);
      } finally {
        this.changing=false;
        this.changed(true);
      }
    } else {
      if (this.paused) return;
      this.meta.pausedAt=Date.now();
      this.stopWatch();
      await this.queue;
      if(this.unsaved){
        try{await retryFixes(this.points.slice(this.firstPending));this.unsaved=false;}catch{}
      }
      await this.persistPause();
      this.changed(false);
    }
  }
  async resume() {
    if (!this.paused) return;
    this.error='';
    if (native) {
      this.changing=true;
      try{await this.syncing;this.meta=await call('resume');}
      finally{this.changing=false;}
    }
    else {
      geo();
      // Keep GPS, pulse sampling and position sharing paused until the
      // transition is durable. A failed write must leave Resume usable.
      const prior=this.meta,resumedAt=Date.now();
      const next={...prior,resumedAt,pausedAt:0,pausedMs:prior.pausedMs+Math.max(0,resumedAt-prior.pausedAt)};
      try{await saveDraft(next);}
      catch{
        this.draftWarning=true;
        this.warning(tr('Still paused. Free up storage, then try again.'));
        this.changed(false);
        return;
      }
      this.draftWarning=false;
      this.meta=next;
      this.needBreak=true;
      try{this.watch();}
      catch(error){
        this.stopWatch();this.meta=prior;
        await this.persistPause();
        throw error;
      }
    }
    this.changed(false);
  }
  release() {
    this.stopWatch();
    this.unlock?.();
    this.unlock=null;
  }
  async clear(saved=false) {
    if (!this.paused) await this.pause();
    if (native) {
      this.changing=true;
      try{await this.syncing;await call('discard',{sessionId:this.meta.id});}
      finally{this.changing=false;}
    }
    else if (!saved) await discardDraft();
    this.release();
    this.meta=null;this.points=[];this.rawCount=0;this.error='';this.unsaved=false;this.draftWarning=false;
  }
}
