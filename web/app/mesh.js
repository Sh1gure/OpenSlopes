import { tr } from './locale.js';
// Application-level store-and-forward. The radio carries ciphertext only.
// All encryption, key agreement, authentication and random numbers use NaCl.
import nacl from 'tweetnacl';

export const WIRE_LIMIT=24576;
export const CONTACT_LIMIT=12;
export const DAY=86400000;
export const LIVE_AGE=120000;
export const PIN_AGE=3600000;
const RELAY_LIFETIME=6*3600000, HOPS=2, CLOCK_LEEWAY=60000;
const encoder=new TextEncoder(), decoder=new TextDecoder();
const b64=data=>btoa(String.fromCharCode(...data)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
function un64(str) {
  if(typeof str!=='string' || /[^A-Za-z0-9_-]/.test(str)) throw new Error(tr('Invalid encoded data'));
  return Uint8Array.from(atob(str.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0));
}
const digest=val=>b64(nacl.hash(encoder.encode(JSON.stringify(val))).slice(0,20));
const idOf=key=>'OS1-'+b64(key)+'-'+b64(nacl.hash(key).slice(0,4));

export function parseId(id) {
  try {
    const key=un64(id.slice(4,47));
    if (key.length===32 && id===idOf(key)) return key;
  } catch { /* Offer the same correction for malformed and mistyped codes. */ }
  throw new Error(tr('Use a complete OpenSlopes ID. Scan the QR or copy it again.'));
}

function encrypt(value,shared) {
  const nonce=nacl.randomBytes(nacl.box.nonceLength);
  const bytes=nacl.box.after(encoder.encode(JSON.stringify(value)),nonce,shared);
  return b64(nonce)+b64(bytes);
}
function decrypt(box,shared) {
  if (typeof box!=='string' || box.length<56 || box.length>2500) return null;
  try {
    const raw=nacl.box.open.after(un64(box.slice(32)),un64(box.slice(0,32)),shared);
    return raw && JSON.parse(decoder.decode(raw));
  } catch { return null; }
}

// The allowlist prevents a GPS array, user-written title, note, or identifier
// from leaking into a summary, even when the underlying day schema changes.
export function summaries(days) {
  return days.slice(0,3).map(({date,areaId,sport,summary:s})=>[
    date,/^[a-f0-9]{10}$/.test(areaId)?areaId:'',sport==='snowboard'?1:0,s.runs,Math.round(s.distance),
    Math.round(s.vertical),Math.round(s.top*10),Math.round(s.moving)
  ]);
}
export function validSummaries(rows) {
  return Array.isArray(rows) && rows.length<=3 && rows.every(r=>Array.isArray(r) && r.length===8 &&
    typeof r[0]==='string' && /^\d{4}-\d\d-\d\d$/.test(r[0]) &&
    typeof r[1]==='string' && /^(?:[0-9a-f]{10})?$/.test(r[1]) &&
    (r[2]===0||r[2]===1) && r.slice(3).every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e8));
}
const fresh=(t,now,age)=>Number.isSafeInteger(t) && now-t<age && t<=now+CLOCK_LEEWAY;
export const validPin=(loc,now=Date.now())=>Array.isArray(loc) && loc.length===4 &&
  fresh(loc[0],now,PIN_AGE) && loc.every(Number.isFinite) && Math.abs(loc[1])<=90 &&
  Math.abs(loc[2])<=180 && loc[3]>=0 && loc[3]<=60;
export const recentLocation=(loc,now=Date.now())=>validPin(loc,now) && now-loc[0]<LIVE_AGE;

export function tempActive(f,now=Date.now()){
  return !f.temp||f.temp.begins<=now&&now<f.temp.expires;
}
export function shareRows(f,rows,now=Date.now()){
  if(!tempActive(f,now))return [];
  if(f.temp)rows=rows.filter(([date,id])=>f.temp.start<=date&&date<=f.temp.end&&f.temp.areas.includes(id));
  // Existing v1 peers can exchange individual top speeds. New connections
  // require explicit inclusion. Season rankings have separate permissions.
  return f.daySpeed===false?rows.map(r=>r.map((v,i)=>i===6?0:v)):rows;
}
function location(fix,now) {
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return null;
  const p=[Math.round(fix.t),+fix.lat.toFixed(5),+fix.lon.toFixed(5),Math.round(fix.acc??60)];
  return validPin(p,now)?p:null;
}

