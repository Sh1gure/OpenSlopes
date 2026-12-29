import { tr,userLocale,counted } from './locale.js';
import {profileLinks,toolbar,avatar,scanTools} from './inbox.js';
import {tempActive} from './mesh.js';
import {bearing,compass} from './mountain.js';
import {group,action,note} from './controls.js';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { FriendMesh, parseId, recentLocation, validPin, WIRE_LIMIT, LIVE_AGE, PIN_AGE } from './mesh.js';
import { InternetRelay, parseInvite } from './internet.js';
import { bluetoothExchange } from './radio.js';
import { call, native, download, locate } from './recorder.js';
import { readFriendState, saveFriendState } from './storage.js';
import { $, esc, dateLabel, sportName } from './ui.js';
import { icon } from './icons.js';
import { AREAS } from './atlas.js';
import { distance } from './analysis.js';
import { modal, close, problem } from './sheets.js';

const short = id=>id.slice(0,10)+'…'+id.slice(-6);
const clock = t=>new Date(t).toLocaleTimeString(userLocale(),{hour12:false});
const age = t=>Date.now()-t<60000?Math.max(0,Math.floor((Date.now()-t)/1000))+tr(' s ago'):ago(t);
const pinLabel = p=>(recentLocation(p)?tr('Recent'):tr('Last known'))+' · '+clock(p[0])+' · '+age(p[0]);
const ago = when=>{
  const seconds=Math.max(0,Math.floor((Date.now()-when)/1000));
  return seconds<60?tr('just now'):seconds<3600?Math.floor(seconds/60)+tr(' min ago'):
    seconds<86400?Math.floor(seconds/3600)+tr(' h ago'):new Date(when).toLocaleDateString(userLocale());
};
const toggle = (action,title,detail,checked,disabled=false)=>`<button class="feat-row" data-act="${action}" role="switch" aria-checked="${!!checked}" ${disabled?'disabled':''}>
  ${icon(action==='sharePin'?'pin':action==='relay'||action==='lockedSync'?'radio':'book',20)}<span><b>${title}</b><small>${detail}</small></span><i class="switch"></i></button>`;

