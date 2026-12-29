import { tr } from './locale.js';
// Optional one-to-one messages. Never include these in the radio forwarding
// queue. Use TweetNaCl authenticated boxes and a fresh random nonce per send.
import nacl from 'tweetnacl';
import {fromByteArray,toByteArray} from 'base64-js';
import {parseId,DAY,LIVE_AGE} from './mesh.js';

const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const bytes=v=>encoder.encode(JSON.stringify(v));
const encode=raw=>fromByteArray(raw).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
function decode(text){
  if(typeof text!=='string'||text.length%4===1||/[^a-zA-Z0-9_-]/.test(text))throw new Error(tr('Invalid message.'));
  return toByteArray(text.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(text.length/4)*4,'='));
}
const random=()=>encode(nacl.randomBytes(32));
const hash=val=>encode(nacl.hash(bytes(val)).slice(0,32));
const keyOK=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(v);
const lifetime=7*DAY,skew=60000,maxBody=5100000;
const slotFor=(key,label,from,to)=>hash(['OpenSlopes-mail-2',encode(key),label,from,to]);
function seal(plain,key,shared=false){
  const nonce=nacl.randomBytes(nacl.box.nonceLength),raw=bytes(plain);
  if(raw.length>3800000)throw new Error(tr('This message is too large. Share a shorter section or fewer items.'));
  const output=shared?nacl.secretbox(raw,nonce,key):nacl.box.after(raw,nonce,key);
  return encode(nonce)+encode(output);
}
function openBox(text,key,shared=false){
  if(typeof text!=='string'||text.length<55||text.length>maxBody)throw new Error(tr('Invalid encrypted message.'));
  const nonce=decode(text.slice(0,32)),value=decode(text.slice(32));
  const result=shared?nacl.secretbox.open(value,nonce,key):nacl.box.open.after(value,nonce,key);
  if(!result)throw new Error(tr('The message could not be verified.'));
  return JSON.parse(decoder.decode(result));
}
function ensure(ok){if(!ok)throw new Error(tr('Invalid, expired or unrecognized invitation or message.'));}
function validStamp(t,expires,now){
  return Number.isSafeInteger(t)&&Number.isSafeInteger(expires)&&t<=now+skew&&t<expires&&expires-t<=lifetime&&now<expires;
}
const nameOK=t=>typeof t==='string'&&t.trim()&&t.length<=36;
const acceptedKinds=['friend','trip'];
// Bind both decisions and requests to exactly the offer that was reviewed.
// Canonical field order avoids a dependency on JSON property ordering.
const inviteSlot=({host,key,t,expires,kind,name,trip},channel)=>hash([
  'os-join-2',channel,host,key,t,expires,kind,name,
  trip?[trip.id,trip.name,trip.start,trip.end,trip.areas]:null
]);
const codePrefix='OS2.';
export function linkFor(obj,origin=''){
  const value=codePrefix+encode(bytes(obj));
  const host=/^https:\/\//.test(origin)?new URL(origin):null;
  return (host?host.origin+host.pathname:'openslopes://join')+'#'+value;
}
export function readLink(input){
  try{
    const code=String(input).trim().split('#').at(-1);
    ensure(code.length<=12000&&code.startsWith(codePrefix));
    const obj=JSON.parse(decoder.decode(decode(code.slice(codePrefix.length))));
    ensure(['ask','request','decision'].includes(obj?.op));return obj;
  }catch{throw new Error(tr('Paste a complete OpenSlopes invitation, request or decision.'));}
}
export function offer(mesh,kind,name,trip=null,now=Date.now()){
  ensure(acceptedKinds.includes(kind)&&nameOK(name)&&(kind==='trip'?!!trip:!trip));
  return {op:'ask',host:mesh.id,kind,name,key:random(),trip,t:now,expires:now+lifetime};
}
export function checkOffer(obj,me,now=Date.now()){
  ensure(obj?.op==='ask'&&nameOK(obj.name)&&acceptedKinds.includes(obj.kind)&&keyOK(obj.key)&&obj.host!==me);
  parseId(obj.host);ensure(validStamp(obj.t,obj.expires,now));
  return obj;
}
// A one-use invitation lets an unknown sender introduce a public ID. The
// group does not get the invite secret. A second, pairwise box verifies the
// sender under that ID before showing anything in the request inbox.
export function makeRequest(mesh,invite,name,now=Date.now()){
  checkOffer(invite,mesh.id,now);ensure(nameOK(name));
  const slot=inviteSlot(invite,'request'),key=mesh.key(invite.host);
  const proof=seal(['request',slot,invite.host,mesh.id,invite.kind,name,now,invite.expires],key);
  return {op:'request',item:{slot,t:now,expires:invite.expires,body:seal([mesh.id,proof],decode(invite.key),true)}};
}
export function openRequest(mesh,invite,item,now=Date.now()){
  ensure(invite.host===mesh.id&&item.slot===inviteSlot(invite,'request')&&item.expires===invite.expires&&validStamp(item.t,item.expires,now));
  const [id,proof]=openBox(item.body,decode(invite.key),true);
  parseId(id);ensure(id!==mesh.id);
  const [op,slot,host,peer,kind,name,t,expires]=openBox(proof,mesh.key(id));
  ensure(op==='request'&&kind===invite.kind&&peer===id&&host===mesh.id&&slot===item.slot&&expires===item.expires&&t===item.t&&nameOK(name));
  return {id,name,t};
}
export function decide(mesh,invite,id,accept,now=Date.now()){
  ensure(mesh.id===invite.host&&validStamp(invite.t,invite.expires,now));
  const slot=inviteSlot(invite,'decision');
  const body=seal(['decision',slot,mesh.id,id,invite.kind,!!accept,now,invite.expires],mesh.key(id));
  return {op:'decision',item:{slot,t:now,expires:invite.expires,body}};
}
export function openDecision(mesh,invite,item,now=Date.now()){
  checkOffer(invite,mesh.id,now);
  ensure(item.slot===inviteSlot(invite,'decision')&&item.expires===invite.expires&&validStamp(item.t,item.expires,now));
  const [op,slot,host,id,kind,accept,t,expires]=openBox(item.body,mesh.key(invite.host));
  ensure(op==='decision'&&slot===item.slot&&kind===invite.kind&&host===invite.host&&id===mesh.id&&typeof accept==='boolean'&&t===item.t&&expires===item.expires);
  return accept;
}
export const waitingSlot=(link,host)=>inviteSlot(link,host?'request':'decision');

