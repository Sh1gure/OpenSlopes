import { tr } from './locale.js';
import {Locker,makeKeys,reconciliation,localKey,validKey,identify} from './locker.js';
import {parseInvite} from './internet.js';
import {serverCall} from './resource.js';
import {geometry} from './geo.js';
import {prepare} from './transfer.js';
import {saveArchive} from './save-archive.js';
import {dateKey} from './ui.js';

const reason={
  expiredSession:'Sign in again. Your local data is still here.',
  invalidCredentials:'Check your email and password or recovery code.',
  invalidEmail:'Enter a valid email address.',
  passwordLength:'Use a password of at least 15 characters.',
  invalidCode:'Check the confirmation code or request a new one.',
  registrationFailed:'Unable to register this address. Check the email or sign in.',
  capacity:'Backup storage is full. Export your library or free some space.',
  slowDown:'Too many attempts. Please wait before trying again.',
  alreadyInitialized:'Another device created a restore key. Sign in again to use it.',
  conflict:'This copy changed during sync. Refresh and review the new version.'
};
export async function accountCall(config,route,request){
  try{return await serverCall(config,route,request);}
  catch(e){
    if(Object.hasOwn(reason,e.reason))e.message=tr(reason[e.reason]);
    else if(e.status===404)e.message=tr('This server does not offer private backup. Check its address and setup.');
    throw e;
  }
}
function check(ok,msg=tr('The backup service returned an unexpected response.')){
  if(!ok)throw new Error(msg);
}
const auth=s=>({id:s.id,session:s.session});
const blank=()=>({auto:false,pull:false,erase:false,future:false,selected:{},index:{},last:0,bytes:0,limit:0});
const itemKey=(kind,item)=>localKey(kind,item.id);
const unpack=key=>{const [kind,id]=key.split(':');check(identify(kind,id));return {kind,id};};
const clean=(kind,v)=>{
  if(!v)return null;
  if(kind==='place'){
    check(!v.owner&&identify(kind,v.id));
    return {...geometry(v),id:v.id,updated:Number.isSafeInteger(v.updated)?v.updated:0};
  }
  // Health data, partner IDs, credentials, permissions and unsaved recordings
  // are not part of this archive, including when restoring legacy sessions.
  return prepare({...v,riders:[]});
};

