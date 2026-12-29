import { tr,isCzech } from './locale.js';
import { $,esc,dateLabel } from './ui.js';
import { stamp } from './mountain-info.js';
import { action,form,check,field,group,line,note,prettyBytes } from './controls.js';
import { modal } from './sheets.js';
import { parseInvite } from './internet.js';
import { accountCall } from './cloud.js';
import { restoreKey,validKey } from './locker.js';
import { download } from './recorder.js';

const enabled=id=>$('#'+id)?.checked===true;
const pass=(id,title,newOne=false)=>field(id,title,'','password','required maxlength="512" '+(newOne?'minlength="15" autocomplete="new-password"':'autocomplete="current-password"'));
const codeField=()=>field('emailCode',tr('Email confirmation code'),'','text','inputmode="numeric" pattern="[0-9]{8}" autocomplete="one-time-code"')+
  action('emailCode',tr('Send code to this address'))+'<span class="caption" id="mailStatus" role="status"></span>';
const status=c=>{
  const {s,err,next,request}=c.cloud;
  if(request)return tr('Syncing…');
  if(err)return err+(next>Date.now()&&s.auto?tr(' Next try ')+stamp(next)+'.':'');
  if(!s.last)return tr('No backup exchange yet.');
  return tr('Last exchange ')+stamp(s.last);
};
const title=row=>(row?.date?dateLabel(row.date)+' · ':'')+(row?.label||tr('Deleted copy'));
const remoteItems=v=>Object.values(v.s.index).filter(x=>x.hash);
function selectionSummary(c){
  const v=c.cloud,s=v.s;
  const selected=Object.values(s.selected).filter(x=>x.active).length;
  const online=remoteItems(v).length;
  const missing=v.local().filter(row=>s.selected[row.key]?.active&&!s.index[row.key]?.hash).length;
  const selection=isCzech()?'Vybráno '+selected:selected+' selected';
  const copies=isCzech()?'Na serveru '+online:online+' online';
  const summary=`<div class="backup-counts" role="status"><b>${selection}</b><b>${copies}</b></div>`;
  const lines=[s.auto?tr('Automatic sync on'):tr('Manual sync'),
    prettyBytes(s.bytes)+(s.limit?tr(' of ')+prettyBytes(s.limit):''),status(c),
    v.pending?v.pending+tr(' changes waiting'):''].filter(Boolean);
  return summary+note(lines.join(' · '))+
    (missing?`<p class="hint" id="backupLocalOnly"><b>${tr('Selected with no online copy')} · ${missing}</b></p>`:'')+
    (!s.auto&&selected?note(tr('Use Sync now to send changes. Saving your selection alone leaves the files on this device.')):'');
}
function account(c){
  const v=c.cloud,s=v.s;
  if(!s){
    const connected=c.friends.link?.config;
    return form(tr('Private backup'),
      note(tr('OpenSlopes works without an account. Use a private server you trust for optional backup and device sync. No login or track is sent until you choose a server and sign in.'))+
      field('accountServer',tr('Backup invitation'),'','password','placeholder="https://…#…" autocomplete="off" spellcheck="false"')+
      note(tr('Use an invitation from a server with private backup enabled. Friends cannot access your logbook using the group invitation.')),
      tr('Check server'),()=>chooseServer(c,parseInvite($('#accountServer').value)),
      connected?action('accountOnRelay',tr('Use ')+new URL(connected.origin).host):'');
  }
  modal(tr('Private backup'),`<div class="flow"><b style="overflow-wrap:anywhere">${esc(s.email)}</b><small>${esc(new URL(s.config.origin).host)}</small></div>`+
    (v.ready?
      selectionSummary(c)+
      group(action('syncBackup',tr('Sync now'),'','primary'),action('backupList',tr('Restore or remove')))+
      (v.conflicts.length?line('syncReview',tr('Review conflicts'),v.conflicts.length+tr(' copies need a choice')):'')+
      line('chooseBackup',tr('Select days & places'),tr('Automatic backup, edits and deletion'))+
      line('exportCloud',tr('Export server copy'),tr('Decrypted JSON · includes private GPS data')):
      note(s.proof?tr('Use your restore key to open the existing backup on this device.'):tr('Create your own restore key to use backup. No records are selected automatically.'))+
      action('unlockCloud',s.proof?tr('Unlock backup'):tr('Set up backup'),'','primary'))+
    line('accountSettings',tr('Account settings'),tr('Password, email, other devices and deletion'))+
    action('signOut',tr('Sign out'),'','quiet')+
    note(tr('This session expires ')+stamp(s.expires)+'. Online backups exclude health readings, friends, live pins and sharing permissions.'));
}
async function chooseServer(c,config){
  const info=await accountCall(config,'account',{op:'info'});
  if(info.version!==1)throw new Error(tr('Unsupported backup service.'));
  c.cloud.setup={config,emailCodes:!!info.emailCodes};
  auth(c,'login');
}
function auth(c,mode){
  const {emailCodes,config}=c.cloud.setup;
  const create=mode==='register',reset=mode==='recover',login=mode==='login';
  const label=create?tr('Create account'):reset?tr('Reset password'):tr('Sign in');
  form(label,note(tr('Server · ')+new URL(config.origin).host+(emailCodes?tr(' · Address confirmation is available.'):tr(' · Email is your sign-in name. This private server does not send email. Keep the recovery code.')))+
    field('accountEmail',tr('Email'),'','email','required maxlength="254" autocomplete="username" autocapitalize="off" spellcheck="false"')+
    (reset?field('recoveryCode',tr('Account recovery code'),'','password','autocomplete="off" '+(emailCodes?'':'required')):'')+
    (!login&&emailCodes?(reset?note(tr('Use the recovery code or an email confirmation code.')):'')+codeField():'')+
    pass('accountPassword',login?tr('Password'):tr('New password · 15 or more characters'),!login)+
    (!login?pass('accountRepeat',tr('Repeat password'),true):'')+
    (!reset?check('rememberAccount',tr('Stay signed in on this private device for 30 days'))+note(tr('This stores the session and unlocked backup key in this app on your device. Otherwise, sign in again after closing the app.')):'')+
    (create?note(tr('The account server receives your email and password over the connection. Use a unique password. Backup contents are encrypted on your device.')):''),
    label,async()=>{
      const password=$('#accountPassword').value,email=$('#accountEmail').value.trim();
      if(!login&&password!==$('#accountRepeat').value)throw new Error(tr('The passwords do not match.'));
      const reply=await c.cloud.authenticate(config,{op:mode,password,email,remember:enabled('rememberAccount'),
        recovery:$('#recoveryCode')?.value.trim(),code:$('#emailCode')?.value.trim()});
      if(reply.recovery)return secret(c,'recovery',reply.recovery,reset?()=>auth(c,'login'):()=>account(c),email);
      account(c);
    },group(login?action('authMode',tr('Register'),'register'):action('authMode',tr('Sign in'),'login'),
        reset?'':action('authMode',tr('Recover account'),'recover'))+
        action('account',tr('Change server'),'','quiet'));
}
function secret(c,kind,value,done,email=c.cloud.s?.email){
  const backup=kind==='backup',label=backup?tr('Backup restore key'):tr('Account recovery code');
  const meaning=backup?tr('This key opens the encrypted logbook. You will need it on your other devices. The server cannot recover it.'):
    tr('Use this code once to reset your account password. It cannot decrypt your logbook. A password reset signs out all devices and replaces the recovery code.');
  form(label,note(meaning)+
    `<label class="field">${label}<textarea id="privateCode" readonly rows="2" spellcheck="false">${esc(value)}</textarea></label>`+
    `<div class="grid2"><button type="button" class="outline" id="copyPrivate">${tr("Copy")}</button><button type="button" class="outline" id="savePrivate">${tr("Save to file")}</button></div>`+
    note(tr('Keep this code separate from your password. Never post a screenshot or share this file.'))+
    check('savedSecret',tr('I saved this code somewhere private')),
    backup?tr('Enable encrypted backup'):tr('Continue'),async()=>{
      if(!enabled('savedSecret'))throw new Error(tr('Save the code before continuing.'));
      await done();
    });
  const button=$('#copyPrivate'),file=$('#savePrivate'),dialog=$('#sheet');
  button.onclick=async()=>{
    try{
      if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);
      else{const node=$('#privateCode');node.focus();node.select();if(!document.execCommand('copy'))throw new Error();}
      button.textContent=tr('Copied');
    }catch{const node=$('#privateCode');node.focus();node.select();button.textContent=tr('Select Copy');}
  };
  file.onclick=async()=>{
    try{await download('OpenSlopes-'+kind+'-code.txt','OpenSlopes · '+label+'\n'+email+'\n'+value+'\n\n'+meaning+'\n','text/plain');}
    catch(e){$('#formError').textContent=e.message;}
  };
  const clean=()=>{
    if(file.isConnected){$('#privateCode').value='';button.onclick=null;file.onclick=null;$('#osForm').onsubmit=null;}
  };
  dialog.addEventListener('close',clean,{once:true});
}
function unlock(c){
  const v=c.cloud;
  if(!v.s.proof){
    const key=restoreKey();
    return secret(c,'backup',key,async()=>{await v.unlock(key);if(v.s)chooseBackup(c);else account(c);});
  }
  form(tr('Unlock backup'),field('restoreKey',tr('Backup restore key'),'','password','required autocomplete="off" autocapitalize="off" spellcheck="false"')+
    note(tr('Use the key saved when you set up device backup. The account recovery code is separate.')),
    tr('Unlock'),async()=>{
      const value=$('#restoreKey').value.trim();
      if(!validKey(value))throw new Error(tr('Paste the complete restore key.'));
      await v.unlock(value);account(c);
    });
}
function chooseBackup(c){
  const v=c.cloud,s=v.s,local=v.local();
  form(tr('Select days & places'),
    check('autoBackup',tr('Sync changes automatically while the app is open'),s.auto)+
    check('newBackup',tr('Include new days and saved places from now on'),s.future)+
    check('autoRestore',tr('Restore new items backed up by my other devices'),s.pull)+
    check('autoErase',tr('Also remove the online copy when I delete a synced item here'),s.erase)+
    note(tr('Choose what leaves this device. Each selected day includes its notes, edits, positions and times. Places include names and notes. Clearing a checkbox stops sync and keeps the existing backup.'))+
    (local.length?`<div class="grid2"><button type="button" class="quiet" id="selectAll">${tr("Select all")}</button><button type="button" class="quiet" id="clearAll">${tr("Clear all")}</button></div>`:
    note(tr('No local days or places yet.')))+
    '<div class="trip-list">'+local.map((r,i)=>check('backupItem'+i,title(r),s.selected[r.key]?.active)).join('')+'</div>',
    tr('Save choices'),async()=>{
      await v.options(local.map((r,i)=>[r.key,enabled('backupItem'+i)]),{auto:enabled('autoBackup'),future:enabled('newBackup'),pull:enabled('autoRestore'),erase:enabled('autoErase')});
      account(c);
    },action('account',tr('Cancel'),'','quiet'));
  const all=on=>local.forEach((v,i)=>$('#backupItem'+i).checked=on);
  if(local.length){$('#selectAll').onclick=()=>all(true);$('#clearAll').onclick=()=>all(false);}
}
function backupList(c,onlyConflicts=false){
  const v=c.cloud,s=v.s,locals=new Map(v.local().map(x=>[x.key,x]));
  const localOnly=[...locals.keys()].filter(key=>s.selected[key]?.active&&!s.index[key]?.hash);
  const keys=onlyConflicts?v.conflicts:[...new Set([...v.conflicts,...localOnly,...remoteItems(v).map(x=>x.key)])];
  const row=key=>{
    const remote=s.index[key],local=locals.get(key),p=s.selected[key];
    return line('backupItem',title(remote?.hash?remote:local),[p?.conflict?tr('Review changes'):p?.active?tr('Selected'):local?tr('Paused'):tr('Available to restore'),
      remote?.hash?prettyBytes(remote.bytes):remote?.rev?tr('Removed online'):tr('No online copy'),local?tr('On this device'):tr('Only online')].join(' · '),key);
  };
  modal(onlyConflicts?tr('Review conflicts'):tr('Restore or remove'),note(status(c))+
    (keys.length?'<div class="rows">'+keys.map(row).join('')+'</div>':note(tr('No matching backup copies.')))+
    group(action('account',tr('Back')),action('syncBackup',tr('Sync now'))));
}
async function backupItem(c,key){
  const v=c.cloud,s=v.s,remote=s.index[key],local=await v.get(key);
  const localHash=await v.localDigest(key,local);
  const online=remote?.hash,rev=remote?.rev||0;
  const label=local?(local.title||local.name):tr('No local copy');
  const choice=(value,text)=>'<button class="outline full" type="button" data-choice="'+value+'">'+text+'</button>';
  modal(tr('Review copies'),note(tr('This device · ')+label)+note(tr('Backup · ')+(online?title(remote)+tr(' · revision ')+rev:rev?tr('Deleted or unavailable'):tr('No online copy')))+
    note(tr('Check both copies before choosing. Replacing a copy cannot be undone. If both changed, export your library first to keep both versions.'))+
    (online?choice('pull',local?tr('Replace this copy with backup'):tr('Restore to this device')):'')+
    (local?choice('push',online?tr('Replace backup with this copy'):rev?tr('Back up this copy again'):tr('Back up this copy')):'')+
    choice('keep',tr('Stop syncing and leave copies as they are'))+
    (online?choice('erase',tr('Delete online copy only')):'')+
    group(action('backupOptions',tr('Save local copy')),action('backupList',tr('Back'))));
  for(const node of document.querySelectorAll('#sheet [data-choice]'))node.onclick=()=>{
    const actionName=node.dataset.choice;
    const message={erase:tr('The online copy will be removed. This device keeps its local data.'),
      pull:tr('This restores the selected backup to this device and selects it for future sync.'),
      push:online?tr('This sends the selected item to your backup and replaces the earlier copy.'):tr('This sends the selected item to your backup.'),
      keep:tr('Automatic updates stop for this item. Both existing copies stay in place.')}[actionName];
    form(node.textContent,note(message),tr('Confirm'),async()=>{
      await v.resolve(key,actionName,rev,localHash);account(c);
    },action('backupItem',tr('Cancel'),key,'quiet'));
  };
}