// Each direction has a separate opaque mailbox. Only someone holding the
// pair's shared key can derive it from two public IDs.
function slot(from,to,key) {
  return b64(nacl.hash(encoder.encode(JSON.stringify(['OpenSlopes/pin/v1',from,to,b64(key)]))).slice(0,32));
}
function setPin(friend,t,pin,now) {
  if (!fresh(t,now,PIN_AGE) || t<=(friend.pinVersion||0)) return false;
  if (pin!==null && (!validPin(pin,now) || t!==pin[0])) return false;
  friend.pinVersion=t;
  friend.position=pin;
  return true;
}

export class FriendMesh {
  constructor(state={}) {
    const pair = state.key ? nacl.box.keyPair.fromSecretKey(un64(state.key)) : nacl.box.keyPair();
    this.secret=pair.secretKey;
    this.id=idOf(pair.publicKey);
    // Keep at most one received fix per contact. Neither the per-ride grants
    // nor the relay credential may leak through a day export or sync file.
    const pins=new Map(state.pins||[]);
    this.friends=(state.friends||[]).map(f=>{
      const p=pins.get(f.id);
      return {...f,position:validPin(p) && p[0]===f.pinVersion?p:null};
    });
    this.withdrawals=state.withdrawals||[];
    this.relay=!!state.relay;
    this.queue=state.queue||[];
    this.seen=state.seen||[];
    this.keys=new Map();
    this.here=null;this.expired=state.expired||0;
    this.postcards=new Map();
    this.outTime=Math.min(state.outTime||0,Date.now()+CLOCK_LEEWAY);
  }
  exportState(now=Date.now()) {
    // Device storage only. An app restart never resumes sending GPS fixes.
    return {key:b64(this.secret),friends:this.friends.map(({position,until,ride,online,since,grantedAt,beacon,matchedAt,...rest})=>rest),
      pins:this.friends.filter(f=>validPin(f.position,now)).map(f=>[f.id,f.position]),
      withdrawals:this.withdrawals,relay:this.relay,queue:this.queue,seen:this.seen,outTime:this.outTime,expired:this.expired};
  }
  // A locked phone needs enough information to refresh individual envelopes.
  // Do not copy the identity secret, contact names, track, titles or notes into
  // the native worker. It lives only for the current foreground recording.
  recordingPlan(days,ride) {
    if (!ride || !this.friends.length) return null;
    return {
      id:this.id,ride,rows:this.friends.some(f=>f.share&&!f.temp)?summaries(days):[],
      friends:this.friends.map(f=>({
        id:f.id,share:f.share&&!f.temp,daySpeed:f.daySpeed,version:f.version,lastDirect:f.lastDirect,
        ride:!f.same&&!f.temp&&f.ride===ride?ride:null,until:!f.same&&!f.temp&&f.ride===ride?f.until:0,since:f.since,
        stoppedAt:f.stoppedAt,sentAt:f.sentAt
      })),
      keys:this.friends.map(f=>[f.id,b64(this.key(f.id))]),
      postcards:[...this.postcards].filter(([id])=>!this.get(id)?.temp),relay:this.relay,queue:this.queue,seen:this.seen,outTime:this.outTime
    };
  }
  internetPlan(ride,now=Date.now()) {
    if (!ride) return null;
    const friends=this.friends.filter(f=>!f.same&&!f.temp&&f.online && f.ride===ride && f.until>now)
      .map(({id,until,since,sentAt})=>({id,ride,until,since,sentAt,online:true}));
    if (!friends.length) return null;
    return {id:this.id,ride,friends,keys:friends.map(f=>[f.id,b64(this.key(f.id))]),
      rows:[],queue:[],seen:[],outTime:0};
  }
  static forRecording(plan) {
    if (!plan?.ride || !validSummaries(plan.rows) || !plan.friends.length || plan.friends.length>CONTACT_LIMIT)
      throw new Error(tr('Invalid recording plan.'));
    const mesh=Object.create(FriendMesh.prototype);
    mesh.id=plan.id;
    mesh.friends=plan.friends;
    mesh.relay=!!plan.relay;
    mesh.keys=new Map(plan.keys.map(([id,value])=>[id,un64(value)]));
    mesh.postcards=new Map(plan.postcards);
    mesh.outTime=plan.outTime;
    mesh.queue=plan.queue;
    mesh.seen=plan.seen;
    mesh.withdrawals=[];
    return mesh;
  }
  get(id) { return this.friends.find(f=>f.id===id); }
  key(id) {
    if (!this.keys.has(id)) this.keys.set(id,nacl.box.before(parseId(id),this.secret));
    return this.keys.get(id);
  }
  add(id,name,share=false) {
    id=id.trim();
    parseId(id);
    if (!name.trim()) throw new Error(tr('Enter a nickname for this friend.'));
    if (id===this.id) throw new Error(tr('That’s your own ID. Ask your friend for theirs.'));
    if (this.get(id)) throw new Error(tr('This friend is already in your list.'));
    if (this.friends.length>=CONTACT_LIMIT) throw new Error(tr('Each group supports up to 12 friends.'));
    const f={id,name:name.trim().slice(0,36),share:!!share,days:[],lastDirect:0,version:0,position:null};
    this.friends.push(f);
    // A summary could have arrived while we were only carrying mail for
    // someone else. The next sync should recheck it against the new ID.
    this.seen=[];
    return f;
  }
  remove(id) {
    const friend=this.get(id);
    if (friend) this.stopPosition(friend);
    this.friends=this.friends.filter(f=>f.id!==id);
    this.keys.delete(id);this.postcards.delete(id);
    // Drop opaque mail too. We cannot inspect its intended recipient.
    this.queue=[];
  }
  setRelay(on) {
    this.relay=!!on;
    if (!on) { this.queue=[];this.seen=[];this.postcards.clear(); }
  }
  clearPin(f) {
    if (f.position) f.pinVersion=Math.max(f.pinVersion||0,f.position[0]);
    f.position=null;
  }
  // A resort check-in is coarse (catalog ID, GPS time, ride start). It
  // expires in memory, never enters forwarded mail and is not a GPS pin.
  presence(f,now){
    const p=this.here;
    if(!p||!f.broadcast||!tempActive(f,now)||!fresh(p[1],now,LIVE_AGE)||f.temp&&!f.temp.areas.includes(p[0]))return null;
    return p;
  }
  acceptPresence(f,beacon,t,now){
    if(!fresh(t,now,LIVE_AGE)||t<=(f.beaconTime||0))return false;
    if(beacon!==null&&(!Array.isArray(beacon)||beacon.length!==3||!fresh(beacon[1],now,LIVE_AGE)||
        !Number.isSafeInteger(beacon[2])||typeof beacon[0]!=='string'||!/^[a-f0-9]{10}$/.test(beacon[0])))return false;
    f.beacon=beacon;f.beaconTime=t;
    return true;
  }
  sameResort(f,now=Date.now()){
    const local=this.presence(f,now),remote=f.beacon;
    return !!(local&&remote&&fresh(remote[1],now,LIVE_AGE)&&local[0]===remote[0]);
  }
  permits(f,now,fix){
    if(!tempActive(f,now))return false;
    if(!f.same&&!f.temp)return true;
    // The local resort must have been checked for this exact fix.
    return this.sameResort(f,now)&&fix?.t===this.here[1];
  }
  grant(f,ride,online,fix,now=Date.now()) {
    if(!tempActive(f,now))throw new Error(tr('Trip sharing is only available during the trip.'));
    if((f.same||f.temp)&&!f.broadcast)throw new Error(tr('Enable resort check-ins to use same-resort sharing.'));
    const current=location(fix,now);
    delete f.matchedAt;
    f.ride=ride;f.grantedAt=now;
    f.until=Math.min(now+PIN_AGE,f.temp?.expires||Infinity);
    f.since=Math.max(recentLocation(current,now)?current[0]:now,(f.stoppedAt||0)+1);
    f.online=online;
    // This marker permits withdrawal after an interrupted recording. It is
    // deliberately insufficient to restart location sharing.
    if(online) f.publishedUntil=f.until+PIN_AGE;
  }
  stopPosition(f,now=Date.now()) {
    // A GPS clock can be slightly ahead of wall time. A withdrawal must
    // always supersede the latest fix that this sender authorized.
    f.stoppedAt=Math.max(now,(f.sentAt||0)+1,f.since||0);
    if (f.online || f.publishedUntil>now) {
      const clear=this.sealPin(f,null,f.stoppedAt);
      this.withdrawals=this.withdrawals.filter(row=>row.slot!==clear.slot).slice(-11);
      this.withdrawals.push(clear);
    }
    f.until=0;f.ride=null;f.since=0;f.online=false;
    delete f.publishedUntil;delete f.matchedAt;delete f.grantedAt;
  }
  // A Watch, Live Activity or notification can pause and resume the same
  // journal while the web view sleeps. That is still a new sharing decision.
  revokePastGrants(meta,now=Date.now()){
    let changed=false;
    for(const f of this.friends){
      if(!f.ride&&!f.until)continue;
      if(!meta||meta.pausedAt||meta.id!==f.ride||(meta.resumedAt||0)>(f.grantedAt||0)){
        this.stopPosition(f,now);changed=true;
      }
    }
    return changed;
  }
  stopPositions(now=Date.now()) {
    for (const f of this.friends) if (f.ride || f.until) this.stopPosition(f,now);
  }
  sealPin(f,pin,t) {
    const key=this.key(f.id);
    const message=['pin-v1',this.id,f.id,t,pin];
    if(pin&&(f.same||f.temp))message.push(this.here[0]);
    return {slot:slot(this.id,f.id,key),t,body:encrypt(message,key)};
  }
  internetBatch(fix,ride,now=Date.now(),read=true) {
    this.prune(now);
    const batch={read:[],write:[...this.withdrawals]};
    const p=location(fix,now);
    for (const f of this.friends) {
      if (read) batch.read.push(slot(f.id,this.id,this.key(f.id)));
      if (!this.permits(f,now,fix)||!ride || !f.online || f.ride!==ride || f.until<=now || !p ||
          p[0]<f.since || p[0]>=f.until || p[0]<(f.sentAt||0)) continue;
      const item=this.sealPin(f,p,p[0]);
      const previous=batch.write.findIndex(w=>w.slot===item.slot);
      if(previous>=0 && batch.write[previous].t>=item.t) continue;
      if(previous>=0) batch.write.splice(previous,1);
      batch.write.push(item);
      f.sentAt=p[0];
    }
    return batch;
  }
  acceptInternet(items,now=Date.now()) {
    if(!Array.isArray(items) || items.length>CONTACT_LIMIT) return false;
    let updated=false;
    for (const f of this.friends) {
      const key=this.key(f.id), inbox=slot(f.id,this.id,key);
      const item=items.find(r=>r?.slot===inbox);
      if (!item || !fresh(item.t,now,PIN_AGE) || item.t<=(f.pinVersion||0)) continue;
      const data=decrypt(item.body,key);
      if (!Array.isArray(data) || (data.length!==5&&data.length!==6)) continue;
      const [type,from,to,t,pin,guard]=data;
      if(pin&&((guard&&guard!==this.presence(f,now)?.[0])||!tempActive(f,now)))continue;
      if (type!=='pin-v1'||from!==f.id||to!==this.id||t!==item.t) continue;
      if(setPin(f,t,pin,now)) updated=true;
    }
    return updated;
  }
  acknowledge(batch,stored) {
    const count=this.withdrawals.length;
    this.withdrawals=this.withdrawals.filter(w=>!batch.write.some(item=>
      item.slot===w.slot && item.t>=w.t && stored.includes(w.slot)));
    return count!==this.withdrawals.length;
  }
  prune(now) {
    const oldQueue=this.queue.length;
    this.queue=this.queue.filter(row=>row[1]>now).slice(-24);
    this.expired=(this.expired||0)+(oldQueue-this.queue.length);
    this.seen=this.seen.filter(record=>record[1]>now).slice(-160);
    const size=this.withdrawals.length;
    this.withdrawals=this.withdrawals.filter(w=>fresh(w.t,now,PIN_AGE));
    let changed=size!==this.withdrawals.length||oldQueue!==this.queue.length;
    for(const f of this.friends) {
      if(f.beacon&&!fresh(f.beacon[1],now,LIVE_AGE))f.beacon=null;
      if(f.delivery?.state==='pending'&&now>=f.delivery.until){f.delivery.state='expired';changed=true;}
      if (f.position && (!validPin(f.position,now)||!tempActive(f,now))) {this.clearPin(f);changed=true;}
      if (f.until && f.until<=now) {this.stopPosition(f,now);changed=true;}
      if (f.publishedUntil && f.publishedUntil<=now) {delete f.publishedUntil;changed=true;}
    }
    return changed;
  }
  build(days=[],fix=null,ride=null,now=Date.now()) {
    return this.buildRows(summaries(days),fix,ride,now);
  }
  buildRows(lasted,fix,ride,now) {
    this.prune(now);
    if (!this.friends.length) return '';
    const stamp=this.outTime=Math.max(now,this.outTime+1);
    const mail=[];
    if(this.relay) {
      for (const f of this.friends) {
        const payload=f.share&&!f.temp?shareRows(f,lasted,now):[];
        const hash=digest(payload);
        let card=this.postcards.get(f.id);
        if (!card || card.hash!==hash || card.time<now-RELAY_LIFETIME/2) {
          const content=['summary',this.id,f.id,stamp,payload];
          card={hash,time:stamp,body:encrypt(content,this.key(f.id))};
          this.postcards.set(f.id,card);
        }
        if(!f.temp)mail.push([HOPS,card.time+RELAY_LIFETIME,card.body]);
      }
      // Reserve space for direct deliveries before adding other people's mail.
      let used=JSON.stringify(mail).length;
      for(const row of this.queue.slice().reverse()) {
        const extra=JSON.stringify(row).length+1;
        if (used+extra>WIRE_LIMIT-985*this.friends.length-128) break;
        mail.push(row);used+=extra;
      }
    }
    const mailDigest=digest(mail);
    const tickets=this.friends.map(f=>{
      const permitted=!!ride && f.ride===ride && f.until>now&&this.permits(f,now,fix);
      const p=permitted?location(fix,now):null;
      const loc=recentLocation(p,now) && p[0]>=(f.since||0) && p[0]<f.until?p:null;
      if(loc) f.sentAt=Math.max(f.sentAt||0,loc[0]);
      const rows=f.share?shareRows(f,lasted,now):[];
      const version=digest(rows);
      if(!rows.length)delete f.delivery;
      else if(f.delivery?.version!==version||f.delivery.state==='expired')
        f.delivery={version,state:'pending',since:now,until:now+RELAY_LIFETIME,expired:f.delivery?.state==='expired'?now:f.delivery?.expired};
      return encrypt(['direct',this.id,f.id,stamp,rows,loc,mailDigest,permitted,f.stoppedAt||0,
        f.receipt||null,ride&&fix?this.presence(f,now):null,loc&&(f.same||f.temp)?this.here[0]:null],this.key(f.id));
    });
    const text=JSON.stringify(['OS1',tickets,mail]);
    if (text.length>WIRE_LIMIT) throw new Error(tr('The nearby message is full. Disable relay and try again.'));
    return text;
  }
  open(boxes,kind,now,maxAge,hash) {
    for (const f of this.friends) {
      for(const box of boxes) {
        const payload=decrypt(box,this.key(f.id));
        if (!Array.isArray(payload)) continue;
        const [type,from,to,t,days,position,proof,permitted,stoppedAt,ack,beacon,guard]=payload;
        if (type!==kind || from!==f.id || to!==this.id || !fresh(t,now,maxAge) || !validSummaries(days)) continue;
        if (kind==='direct' && proof!==hash) continue;
        return {f,t,days,position,permitted,stoppedAt,ack,beacon,guard};
      }
    }
    return null;
  }
  accept(text,now=Date.now(),file=false) {
    if (typeof text!=='string' || text.length>WIRE_LIMIT) return null;
    let message;
    try { message=JSON.parse(text); } catch {return null;}
    if (!Array.isArray(message)) return null;
    const [format,tickets,mail]=message;
    if (format!=='OS1'|| !Array.isArray(tickets) || !Array.isArray(mail) ||
      tickets.length>CONTACT_LIMIT || mail.length>CONTACT_LIMIT+24 ||
      !tickets.every(t=>typeof t==='string' && t.length<2500) ||
      !mail.every(r=>Array.isArray(r)&&r.length===3&&typeof r[2]==='string'&&r[2].length<1400 &&
        Number.isSafeInteger(r[1])&&Number.isInteger(r[0])&&r[0]>=0&&r[0]<=HOPS)) return null;
    const direct=this.open(tickets,'direct',now,file?DAY:5*60000,digest(mail));
    if (!direct || direct.t<=direct.f.lastDirect) return null;
    this.prune(now);
    const friend=direct.f;
    friend.lastDirect=direct.t;
    if(direct.ack&&direct.ack===friend.delivery?.version&&direct.t>=friend.delivery.since-CLOCK_LEEWAY)Object.assign(friend.delivery,{state:'delivered',at:now});
    // Missing GPS during an authorized session is different from an explicit
    // stop. A summary file has no authority over either kind of location.
    if (!file) {
      if(direct.beacon!==undefined)this.acceptPresence(friend,direct.beacon,direct.t,now);
      if (direct.position===null && !direct.permitted) setPin(friend,direct.stoppedAt??direct.t,null,now);
      else if (tempActive(friend,now)&&(!direct.guard||direct.guard===this.presence(friend,now)?.[0])&&validPin(direct.position,now)) setPin(friend,direct.position[0],direct.position,now);
    }
    if (direct.t>=friend.version) {
      friend.version=direct.t;friend.days=shareRows({...friend,daySpeed:true},direct.days,now);friend.via=null;
      friend.receipt=digest(direct.days);
    }
    const delivered=[];
    let queued=0;
    for(const [hops,expiry,box] of mail) {
      if (expiry<=now || expiry>now+RELAY_LIFETIME+CLOCK_LEEWAY) continue;
      const hash=digest(box);
      if(this.seen.some(row=>row[0]===hash)) continue;
      const parcel=this.open([box],'summary',now,RELAY_LIFETIME);
      if (parcel) {
        this.seen.push([hash,expiry]);
        this.queue=this.queue.filter(row=>row[2]!==box);
        if (parcel.t>parcel.f.version) {
          parcel.f.version=parcel.t;
          if(parcel.f.temp)continue;
          parcel.f.days=parcel.days;parcel.f.receipt=digest(parcel.days);
          parcel.f.via=friend.id;
          delivered.push(parcel.f.name);
        }
      } else if (this.relay && hops>0 && !this.queue.some(row=>row[2]===box) &&
          ![...this.postcards.values()].some(p=>p.body===box)) {
        this.seen.push([hash,expiry]);
        this.queue.push([hops-1,expiry,box]);
        queued++;
      }
    }
    this.prune(now);
    return {friend,delivered,queued};
  }
}
