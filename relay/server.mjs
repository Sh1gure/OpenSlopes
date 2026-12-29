// One process, one private group. The service never receives an OpenSlopes ID,
// a track, or the keys needed to authenticate and open a location message.
import { Accounts,AccountError,localMailer,vaultLimit } from './vault.mjs';
import { Mailboxes,mailLimit } from './mail.mjs';
import { privateFeeds,publicFeeds,SurfaceReports } from './mountain.mjs';
import { createServer } from 'node:http';
import { createServer as createTLS } from 'node:https';
import { timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOUR = 3600000;
const MAX_REQUEST = 20480, MAX_BOXES = 2048;
const capability = /^[A-Za-z0-9_-]{43}$/;
const validSlot = value=>typeof value==='string' && capability.test(value);
function envelope(item) {
  return item && typeof item==='object' && Object.keys(item).length===3 &&
    validSlot(item.slot) && Number.isSafeInteger(item.t) &&
    typeof item.body==='string' && /^[A-Za-z0-9_-]{128,640}$/.test(item.body);
}
function requestShape(value) {
  const {read,write}=value||{};
  return Array.isArray(read) && read.length<=12 && read.every(validSlot) &&
    Array.isArray(write) && write.length<=24 && write.every(envelope) &&
    Object.keys(value).length===2 && new Set(read).size===read.length &&
    new Set(write.map(item=>item.slot)).size===write.length;
}

// The time outside the sealed payload is used for scheduling deletion only.
// Receivers check the authenticated timestamp again, including on cold start.
export class LatestPins {
  constructor(file,now=Date.now()) {
    this.file=file;
    this.boxes=new Map();
    if (!file) return;
    mkdirSync(dirname(file),{recursive:true,mode:0o700});
    // An interrupted write was never committed. Do not retain a second
    // encrypted snapshot across restarts or let it bypass the expiry sweep.
    if (existsSync(file+'.next')) unlinkSync(file+'.next');
    if (existsSync(file)) {
      const rows=JSON.parse(readFileSync(file,'utf8'));
      if (!Array.isArray(rows) || rows.length>MAX_BOXES || !rows.every(envelope))
        throw new Error('Invalid relay storage. Check the configured data directory.');
      this.boxes=new Map(rows.map(row=>[row.slot,row]));
      this.sweep(now);
    }
  }
  commit(next) {
    if (this.file) {
      // Write the complete new snapshot before exposing it, even to readers.
      const temp=this.file+'.next';
      try {
        writeFileSync(temp,JSON.stringify([...next.values()]),{mode:0o600,flush:true});
        renameSync(temp,this.file);
      } catch(error) {
        if(existsSync(temp))unlinkSync(temp);
        throw error;
      }
    }
    this.boxes=next;
  }
  sweep(now) {
    const next=new Map();
    for(const [slot,item] of this.boxes)
      if (item.t>now-HOUR && item.t<=now+60000) next.set(slot,item);
    if(next.size!==this.boxes.size) this.commit(next);
  }
  sync(request,now=Date.now()) {
    if (!requestShape(request)) throw new RangeError('Bad request');
    this.sweep(now);
    const next=new Map(this.boxes), stored=[];
    for(const item of request.write) {
      if(item.t<=now-HOUR || item.t>now+60000) continue;
      const previous=next.get(item.slot);
      if(!previous || item.t>previous.t) {
        next.set(item.slot,{slot:item.slot,t:item.t,body:item.body});
        stored.push(item.slot);
      } else if (item.t===previous.t) stored.push(item.slot);
    }
    if(next.size>MAX_BOXES) return null;
    if(stored.some(slot=>next.get(slot)!==this.boxes.get(slot))) this.commit(next);
    return {version:1,stored,items:request.read.map(slot=>next.get(slot)).filter(Boolean)};
  }
}

export function relayServer({token,file,clock=Date.now,limit=600,tls,accounts=null,backupOnly=false,feeds=false,fetcher=fetch}) {
  if(!validSlot(token)) throw new Error('Set a private 32-byte relay key with node setup.mjs first.');
  const expected=Buffer.from('Bearer '+token);
  const reports=new SurfaceReports(),mail=new Mailboxes(file,clock());
  const pins=new LatestPins(file,clock());
  let windowStart=clock(), count=0;
  const makeServer=tls?createTLS:createServer;
  const anonymous=feeds===true&&!backupOnly?publicFeeds({clock,fetcher}):null;
  const official=privateFeeds(clock);
  const server=makeServer({...tls,maxHeaderSize:4096,requestTimeout:12000,headersTimeout:10000},async (req,res)=>{
    if(anonymous&&req.url.startsWith('/mountain/'))return anonymous(req,res);
    res.setHeader('Access-Control-Allow-Origin','*');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
    res.setHeader('Access-Control-Max-Age','600');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    const end=(status,body={})=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
      res.end(status===204?'':JSON.stringify(body));
    };
    const path=req.url;
    const maxRequest=path==='/v2/mail'?mailLimit+MAX_REQUEST:path==='/v2/vault'?vaultLimit:MAX_REQUEST;
    const isAccount=path==='/v2/account'||path==='/v2/vault';
    if(isAccount?!accounts:backupOnly||!['/v1/sync','/v2/source','/v2/reports','/v2/mail'].includes(path))return end(404);
    if (req.method==='OPTIONS') return end(204);
    if (req.method!=='POST') return end(405);
    const auth=Buffer.from(req.headers.authorization||'');
    if(auth.length!==expected.length || !timingSafeEqual(auth,expected)) return end(401);
    if(clock()-windowStart>=60000 || clock()<windowStart) {windowStart=clock();count=0;}
    if(++count>limit) return end(429);
    if(req.headers['content-type']?.split(';')[0]!=='application/json') return end(415);
    if(Number(req.headers['content-length'])>maxRequest) return end(413);
    try {
      const parts=[];
      let bytes=0;
      for await(const part of req) {
        bytes+=part.length;
        if(bytes>maxRequest) return end(413);
        parts.push(part);
      }
      const msg=JSON.parse(Buffer.concat(parts).toString('utf8'));
      if(path==='/v2/account')return end(200,await accounts.account(msg,clock()));
      if(path==='/v2/vault')return end(200,accounts.vault(msg,clock()));
      if(path==='/v2/mail')return end(200,mail.run(msg,clock()));
      if(path==='/v2/source')return end(200,await official(msg?.key,fetcher));
      if(path==='/v2/reports')return end(200,reports.run(msg,clock()));
      const result=pins.sync(msg,clock());
      if(result) end(200,result);
      else end(503);
    } catch (error) {
      if(error instanceof AccountError)return end(error.status,{code:error.code});
      end(error instanceof SyntaxError || error instanceof RangeError ? 400 : 503);
    }
  });
  const clean=setInterval(()=>{
    try {pins.sweep(clock());reports.sweep(clock());mail.sweep(clock());}
    catch {console.error('Could not expire saved messages. Check disk access.');}
  },15000);
  clean.unref();
  server.once('close',()=>clearInterval(clean));
  return server;
}