function settings(c){
  const v=c.cloud;
  modal(tr('Account settings'),note(v.s.email+' · '+v.s.config.origin)+
    line('changeAccount',tr('Change email'),'','email')+
    line('changeAccount',tr('Change password'),'','password')+
    line('changeAccount',tr('Sign out other devices'),tr('End all other sessions'),'revoke')+
    line('changeAccount',tr('New recovery code'),tr('Invalidate the old account recovery code'),'recovery')+
    action('changeAccount',tr('Delete account'),'delete','danger outline')+action('account',tr('Back')));
}
function change(c,op){
  const v=c.cloud;
  const title={email:tr('Change email'),password:tr('Change password'),revoke:tr('Sign out other devices'),delete:tr('Delete account'),recovery:tr('Replace recovery code')}[op];
  if(!title)return;
  form(title,
    (op==='delete'?note(tr('Permanently remove your online account, encrypted logbook and all saved places on the backup server. Local recordings and the separate friends service stay untouched.')):'')+
    pass('currentPassword',tr('Current password'))+
    (op==='email'?field('accountEmail',tr('New email'),'','email','required maxlength="254" autocomplete="off"')+(v.s.emailCodes?codeField():''):'')+
    (op==='password'?pass('newPassword',tr('New password · 15 or more characters'),true)+pass('accountRepeat',tr('Repeat password'),true):'')+
    (op==='delete'?check('confirmErase',tr('Delete my account and all online backups')):note(tr('This signs out other devices. A backup restore key stays the same.'))),
    title,async()=>{
      if(op==='delete'&&!enabled('confirmErase'))throw new Error(tr('Review and confirm account deletion.'));
      const next=op==='email'?$('#accountEmail').value.trim():$('#newPassword')?.value;
      if(op==='password'&&next!==$('#accountRepeat').value)throw new Error(tr('The passwords do not match.'));
      const result=await v.manage({op,next,code:$('#emailCode')?.value.trim(),password:$('#currentPassword').value});
      if(result.recovery)return secret(c,'recovery',result.recovery,()=>account(c));
      if(op==='delete'){c.close();c.notify(tr('Account deleted. Local data was kept.'));return;}
      settings(c);c.notify(tr('Account updated.'));
    },action('accountSettings',tr('Cancel'),'','quiet'));
}
function signOut(c){
  form(tr('Sign out?'),note(tr('This removes the unlocked backup key, session and selection from this device. Save your restore key first. Local days and places stay here.'))+
    check('localSignOut',tr('Sign out offline · let the server session expire')),
    tr('Sign out'),async()=>{
      if(enabled('localSignOut'))await c.cloud.clear();
      else await c.cloud.manage({op:'logout'});
      c.close();c.notify(tr('Signed out.'));
    },action('account',tr('Cancel')));
}
export const accountActions={
  account,authMode:auth,chooseBackup,unlockCloud:unlock,changeAccount:change,accountSettings:settings,signOut,
  backupItem,backupList:c=>backupList(c),syncReview:c=>backupList(c,true),
  exportCloud:c=>form(tr('Export server copy'),note(tr('Download an unencrypted JSON backup of your online days and places, including GPS data and personal notes.')),
    tr('Save backup'),async()=>{if(await c.cloud.export())account(c);},action('account',tr('Cancel'))),
  async syncBackup(c){
    const button=$('#sheet [data-act=syncBackup]');
    if(button){button.disabled=true;button.textContent=tr('Syncing…');}
    await c.cloud.sync();if(button?.isConnected&&$('#sheet').open)account(c);
  },
  accountOnRelay:c=>chooseServer(c,c.friends.link.config),
  async emailCode(c){
    const status=$('#mailStatus'),email=$('#accountEmail').value.trim();
    if(!$('#accountEmail').reportValidity())return;
    status.textContent=tr('Requesting a code…');
    try{await accountCall(c.cloud.s?.config||c.cloud.setup.config,'account',{op:'code',email});
      status.textContent=tr('The code expires in ten minutes.');}
    catch(e){status.textContent=e.message;}
  }
};
