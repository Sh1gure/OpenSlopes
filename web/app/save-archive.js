import {tr} from './locale.js';
import {$,esc} from './ui.js';
import {modal,close} from './sheets.js';
import {prettyBytes,note} from './controls.js';
import {download} from './recorder.js';
import {backupParts} from './portable.js';
import {encryptArchive} from './encrypted.js';

// One file for ordinary exports. Larger libraries get a separate user action
// per file so mobile pickers and download limits cannot skip later parts.
export async function saveArchive(name,records,preferences=null,password=null,limit){
  if(password!==null&&password.length<10)throw new Error(tr('Use a passphrase of at least 10 characters.'));
  const parts=backupParts(records,preferences,limit);
  const suffix=password===null?'.json':'.private.json';
  const file=async(part,filename)=>{
    const text=password===null?part.text:await encryptArchive(part.text,password);
    await download(filename,text,'application/json');
  };
  const sheet=$('#sheet'),anchor=sheet.querySelector('.sheet-head');
  const current=()=>sheet.open&&anchor?.isConnected;
  let part=(await parts.next()).value;
  if(!current())return false;
  if(part.last){await file(part,name+suffix);return current();}
  let closed=false;
  const cleanup=()=>{
    if(sheet.open&&$('#archivePart')){sheet.addEventListener('close',cleanup,{once:true});return;}
    closed=true;password=null;part=null;
    parts.return().catch(()=>{});
  };
  sheet.addEventListener('close',cleanup,{once:true});
  const present=()=>{
    if(closed)return;
    const filename=name+'-'+part.series.slice(0,6)+'-part-'+String(part.part).padStart(3,'0')+suffix;
    modal(tr('Save backup in parts'),
      note(tr('Save each file in the same folder. Every part can be restored separately.'))+
      `<div class="flow" id="archivePart"><b>${tr('Part')} ${part.part}${part.last?' · '+tr('Final file'):''}</b>
      <small style="overflow-wrap:anywhere">${esc(filename)}</small><small>${tr('Before protection')} · ${prettyBytes(new Blob([part.text]).size)}</small></div>
      <p id="formError" role="alert"></p>
      <button class="primary full" id="saveArchivePart">${tr('Save this part')}</button>
      <div id="nextArchive" hidden>${note(tr('Check the file was saved. If you cancelled, save this part again.'))}
      <button class="outline full" id="nextArchivePart">${part.last?tr('Done'):tr('Next part')}</button></div>`);
    const save=$('#saveArchivePart'),next=$('#nextArchivePart'),err=$('#formError');
    const pending=on=>{save.disabled=next.disabled=on;err.textContent='';};
    save.onclick=async()=>{
      pending(true);
      try{
        await file(part,filename);
        if(save.isConnected&&!closed){$('#nextArchive').hidden=false;save.textContent=tr('Save again');}
      }catch(e){err.textContent=e.message;}
      save.disabled=next.disabled=false;
    };
    next.onclick=async()=>{
      if(part.last)return close();
      pending(true);
      try{
        const result=await parts.next();
        if(!next.isConnected||closed)return;
        part=result.value;
        present();
      }catch(e){
        err.textContent=e.message+' '+tr('This backup is incomplete. Start again.');
        save.disabled=false;
      }
    };
  };
  present();
  return false;
}