export class Friends {
  constructor({recorder,days,format,visible,pins,focus,notify}) {
    Object.assign(this,{recorder,days,format,visible,pins,focus,notify});
    this.active=false;
    this.wanted=false;
    this.retries=0;
    this.retryAt=0;
    this.locked=false;
    this.status='';
    this.peer=null;
    this.revision=0;
    this.nextSend=0;
    this.receiving=Promise.resolve();
    window.onNearby=event=>{
      if (!this.active && !this.starting && !event.warning) return;
      if (event.warning) {
        this.locked=false;
        this.status=tr(event.warning);
        this.notify(this.status);
        this.persist().catch(()=>{});
        this.showIfVisible();
      } else if (event.inbox) {
        this.receiving=this.receiving.then(()=>this.openInbox(event.inbox)).catch(()=>this.notify(tr('Could not save an offline update.')));
      } else if (event.error) {
        this.failed(new Error(event.error));
      } else if (event.packet) {
        // Never block a recording because of a damaged or unrecognized packet.
        this.receiving=this.receiving.then(()=>this.receive(event.packet)).catch(()=>this.notify(tr('Could not save this friend update.')));
      }
    };
    const resume=async()=>{
      if (document.hidden || !this.mesh) return;
      if (this.recorder.meta && native) await this.recorder.poll();
      await this.receiving;
      this.maintain();
      this.link.sync(true);this.social?.queue();
      this.showIfVisible();
      if (native && this.wanted && !this.starting && !document.hidden) {
        this.publish(true).catch(error=>this.failed(error));
      }
    };
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('openslopesresume',resume);
    window.addEventListener('online',()=>{if(!document.hidden) this.link?.sync(true);});
    setInterval(()=>{if(!document.hidden) this.link?.sync();},5000);
    $('#sheet').addEventListener('close',()=>this.stopCamera());
    setInterval(()=>{
      if (!this.mesh || document.hidden) return;
      this.maintain();
      if(this.active && this.nextSend<Date.now()) this.publish().catch(error=>this.failed(error));
      this.showIfVisible();
    },15000);
  }
  async load(create=false) {
    if (this.mesh) return;
    const state=await readFriendState();
    if (!create && !state) return;
    this.mesh=new FriendMesh(state);
    let config=null;
    if (state?.internet) {
      try {config=parseInvite(state.internet.origin+'#'+state.internet.token);}
      catch {this.notify(tr('Check your saved internet relay invite.'));}
    }
    this.link=new InternetRelay({mesh:this.mesh,config,recorder:this.recorder,bridge:native?call:null,
      beforeSend:()=>this.checkArea(),
      changed:dirty=>{
        if(dirty) this.persist().catch(()=>this.notify(tr('Could not save your friend’s position.')));
        this.updatePins();
        this.showIfVisible();
      }});
    this.wanted=!!state?.wanted && native && !!this.mesh.friends.length;
    this.locked=!!state?.locked && native;
    this.mesh.prune(Date.now());
    await this.social?.attach();
    this.updatePins();
    await this.persist();
    this.link.sync();
    if (this.wanted) {
      try { await this.publish(true); } catch (e) { this.failed(e); }
    }
  }
  persist() { return saveFriendState({...this.mesh.exportState(),internet:this.link.config,wanted:this.wanted,locked:this.locked}); }
  async checkArea(){
    try{await this.social?.checkHere();}
    catch{if(this.mesh)this.mesh.here=null;}
  }
  maintain() {
    if (this.mesh.revokePastGrants(this.recorder.meta) || this.mesh.prune(Date.now()) || (this.link.planned && !this.sharing().some(f=>f.online))) {
      this.persist().catch(()=>this.notify(tr('Could not update saved positions.')));
      this.updateInternet();
    }
    this.updatePins();
  }
  updateInternet() {
    this.link.plan().catch(()=>this.notify(tr('Keep the app open to share over the internet.')));
    this.link.sync(true);
  }
  sharing(now=Date.now()) {
    const ride=this.recorder.meta?.id;
    if (!ride || this.recorder.paused || !this.mesh) return [];
    return this.mesh.friends.filter(f=>f.ride===ride && f.until>now);
  }
  updatePins() {
    clearTimeout(this.expiry);
    document.body.classList.toggle('sharing',this.sharing().length>0);
    const now=Date.now();
    const live=this.mesh.friends.filter(f=>validPin(f.position,now));
    this.pins(live.map(f=>({
      id:f.id,name:f.name,lat:f.position[1],lon:f.position[2],age:pinLabel(f.position),
      recent:recentLocation(f.position,now),expires:f.position[0]+PIN_AGE
    })));
    const next=Math.min(...live.map(f=>f.position[0]+(recentLocation(f.position,now)?LIVE_AGE:PIN_AGE)),
      ...this.mesh.friends.flatMap(f=>[f.until,f.temp?.expires]).filter(t=>t>now));
    if (Number.isFinite(next)) this.expiry=setTimeout(()=>{
      this.maintain();
      this.social?.prune().catch(()=>this.notify(tr('Could not update temporary contacts.')));
      this.showIfVisible();
      if (this.active && !document.hidden) this.publish().catch(e=>this.failed(e));
    },Math.max(1,next-Date.now()+1));
  }
  failed(error) {
    this.revision++;
    const reason=error.nativeReason||error.message;
    this.status=tr(reason);
    this.active=false;
    // Keep retrying a transient radio failure only while the person wants
    // nearby sync. Do not retry denied permissions or unsupported hardware.
    const permanent=/privacy|permission|allow nearby|location access is required|cannot scan and advertise|this device|denied|cancelled/i.test(reason);
    this.wanted=!!(this.wanted&&native&&!permanent&&this.mesh?.friends.length);
    clearTimeout(this.retryTimer);this.retryAt=0;
    if(this.wanted){
      const delay=Math.min(180000,12000*2**Math.min(4,this.retries++));
      this.retryAt=Date.now()+delay;
      this.retryTimer=setTimeout(()=>{
        if(this.wanted&&!this.active&&!this.starting&&!document.hidden)this.publish(true).catch(e=>this.failed(e));
      },delay);
    }
    for (const f of this.sharing()) if(!f.online) this.mesh.stopPosition(f);
    this.updatePins();
    if (native) call('meshStop').catch(()=>{});
    this.persist().catch(()=>{});
    this.showIfVisible();if(this.retries<=1||!this.wanted)this.notify(this.status);
  }
  packet(positions=true) {
    const ride=this.recorder;
    const point=positions && ride.meta && !ride.paused?ride.points.at(-1):null;
    return this.mesh.build(this.days(),point,ride.meta?.id);
  }
  async publish(force=false) {
    if (!native || (!this.active && !force) || !this.mesh) return;
    if (this.starting) {this.refreshPending=true;return;}
    if (!this.mesh.friends.length) return this.stop();
    this.starting=true;
    const revision=this.revision;
    try {
      await this.checkArea();
      if(revision!==this.revision)return;
      const packet=this.packet();
      const ride=this.recorder.meta;
      const plan=this.locked && ride && !this.recorder.paused?this.mesh.recordingPlan(this.days(),ride.id):null;
      await call(force?'meshStart':'meshUpdate',{packet,plan});
      if (revision!==this.revision) return;
      this.wanted=this.active=true;
      clearTimeout(this.retryTimer);this.retryAt=0;this.retries=0;
      this.nextSend=Date.now()+25000;
      this.status='';
      await this.persist();
      this.showIfVisible();
    } finally {
      this.starting=false;
      if (this.refreshPending) {
        this.refreshPending=false;
        if (this.active) this.publish().catch(e=>this.failed(e));
      }
    }
  }
  async stop() {
    this.revision++;
    this.active=this.wanted=false;
    clearTimeout(this.retryTimer);this.retryAt=0;this.retries=0;
    this.status='';
    for (const f of this.sharing()) if(!f.online) this.mesh.stopPosition(f);
    this.updatePins();
    if (native) await call('meshStop');
    await this.persist();
    this.showIfVisible();
  }
  async changed() {
    if (!this.mesh) return;
    this.mesh.revokePastGrants(this.recorder.meta);
    this.social?.queue();
    if(this.social)await this.social.checkHere().catch(()=>{this.mesh.here=null;});
    this.updateInternet();
    try {
      await this.persist();
      if (this.active || this.starting) await this.publish();
    } catch (e) {
      this.failed(e);
      return;
    }
    this.updatePins();this.showIfVisible();
  }
  async receive(text,mode='auto') {
    const result=this.mesh.accept(text,Date.now(),mode==='file');
    if (!result) {
      if(mode!=='auto') this.notify(tr('No new update. Check that you both added each other’s IDs.'));
      return;
    }
    await this.persist();
    this.updatePins();
    this.showIfVisible();
    if (mode!=='auto' || result.delivered.length)
      this.notify(result.delivered.length?tr('Relayed updates from ')+result.delivered.join(', '):tr('Synced with ')+result.friend.name);
    if ((result.queued||result.friend.beacon) && this.active) this.nextSend=0;
    await this.checkArea();
    if(result.friend.beacon&&this.mesh.sameResort(result.friend))this.link.sync();
  }
  async openInbox(records) {
    // Re-check the original authenticated packets using their native arrival
    // times, then prune against the current clock before painting a single pin.
    let updated=false;
    for (const {packet,at} of records) {
      const now=Date.now();
      if (!Number.isSafeInteger(at) || at>now+60000 || at<now-86400000) continue;
      if (this.mesh.accept(packet,at)) updated=true;
    }
    if (!updated) return;
    this.mesh.prune(Date.now());
    await this.persist();
    this.nextSend=0;
    this.updatePins();this.showIfVisible();
  }
  showIfVisible() {
    const sheet=$('#sheet');
    if(sheet.open&&sheet.querySelector('#mapContacts')){
      if(!this.mesh.friends.some(p=>this.mapHits.includes(p.id)&&validPin(p.position)))close();
      else this.mapContact(this.mapHits[0],this.mapHits);
      return;
    }
    const profile=sheet.open && this.peer && sheet.querySelector('[data-act=shareDays]');
    if (!this.visible() && !profile) return;
    const focused=document.activeElement;
    const restore=focused?.dataset.act, value=focused?.dataset.value;
    const top=$('#page').scrollTop;
    if(this.visible()) this.render();
    $('#page').scrollTop=top;
    if (profile) {
      const pos=sheet.scrollTop;
      this.profile(this.peer);
      sheet.scrollTop=pos;
    }
    if (restore && !focused.isConnected) {
      const buttons=(sheet.open?sheet:$('#page')).querySelectorAll('[data-act]');
      [...buttons].find(b=>b.dataset.act===restore && b.dataset.value===value)?.focus({preventScroll:true});
    }
  }
  render() {
    const m=this.mesh;
    const nativeText=this.active?tr('Sync on · Bluetooth'):this.retryAt?tr('Retry at ')+clock(this.retryAt):tr('Sync off');
    const title=native?nativeText:tr('Exchange with a phone');
    const explainer=native?(this.locked?tr('Sync with nearby friends while the app is open or recording with Bluetooth on.'):tr('Friends sync automatically when both apps are open and Bluetooth is on.')):
      tr('Automatic discovery runs in the phone apps. Use a supported browser to connect to a phone or exchange an encrypted file.');
    const start=native?(this.active||this.wanted?tr('Stop sync'):tr('Start nearby sync')):tr('Connect by Bluetooth');
    const f=this.format();
    const outgoing=this.sharing();
    const contacts=m.friends.map((c,i)=>{
      const last=(this.social?.days(c)||c.days)[0], update=c.version?ago(c.version)+(c.via?tr(' via ')+(m.get(c.via)?.name||tr('relay')):''):
        this.link.config && this.link.last?tr('No shared position'):tr('Waiting for first sync');
      const state=outgoing.includes(c)?`<small class="outgoing">${tr("Sharing position ·")} ${Math.max(1,Math.ceil((c.until-Date.now())/60000))} ${tr("min left")}</small>`:'';
      const pin=validPin(c.position), stale=pin && !recentLocation(c.position);
      return `<button class="contact" data-act="peer" data-value="${i}">
        ${avatar(c.name,this.social?.s.data[c.id]?.picture)}
        <span><b>${esc(c.name)}${c.temp?tr(' · Trip'):''}</b><small class="${pin?(stale?'old-pin':'recent-pin'):''}">${pin?pinLabel(c.position):esc(update)}</small>${state}</span>
        ${pin?`<time class="pin-badge ${stale?'old-pin':''}" datetime="${new Date(c.position[0]).toISOString()}">${icon('pin',17)}${tr("Locate")}</time>`:last?`<span class="friend-totals">${counted(last[3],'run')}<small>${f.dist(last[4])} ${f.km}</small></span>`:''}
        ${icon('right',17)}</button>`;
    }).join('');
    const noPeers=`<div class="no-peers"><span class="sport-icon">${icon('friends',29)}</span>
      <h3>${tr("Ski together")}</h3><p>${tr("Swap IDs in person. You’ll each need to add the other before you can sync.")}</p>
      <button class="primary" data-act="addFriend">${icon('plus',18)}${tr("Add a friend")}</button></div>`;
    $('#page').innerHTML=`<div class="library friends">
      <div class="page-title"><h1>${tr("Friends")}</h1><button class="outline" data-act="myId">${icon('qr',20)}${tr("My ID")}</button></div>
      ${this.social?toolbar(this.social.c):''}
      <div class="friends-grid"><div><div class="block roster">
        ${contacts?`<div class="row"><h3>${tr("Your group ·")} ${m.friends.length}</h3><button data-act="addFriend" class="quiet">${icon('plus',17)}${tr("Add friend")}</button></div>${contacts}`:noPeers}
        </div>${this.internetCard()}</div><div>
        <div class="block radio-block">
          <div class="row"><h3>${icon('radio',24)}${title}</h3>${this.active?'<i class="green-dot"></i>':''}</div>
          <p>${explainer}</p>
          ${this.status?`<p class="danger">${esc(this.status)}</p>`:''}
          ${native||navigator.bluetooth?`<button class="${this.active?'outline':'primary'} full" data-act="nearby" ${contacts?'':'disabled'}>${start}</button>`:''}
          ${native?toggle('lockedSync',tr('Sync while recording'),tr('Keep Bluetooth active with the screen locked during GPS recording. Discovery can be slower and uses more battery.'),this.locked):''}
          ${toggle('relay',tr('Relay through friends'),tr('Pass encrypted summaries for up to six hours. Other phones never forward locations.'),m.relay)}
        </div>
        <section class="block"><h3>${tr("Offline exchange")}</h3>
          <p>${tr("Transfer an encrypted summary file by hand. Only added friends can open their updates.")}</p>
          <div class="grid2"><button class="outline" data-act="meshFile" ${contacts?'':'disabled'}>${icon('download',17)}${tr("Save file")}</button><button class="outline" data-act="readMesh" ${contacts?'':'disabled'}>${icon('upload',17)}${tr("Open file")}</button></div>
        </section></div></div></div>`;
    $('#friendFile').onchange=async e=>{
      const file=e.target.files[0];e.target.value='';
      if (!file) return;
      if (file.size>WIRE_LIMIT) return this.notify(tr('Select a small OpenSlopes sync file.'));
      try {await this.receive(await file.text(),'file');} catch(e) {problem(e.message);}
    };
  }
  internetCard() {
    const link=this.link;
    const detail=link.error || (link.last?tr('Last sync at ')+clock(link.last):tr('Connecting…'));
    const waiting=this.mesh.withdrawals.length>0;
    return `<section class="block internet">
      <div class="row"><h3>${icon('cloud',24)}${tr("Internet relay")}</h3>
      ${link.config?`<button class="quiet" data-act="internet">${tr("Manage")}</button>`:`<span class="relay-off">${tr("Off")}</span>`}</div>
      ${link.config?`<p class="relay-state"><b>${esc(link.host)}</b><small class="${link.error?'danger':''}" role="status">${esc(detail)}</small></p>
        ${waiting?`<p>${tr("Waiting to remove an earlier pin. It expires within an hour even if you stay offline.")}</p>`:''}
        <button class="outline full" data-act="syncOnline">${tr("Sync now")}</button>`:
        `<p>${tr("See friends beyond Bluetooth range. Your group’s private relay can also deliver optional personal updates.")}</p>
        <button class="outline full" data-act="internet">${tr("Connect a relay")}</button>`}
      </section>`;
  }
  internetSettings() {
    const link=this.link;
    const info=`<p class="hint">${tr("Only selected friends can read your position. The relay sees connection times and encrypted updates. Each pin expires one hour after its GPS fix.")}</p>`;
    if(link.config) {
      modal(tr('Internet relay'),`<p class="relay-state">${tr("Connected to")} <b>${esc(link.host)}</b></p>
        <p>${tr("To send your location, start recording, select a friend and turn on Share my position. Both of you need the same relay and each other’s IDs.")}</p>
        ${info}
        <p>${tr("Disconnecting stops internet sharing and forgets the private invite. Offline friends may still see the last pin until it expires.")}</p>
        ${group(action('relayQR',tr('Show private QR')),action('testRelay',tr('Check connection')))}
        <p id="relayCheck" role="status">${esc(link.error||'')}${link.last?tr(' · Last sync ')+esc(clock(link.last)):''}</p>
        ${action('postHealth',tr('Personal inbox & delivery'))}
        <button class="outline full danger" data-act="disconnect">${tr("Disconnect relay")}</button>`);
      return;
    }
    modal(tr('Internet relay'),`<form id="connectRelay">
      <p>${tr("Paste the invite from the person hosting your group’s OpenSlopes relay. Use the same invite on each phone.")}</p>
      <label class="field">${tr("Private relay invite")}<input type="password" id="invite" required autocomplete="off" spellcheck="false" autocapitalize="off" maxlength="315" placeholder="https://relay.example.org#…"></label>
      ${scanTools()}
      <p>${tr("Connecting lets you receive positions. To send yours, turn on sharing for a friend during a recording.")}</p>
      ${info}<p id="formError" role="alert"></p>
      <button class="primary full" type="submit">${tr("Connect relay")}</button>
      </form>`);
    const form=$('#connectRelay');
    form.onsubmit=async e=>{
      e.preventDefault();
      const button=form.querySelector('button'), error=form.querySelector('#formError');
      if(button.disabled) return;
      error.textContent='';
      button.disabled=true;button.textContent=tr('Checking relay…');
      try {
        const config=await link.verify(form.querySelector('input').value);
        if(!form.isConnected || !$('#sheet').open) return;
        link.set(config);
        await this.changed();
        if(form.isConnected) close();
        this.notify(tr('Relay connected. Choose a friend to share your position.'));
      } catch(e) {error.textContent=e.message.replace(tr('Retrying when you’re online.'),tr('Check your connection and try again.'));}
      finally {button.disabled=false;button.textContent=tr('Connect relay');}
    };
  }
  async identity() {
    modal(tr('Your friend ID'),`<p>${tr("Have your friend scan this code, then add their ID on your phone.")}</p>
      <canvas id="qrCode" aria-label="${tr("Your OpenSlopes friend ID")}"></canvas>
      <input id="publicId" aria-label="${tr("Your public friend ID")}" readonly value="${this.mesh.id}">
      <button class="primary full" data-act="copyId">${icon('copy',18)}${tr("Copy ID")}</button>
      ${action('newInvite',tr('Create invitation link'))}
      <p class="hint">${tr("This ID belongs to this installation. It will change if you delete the app or clear its data. Backups exclude your private key.")}</p>`);
    await QRCode.toCanvas($('#qrCode'),this.mesh.id,{width:460,margin:3,errorCorrectionLevel:'M',color:{dark:'#10233aff',light:'#ffffffff'}});
    $('#publicId').onclick=e=>e.target.select();
  }
  add() {
    modal(tr('Add a friend'),`<form id="newFriend">
      ${action('enterLink',tr('Open an invitation or request'),'','quiet')}
      <label class="field">${tr("Nickname")}<input name="name" required maxlength="36" placeholder="${tr("How you know them")}" autocomplete="off"></label>
      <label class="field">${tr("Friend ID")}<input id="friendCode" name="code" required placeholder="OS1-…" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="90"></label>
      <div class="grid2"><button class="outline" type="button" data-act="scanQr">${icon('camera',19)}${tr("Scan QR")}</button>
        <button class="outline" type="button" data-act="qrPhoto">${icon('upload',18)}${tr("QR image")}</button></div>
      <input type="file" id="qrImage" accept="image/*" hidden>
      <video id="scanner" playsinline muted hidden></video>
      <label class="consent"><input type="checkbox" name="share"><span>${tr("Share my latest three day summaries")}<small>${tr("Dates, mapped resorts, sport and stats. Notes and GPS tracks stay private.")}</small></span></label>
      <p class="hint">${tr("Use the ID your friend shows you. They need to add your ID too. Live location starts off.")}</p>
      <p id="formError" role="alert"></p>
      <button class="primary full" type="submit">${tr("Add friend")}</button>
      </form>`);
    $('#qrImage').onchange=async e=>{
      const file=e.target.files[0],field=$('#friendCode'),error=$('#formError');
      e.target.value='';
      if (!file) return;
      this.stopCamera();
      error.textContent='';
      let bitmap;
      try {
        if (file.size>20*1024*1024) throw new Error();
        bitmap=await createImageBitmap(file);
        const ratio=Math.min(1,1400/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
        const w=canvas.width=Math.round(bitmap.width*ratio), h=canvas.height=Math.round(bitmap.height*ratio);
        ctx.drawImage(bitmap,0,0,w,h);
        const code=jsQR(ctx.getImageData(0,0,w,h).data,w,h);
        parseId(code?.data);
        field.value=code.data;
      } catch {
        error.textContent=tr('Choose a clear image of an OpenSlopes ID QR code, or paste the ID.');
      } finally {bitmap?.close();}
    };
    $('#newFriend').onsubmit=async e=>{
      e.preventDefault();
      const values=new FormData(e.target);
      try {
        const created=this.mesh.add(values.get('code'),values.get('name'),values.has('share'));
        created.daySpeed=false;
        if(this.social)delete this.social.s.removed[created.id];
        await this.changed();this.stopCamera();close();
      } catch(error) {$('#formError').textContent=error.message;}
    };
  }
  stopCamera() {
    clearInterval(this.scanInterval);
    this.camera?.getTracks().forEach(track=>track.stop());
    this.camera=null;
    if ($('#scanner')) $('#scanner').hidden=true;
  }
  async scan(callback) {
    if (this.camera) {this.stopCamera();return;}
    const field=$('#friendCode');
    const apply=callback||(id=>{parseId(id);field.value=id;});
    if($('#formError'))$('#formError').textContent='';
    if (window.webkit?.messageHandlers?.openSlopes) {
      const id=await call('scanQR');
      if (id)apply(id);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) throw new Error(tr('Camera unavailable here. Paste your friend’s ID instead.'));
    const video=$('#scanner');
    const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:768}},audio:false});
    if (!video.isConnected || !$('#sheet').open) {stream.getTracks().forEach(t=>t.stop());return;}
    this.camera=stream;
    video.srcObject=stream;video.hidden=false;
    try {await video.play();} catch (e) {this.stopCamera();throw e;}
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d',{willReadFrequently:true});
    this.scanInterval=setInterval(()=>{
      if(!video.isConnected||!$('#sheet').open) return this.stopCamera();
      const w=canvas.width=640, h=canvas.height=Math.round(w*video.videoHeight/video.videoWidth);
      if(!h) return;
      ctx.drawImage(video,0,0,w,h);
      const code=jsQR(ctx.getImageData(0,0,w,h).data,w,h,{inversionAttempts:'dontInvert'});
      if(code?.data){try{apply(code.data);this.stopCamera();}catch(e){if($('#formError'))$('#formError').textContent=e.message;}}
    },200);
  }
  mapContact(id,hits=[id]){
    const rows=this.mesh.friends.map((peer,i)=>({peer,i})).filter(({peer})=>hits.includes(peer.id)&&validPin(peer.position));
    if(!rows.length)return this.notify(tr('That position has expired.'));
    if(rows.length===1)return this.profile(rows[0].peer);
    modal(tr('Friends at this point'),'<div id="mapContacts" class="rows">'+rows.map(({peer,i})=>
      `<button class="feat-row" data-act="peer" data-value="${i}">${avatar(peer.name,this.social?.s.data[peer.id]?.picture)}<span><b>${esc(peer.name)}</b><small>${esc(pinLabel(peer.position))}</small></span>${icon('right',18)}</button>`).join('')+'</div>');
    this.mapHits=hits;
  }
  profile(peer) {
    this.peer=peer;
    const f=this.format();
    const active=this.recorder.meta && !this.recorder.paused;
    const sharing=peer.until>Date.now() && active && peer.ride===this.recorder.meta?.id;
    const available=active && tempActive(peer) && (this.link.config || (native?this.active:navigator.bluetooth));
    const internet=sharing?peer.online:!!this.link.config;
    const route=internet?tr('Internet relay')+(this.active || (!native && navigator.bluetooth)?tr(' and direct Bluetooth'):''):tr('Direct Bluetooth');
    const locationText=sharing?route+' · '+Math.ceil((peer.until-Date.now())/60000)+tr(' min left. Pausing or finishing stops sharing.'):
      !active?tr('Start a GPS recording first. Each pin lasts up to one hour.'):
      !available?tr('Connect an internet relay or start nearby sync first.'):
      route+tr(' for one hour or until you pause or finish. Each fix can stay visible for one hour.');
    let pinInfo='';
    if (validPin(peer.position)) {
      const [t,lat,lon,acc]=peer.position;
      const fresh=recentLocation(peer.position);
      const here=this.recorder.points.at(-1);
      const ref=active&&here&&Date.now()-here.t<35000?here:
        this.social?.c.lastFix&&Date.now()-this.social.c.lastFix.t<120000?this.social.c.lastFix:null;
      const d=ref?distance(ref,{lat,lon}):null;
      const direction=ref&&d>Math.max(acc,ref.acc||0)?compass(bearing(ref,{lat,lon}))+' · ':'';
      const trail=this.social?.lookup(peer);
      const apart=d==null?'':d<500?f.height(d)+' '+f.m+tr(' apart · '):f.dist(d,2)+' '+f.km+tr(' apart · ');
      pinInfo=`<section class="friend-pin ${fresh?'':'stale'}">
        <time datetime="${new Date(t).toISOString()}">${pinLabel(peer.position)}</time>
        ${trail?'<b>'+esc(trail)+'</b>':''}
        <small>${direction}${apart}GPS ±${f.height(acc)} ${f.m} ${tr("· Expires at")} ${clock(t+PIN_AGE)}</small>
        <div class="row"><button class="primary" data-act="friendMap">${icon('pin',18)}${tr("Show on map")}</button>
        <button class="quiet" data-act="clearPin">${tr("Clear pin")}</button></div>
        ${!ref?action('peerDistance',tr('Check distance from me'),'','quiet'):''}</section>`;
    }
    const rows=(this.social?.days(peer)||peer.days).map(([date,id,snow,runs,distance,vertical,top,moving])=>`<div class="shared">
      <b>${esc(AREAS.get(id)?.title || sportName(snow?'snowboard':'ski'))}</b>
      <small>${dateLabel(date)} · ${sportName(snow?'snowboard':'ski')}</small>
      <div class="row"><span>${counted(runs,'run')}</span><span>${f.dist(distance)} ${f.km}</span><span>↓ ${f.height(vertical)} ${f.m}</span></div>
      <small>${top?f.speed(top/10)+' '+f.kph+tr(' max · '):''}${Math.round(moving/60)} ${tr("min moving")}</small></div>`).join('');
    modal(peer.name,`<div class="soc-id">${avatar(peer.name,this.social?.s.data[peer.id]?.picture)}<p>${esc(short(peer.id))}${peer.version?tr(' · Day sync ')+ago(peer.version):''}</p></div>
      ${pinInfo}
      <div class="rows">${toggle('shareDays',tr('Share my summaries'),tr('Latest three entries via Bluetooth or file. No notes or tracks.'),peer.share,!tempActive(peer))}
      ${toggle('sharePin',tr('Share my position'),locationText,sharing,!available&&!sharing)}</div>
      ${peer.same||peer.temp?note(this.mesh.sameResort(peer)?tr('Same resort confirmed.'):tr('Same-resort rule · waiting for a match. Pins stay off until both apps have fresh check-ins.')):''}
      ${this.social?profileLinks(this.social,peer):''}
      ${!sharing && peer.publishedUntil>Date.now()?`<button class="outline full" data-act="withdraw">${tr("Withdraw my last pin")}</button>`:''}
      ${rows?`<h3>${tr("Shared days")}</h3>`+rows:`<p class="hint">${tr("No shared days yet. Exchange summaries over Bluetooth or with a sync file.")}</p>`}
      <button class="danger text-btn" data-act="forget">${tr("Remove friend")}</button>`);
  }
  async action(key,value) {
    switch(key) {
      case 'internet':return this.internetSettings();
      case 'syncOnline':{
        const button=$('[data-act=syncOnline]');
        if(button) {button.disabled=true;button.textContent=tr('Syncing…');}
        await this.social?.sync();await this.link.sync(true);
        this.showIfVisible();
        if(!this.mesh.friends.length) this.notify(tr('Add a friend to receive positions.'));
        return;
      }
      case 'disconnect':{
        const button=$('[data-act=disconnect]');
        button.disabled=true;button.textContent=tr('Disconnecting…');
        const mail=this.social?.s.enabled?await this.social.disconnect():true;
        const pending=await this.link.disconnect();
        if(button.isConnected) close();
        await this.changed();
        this.notify(pending?tr('Disconnected offline. Previous pins expire within one hour.'):mail?tr('Relay disconnected.'):tr('Previously sent updates may remain for seven days.'));
        return;
      }
      case 'myId':return this.identity();
      case 'copyId':{
        try {
          if (native) await call('copy',{text:this.mesh.id});
          else await navigator.clipboard.writeText(this.mesh.id);
          $('[data-act=copyId]').textContent=tr('ID copied');
        } catch {$('#publicId').select();$('#publicId').focus();$('[data-act=copyId]').textContent=tr('Select Copy on the highlighted ID');}
        return;
      }
      case 'addFriend':return this.add();
      case 'scanQr':return this.scan();
      case 'qrPhoto':return $('#qrImage').click();
      case 'peer':return this.profile(this.mesh.friends[Number(value)]);
      case 'shareDays':
        this.peer.share=!this.peer.share;
        return this.changed();
      case 'sharePin':{
        const ride=this.recorder.meta;
        if(!ride||this.recorder.paused) return;
        if(this.peer.until>Date.now()) this.mesh.stopPosition(this.peer);
        else if(this.link.config || (native?this.active:navigator.bluetooth))
          {
            const fix=this.recorder.points.at(-1);
            this.mesh.grant(this.peer,ride.id,!!this.link.config,fix?.t>=(ride.resumedAt||0)?fix:null);
          }
        return this.changed();
      }
      case 'withdraw':this.mesh.stopPosition(this.peer);return this.changed();
      case 'peerDistance':{
        const id=this.peer?.id,point=await locate();
        if(this.social)this.social.c.lastFix=point;
        if(this.peer?.id===id)this.showIfVisible();
        return;
      }
      case 'clearPin':
        this.mesh.clearPin(this.peer);
        this.updatePins();this.showIfVisible();
        await this.persist();
        this.notify(tr('Pin cleared. A newer GPS fix can appear here.'));
        return;
      case 'stopSharing':{
        // Turning off our own grants must leave received positions, Bluetooth
        // discovery, and the per-contact day choices alone.
        this.mesh.stopPositions();
        await this.changed();
        this.notify(tr('Sharing stopped. Offline friends may see the last pin for up to one hour.'));
        return;
      }
      case 'friendMap':
        close();
        if (validPin(this.peer.position)) await this.focus(this.peer.position);
        else this.notify(tr('That position has expired.'));
        return;
      case 'forget':return modal(tr('Remove friend?'),`<p>${tr("Stop new sharing with")} ${esc(this.peer.name)} ${tr("and remove their data from this device. Already delivered summaries may remain on other devices.")}</p><div class="grid2"><button class="outline" data-act="close">${tr("Cancel")}</button><button class="primary danger" data-act="doForget">${tr("Remove")}</button></div>`);
      case 'doForget':{
        const id=this.peer.id;
        if(this.social){
          const vault=this.social.c.tripVault;
          for(const t of [...vault.list]){
            if(t.host===id)await vault.leave(t.id);
            else if(!t.host&&t.members.some(m=>m.id===id))await vault.remove(t.id,id);
          }
          if(this.mesh.get(id))await this.social.forget(id);
        }else this.mesh.remove(id);
        this.peer=null;await this.changed();return close();
      }
      case 'relay':this.mesh.setRelay(!this.mesh.relay);return this.changed();
      case 'lockedSync':
        if (!native) return;
        if (!this.locked && !await call('meshBackgroundAvailable'))
          throw new Error(tr('Locked sync is unavailable on this phone. You can still sync with both apps open.'));
        this.locked=!this.locked;
        return this.changed();
      case 'nearby':
        if (!native) {
          try {
            // Start the chooser during the user gesture.
            this.checkArea();
            await this.receive(await bluetoothExchange(()=>this.packet()),'manual');
          }
          catch(e) { if(e.name!=='NotFoundError') throw e; }
          return;
        }
        try {
          if(this.active||this.wanted) await this.stop();
          else{this.wanted=true;await this.publish(true);}
        }
        catch(e) { this.failed(e); }
        return;
      case 'meshFile':return download('OpenSlopes-sync.json',this.packet(false),'application/json');
      case 'readMesh':return $('#friendFile').click();
    }
  }
}
