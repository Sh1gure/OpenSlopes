// Optional private logbook service for one self-hosted group. Run one
// process against this directory. No friendship or GPS service is needed.
import {createHash,randomBytes,randomInt,scrypt,timingSafeEqual} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync,rmdirSync} from 'node:fs';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {spawn} from 'node:child_process';

const stretch=promisify(scrypt);
const DAY=86400000;
export const vaultLimit=12*1024*1024;
const quota=512*1024*1024;
const secret=()=>randomBytes(32).toString('base64url');
const slotOK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const digest=value=>createHash('sha256').update(value).digest('base64url');
const equal=(a,b)=>slotOK(a)&&slotOK(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o);
const encoded=(x,max)=>typeof x==='string'&&x.length>=40&&x.length<=max&&!/[^A-Za-z0-9_-]/.test(x);
const version=n=>Number.isSafeInteger(n)&&n>=0&&n<1e9;
const validRow=r=>plain(r)&&slotOK(r.slot)&&version(r.rev)&&r.rev>0&&encoded(r.head,1800)&&
  (r.body===null||encoded(r.body,vaultLimit-4096));
const publicRow=r=>({slot:r.slot,rev:r.rev,head:r.head,bytes:r.body?.length||0});
export class AccountError extends Error{
  constructor(status,code){super(code);this.code=code;this.status=status;}
}
function ensure(ok,status=400,code='invalid'){
  if(!ok)throw new AccountError(status,code);
}
function denied(ok){ensure(ok,401,'invalidCredentials');}
function identifier(input){
  ensure(typeof input==='string'&&input.length<=254);
  const email=input.trim().toLowerCase();
  ensure(/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[a-z0-9][a-z0-9.-]{0,184}\.[a-z]{2,63}$/.test(email)&&!email.includes('..'),400,'invalidEmail');
  return email;
}
async function verifier(password,salt){
  ensure(typeof password==='string'&&password.length<=512);
  const buf=await stretch(password,salt,32,{N:131072,r:8,p:1,maxmem:160*1024*1024});
  return buf.toString('base64url');
}
async function credentials(password){
  ensure(typeof password==='string'&&Array.from(password).length>=15&&password.length<=512,400,'passwordLength');
  const salt=secret();
  return {salt,hash:await verifier(password,salt)};
}
function replace(path,value){
  writeFileSync(path+'.pending',JSON.stringify(value),{mode:0o600,flush:true});
  renameSync(path+'.pending',path);
}
function clearFiles(dir){
  if(!existsSync(dir))return;
  for(const name of readdirSync(dir)){
    ensure(slotOK(name)||name.endsWith('.pending')&&slotOK(name.slice(0,-8)),503,'unexpectedFile');
    unlinkSync(join(dir,name));
  }
  rmdirSync(dir);
}