export class Cloud{
  constructor(c){this.c=c;this.localStamps=new Map();this.next=0;this.err='';this.version=0;this.failures=0;}
  get ready(){return !!(this.s?.keys&&this.s.proof);}
  get enabled(){return this.ready&&this.s.auto;}
  get conflicts(){return Object.keys(this.s?.selected||{}).filter(key=>this.s.selected[key].conflict);}
  get pending(){return Object.values(this.s?.selected||{}).filter(x=>x.decision).length;}
  get label(){
    if(!this.s)return tr('Optional account · local by default');
    if(this.err)return this.err;
    if(!this.ready)return tr('Unlock device backup');
    if(this.conflicts.length)return this.conflicts.length+tr(' to review');
    return this.enabled?tr('Automatic backup on'):tr('Automatic backup off');
  }
  async init(){
    const saved=await this.c.db.readSetting('account');
    if(saved?.expires>Date.now()&&validKey(saved.id)&&validKey(saved.session)){
      saved.config=parseInvite(saved.config.origin+'#'+saved.config.token);
      this.s={...blank(),...saved};
      if(this.ready)this.lock=new Locker(this.s.id,this.s.keys);
    }else if(saved)await this.clear();
    const wake=()=>{if(!document.hidden){this.next=0;this.tick();}};
    document.addEventListener('visibilitychange',wake);window.addEventListener('online',wake);
    this.timer=setInterval(()=>this.tick(),20000);
    this.schedule();
  }
  async clear(){
    this.version++;this.localStamps.clear();this.s=null;this.lock=null;this.err='';this.failures=0;
    this.setup=null;this.rawKey=null;
    clearTimeout(this.soon);await this.c.db.saveSetting('account',null);
  }
  async save(){
    const s=this.s;
    if(!s)return;
    await this.c.db.saveSetting('account',s.remember?s:null);
  }
  async authenticate(config,msg){
    const value=await accountCall(config,'account',msg);
    if(msg.op==='recover')return value;
    check(validKey(value.id)&&validKey(value.session)&&value.expires>Date.now()&&typeof value.email==='string');
    this.version++;this.localStamps.clear();
    this.s={...blank(),...auth(value),email:value.email,expires:value.expires,remember:!!msg.remember,
      config,proof:value.proof,emailCodes:!!this.setup?.emailCodes};
    this.err='';this.lock=null;
    await this.save();return value;
  }
  async manage(values){
    await this.request;
    const s=this.s;if(!s)throw new Error(tr('Sign in first.'));
    const reply=await accountCall(s.config,'account',{...auth(s),remember:s.remember,...values});
    if(values.op==='delete'||values.op==='logout')await this.clear();
    else{
      check(reply.id===s.id&&validKey(reply.session));
      Object.assign(s,{session:reply.session,expires:reply.expires,email:reply.email});await this.save();
    }
    return reply;
  }
  async unlock(key){
    const s=this.s,keys=await makeKeys(s.id,key),lock=new Locker(s.id,keys);
    if(s.proof)await lock.verify(s.proof);
    else{
      const proof=await lock.proof();
      await accountCall(s.config,'account',{...auth(s),op:'init',proof});
      s.proof=proof;
    }
    this.lock=lock;s.keys=keys;this.rawKey=null;
    await this.save();await this.sync();
  }
  async call(msg){
    const s=this.s;
    if(!s||s.expires<=Date.now())throw new Error(tr(reason.expiredSession));
    const result=await accountCall(s.config,'vault',{...auth(s),...msg});
    check(s===this.s,tr('Your session changed. Sign in again.'));
    return result;
  }
  async catalog(){
    const data=await this.call({op:'list'}),index={};
    check(Array.isArray(data.rows)&&data.rows.length<=5000&&Number.isSafeInteger(data.bytes)&&Number.isSafeInteger(data.limit));
    for(const row of data.rows){
      const v=await this.lock.header(row);
      check(!index[v.key]);index[v.key]=v;
    }
    Object.assign(this.s,{index,bytes:data.bytes,limit:data.limit});
    return index;
  }
  local(){
    return [
      ...this.c.items.map(d=>({kind:'day',key:itemKey('day',d),label:d.title,date:d.date})),
      ...this.c.library.own().map(d=>({kind:'place',key:itemKey('place',d),label:d.name,date:''}))
    ];
  }
  async get(key){
    const {kind,id}=unpack(key);
    const item=kind==='day'?await this.c.db.sessionById(id):this.c.library.own().find(p=>p.id===id);
    return item||null;
  }
  async localDigest(key,value){
    return this.lock.fingerprint(clean(unpack(key).kind,value));
  }
  async remote(entry){
    const result=await this.call({op:'get',slot:entry.slot,rev:entry.rev});
    const item=await this.lock.read(entry,result);
    return clean(entry.kind,item);
  }
  schedule(){
    if(!this.enabled)return;
    clearTimeout(this.soon);
    this.soon=setTimeout(()=>{this.next=0;this.tick();},1300);
  }
  tick(){
    if(this.s&&this.s.expires<=Date.now()){
      this.clear().then(()=>this.c.notify(tr('Backup session ended. Sign in to resume.'))).catch(()=>{});return;
    }
    if(this.enabled&&!this.request&&!document.hidden&&Date.now()>=this.next&&navigator.onLine!==false)this.sync();
  }
  async options(list,settings){
    await this.request;
    const s=this.s;
    for(const [key,chosen] of list){
      const old=s.selected[key];
      if(!old&&!chosen&&!s.index[key])continue;
      s.selected[key]={...old,active:chosen,conflict:false,decision:null};
    }
    Object.assign(s,settings);
    s.known=this.local().map(v=>v.key);
    await this.save();if(s.auto)await this.sync();
  }
  async resolve(key,action,expected,expectedLocal){
    await this.request;
    const s=this.s,{kind}=unpack(key);
    if(action==='keep'){
      s.selected[key]={active:false};await this.save();return;
    }
    const local=await this.lock.fingerprint(clean(kind,await this.get(key)));
    check(expected===(s.index[key]?.rev||0)&&local===expectedLocal,tr('This item changed. Review it again.'));
    s.selected[key]={...s.selected[key],active:true,conflict:false,decision:{action,rev:expected,local}};
    await this.save();return this.sync();
  }
  sync(){
    if(!this.ready)return;
    if(this.request)return this.request;
    if(navigator.onLine===false){this.err=tr('Offline. Updates are waiting on this device.');return;}
    const v=this.version;
    this.request=this.run(v).then(()=>{
      if(v!==this.version)return;
      this.err='';this.failures=0;this.next=Date.now()+90000;
    }).catch(async e=>{
      if(v!==this.version)return;
      if(e.reason==='expiredSession'){await this.clear();this.c.notify(reason.expiredSession);return;}
      this.err=e.message||tr('Backup unavailable.');
      this.next=Date.now()+Math.min(600000,15000*2**Math.min(6,this.failures++));
      await this.save().catch(()=>{});
    }).finally(()=>{this.request=null;});
    return this.request;
  }
  async run(v){
    const s=this.s,choices=s.selected,prior=this.conflicts.length;
    const index=await this.catalog();check(this.version===v);
    // Compare the small session index before opening a raw GPS track. A
    // restart or a changed local summary always causes a full verification.
    const days=new Map((await this.c.db.days()).map(d=>[d.id,d]));
    if(s.future){
      const known=new Set(s.known);
      for(const row of this.local())if(!known.has(row.key)&&!choices[row.key])choices[row.key]={active:true};
      s.known=this.local().map(x=>x.key);
    }
    if(s.pull)for(const item of Object.values(index))if(item.hash&&!choices[item.key])choices[item.key]={active:true};
    let localChanged=false,currentReplaced=false;
    try{
      for(const [key,pref] of Object.entries(choices)){
        if(!pref.active)continue;
        check(v===this.version);
        const {kind,id}=unpack(key),entry=index[key],rev=entry?.rev||0;
        const stamp=kind==='day'?JSON.stringify(days.get(id)||null):null;
        if(kind==='day'&&pref.hash&&pref.hash===entry?.hash&&pref.rev===rev&&!pref.decision&&!pref.conflict&&
          this.localStamps.get(key)===stamp)continue;
        const before=await this.get(key),local=clean(kind,before),hash=await this.lock.fingerprint(local);
        check(v===this.version);
        let op=reconciliation(hash,entry,pref,pref.decision);
        // Keep a remote copy by default when deleting a local item. Someone
        // with automatic removal enabled may still review remote deletions.
        if(op==='erase'&&!s.erase&&!pref.decision){pref.active=false;pref.conflict=false;continue;}
        if(op==='conflict'){
          pref.conflict=true;delete pref.decision;continue;
        }
        let current=hash;
        if(op==='pull'){
          const value=await this.remote(entry);check(this.version===v);
          const currentDay=kind==='day'&&this.c.session?.id===id;
          if(!pref.decision&&((currentDay&&document.querySelector('#editDay'))||
              (kind==='place'&&(this.c.library.draft?.item?.id===id||document.querySelector('#geoTitle'))))){
            pref.conflict=true;continue;
          }
          if(kind==='day'&&before)value.riders=before.riders||[];
          const applied=await this.c.db.installRemote(kind,id,before,value);
          if(!applied.installed){pref.conflict=true;delete pref.decision;continue;}
          if(currentDay)currentReplaced=true;
          if(applied.places){this.c.library.list=applied.places;this.c.map.schedule();}
          current=await this.lock.fingerprint(clean(kind,value));localChanged=true;
        }
        if(op==='erase'||op==='push'){
          const payload=await this.lock.prepare(kind,id,rev,op==='erase'?null:local);
          check(v===this.version);
          const row=await this.call(payload);check(row.slot===payload.slot&&row.rev===rev+1&&row.head===payload.head);
          index[key]=await this.lock.header(row);
          s.bytes+=row.bytes-(entry?.bytes||0);
          current=op==='erase'?null:hash;
        }
        choices[key]={active:op!=='erase'&&!!current,rev:index[key]?.rev||0,hash:current};
        if(kind==='day'){
          if(op==='pull')this.localStamps.delete(key);
          else this.localStamps.set(key,stamp);
        }
        if(op!=='same')await this.save();
      }
      s.last=Date.now();
      if(this.conflicts.length>prior)this.c.notify(tr('Backup has conflicting edits. Review them in Settings.'));
    }finally{
      if(v===this.version)await this.save();
      if(localChanged){
        this.c.social?.queue();
        await this.c.reload();
        if(['stats','logbook'].includes(this.c.view))this.c.showLibrary(this.c.view);
        if(currentReplaced&&this.c.view==='detail'&&this.c.session&&!document.querySelector('#editDay')){
          const d=await this.c.db.sessionById(this.c.session.id);
          if(this.c.view==='detail'&&d?.id===this.c.session?.id)await this.c.detail(d);
        }
        this.c.notify(tr('Restored changes from your private backup.'));
      }
    }
  }
  async export(){
    await this.request;
    const index=await this.catalog(),account=this.s,source=this;
    async function* rows(){
      for(const row of Object.values(index))if(row.hash){
        check(source.s===account,tr('Your session changed. Sign in again.'));
        yield [row.kind==='day'?'sessions':'places',await source.remote(row)];
      }
    }
    return saveArchive('OpenSlopes-device-backup-'+dateKey(),rows());
  }
}
