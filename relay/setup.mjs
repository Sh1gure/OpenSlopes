// Run locally on the host. The generated group invite is printed here only.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const inviteOrigin=process.argv[2] || 'http://127.0.0.1:8787';
let url;
try {url=new URL(inviteOrigin);}
catch {throw new Error('Provide the public HTTPS address of the relay.');}
if((url.origin!==inviteOrigin && url.origin+'/'!==inviteOrigin) ||
  (url.protocol!=='https:' && url.origin!=='http://127.0.0.1:8787') ||
  !/^[a-z0-9.-]+$/.test(url.hostname)) throw new Error('Use an HTTPS origin without a path.');
const file=name=>fileURLToPath(new URL(name,import.meta.url));
mkdirSync(file('backups'),{recursive:true,mode:0o700});
mkdirSync(file('data'),{recursive:true,mode:0o700});
if(!existsSync(file('data/token')))
  writeFileSync(file('data/token'),randomBytes(32).toString('base64url')+'\n',{mode:0o600,flag:'wx'});
const token=readFileSync(file('data/token'),'utf8').trim();
if(!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid data/token. Keep the key file private.');
if (url.protocol==='https:' && !url.port) {
  const owner=[process.getuid?.()??1000,process.getgid?.()??1000].join(':');
  writeFileSync(file('.env'),'RELAY_DOMAIN='+url.hostname+'\nRELAY_USER='+owner+'\n',{mode:0o600});
}
console.log('Private group invite for Friends → Internet relay. Send it only to your group.');
console.log(url.origin+'#'+token);
