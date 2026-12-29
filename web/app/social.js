import { tr,isCzech } from './locale.js';
import {Post,readLink,offer,checkOffer,makeRequest,openRequest,decide,openDecision,waitingSlot} from './post.js';
import {sharedDaysFor,defaultGrant} from './social-state.js';
import {DAY,LIVE_AGE,CONTACT_LIMIT,tempActive,validPin} from './mesh.js';
import {AREAS} from './atlas.js';
import {sharePayload,receivedData,tripScope,tripPlan,locateLine,requireValid} from './sharing.js';
import {serverCall} from './resource.js';
import {call,native} from './recorder.js';
import {close} from './sheets.js';
import {$} from './ui.js';

const initial=()=>({enabled:false,name:'',picture:'',channels:{},out:{},data:{},invites:[],responses:[],removed:{}});
const pending=i=>!i.decision&&i.request;
const decodeJoin=url=>String(url).split('#').at(-1)?.startsWith('OS2.');
export class Social {
  constructor(c){
    this.c=c;this.f=c.friends;this.f.social=this;
    this.s=initial();this.next=0;this.failures=0;this.error='';this.last=0;this.locator=new Map();
  }
  get mesh(){return this.f.mesh;}
  get relay(){return this.f.link?.config;}
  get ready(){return this.s.enabled&&!!this.relay;}
  get inbox(){return this.s.invites.filter(pending);}
  async init(){
    this.s={...initial(),...await this.c.db.readSetting('social')};
    const wake=()=>{if(!document.hidden){this.next=0;this.tick();}};
    this.refreshTimer=setInterval(()=>this.tick(),10000);
    window.addEventListener('online',wake);
    document.addEventListener('visibilitychange',wake);
    window.onSlopesJoin=url=>{
      if(!decodeJoin(url))return;
      this.acceptURL(url).catch(e=>this.c.notify(e.message));
    };
    window.addEventListener('hashchange',()=>this.fromAddress());
  }
  fromAddress(){
    if(!decodeJoin(location.hash))return;
    const url=location.href;
    try{history.replaceState(null,'',url.split('#')[0]);}catch{}
    window.onSlopesJoin(url);
  }
  async acceptURL(url){
    await this.f.load(true);
    await this.c.act('friends');
    return this.c.act('readInvite',url);
  }
  async attach(){
    if(this.s.id&&this.s.id!==this.mesh.id){
      this.s=initial();
      for(const p of new Set(this.c.library.list.map(x=>x.owner).filter(Boolean)))await this.c.library.syncFrom(p,[]);
    }
    this.s.id=this.mesh.id;this.post=new Post(this.mesh,this.s.channels);
    this.last=this.s.last||0;
    await this.prune();
    this.tick();
  }
  save(){return this.c.db.saveSetting('social',this.s);}
  peer(id){
    const f=this.mesh?.get(id);
    if(!f)throw new Error(tr('Add this friend first.'));
    return f;
  }
  grant(id){return this.s.out[id]||defaultGrant();}
  days(f){return sharedDaysFor(f,this.s.data[f.id],this.s.channels[f.id]);}
  async enable(value){
    this.s.enabled=value;this.error='';this.next=0;
    if(!value)await this.disconnect();else await this.save();
    this.tick();
  }
  async setGrant(id,grant){
    this.peer(id);
    const previous=this.s.out[id];
    this.s.out[id]=grant;
    try{
      const payload=this.payload(id);
      receivedData(payload);
      if(new TextEncoder().encode(JSON.stringify(payload)).length>3700000)
        throw new Error(tr('Share fewer routes or a shorter track segment with this friend.'));
      await this.save();
    }catch(e){if(previous)this.s.out[id]=previous;else delete this.s.out[id];throw e;}
    this.queue();
  }
  async tick(){
    if(!this.post||document.hidden||this.ticking)return;
    this.ticking=true;
    try{
      await this.prune();await this.checkHere();
      if(this.ready&&this.next<=Date.now())await this.sync();
    }catch(e){this.error=e.message;}
    finally{this.ticking=false;}
  }
  queue(){
    if(!this.post)return;
    this.next=0;
    clearTimeout(this.soon);this.soon=setTimeout(()=>this.tick(),300);
    if(this.request)this.again=true;
  }
  async prune(){
    if(!this.post)return;
    const now=Date.now();
    let changed=false,peers=false;
    for(const k of ['invites','responses']){
      const valid=this.s[k].filter(q=>q.link.expires>now);
      if(valid.length!==this.s[k].length){this.s[k]=valid;changed=true;}
    }
    for(const [id,until] of Object.entries(this.s.removed))if(until<=now){
      delete this.s.removed[id];delete this.s.channels[id];changed=true;
    }
    for(const f of [...this.mesh.friends]){
      const id=f.id;
      if(f.temp){
        const trip=this.c.tripVault.find(f.temp.id);
        if(!trip||!this.c.tripVault.members(trip).some(m=>m.id===id)||tripScope(trip).expires<=now){
          await this.removeTemp(id,f.temp.id);changed=true;peers=true;continue;
        }
        f.temp=tripScope(trip);
        if(!tempActive(f,now)){
          if(f.days.length){f.days=[];peers=true;}
          if(this.s.data[id]){await this.eraseReceived(id);changed=true;}
        }
      }
      const d=this.s.data[id];
      if(d&&this.s.channels[id]?.validUntil<=now){
        await this.eraseReceived(id);changed=true;
      }
      for(const group of [this.s.data[id],this.s.out[id]])if(group?.tracks?.some(t=>t.until<=now)){
        group.tracks=group.tracks.filter(t=>t.until>now);changed=true;
      }
    }
    if(peers)await this.f.persist();
    if(changed){await this.save();this.f.showIfVisible();}
  }
  async eraseReceived(id){
    delete this.s.data[id];
    if(this.c.library.list.some(p=>p.owner===id))await this.c.library.syncFrom(id,[]);
  }
  payload(id){
    const f=this.mesh.get(id);
    const data=f?sharePayload(f,this.s.out[id],this.c.items,this.c.library.own(),this.s.picture,this.c.prefs.startMonth):{};
    return {...data,...this.c.tripVault.payload(id)};
  }
  async forget(id){
    this.s.removed[id]=Date.now()+7*DAY;
    delete this.s.out[id];await this.eraseReceived(id);
    this.mesh.remove(id);
    if(this.f.peer?.id===id){
      this.f.peer=null;
      if($('#sheet').open&&$('#sheet [data-act=shareDays]'))close();
    }
    this.locator.delete(id);
    await this.f.persist();await this.save();this.queue();
  }
  async removeTemp(id,trip){
    const f=this.mesh?.get(id);
    if(f?.temp?.id===trip)await this.forget(id);
  }
  async pauseTemp(id,trip){
    const f=this.mesh.get(id);
    if(f?.temp?.id!==trip)return;
    this.mesh.stopPosition(f);this.mesh.clearPin(f);
    f.share=f.broadcast=f.arrival=false;
    f.days=[];delete this.s.out[id];await this.eraseReceived(id);
    await this.save();await this.f.changed();
  }
  contact(id,name,trip){
    let f=this.mesh.get(id);
    if(!f){
      f=this.mesh.add(id,name);
      f.daySpeed=false;
      if(trip){f.temp=tripScope(trip);f.same=true;}
    }else if(!trip&&f.temp){
      this.mesh.stopPosition(f);this.mesh.clearPin(f);
      delete f.temp;f.same=false;f.share=f.broadcast=f.arrival=false;
      delete this.s.out[id];
    }else if(trip&&f.temp&&f.temp.id!==trip.id)throw new Error(tr('A temporary contact can belong to one active trip. Keep separate trip groups or add each other as friends.'));
    delete this.s.removed[id];
    return f;
  }
  checkCapacity(id,trip){
    const f=this.mesh.get(id);
    if(!f&&this.mesh.friends.length>=CONTACT_LIMIT)throw new Error(tr('This group is full. Remove a contact first.'));
    if(trip&&f?.temp&&f.temp.id!==trip.id)throw new Error(tr('Finish the other temporary contact first.'));
  }
  async issue(tripId,name){
    if(this.s.invites.length>=12)throw new Error(tr('Remove an earlier invitation before creating more.'));
    const trip=tripId?this.c.tripVault.get(tripId):null;
    if(trip&&(trip.host||tripScope(trip).expires<=Date.now()))throw new Error(tr('Only organizers can invite people to an active or upcoming trip.'));
    const link=offer(this.mesh,trip?'trip':'friend',name,trip?tripPlan(trip):null);
    if(trip)link.expires=Math.min(link.expires,tripScope(trip).expires);
    this.s.name=name;
    const row={link};this.s.invites.unshift(row);
    await this.save();this.queue();return row;
  }
  review(input){
    const msg=readLink(input);
    if(msg.op==='ask'){
      checkOffer(msg,this.mesh.id);
      if(msg.kind==='trip'){
        msg.trip=tripPlan(msg.trip);
        requireValid(tripScope(msg.trip).expires>Date.now());
      }
      else requireValid(!msg.trip);
    }
    return msg;
  }
  async respond(link,name){
    if(this.s.responses.length>=12)throw new Error(tr('Finish or remove a pending request first.'));
    this.checkCapacity(link.host,link.trip);
    if(link.trip&&this.c.tripVault.find(link.trip.id))throw new Error(tr('This trip is already saved.'));
    if(link.kind==='friend'&&this.mesh.get(link.host)&&!this.mesh.get(link.host)?.temp)throw new Error(tr('You already added this friend.'));
    const prior=this.s.responses.find(r=>r.link.key===link.key);if(prior)return prior;
    const request=makeRequest(this.mesh,link,name);
    this.s.name=name;const response={link,request};
    this.s.responses.unshift(response);await this.save();this.queue();return response;
  }
  async resolve(row,accept){
    const {link,request}=row;if(!request||row.decision)throw new Error(tr('This request has already been handled.'));
    const decision=decide(this.mesh,link,request.id,accept);
    if(accept){
      this.checkCapacity(request.id,link.trip);
      const trip=link.trip?await this.c.tripVault.add(link.trip.id,request):null;
      this.contact(request.id,request.name,trip);
    }
    row.accepted=accept;row.decision=decision;
    await this.save();await this.f.changed();return decision;
  }
  async incoming(item){
    const row=this.s.invites.find(i=>waitingSlot(i.link,true)===item.slot);
    if(row&&!row.request){
      row.request=openRequest(this.mesh,row.link,item);
      this.c.notify(row.request.name+tr(' sent a request.'));return true;
    }
    const reply=this.s.responses.find(i=>waitingSlot(i.link,false)===item.slot);
    if(!reply||reply.done)return false;
    const ok=openDecision(this.mesh,reply.link,item);
    if(ok){
      const {link}=reply;
      this.checkCapacity(link.host,link.trip);
      const t=link.trip?await this.c.tripVault.join(link.trip,link.host,link.name):null;
      this.contact(link.host,link.name,t);
      await this.f.persist();
    }
    reply.done=Date.now();reply.accepted=ok;
    this.c.notify(reply.link.name+(ok?tr(' accepted your request.'):tr(' declined the invitation.')));
    this.again=true;return true;
  }
  cancelFor(trip){
    for(const k of ['invites','responses'])this.s[k]=this.s[k].filter(q=>q.link.trip?.id!==trip);
  }
  async receiveCode(msg){
    if(!msg?.item||!await this.incoming(msg.item))throw new Error(tr('No matching pending invitation on this device.'));
    await this.save();await this.f.changed();
  }
  async checkHere(){
    if(!this.mesh)return;
    const c=this.c,now=Date.now(),m=this.mesh,ride=c.recording.meta;
    const current=c.recording.points.at(-1),before=m.here,enabled=m.friends.some(f=>f.broadcast||f.arrival);
    const ok=enabled&&ride&&!c.recording.paused&&current&&current.acc<=60&&current.t>now-LIVE_AGE&&current.t<=now+60000;
    let here=null;
    if(ok){
      if(before?.[1]===current.t&&before?.[2]===ride.start)here=before;
      else{
        if(this.checking?.point!==current)this.checking={point:current,result:locateLine(current,ride.areaId)};
        const near=await this.checking.result;
        if(ride.id!==c.recording.meta?.id||c.recording.paused||current.t!==c.recording.points.at(-1)?.t)return;
        if(near&&m.friends.some(f=>f.broadcast))here=[near.a.id,current.t,ride.start];
      }
    }else this.checking=null;
    m.here=here;
    let stopped=false;
    for(const f of m.friends)if((f.same||f.temp)&&f.until){
      // A missed radio exchange or a stale GPS fix is not a departure.
      // Stop after a positive change of resort or an accurate off-area fix.
      if(m.sameResort(f,now))f.matchedAt=here[0];
      else if(f.matchedAt&&(
        (ok&&here?.[0]!==f.matchedAt)||
        (f.beacon&&now-f.beacon[1]<LIVE_AGE&&f.beacon[0]!==f.matchedAt)
      )){
        m.stopPosition(f);stopped=true;
        c.notify(tr('Different resort. Location sharing with ')+f.name+tr(' stopped.'));
      }
    }
    if(stopped){
      await this.f.persist();this.f.updatePins();
      queueMicrotask(()=>this.f.updateInternet());
    }
    await this.arrivals();
  }
  async arrivals(){
    const m=this.mesh;let changed=false;
    for(const f of m.friends){
      if(!f.arrival||!f.broadcast||!m.sameResort(f)||f.announced===f.beacon[2])continue;
      f.announced=f.beacon[2];changed=true;
      const body=f.name+tr(' is recording at ')+(AREAS.get(m.here[0])?.title||tr('your resort'))+'.';
      this.c.notify(body);
      if(native)call('notify',{title:tr('Friends nearby'),body}).catch(()=>{});
      else if(globalThis.Notification?.permission==='granted')try{new Notification(tr('Friends nearby'),{body});}catch{}
    }
    if(changed)await this.f.persist();
  }
  // Resolve the line locally. Clear when replaced or expired. No extra
  // position is saved and no geocoding service receives coordinates.
  lookup(f){
    const p=f.position;
    if(!validPin(p))return '';
    const cache=this.locator.get(f.id);
    if(cache?.time===p[0]&&cache.lang===document.documentElement.lang)return cache.text;
    const v={time:p[0],lang:document.documentElement.lang,text:''};this.locator.set(f.id,v);
    locateLine({lat:p[1],lon:p[2]}).then(r=>{
      if(!r||f.position!==p||!validPin(p)||this.locator.get(f.id)!==v)return;
      const line=r.distance<Math.min(55,Math.max(20,p[3]+12))?[isCzech()?(r.line.lift?'vleku':'sjezdovky'):r.line.lift?'Lift':'Trail',r.line.ref,r.line.name].filter(Boolean).join(' '):'';
      v.text=[r.a.title,line?tr('Near ')+line:''].filter(Boolean).join(' · ');
      this.f.showIfVisible();
    }).catch(()=>{});
    return '';
  }
  async install(id,value){
    const data=receivedData(value);
    await this.c.tripVault.receive(id,value);
    const f=this.mesh.get(id);
    if(!f)return;
    if(f.temp){
      for(const k of Object.keys(data))if(k!=='days')delete data[k];
      data.days=tempActive(f)?data.days?.filter(([d,id])=>d>=f.temp.start&&d<=f.temp.end&&f.temp.areas.includes(id))||[]:[];
    }
    const previous=this.s.data[id];
    if(previous?.places||data.places)await this.c.library.syncFrom(id,data.places||[]);
    this.s.data[id]=data;
  }
  async importFile(obj){
    if(obj.format!=='OpenSlopes personal message'||obj.version!==2)throw new Error(tr('Choose an OpenSlopes personal update.'));
    const installed=await this.post.file(obj.item,this.mesh.friends.map(p=>p.id),(id,data)=>this.install(id,data));
    await this.save();this.f.showIfVisible();this.queue();
    this.c.notify(installed?tr('Friend update saved.'):tr('No newer update in this file.'));
  }
  async exportFile(id){
    const {item}=this.post.snapshot(id,this.payload(id),Date.now(),true);
    await this.save();
    return {format:'OpenSlopes personal message',version:2,item};
  }
  async disconnect(){
    const active=this.relay;
    this.s.enabled=false;
    let sent=true;
    if(this.request)await this.request;
    if(active&&this.post){
      const ids=this.mesh.friends.map(f=>f.id);
      const writes=ids.flatMap(id=>{
        const f=this.mesh.get(id),presence=this.post.beacon(f,null);
        const clear=this.post.state(id).rev?this.post.snapshot(id,{},Date.now(),true):null;
        return [presence,clear].filter(Boolean).map(r=>r.item);
      });
      if(writes.length)try{
        const result=await serverCall(active,'mail',{read:[],write:writes});
        sent=result.stored?.length===writes.length;
      }catch{sent=false;}
    }
    for(const id of Object.keys(this.s.data))await this.eraseReceived(id);
    this.s.out={};this.s.last=0;this.last=0;this.error='';
    this.s.invites=[];this.s.responses=[];
    this.s.channels={};this.post=new Post(this.mesh,this.s.channels);
    await this.save();return sent;
  }
  sync(){
    if(!this.ready||!this.post)return;
    if(this.request){this.again=true;return this.request;}
    const relay=this.relay;
    this.request=this.run(relay).then(()=>{
      this.error='';this.failures=0;this.next=Date.now()+(this.mesh.here?16000:35000);
    }).catch(error=>{
      this.error=error.message;this.failures++;
      this.next=Date.now()+Math.min(180000,10000*2**Math.min(4,this.failures-1));
    }).finally(()=>{
      this.request=null;this.f.showIfVisible();
      if(this.again){this.again=false;this.queue();}
    });
    return this.request;
  }
  async run(relay){
    await this.checkHere();
    const now=Date.now(),targets=[],writes=[];
    const people=this.mesh.friends.map(p=>p.id);
    // Keep an empty replacement until the server has acknowledged it.
    const queued=Object.keys(this.s.removed).filter(id=>!people.includes(id));
    for(const id of [...people,...queued]){
      const f=this.mesh.get(id);
      if(f){
        targets.push(...this.post.wants(id));
        const p=this.post.beacon(f,this.mesh.presence(f,now),now);if(p)writes.push(p);
      }
      const payload=this.payload(id),out=this.post.snapshot(id,payload,now);
      if(out)writes.push(out);
    }
    for(const [list,host] of [[this.s.invites,true],[this.s.responses,false]])for(const entry of list){
      if(entry.link.expires<=now||entry.done)continue;
      if(host?!entry.request:!entry.done)targets.push({slot:waitingSlot(entry.link,host),t:0});
      const msg=host?entry.decision:entry.request;
      if(msg&&!entry.stored)writes.push({item:msg.item,entry});
    }
    if(!targets.length&&!writes.length)return;
    const read=targets.map(({slot,t})=>({slot,t})),groups=[[]];
    let size=0;
    for(const w of writes){
      if(size+w.item.body.length>5300000||groups.at(-1).length>=50){groups.push([]);size=0;}
      groups.at(-1).push(w);size+=w.item.body.length;
    }
    let declined=0,invalid=0;
    for(const batch of groups){
      const result=await serverCall(relay,'mail',{read:batch===groups[0]?read:[],write:batch.map(r=>r.item)},5600000);
      if(!this.ready||this.relay!==relay)return;
      if(result.version!==2||!Array.isArray(result.stored)||!Array.isArray(result.items)||result.items.length>64)throw new Error(tr('Check the relay version.'));
      for(const record of batch){
        if(!result.stored.includes(record.item.slot)){declined++;continue;}
        if(record.entry)record.entry.stored=true;
        else this.post.mark(record);
      }
      // Handle decisions before data that requires membership.
      const resolve=item=>targets.find(r=>r.slot===item?.slot);
      const items=result.items.filter(r=>resolve(r)).sort((a,b)=>Number(!!resolve(a).id)-Number(!!resolve(b).id));
      for(const item of items){
        const target=resolve(item);
        try{
          if(!target.id)await this.incoming(item);
          else if(this.mesh.get(target.id)){
            const installed=await this.post.receive(target,item,(id,v)=>this.install(id,v));
            if(installed&&target.channel==='presence'){await this.checkHere();this.f.updateInternet();}
            if(installed&&target.channel==='snapshot')this.again=true;
          }
        }catch(e){invalid++;this.c.notify(e.message);}
      }
      if(result.more&&!invalid)this.again=true;
    }
    this.last=this.s.last=Date.now();
    await this.save();await this.f.persist();
    if(invalid)throw new Error(tr('Some incoming messages could not be verified or saved.'));
    if(declined)throw new Error(tr('The relay declined an update. Check your clock or relay storage.'));
  }
}
