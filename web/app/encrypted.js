import { tr } from './locale.js';
// Encrypted export format v1. The password and derived key never enter the envelope.
import { fromByteArray, toByteArray } from 'base64-js';
const encoding=new TextEncoder(), header=encoding.encode('OpenSlopes archive v1');
export const random=size=>crypto.getRandomValues(new Uint8Array(size));
async function derive(password,salt){
  if(!crypto.subtle)throw new Error(tr('Protected backups require HTTPS or the native app.'));
  if(typeof password!=='string'||password.length<10)throw new Error(tr('Use a passphrase of at least 10 characters.'));
  const raw=await crypto.subtle.importKey('raw',encoding.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,hash:'SHA-256',iterations:600000},raw,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function encryptArchive(text,password){
  const salt=random(16),iv=random(12),key=await derive(password,salt);
  const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header},key,encoding.encode(text));
  return JSON.stringify({format:'OpenSlopes private',version:1,salt:fromByteArray(salt),iv:fromByteArray(iv),content:fromByteArray(new Uint8Array(bytes))});
}
export async function decryptArchive(input,password){
  const data=typeof input==='string'?JSON.parse(input):input;
  if(data?.format!=='OpenSlopes private'||data.version!==1)throw new Error(tr('Unsupported protected backup.'));
  try{
    const salt=toByteArray(data.salt),iv=toByteArray(data.iv);
    if(iv.length!==12||salt.length!==16)throw new Error();
    const key=await derive(password,salt);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:header},key,toByteArray(data.content));
    return new TextDecoder().decode(plain);
  }catch{throw new Error(tr('The password is incorrect or the backup was modified.'));}
}
