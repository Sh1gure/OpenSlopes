// Opaque mail for opt-in friends, separate from the one-hour pin store.
// Each channel holds one snapshot. A newer (possibly empty) snapshot
// replaces the old one. A transport receipt only means stored at the relay.
import {mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

export const mailLimit=5400000;
const maxAge=7*86400000;
const maxBytes=128*1024*1024;
const token=k=>typeof k==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(k);
const int=x=>Number.isSafeInteger(x)&&x>=0;
const address=r=>r&&token(r.slot)&&int(r.t);
const row=r=>address(r)&&Object.keys(r).length===4&&int(r.expires)&&r.expires>r.t&&r.expires-r.t<=maxAge&&
  typeof r.body==='string'&&r.body.length<=mailLimit&&r.body.length>=64&&!/[^a-zA-Z0-9_-]/.test(r.body);
export class Mailboxes {
  constructor(file,now=Date.now()){
    this.folder=file?file+'.mail':null;
    this.headers=new Map();
    this.bytes=0;
    if(!this.folder)return;
    mkdirSync(this.folder,{recursive:true,mode:0o700});
    for(const entry of readdirSync(this.folder)){
      if(entry.endsWith('.pending')&&token(entry.slice(0,-8))){unlinkSync(join(this.folder,entry));continue;}
      if(!token(entry))continue;
      const item=this.read(entry);
      if(!row(item)||item.slot!==entry)throw new Error('Invalid stored message.');
      this.note(item);
    }
    this.sweep(now);
  }
  read(k){return this.folder?JSON.parse(readFileSync(join(this.folder,k),'utf8')):this.headers.get(k)?.item;}
  note(item){
    const {slot,t,expires,body}=item;
    this.bytes+=body.length-(this.headers.get(slot)?.bytes||0);
    this.headers.set(slot,{t,expires,bytes:body.length,...(!this.folder?{item}:{})});
  }
  sweep(now){
    for(const [slot,h] of this.headers)if(h.expires<=now||h.t>now+60000){
      if(this.folder)unlinkSync(join(this.folder,slot));
      this.bytes-=h.bytes;this.headers.delete(slot);
    }
  }
  run(msg,now){
    const {read,write}=msg||{};
    if(!Array.isArray(read)||!Array.isArray(write)||Object.keys(msg).length!==2||read.length>64||write.length>64||
      !read.every(r=>address(r)&&Object.keys(r).length===2)||!write.every(row)||
      new Set(read.map(r=>r.slot)).size!==read.length||new Set(write.map(r=>r.slot)).size!==write.length)throw new RangeError();
    this.sweep(now);
    const stored=[],items=[];
    for(const item of write){
      const {slot,t,expires,body}=item;
      if(expires<=now||t>now+60000)continue;
      const prev=this.headers.get(slot);
      if(prev&&prev.t>=t){
        if(t===prev.t&&this.read(slot).body===body)stored.push(slot);
        continue;
      }
      if(!prev&&this.headers.size>=4096||this.bytes+body.length-(prev?.bytes||0)>maxBytes)continue;
      if(this.folder){
        const path=join(this.folder,slot);
        writeFileSync(path+'.pending',JSON.stringify(item),{mode:0o600});
        renameSync(path+'.pending',path);
      }
      this.note(item);stored.push(slot);
    }
    let bytes=0,more=false;
    for(const {slot,t} of read){
      const current=this.headers.get(slot);
      if(!current||current.t<=t)continue;
      if(bytes+current.bytes>mailLimit){more=true;continue;}
      items.push(this.read(slot));bytes+=current.bytes;
    }
    return {version:2,stored,items,more};
  }
}