function address(mesh,id,channel,incoming=false){
  const key=mesh.key(id);
  return slotFor(key,channel,incoming?id:mesh.id,incoming?mesh.id:id);
}
function letter(mesh,id,channel,t,expires,value){
  const slot=address(mesh,id,channel);
  return {slot,t,expires,body:seal(['post2',slot,channel,mesh.id,id,t,expires,value],mesh.key(id))};
}
function unpack(mesh,id,channel,item,now){
  ensure(validStamp(item.t,item.expires,now)&&item.slot===address(mesh,id,channel,true));
  const [op,slot,kind,from,to,t,expires,value]=openBox(item.body,mesh.key(id));
  ensure(op==='post2'&&slot===item.slot&&kind===channel&&from===id&&to===mesh.id&&t===item.t&&expires===item.expires);
  return value;
}

// Persistent per-direction receipts. "Delivered" requires an authenticated
// acknowledgement from the recipient, not a successful upload. Re-encrypt a
// new snapshot to withdraw grants, and retry withdrawals across app restarts.
export class Post {
  constructor(mesh,state={}){
    this.mesh=mesh;this.channels=state;this.volatile=new Map();
  }
  state(id){parseId(id);return this.channels[id]??={};}
  presence(id){
    if(!this.volatile.has(id))this.volatile.set(id,{});
    return this.volatile.get(id);
  }
  wants(id){
    return ['snapshot','presence'].map(channel=>{
      const s=channel==='presence'?this.presence(id):this.state(id);
      return {id,channel,slot:address(this.mesh,id,channel,true),t:s.read||0};
    });
  }
  snapshot(id,payload,now=Date.now(),force=false){
    const c=this.state(id);
    const digest=hash(payload),changed=c.hash!==digest;
    const empty=!Object.keys(payload).length;
    if(!force){
      if(empty&&!c.rev&&!c.receipt)return;
      if(!changed&&c.last&&(c.ackSent??null)===(c.receipt??null)&&(empty||now<c.last+5*DAY))return;
    }
    const rev=changed||!c.rev?random():c.rev;
    const t=Math.max(now,(c.t||0)+1);
    const item=letter(this.mesh,id,'snapshot',t,t+lifetime,{rev,ack:c.receipt||null,payload});
    if(changed||!c.rev){
      c.hash=digest;c.rev=rev;c.delivered=0;c.since=t;c.last=0;c.empty=empty;
    }
    c.t=t;
    return {item,rev,receipt:c.receipt,id,channel:'snapshot'};
  }
  beacon(f,value,now=Date.now()){
    const s=this.presence(f.id);
    if(!value&&!s.sent)return;
    if(value&&s.sent&&s.sent[0]===value[0]&&now<s.last+20000)return;
    const t=Math.max(now,(s.last||0)+1);
    const item=letter(this.mesh,f.id,'presence',t,t+LIVE_AGE,value);
    return {item,id:f.id,channel:'presence',value};
  }
  mark(record){
    if(record.channel==='presence'){
      const c=this.presence(record.id);
      if(!c.last||c.last<record.item.t){c.last=record.item.t;c.sent=record.value;}
    }else{
      const c=this.state(record.id);
      if(c.rev===record.rev&&record.item.t>=(c.last||0)){c.last=record.item.t;c.ackSent=record.receipt;}
    }
  }
  async receive(target,item,install,now=Date.now()){
    const {id,channel}=target;
    const c=channel==='presence'?this.presence(id):this.state(id);
    if(item.t<=(c.read||0))return false;
    const val=unpack(this.mesh,id,channel,item,now);
    if(channel==='presence'){
      ensure(item.expires-item.t<=LIVE_AGE);
      const f=this.mesh.get(id);
      if(f)this.mesh.acceptPresence(f,val,item.t,now);
    }else{
      ensure(keyOK(val?.rev)&&(val.ack===null||keyOK(val.ack))&&val.payload&&typeof val.payload==='object'&&!Array.isArray(val.payload));
      if(c.readRev!==val.rev||c.validUntil<=now){
        await install(id,val.payload,item.expires);
        c.readRev=val.rev;c.receipt=Object.keys(val.payload).length?val.rev:null;
      }
      if(val.ack&&val.ack===c.rev&&!c.delivered)c.delivered=now;
      c.validUntil=item.expires;
    }
    c.read=item.t;
    return true;
  }
  status(id,now=Date.now()){
    const c=this.state(id);
    if(!c.rev||c.empty)return 'Nothing sent';
    if(c.delivered)return 'Delivered';
    if(c.since+lifetime<=now)return 'Expired';
    return c.last?'Awaiting receipt':'Pending';
  }
  async file(item,contacts,install,now=Date.now()){
    const target=contacts.flatMap(id=>this.wants(id)).find(t=>t.channel==='snapshot'&&t.slot===item.slot);
    if(!target)throw new Error(tr('This update is for another pair of IDs.'));
    return this.receive(target,item,install,now);
  }
}
