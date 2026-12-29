// Split between complete records. Every part remains an ordinary version 1
// backup, even when it contains only routes or plans. Hold one part in memory.
import {tr} from './locale.js';
import {random} from './encrypted.js';

const encoder=new TextEncoder();
const cap=12*1024*1024;
const batchId=()=>Array.from(random(8),n=>n.toString(16).padStart(2,'0')).join('');

export async function* backupParts(records,preferences=null,limit=cap){
  const series=batchId();
  let part=1;
  let fields={sessions:[]},bytes=0,rows=0;
  const finish=last=>{
    const data={format:'OpenSlopes',version:1};
    if(preferences)data.preferences=preferences;
    if(!last||part>1)data.batch={series,part,last};
    const segments=Object.entries(fields).map(([field,values])=>`"${field}":[${values.join(',')}]`);
    const text=JSON.stringify(data).slice(0,-1)+','+segments.join(',')+'}';
    // Leave room for base64 expansion when this file is protected.
    if(encoder.encode(text).length>72*1024*1024)throw new Error(tr('One item is too large to back up.'));
    const result={text,part,last,series,rows};
    fields={sessions:[]};bytes=0;rows=0;part++;
    return result;
  };
  for await(const [field,item] of records){
    if(!item||!['sessions','places','trips'].includes(field))throw new Error(tr('Your library changed. Start the backup again.'));
    const record=JSON.stringify(item),size=encoder.encode(record).length+1;
    if(rows&&(bytes+size>limit||rows>=2000))yield finish(false);
    (fields[field]??=[]).push(record);
    bytes+=size;rows++;
  }
  yield finish(true);
}

export function previewParts(segments){
  const all=new Map();
  for(const entry of segments){
    if(!entry)continue;
    const {series,part,last}=entry;
    if(!/^[a-f0-9]{16}$/.test(series)||!Number.isSafeInteger(part)||part<1||part>100000||typeof last!=='boolean')continue;
    let group=all.get(series);
    if(!group)all.set(series,group={parts:new Set(),end:null});
    group.parts.add(part);
    if(last)group.end=part;
  }
  return [...all.values()].map(({parts,end})=>{
    const values=[...parts].sort((a,b)=>a-b);
    const complete=end===values.length&&values.at(-1)===end;
    return tr('Backup parts')+' · '+values.join(', ')+' · '+(complete?tr('Complete set'):
      tr('Partial set. Import the remaining parts separately to restore everything.'));
  });
}