// An operator may use a local sendmail-compatible MTA. Only the server
// administrator chooses the executable and sender. No shell is involved.
export function localMailer(binary,sender){
  if(!binary)return null;
  if(!binary.startsWith('/'))throw new Error('Use an absolute sendmail path.');
  const from=identifier(sender);
  return (email,code)=>new Promise((resolve,reject)=>{
    const proc=spawn(binary,['-i','-t'],{stdio:['pipe','ignore','ignore']});
    const timeout=setTimeout(()=>proc.kill(),10000);
    proc.once('error',reject);proc.stdin.on('error',reject);
    proc.once('close',status=>{clearTimeout(timeout);status===0?resolve():reject(new Error('Delivery failed.'));});
    proc.stdin.end(['From: '+from,'To: '+identifier(email),'Subject: OpenSlopes confirmation code','',
      'Your code is '+code+'. It expires in ten minutes.','If you did not request this, ignore this message.',''].join('\r\n'));
  });
}
class Records{
  constructor(dir){
    this.dir=dir;
    mkdirSync(dir,{recursive:true,mode:0o700});
    this.heads=new Map();this.bytes=0;
    for(const name of readdirSync(dir)){
      if(name.endsWith('.pending')&&slotOK(name.slice(0,-8))){unlinkSync(join(dir,name));continue;}
      if(!slotOK(name))throw new Error('Unrecognized backup record.');
      const row=this.read(name);
      this.heads.set(name,publicRow(row));this.bytes+=row.body?.length||0;
    }
  }
  read(slot){
    const row=JSON.parse(readFileSync(join(this.dir,slot),'utf8'));
    ensure(validRow(row)&&slot===row.slot,503,'invalidStore');return row;
  }
  call(msg){
    const {op,slot,rev,head,body}=msg;
    if(op==='list')return {rows:[...this.heads.values()],bytes:this.bytes,limit:quota};
    ensure(slotOK(slot)&&version(rev));
    const old=this.heads.get(slot);
    ensure(rev===(old?.rev||0),409,'conflict');
    if(op==='get'){
      ensure(old,404,'missing');return this.read(slot);
    }
    ensure(op==='put');
    const row={slot,rev:rev+1,head,body};
    ensure(validRow(row)&&!(body===null&&!old));
    const size=this.bytes-(old?.bytes||0)+(body?.length||0);
    ensure(size<=quota&&(old||this.heads.size<5000),413,'capacity');
    replace(join(this.dir,slot),row);
    this.bytes=size;const meta=publicRow(row);
    this.heads.set(slot,meta);
    return meta;
  }
}
export class Accounts{
  constructor(folder,{sendCode=null}={}){
    this.folder=folder;this.sendCode=sendCode;
    this.file=join(folder,'accounts.json');
    mkdirSync(folder,{recursive:true,mode:0o700});
    if(existsSync(this.file+'.pending'))unlinkSync(this.file+'.pending');
    const entries=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):[];
    if(!Array.isArray(entries)||!entries.every(r=>slotOK(r.id)&&slotOK(r.salt)&&slotOK(r.hash)&&
      slotOK(r.reset)&&Array.isArray(r.sessions)&&identifier(r.email)===r.email))
      throw new Error('Invalid accounts database.');
    this.accounts=new Map(entries.map(r=>[r.id,r]));
    this.codes=new Map();this.attempts=new Map();this.stores=new Map();this.count=0;this.chain=Promise.resolve();
    this.fakeSalt=secret();
    // Recover a partial deletion after a crash. Only our private marked
    // directories are ever cleared.
    for(const name of readdirSync(folder)){
      if(name.startsWith('deleted-')&&slotOK(name.slice(8))){
        const id=name.slice(8),temp=join(folder,name);
        if(this.accounts.has(id))renameSync(temp,this.dir(id));else clearFiles(temp);
      }
    }
  }
  dir(id){ensure(slotOK(id));return join(this.folder,'records-'+id);}
  save(row,remove=false){
    const next=new Map(this.accounts);
    if(remove)next.delete(row.id);else next.set(row.id,row);
    replace(this.file,[...next.values()]);this.accounts=next;
  }
  user(email){return [...this.accounts.values()].find(u=>u.email===email);}
  authorize(msg,now){
    const u=this.accounts.get(msg.id);
    ensure(u&&slotOK(msg.session)&&u.sessions.some(s=>s.expires>now&&equal(digest(msg.session),s.hash)),401,'expiredSession');
    return u;
  }
  signed(user,remember,now,reset=null){
    const session=secret(),expires=now+(remember===true?30*DAY:DAY/2);
    const sessions=user.sessions.filter(s=>s.expires>now).slice(-7);
    sessions.push({hash:digest(session),expires});
    this.save({...user,sessions});
    return {id:user.id,email:user.email,session,expires,proof:user.proof||null,...(reset?{recovery:reset}:{})};
  }
  limit(kind,email,now,count,duration){
    for(const [key,item] of this.attempts)if(item.until<=now)this.attempts.delete(key);
    const key=kind+'|'+digest(email),record=this.attempts.get(key)||{n:0,until:now+duration};
    ensure(++record.n<=count&&this.attempts.size<10000,429,'slowDown');this.attempts.set(key,record);
  }
  checkCode(email,code,now){
    if(!this.sendCode)return;
    const k=digest(email),row=this.codes.get(k);
    if(row&&++row.tries>=5)this.codes.delete(k);
    ensure(row&&row.until>now&&typeof code==='string'&&equal(digest(code),row.hash),401,'invalidCode');
    this.codes.delete(k);
  }
  account(msg,now=Date.now()){
    ensure(plain(msg));
    if(msg.op==='info')return {version:1,emailCodes:!!this.sendCode,limit:quota};
    ensure(this.count<5,429,'slowDown');
    // Keep at most one memory-intensive password operation in flight.
    this.count++;
    const work=this.chain.then(()=>this.change(msg,now));
    this.chain=work.catch(()=>{}).finally(()=>{this.count--;});
    return work;
  }
  async change(msg,now){
    const {op,remember}=msg;
    if(['register','code','login','recover'].includes(op)){
      const email=identifier(msg.email),user=this.user(email);
      if(op==='code'){
        ensure(this.sendCode,400,'noMailer');
        this.limit('mail',email,now,3,15*60000);
        this.limit('mailTotal','group',now,24,3600000);
        const code=String(randomInt(100000000)).padStart(8,'0');
        for(const [k,v] of this.codes)if(v.until<=now)this.codes.delete(k);
        await this.sendCode(email,code);
        this.codes.set(digest(email),{until:now+600000,hash:digest(code),tries:0});return {sent:true};
      }
      this.limit('access',email,now,12,10*60000);
      if(op==='register'){
        this.checkCode(email,msg.code,now);
        const pass=await credentials(msg.password);
        ensure(this.accounts.size<100,413,'capacity');ensure(!user,409,'registrationFailed');
        const recovery=secret();
        return this.signed({id:secret(),email,reset:digest(recovery),...pass,sessions:[]},remember,now,recovery);
      }
      if(op==='recover'){
        if(!msg.recovery&&this.sendCode)this.checkCode(email,msg.code,now);
        else denied(slotOK(msg.recovery)&&equal(digest(msg.recovery),user?.reset));
        denied(user);
        const pass=await credentials(msg.password),recovery=secret();
        this.save({...user,...pass,reset:digest(recovery),sessions:[]});
        return {recovery};
      }
      const computed=await verifier(msg.password,user?.salt||this.fakeSalt);
      denied(user&&equal(computed,user.hash));
      return this.signed(user,remember,now);
    }
    const user=this.authorize(msg,now);
    if(op==='logout'){
      this.save({...user,sessions:user.sessions.filter(s=>s.expires>now&&!equal(s.hash,digest(msg.session)))});
      return {ok:true};
    }
    if(op==='init'){
      ensure(!user.proof,409,'alreadyInitialized');ensure(encoded(msg.proof,300));
      this.save({...user,proof:msg.proof});return {ok:true};
    }
    ensure(['password','email','delete','revoke','recovery'].includes(op));
    this.limit('manage',user.id,now,8,10*60000);
    denied(equal(await verifier(msg.password,user.salt),user.hash));
    if(op==='delete'){
      const dir=this.dir(user.id),temp=join(this.folder,'deleted-'+user.id);
      if(existsSync(dir))renameSync(dir,temp);
      try{this.save(user,true);}catch(e){if(existsSync(temp))renameSync(temp,dir);throw e;}
      this.stores.delete(user.id);clearFiles(temp);
      return {deleted:true};
    }
    const next={...user,sessions:[]};
    if(op==='password')Object.assign(next,await credentials(msg.next));
    if(op==='email'){
      const email=identifier(msg.next);this.checkCode(email,msg.code,now);
      ensure(!this.user(email),409,'registrationFailed');
      next.email=email;
    }
    let recovery=null;
    if(op==='recovery'){recovery=secret();next.reset=digest(recovery);}
    return this.signed(next,remember,now,recovery);
  }
  vault(msg,now=Date.now()){
    ensure(plain(msg));
    const u=this.authorize(msg,now);
    ensure(u.proof,409,'initializeFirst');
    if(!this.stores.has(u.id))this.stores.set(u.id,new Records(this.dir(u.id)));
    return this.stores.get(u.id).call(msg);
  }
}
