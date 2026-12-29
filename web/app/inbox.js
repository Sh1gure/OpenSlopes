import { tr,counted } from './locale.js';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { $,esc,stat,dateLabel } from './ui.js';
import { icon } from './icons.js';
import { action,group,field,line,check,form,note,pickFiles,copyText } from './controls.js';
import { modal,close } from './sheets.js';
import { linkFor } from './post.js';
import { AREAS } from './atlas.js';
import { call,native,download } from './recorder.js';
import { ageText,stamp } from './mountain-info.js';
import {parseInvite} from './internet.js';
import {tempActive} from './mesh.js';

const qr=(selector,value)=>QRCode.toCanvas($(selector),value,{margin:4,width:600,errorCorrectionLevel:'M',color:{dark:'#10233aff',light:'#ffffffff'}});
const readProfile=async file=>{
  if(file.size>15e6)throw new Error(tr('Choose an image under 15 MB.'));
  const bitmap=await createImageBitmap(file);
  const x=document.createElement('canvas'),g=x.getContext('2d');
  x.width=x.height=168;
  const size=Math.min(bitmap.width,bitmap.height);
  g.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,x.width,x.height);
  bitmap.close();return x.toDataURL('image/jpeg',.84);
};
export const avatar=(name,photo)=>photo?`<img class="avatar" alt="" src="${esc(photo)}">`:`<span class="avatar">${esc([...(name||'?')][0].toUpperCase())}</span>`;
export function toolbar(c){
  const n=c.social.inbox.length;
  return `<div class="soc-nav">
    ${action('identitySettings',tr('Profile'),'','outline','friends')}
    ${action('inbox',n?tr('Requests · ')+n:tr('Invitations'),'',n?'primary':'outline','qr')}
    ${action('trips',tr('Trips'),'','outline','calendar')}
    ${action('friendsBoard',tr('Compare'),'','outline','stats')}
    ${action('postHealth',tr('Delivery'),'','outline','radio')}
  </div>`;
}
export function profileLinks(s,f){
  const g=s.grant(f.id),p=s.s.data[f.id];
  const message=f.temp?tr('Trip contact through ')+dateLabel(f.temp.end):tr('Manage sharing permissions');
  return `<div class="rows">
    ${line('sharing',tr('Sharing & alerts'),message,f.id)}
    ${line('compareDays',tr('Shared days & totals'),s.days(f).length?tr('Compare daily stats'):tr('No shared days yet'),f.id)}
    ${!f.temp?line('privateTracks',tr('Shared tracks'),(p?.tracks?.length||0)+tr(' available for replay'),f.id)+
      line('sharedItems',tr('Places & collections'),(p?.places?.length||0)+tr(' received · ')+g.places.length+tr(' outgoing'),f.id):''}
    ${line('postFiles',tr('Personal exchange'),tr(s.post?.status(f.id)||'Off'),f.id)}
    ${f.temp?line('newInvite',tr('Become friends'),tr('Exchange a permanent invitation')):''}
  </div>`;
}
const postSwitch=(c)=>c.social.relay?check('allowExchange',tr('Use our relay for encrypted invitations and personal updates'),c.social.s.enabled):'';
async function postChoice(c){
  const el=$('#allowExchange');if(!el)return;
  if(el.checked)await c.social.enable(true);
  else if(c.social.s.enabled)throw new Error(tr('Turn off the personal inbox from Delivery first.'));
}
function inbox(c){
  const s=c.social;
  const outgoing=s.s.invites.map((v,i)=>line('offerCard',
    v.link.trip?.name||tr('Friend invitation'),v.decision?(v.accepted?tr('Accepted'):tr('Declined'))+' · '+v.request.name:v.request?tr('Request from ')+v.request.name:tr('Waiting · expires ')+stamp(v.link.expires),i)).join('');
  const pending=s.s.responses.map((v,i)=>line('responseCard',v.link.name+(v.link.trip?' · '+v.link.trip.name:''),
    v.done?v.accepted?tr('Accepted'):tr('Declined'):v.stored?tr('Waiting for approval'):tr('Request ready'),i)).join('');
  modal(tr('Invitations'),group(action('newInvite',tr('Invite friend'),'','primary'),action('enterLink',tr('Open link or QR')))+
    note(tr('Create a separate link per person. Review requests here before adding a contact. Only names, public friend IDs and any invited itinerary are exchanged. Your relay key stays private.'))+
    group(action('syncInbox',tr('Check for updates')),action('postHealth',tr('Delivery settings')))+
    (s.ready?note(tr('Relay inbox on · ')+(s.error||(!s.last?tr('Waiting for the first update'):ageText(s.last)))):note(tr('For offline exchange, pass the invitation, request and decision back and forth. You can paste any step under Open link or QR.')))+
    (outgoing?`<h3>${tr("Sent invitations & requests to review")}</h3><div class="rows">`+outgoing+'</div>':'')+
    (pending?`<h3>${tr("Your requests")}</h3><div class="rows">`+pending+'</div>':'')+
    group(action('myId',tr('My ID')),action('addFriend',tr('Add by ID'))));
}
async function code(c,msg,title,extra=''){
  const url=linkFor(msg,location.href);
  c.currentLink=url;
  modal(title,(url.length<1550?`<canvas class="social-qr" id="joinQR" aria-label="${tr("Invitation QR code")}"></canvas>`:'')+
    note(tr('Give this only to the intended person. An invitation expires in seven days or when the trip ends, whichever comes first.'))+
    `<label class="field">${tr("Link")}<input id="joinCode" readonly value="${esc(url)}"></label>`+
    group(action('copyJoin',tr('Copy link'),'','primary'),native||navigator.share?action('sendJoin',tr('Share…')):'')+extra+action('inbox',tr('All invitations'),'','quiet'));
  $('#joinCode').onclick=e=>e.target.select();
  if($('#joinQR'))await qr('#joinQR',url);
}
function profile(c){
  const s=c.social.s;
  form(tr('My profile'),'<div class="row">'+avatar(s.name,s.picture)+group(action('avatar',tr('Choose picture')),s.picture?action('noAvatar',tr('Remove picture')):'')+'</div>'+
    field('myName',tr('Display name'),s.name,'text','required maxlength="36" autocomplete="nickname"')+
    note(tr('Used for new invitations. Pictures are resized on this device. Choose which friends receive your picture in Sharing & alerts.')),
    tr('Save'),async()=>{
      const name=$('#myName').value.trim();if(!name)throw new Error(tr('Enter a name.'));
      s.name=name;await c.social.save();close();c.friends.showIfVisible();
    },action('myId',tr('My ID & QR')));
}
const identity=(s)=>field('linkName',tr('Your display name'),s.name,'text','required maxlength="36" autocomplete="nickname"');
function newInvite(c,tripId){
  const t=tripId?c.tripVault.get(tripId):null;
  form(t?tr('Invite to ')+t.name:tr('Invite a friend'),identity(c.social.s)+
    note(t?tr('Guests will see dates, resorts and the accepted participant list, including display names and public IDs. Each person chooses what to share.'):tr('The recipient can ask to add you. Check their public ID before you accept.'))+
    postSwitch(c),tr('Create one-use link'),async()=>{
      const name=$('#linkName').value.trim();
      await postChoice(c);
      const entry=await c.social.issue(tripId,name);
      return code(c,entry.link,t?tr('Trip invitation'):tr('Friend invitation'));
    });
}
async function handleLink(c,value){
  const msg=c.social.review(value);
  if(msg.op!=='ask'){await c.social.receiveCode(msg);return inbox(c);}
  const trip=msg.trip;
  form(trip?tr('Join ')+trip.name+'?':tr('Friend request'),
    note((trip?tr('Trip organized by '):tr('From '))+msg.name+' · '+msg.host)+
    (trip?note(dateLabel(trip.start)+' – '+dateLabel(trip.end)+' · '+trip.areas.map(k=>AREAS.get(k)?.title||k).join(', '))+
      note(tr('After approval, participants can see your name and public ID. Temporary contacts end when the trip does. Location and summaries start off.')):'')+
    identity(c.social.s)+postSwitch(c)+note(tr('Only accept a link from someone you know. Your public ID and display name will be in the request.')),
    tr('Request to join'),async()=>{
      const name=$('#linkName').value.trim();
      await postChoice(c);const row=await c.social.respond(msg,name);
      await code(c,row.request,tr('Your request'),note(c.social.ready?tr('Your relay will deliver this request.'):tr('Let the organizer open this request to decide.')));
    },action('inbox',tr('Decline'),'','text-btn'));
}
async function offerCard(c,i){
  const entry=c.social.s.invites[+i];
  if(!entry)return inbox(c);
  const extra=action('cancelOffer',tr('Remove invitation'),entry.link.key,'danger text-btn');
  if(entry.decision)return code(c,entry.decision,entry.accepted?tr('Accepted'):tr('Declined'),extra);
  if(!entry.request)return code(c,entry.link,tr('Your invitation'),extra);
  const link=entry.link,person=entry.request;
  form(tr('Review request'),note(person.name+' · '+person.id)+
    (link.trip?note(tr('Join ')+link.trip.name+tr('. They will receive the itinerary and member list.')):note(tr('Adding a friend does not enable any data sharing.')))+
    note(tr('Check the ID together before accepting.')),tr('Accept'),async()=>{
      await c.social.resolve(entry,true);return code(c,entry.decision,tr('Accepted'));
    },action('declineRequest',tr('Decline'),link.key,'danger outline'));
}
async function responseCard(c,i){
  const row=c.social.s.responses[+i];
  if(!row)return inbox(c);
  const extra=action('forgetRequest',tr('Remove request'),row.link.key,'danger text-btn');
  if(!row.done)return code(c,row.request,tr('Your request'),extra);
  modal(row.accepted?tr('Accepted'):tr('Declined'),note(row.link.name+(row.accepted?tr(' approved your request.'):tr(' declined your request.')))+
    (row.accepted&&row.link.trip?action('tripView',tr('View trip'),row.link.trip.id,'primary'):'')+extra);
}
async function imageCode(){
  const [file]=await pickFiles('image/*');if(!file)return;
  if(file.size>20e6)throw new Error(tr('Choose a smaller QR image.'));
  const source=await createImageBitmap(file);
  const canvas=document.createElement('canvas'),g=canvas.getContext('2d',{willReadFrequently:true});
  const zoom=Math.min(1,1800/Math.max(source.width,source.height));
  const w=canvas.width=Math.floor(zoom*source.width),h=canvas.height=Math.floor(zoom*source.height);
  g.drawImage(source,0,0,w,h);source.close();
  const data=jsQR(g.getImageData(0,0,w,h).data,w,h)?.data;
  if(!data)throw new Error(tr('Choose a clear QR image.'));
  return data;
}
export function scanTools(){
  return group(action('genericScan',tr('Scan QR'),'','outline','camera'),action('genericPhoto',tr('QR image'),'','outline','upload'))+
    '<video id="scanner" playsinline muted hidden></video>';
}
function readCode(c,txt){
  if(!txt)return;
  if($('#invite')){parseInvite(txt);$('#invite').value=txt;}
  else if($('#openLink')){c.social.review(txt);$('#openLink').value=txt;}
}
function sharing(c,id){
  const s=c.social,f=s.peer(id),g=s.grant(id);
  const checkin=f.beacon&&Date.now()-f.beacon[1]<120000?AREAS.get(f.beacon[0])?.title:'';
  const area=s.mesh.here&&AREAS.get(s.mesh.here[0])?.title;
  const match=s.mesh.sameResort(f);
  form(tr('Sharing · ')+f.name,
    (f.temp?note(tr('Trip contact · ')+dateLabel(f.temp.start)+' – '+dateLabel(f.temp.end)+tr('. Temporary sharing is limited to this trip and its resorts.')):'')+
    `<h3>${tr("Location rules")}</h3>`+
    check('broadcast',tr('Send my resort check-in while recording'),f.broadcast)+
    (f.temp?'':check('sameArea',tr('Only send my pin at the same resort'),f.same))+
    check('arrival',tr('Notify me when we are both recording here'),f.arrival)+
    note(tr('Check-ins share a mapped resort, start time and fix time. Both people must enable them to confirm a match. Keep the apps open for restricted sharing. No pin goes out until you also enable Share my position.'))+
    note((area?tr('You · ')+area:tr('You · no fresh check-in'))+' / '+f.name+' · '+(checkin||tr('no fresh check-in'))+(match?tr(' · Match confirmed'):''))+
    `<h3>${tr("Day summaries")}</h3>`+check('mailDays',tr('Send latest summaries through my personal inbox'),g.days)+
    (f.temp?'':check('permitCard',tr('Allow this friend to include my daily totals on a comparison card'),g.cards))+
    check('daySpeed',tr('Include top speed in shared day summaries'),f.daySpeed!==false)+
    note(tr('Nearby sharing is independent. A summary includes date, resort, sport, runs, distance, vertical and moving time. Anyone who receives it could keep a copy.'))+
    (!f.temp?`<h3>${tr("Private season comparisons")}</h3>`+check('scores',tr('Share my season totals'),g.scores)+
    check('rankSpeed',tr('Include season top speed in rankings'),g.speed)+check('sharePicture',tr('Share my profile picture'),g.picture)+
    note(tr('Season totals cover days, resorts, runs, lifts, distance, vertical and moving time. Only mutual participants are compared.')):'')+
    postSwitch(c)+note(s.relay?tr('Use the same relay on both phones.'):tr('Use Personal exchange for encrypted file delivery, or configure a relay.')),
    tr('Save choices'),async()=>{
      const v=id=>$('#'+id)?.checked===true;
      const broadcast=v('broadcast'),same=!!f.temp||v('sameArea'),arrival=v('arrival'),speed=v('rankSpeed');
      if(!broadcast&&(v('sameArea')||arrival))throw new Error(tr('Enable check-ins for the same-resort rule or arrival alerts.'));
      if(v('permitCard')&&!v('mailDays'))throw new Error(tr('Approve inbox summaries before sharing totals on cards.'));
      if(speed&&!v('scores'))throw new Error(tr('Season rankings need season totals. You can leave both off.'));
      if(v('sharePicture')&&!s.s.picture)throw new Error(tr('Add a profile picture in Friends first.'));
      if(f.temp&&!tempActive(f)&&(broadcast||v('mailDays')))throw new Error(tr('Wait until the trip starts to enable temporary sharing.'));
      if(arrival&&!f.arrival){
        if(native)await call('reminders',{enabled:true}).catch(()=>{});
        else if(globalThis.Notification?.permission==='default')await Notification.requestPermission().catch(()=>{});
      }
      const updated={...g,days:v('mailDays'),cards:v('permitCard'),scores:v('scores'),speed,picture:v('sharePicture')};
      await postChoice(c);
      if(f.same!==same||f.broadcast!==broadcast&&same)s.mesh.stopPosition(f);
      Object.assign(f,{same,arrival,broadcast,daySpeed:v('daySpeed')});
      await s.setGrant(id,updated);
      await s.checkHere();await c.friends.changed();c.friends.profile(f);
    },action('friendProfile',tr('Back'),id,'quiet'));
}
function health(c){
  const s=c.social,m=s.mesh,f=c.friends,link=f.link;
  const message=tr('Optional. Receive encrypted invitations, summaries, shared map items and selected tracks. Each sharing choice is separate. Both people need this inbox enabled for online delivery.');
  const status=(peer)=>{
    const state=peer.delivery;
    const delivery=state?({pending:tr('Pending'),expired:tr('Expired'),delivered:tr('Delivered')})[state.state]:null;
    const web=s.post.status(peer.id);
    return line('friendProfile',peer.name,[
      peer.share?tr('Nearby · ')+(delivery||tr('Waiting for exchange')):tr('Nearby summaries off'),
      peer.share&&state?.expired?tr('Earlier packet expired'):'',
      tr('Inbox · ')+tr(web),peer.lastDirect?tr('Last exchange ')+ageText(peer.lastDirect):''
    ].filter(Boolean).join(' · '),peer.id);
  };
  modal(tr('Delivery'),group(action('syncInbox',tr('Sync now'),'','primary'),action('internet',s.relay?tr('Manage relay'):tr('Connect a relay')))+
    (s.relay?note(tr('Pin service · ')+link.host+' · '+(link.error?link.error+tr(' Retry ')+stamp(link.next):link.last?tr('Last success ')+stamp(link.last):tr('Not checked'))):'')+
    `<h3>${tr("Personal inbox")}</h3>`+note(message)+
    action('toggleInbox',s.s.enabled?tr('Turn off inbox'):tr('Turn on inbox'),'','outline')+
    note([s.ready?tr('Online delivery enabled'):tr('File exchange available'),s.last?tr('Last success ')+stamp(s.last):'',s.error?s.error+tr(' Retry ')+stamp(s.next):''].filter(Boolean).join(' · '))+
    `<h3>${tr("Nearby exchange")}</h3>`+
    note((f.active?tr('Scanning for added IDs'):f.retryAt?tr('Retrying ')+stamp(f.retryAt):tr('Sync off'))+' · '+m.queue.length+tr(' to forward · ')+m.expired+tr(' expired'))+
    note(tr('Delivered means the other device confirmed receipt. A reply is required. Nearby packets expire after six hours. Personal inbox updates stay on the relay for at most seven days per copy. The relay sees timing and size.'))+
    '<div class="rows">'+m.friends.map(status).join('')+'</div>');
}
async function testRelay(c){
  const link=c.friends.link;
  if(!link.config)return c.friends.internetSettings();
  const result=$('#relayCheck');
  result.textContent=tr('Checking connection…');
  try{
    await link.verify(link.config.origin+'#'+link.config.token);
    result.textContent=tr('Pin service connected · ')+stamp(Date.now());
    if(c.social.s.enabled){
      await c.social.sync();result.textContent+=c.social.error?tr(' · Inbox unavailable'):tr(' · Inbox enabled');
    }
  }catch(e){result.textContent=e.message;}
}
export const inboxActions={
  identitySettings:profile,
  async avatar(c){
    const [file]=await pickFiles('image/jpeg,image/png,image/webp,image/heic');if(!file)return;
    const img=await readProfile(file);
    c.social.s.picture=img;await c.social.save();c.social.queue();profile(c);
  },
  async noAvatar(c){
    c.social.s.picture='';
    for(const g of Object.values(c.social.s.out))g.picture=false;
    await c.social.save();c.social.queue();profile(c);
  },
  sharing,postHealth:health,newInvite,inbox,offerCard,responseCard,
  friendProfile:(c,id)=>c.friends.profile(c.social.peer(id)),
  enterLink(c){
    form(tr('Open an invitation'),field('openLink',tr('Invitation, request or decision'),'','text','required maxlength="12100" autocomplete="off" autocapitalize="off" spellcheck="false"')+scanTools(),
      tr('Review'),()=>handleLink(c,$('#openLink').value));
  },
  readInvite:handleLink,
  copyJoin:c=>copyText(c.currentLink,c.notify),
  async sendJoin(c){
    if(native)return call('shareText',{text:c.currentLink});
    try{await navigator.share({text:c.currentLink});}catch(e){if(e.name!=='AbortError')throw e;}
  },
  async declineRequest(c,key){
    const entry=c.social.s.invites.find(r=>r.link.key===key);if(!entry)return inbox(c);
    return code(c,await c.social.resolve(entry,false),tr('Declined'));
  },
  async cancelOffer(c,key){
    c.social.s.invites=c.social.s.invites.filter(r=>r.link.key!==key);await c.social.save();inbox(c);
  },
  async forgetRequest(c,key){
    c.social.s.responses=c.social.s.responses.filter(r=>r.link.key!==key);await c.social.save();inbox(c);
  },
  async syncInbox(c){
    if(!c.social.relay)return c.friends.internetSettings();
    if(!c.social.s.enabled)return health(c);
    const previous=$('#sheetTitle'),invites=!!$('#sheet [data-act=newInvite]');
    await c.social.sync();
    if(!previous?.isConnected||!$('#sheet').open)return;
    if(invites)inbox(c);else health(c);
  },
  async toggleInbox(c){
    if(!c.social.s.enabled){
      if(!c.social.relay)return c.friends.internetSettings();
      await c.social.enable(true);return health(c);
    }
    form(tr('Turn off inbox?'),note(tr('This forgets incoming shared items, pending invitations and outgoing personal permissions. The app will try to replace previously sent items with an empty update. Offline copies may remain. Location and radio sharing have their own switches.')),
      tr('Turn off'),async()=>{
        const sent=await c.social.disconnect();health(c);
        if(!sent)c.notify(tr('Delivery failed. Previously sent updates expire within seven days.'));
      });
  },
  genericScan:c=>c.friends.scan(value=>readCode(c,value)),
  async genericPhoto(c){readCode(c,await imageCode());},
  async relayQR(c){
    const config=c.social.relay;
    if(!config)return;
    modal(tr('Private group QR'),`<canvas id="privateQR" class="social-qr" aria-label="${tr("Private relay invitation")}"></canvas>`+
      note(tr('Only let a trusted group member scan this code. It contains the private relay credential. They still need a separate friend invitation.'))+action('internet',tr('Done'),'','primary'));
    await qr('#privateQR',config.origin+'#'+config.token);
  },
  testRelay,
  postFiles(c,id){
    const s=c.social,g=s.grant(id);
    modal(tr('Personal exchange'),note(s.peer(id).name+' · '+s.post.status(id))+
      note([g.days?tr('Summaries'):'',g.scores?tr('Seasons'):'',g.picture?tr('Picture'):'',counted(g.places.length,'place'),counted(g.tracks.length,'track')].filter(Boolean).join(' · '))+
      note(tr('This encrypted file contains what you selected for this person, including active trip information if applicable. Empty permissions withdraw previous updates when opened. Copies already saved by someone else can remain.'))+
      group(action('savePost',tr('Save for friend'),id,'primary'),action('readPost',tr('Receive file')))+
      action('sharing',tr('Sharing & alerts'),id));
  },
  async savePost(c,id){
    return download('OpenSlopes-personal.json',JSON.stringify(await c.social.exportFile(id)),'application/json');
  },
  async readPost(c){
    const [file]=await pickFiles('.json');if(!file)return;
    if(file.size>5400000)throw new Error(tr('Choose a smaller personal message.'));
    await c.social.importFile(JSON.parse(await file.text()));close();
  }
};
