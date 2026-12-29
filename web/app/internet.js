import { tr } from './locale.js';
// An invitation is a configuration string, never a URL to navigate to.
// The group credential goes only in the Authorization header.
export function parseInvite(raw) {
  const value=String(raw).trim();
  const match=/^(https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?)\/?#([A-Za-z0-9_-]{43})$/.exec(value);
  let address;
  if(match) {
    try {address=new URL(match[1]);} catch { /* Explain the invite format below. */ }
  }
  if(!address || address.hostname.length>253 ||
      (address.protocol!=='https:' && address.hostname!=='127.0.0.1'))
    throw new Error(tr('Paste the complete HTTPS invite, including the private key after #.'));
  return {origin:address.origin,token:match[2]};
}

export const UNREACHABLE='Relay unreachable. Retrying when you’re online.';
export const REFUSED='Relay access denied. Check your group invite.';
export const INCOMPATIBLE='This address is not an OpenSlopes relay. Check the invite.';

async function webRequest({origin,token},batch) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try {
    const response=await fetch(origin+'/v1/sync',{
      method:'POST',body:JSON.stringify(batch),credentials:'omit',cache:'no-store',
      redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token}
    });
    if(!response.ok) return {status:response.status};
    if(!response.headers.get('Content-Type')?.startsWith('application/json')) return {status:404};
    const reader=response.body.getReader(), decoder=new TextDecoder();
    let raw='',bytes=0;
    for(;;) {
      const {done,value}=await reader.read();
      if(done) break;
      bytes+=value.length;
      if(bytes>20480) {controller.abort();return {status:413};}
      raw+=decoder.decode(value,{stream:true});
    }
    return {status:200,raw:raw+decoder.decode()};
  } finally {clearTimeout(timer);}
}

export async function exchange(config,batch,bridge) {
  let response;
  try {
    response=await (bridge?bridge('relayExchange',{config,batch}):webRequest(config,batch));
  } catch {throw new Error(tr(UNREACHABLE));}
  if ([401,403].includes(response?.status)) throw new Error(tr(REFUSED));
  if ([404,413].includes(response?.status)) throw new Error(tr(INCOMPATIBLE));
  if (response?.status!==200) throw new Error(tr(UNREACHABLE));
  let result;
  try {result=JSON.parse(response.raw);} catch {throw new Error(tr(INCOMPATIBLE));}
  if(result?.version!==1 || !Array.isArray(result.items) || result.items.length>12 ||
      !Array.isArray(result.stored) || result.stored.length>24 ||
      !result.stored.every(s=>batch.write.some(item=>item.slot===s)))
    throw new Error(tr(INCOMPATIBLE));
  return result;
}

// Serialize changes per device. A removal during a request gets another turn
// immediately. An old request can never unlock a new configuration.
export class InternetRelay {
  constructor({config,mesh,recorder,bridge,changed,beforeSend}) {
    Object.assign(this,{config,mesh,recorder,bridge,changed,beforeSend});
    this.next=0;
    this.last=0;
    this.error='';
  }
  get host() {return this.config?new URL(this.config.origin).host:'';}
  get liveRide() {return this.recorder.paused?null:this.recorder.meta?.id;}
  get busy() {return !!this.request;}
  async verify(invite) {
    const config=parseInvite(invite);
    await exchange(config,{read:[],write:[]},this.bridge);
    return config;
  }
  set(config) {
    this.config=config;
    this.last=config?Date.now():0;
    this.error='';
    this.next=0;
    this.rerun=false;
  }
  async plan() {
    if(!this.bridge) return;
    const plan=this.config && this.mesh.internetPlan(this.liveRide);
    if(!plan && !this.planned) return;
    this.planned=!!plan;
    const ready=await this.bridge('relayPlan',{plan,config:plan?this.config:null});
    if(ready===false) throw new Error(tr('Locked sharing is unavailable.'));
  }
  sync(force=false) {
    if(!this.config || (!this.mesh.friends.length && !this.mesh.withdrawals.length)) return;
    if(this.request) {
      if(force) this.rerun=true;
      return this.request;
    }
    if(!force && Date.now()<this.next) return;
    this.request=this.run().finally(()=>{
      this.request=null;
      if(this.rerun) {this.rerun=false;return this.sync(true);}
    });
    return this.request;
  }
  async run() {
    const {mesh,config}=this;
    const ride=this.liveRide;
    let changed=false;
    try {
      if(ride&&this.beforeSend)await this.beforeSend();
      if(this.config!==config||this.liveRide!==ride)return;
      const batch=mesh.internetBatch(ride?this.recorder.points.at(-1):null,ride);
      const result=await exchange(config,batch,this.bridge);
      if(this.config!==config) return;
      changed=mesh.acknowledge(batch,result.stored);
      if(mesh.acceptInternet(result.items)) changed=true;
      this.last=Date.now();
      this.error=result.stored.length<batch.write.length?tr('Update declined. Check your phone’s clock.'):'';
    } catch (e) {
      if(this.config!==config) return;
      this.error=e.message;
    }
    this.next=Date.now()+(this.error?30000:18000);
    this.changed(changed);
  }
  async disconnect() {
    for(const f of this.mesh.friends)
      if(f.online || f.publishedUntil) this.mesh.stopPosition(f);
    await this.plan();
    // Try to deliver final withdrawals. Forgetting the group always deletes
    // the local credential, even without a connection.
    if(this.mesh.withdrawals.length) await this.sync(true);
    const pending=!!this.mesh.withdrawals.length;
    this.mesh.withdrawals=[];
    this.set(null);
    return pending;
  }
}
