import { tr } from './locale.js';
// Client-side backup format. The random restore key never goes to the host.
// Both record headers and bodies are bound to an account, slot and version.
import {fromByteArray,toByteArray} from 'base64-js';
import {gzipSync,Gunzip} from 'fflate';
import {random} from './encrypted.js';

const text=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const encode=bytes=>fromByteArray(new Uint8Array(bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
export const validKey=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(k);
const decode=value=>{
  verify(typeof value==='string'&&value.length%4!==1&&!/[^a-zA-Z0-9_-]/.test(value));
  return toByteArray(value.replaceAll('-','+').replaceAll('_','/').padEnd(Math.ceil(value.length/4)*4,'='));
};
const bytes=v=>text.encode(JSON.stringify(v));
const parse=v=>JSON.parse(decoder.decode(v));
const digest=async data=>encode(await crypto.subtle.digest('SHA-256',data));
export const restoreKey=()=>encode(random(32));
export const localKey=(kind,id)=>kind+':'+id;
const sizeLimit=48*1024*1024;
function verify(ok){if(!ok)throw new Error(tr('Unable to verify this backup. Check your restore key and server.'));}
function unzip(input){
  const blocks=[];let total=0;
  const stream=new Gunzip(chunk=>{
    total+=chunk.length;
    if(total>sizeLimit)throw new Error(tr('Backup exceeds the device limit.'));
    blocks.push(chunk);
  });
  for(let i=0;i<input.length;i+=8192)stream.push(input.subarray(i,i+8192),i+8192>=input.length);
  const out=new Uint8Array(total);let offset=0;
  for(const block of blocks){out.set(block,offset);offset+=block.length;}
  return out;
}
export async function makeKeys(id,value){
  if(!globalThis.crypto?.subtle)throw new Error(tr('Device backup needs the phone app, HTTPS or localhost.'));
  verify(validKey(id)&&validKey(value)&&encode(decode(value))===value);
  const base=await crypto.subtle.importKey('raw',decode(value),'HKDF',false,['deriveKey']);
  const params=use=>({name:'HKDF',salt:decode(id),hash:'SHA-256',info:text.encode('OpenSlopes private logbook 1 '+use)});
  const lock=await crypto.subtle.deriveKey(params('content'),base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const names=await crypto.subtle.deriveKey(params('names'),base,{name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
  return {lock,names};
}
export function identify(kind,id){
  return typeof id==='string'&&(kind==='day'?/^[a-zA-Z0-9_-]{8,80}$/.test(id):kind==='place'&&/^[0-9a-f]{32}$/.test(id));
}
export class Locker{
  constructor(id,keys){this.id=id;this.keys=keys;}
  async address(kind,id){
    verify(identify(kind,id));
    return encode(await crypto.subtle.sign('HMAC',this.keys.names,bytes([kind,id])));
  }
  params(iv,use,slot,rev){
    const additionalData=bytes(['OpenSlopes',1,this.id,use,slot,rev]);
    return {name:'AES-GCM',iv,additionalData,tagLength:128};
  }
  async seal(input,use,slot,rev){
    const iv=random(12);
    const encrypted=await crypto.subtle.encrypt(this.params(iv,use,slot,rev),this.keys.lock,input);
    return encode(iv)+encode(encrypted);
  }
  async open(value,use,slot,rev){
    try{
      const data=decode(value);verify(data.length>=28);
      return new Uint8Array(await crypto.subtle.decrypt(this.params(data.slice(0,12),use,slot,rev),this.keys.lock,data.subarray(12)));
    }catch{verify(false);}
  }
  proof(){return this.seal(bytes('private-logbook-v1'),'proof','',0);}
  async verify(proof){verify(parse(await this.open(proof,'proof','',0))==='private-logbook-v1');}
  async fingerprint(item){return item?digest(bytes(item)):null;}
  async prepare(kind,id,rev,item){
    const slot=await this.address(kind,id);
    verify(!item||item.id===id);
    const plain=item?bytes(item):null;
    if(plain?.length>sizeLimit)throw new Error(tr('This item exceeds the 48 MB uncompressed limit.'));
    const hash=plain?await digest(plain):null;
    const label=item?(kind==='day'?item.title:item.name):'';
    const date=item&&kind==='day'?item.date:'';
    const head=await this.seal(bytes({kind,id,label,date,hash}),'head',slot,rev+1);
    const body=plain?await this.seal(gzipSync(plain,{level:4,mtime:0}),'body',slot,rev+1):null;
    if(body?.length>12578816)throw new Error(tr('This compressed item is too large to sync. Save it as a local backup.'));
    return {op:'put',rev,slot,head,body};
  }
  async header(row){
    const {slot,rev,head,bytes}=row;
    verify(validKey(slot)&&Number.isSafeInteger(rev)&&rev>0&&Number.isSafeInteger(bytes)&&bytes>=0&&bytes<=12582912);
    const {kind,id,label,date,hash}=parse(await this.open(head,'head',slot,rev));
    verify(await this.address(kind,id)===slot);
    verify(typeof label==='string'&&label.length<=100&&typeof date==='string'&&date.length<=10);
    verify(bytes?validKey(hash):hash===null);
    return {key:localKey(kind,id),kind,id,label,date,hash,slot,rev,bytes};
  }
  async read(entry,row){
    const {slot,rev,hash}=entry;
    verify(row.rev===rev&&row.slot===slot&&hash);
    const blob=await this.open(row.body,'body',slot,rev),plain=unzip(blob);
    verify(await digest(plain)===hash);
    const item=parse(plain);
    verify(item.id===entry.id);
    return item;
  }
}

// A concurrent edit (including a delete) always requires an explicit
// choice. Never use local clock order to overwrite another device.
export function reconciliation(local,remote,base,decision){
  const rev=remote?.rev||0,hash=remote?.hash||null;
  if(decision){
    if(rev!==decision.rev||decision.local!==local)return 'conflict';
    if(decision.action==='erase')return 'erase';
    if(decision.action==='push'&&local)return 'push';
    if(decision.action==='pull'&&hash)return 'pull';
    return 'conflict';
  }
  if(rev<(base?.rev||0))return 'conflict';
  if(hash===local)return 'same';
  if(!base?.rev){
    if(!remote)return local?'push':'same';
    if(!local&&hash)return 'pull';
    return 'conflict';
  }
  if(rev===base.rev){
    if(base.hash!==hash)return 'conflict';
    return local?'push':'erase';
  }
  if(local!==base.hash||!hash)return 'conflict';
  return 'pull';
}
