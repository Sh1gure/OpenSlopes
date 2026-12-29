import { tr } from './locale.js';
// Private trip records and the smaller, explicitly shared itinerary.
// Invitations and membership never confer a summary or location grant.
import {uid} from './storage.js';
import {DAY} from './mesh.js';
import {tripPlan,tripScope,uuid,requireValid,onTrip} from './sharing.js';

export class TripVault {
  constructor(c){this.c=c;c.trips=[];this.notices=[];}
  get list(){return this.c.trips;}
  async init(){
    const state=await this.c.db.readSetting('trips');
    this.c.trips=state?.trips||[];this.notices=state?.notices||[];
  }
  async save(local=true){
    this.notices=this.notices.filter(n=>n.until>Date.now());
    await this.c.db.saveSetting('trips',{trips:this.list,notices:this.notices});
    if(local)this.c.onContent?.('trips');
  }
  own(){return this.list.filter(t=>!t.host).map(t=>({...tripPlan(t),days:[...t.days],updated:t.updated}));}
  async merge(items){
    if(!Array.isArray(items)||items.length>400)throw new Error(tr('Check the trip backup.'));
    const incoming=items.map(t=>({...tripPlan(t),members:[],days:(t.days||[]).filter(v=>typeof v==='string'&&v.length<=80),updated:Date.now()}));
    for(const t of incoming)if(!this.find(t.id))this.list.push(t);
    await this.save();
  }
  find(id){return this.list.find(t=>t.id===id);}
  get(id){const t=this.find(id);if(!t)throw new Error(tr('This trip is no longer available.'));return t;}
  included(t){return this.c.items.filter(d=>onTrip(t,d));}
  members(t){
    if(!t.host)return t.members;
    return [{id:t.host,name:t.hostName},...t.members.filter(m=>m.id!==this.c.friends.mesh?.id)];
  }
  async write(plan,selected=[]){
    const t=plan.id?this.get(plan.id):{id:uid(),members:[]};
    if(t.host)throw new Error(tr('Only the organizer can change this itinerary.'));
    if(!plan.id&&this.list.length>=400)throw new Error(tr('Remove an earlier trip before creating another.'));
    const next=tripPlan({...plan,id:t.id});
    const old=tripScope(next).expires<Date.now();
    if(t.members.length&&!old){
      const changed=t.start!==next.start||t.end!==next.end||t.areas.join(',')!==next.areas.join(',');
      if(changed)for(const m of t.members)await this.c.social.pauseTemp(m.id,t.id);
    }
    Object.assign(t,next,{days:[...new Set(selected)],updated:Date.now()});
    if(!this.find(t.id))this.list.unshift(t);
    await this.save();
    await this.c.social?.prune();
    return t;
  }
  async join(t,host,hostName){
    if(this.find(t.id))throw new Error(tr('This trip was already added.'));
    const next={...tripPlan(t),host,hostName,members:[],days:[],updated:Date.now()};
    this.list.unshift(next);await this.save(false);
    return next;
  }
  async add(id,p){
    const t=this.get(id);
    if(t.host||tripScope(t).expires<=Date.now())throw new Error(tr('This invitation is no longer available.'));
    if(t.members.some(m=>m.id===p.id))return t;
    if(t.members.length>=12)throw new Error(tr('There are already 12 guests on this trip.'));
    t.members.push({id:p.id,name:p.name});
    this.notices=this.notices.filter(n=>n.peer!==p.id||n.id!==id);
    await this.save();return t;
  }
  tell(peer,id,kind){
    this.notices=this.notices.filter(x=>x.id!==id||x.peer!==peer);
    this.notices.push({id,peer,kind,until:Date.now()+7*DAY});
  }
  async remove(id,peer,tell=true){
    const t=this.get(id);
    if(t.host)return;
    if(tell)this.tell(peer,id,'removed');
    t.members=t.members.filter(m=>m.id!==peer);
    await this.c.social.removeTemp(peer,id);
    await this.save(tell);
  }
  async leave(id,tell=true){
    const t=this.get(id),members=this.members(t);
    if(tell){
      if(t.host)this.tell(t.host,id,'left');
      else for(const m of members)this.tell(m.id,id,'removed');
    }
    this.c.trips=this.list.filter(k=>k!==t);
    for(const m of members)await this.c.social.removeTemp(m.id,id);
    this.c.social.cancelFor(id);
    await this.save(tell);await this.c.social.save();
  }
  payload(peer){
    const plans=this.list.filter(t=>!t.host&&tripScope(t).expires>Date.now()&&t.members.some(m=>m.id===peer)).map(t=>tripPlan(t,true));
    const actions=this.notices.filter(n=>n.peer===peer&&n.until>Date.now()).map(({id,kind})=>({id,kind}));
    return {...(plans.length?{plans}:{}),...(actions.length?{actions}:{})};
  }
  async receive(peer,data){
    if(data.actions){
      requireValid(Array.isArray(data.actions)&&data.actions.length<=400);
      for(const row of data.actions){
        requireValid(uuid(row.id));const t=this.find(row.id);if(!t)continue;
        if(!t.host&&row.kind==='left'&&t.members.some(m=>m.id===peer))await this.remove(t.id,peer,false);
        if(t.host===peer&&row.kind==='removed')await this.leave(t.id,false);
      }
    }
    if(!data.plans)return;
    requireValid(Array.isArray(data.plans)&&data.plans.length<=400);
    let changed=false;
    for(const row of data.plans.map(t=>tripPlan(t,true))){
      const t=this.find(row.id);
      if(!t||t.host!==peer||!row.members.some(m=>m.id===this.c.friends.mesh.id))continue;
      const previous=this.members(t),newIds=row.members.map(m=>m.id).concat(peer);
      const revised=t.start!==row.start||t.end!==row.end||t.areas.join(',')!==row.areas.join(',');
      for(const old of previous){
        if(!newIds.includes(old.id))await this.c.social.removeTemp(old.id,t.id);
        else if(revised)await this.c.social.pauseTemp(old.id,t.id);
      }
      Object.assign(t,row,{updated:Date.now()});changed=true;
    }
    if(changed)await this.save(false);
  }
}