if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  const dir=process.env.RELAY_DIR||fileURLToPath(new URL('./data/',import.meta.url));
  const keyFile=resolve(dir,'token');
  const token=process.env.RELAY_TOKEN||(existsSync(keyFile)?readFileSync(keyFile,'utf8').trim():'');
  const {RELAY_TLS_CERT:cert,RELAY_TLS_KEY:key}=process.env;
  if(!!cert!==!!key) throw new Error('Provide both RELAY_TLS_CERT and RELAY_TLS_KEY for HTTPS.');
  const tls=cert?{cert:readFileSync(cert),key:readFileSync(key),minVersion:'TLSv1.2'}:undefined;
  const backupOnly=process.env.BACKUP_ONLY==='1';
  const accounts=backupOnly||process.env.ENABLE_BACKUPS==='1'?
    new Accounts(process.env.BACKUP_DIR||resolve(dir,'backups'),{
      sendCode:localMailer(process.env.SENDMAIL,process.env.BACKUP_FROM)
    }):null;
  const server=relayServer({token,file:backupOnly?undefined:resolve(dir,'latest.json'),tls,accounts,backupOnly,
    feeds:process.env.PUBLIC_FEEDS==='1'});
  const host=process.env.RELAY_BIND||'127.0.0.1', port=Number(process.env.RELAY_PORT||8787);
  server.listen(port,host,()=>console.log('OpenSlopes '+(backupOnly?'backup service':'relay')+' is listening on '+host+' port '+server.address().port+
    (tls?' with HTTPS.':' behind a proxy or on loopback.')));
}
