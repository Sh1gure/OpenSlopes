import { tr,counted } from './locale.js';
import { $,esc,dateLabel,dateKey,stat } from './ui.js';
import { action,group,field,line,check,form,note } from './controls.js';
import { modal,close } from './sheets.js';
import { AREAS,searchAreas } from './atlas.js';
import { totals } from './analysis.js';
import { DAY } from './mesh.js';
import { tripScope,combined } from './sharing.js';
import { currentOps } from './weather.js';
import { snow,ageText } from './mountain-info.js';

const pretty=t=>dateLabel(t.start)+(t.end===t.start?'':' – '+dateLabel(t.end));
const countdown=t=>{
  const today=dateKey(),n=(Date.parse(t.start)-Date.parse(today))/DAY;
  if(today>t.end)return tr('Past trip');
  if(!n)return tr('Starts today');
  if(n<0)return tr('On now');
  return tr('In ')+counted(n,'day');
};
const details=(c,t)=>[countdown(t),pretty(t),t.host?tr('Guest'):null,counted(c.tripVault.included(t).length,'session')].filter(Boolean).join(' · ');
const names=t=>t.areas.map(id=>AREAS.get(id)?.title).filter(Boolean).join(' · ');
function trips(c){
  const today=dateKey();
  const groupTrips=items=>'<div class="rows">'+items.map(t=>line('tripView',t.name,details(c,t)+' · '+names(t),t.id)).join('')+'</div>';
  const list=c.trips.slice().sort((a,b)=>a.start.localeCompare(b.start)),previous=list.filter(t=>t.end<today);
  modal(tr('Trips'),group(action('tripNew',tr('Plan trip'),'','primary'),action('oldTrip',tr('Group past days')),action('tripJoin',tr('Join a trip')))+
    (list.length?groupTrips(list.filter(t=>t.end>=today))+(previous.length?`<h3>${tr("Past trips")}</h3>`+groupTrips(previous.reverse()):''):
    note(tr('Save dates and resorts for another day or put your past recordings into a trip. Plans start private.'))));
}
function editor(c,id,areaId='',past=false){
  const trip=id?c.tripVault.get(id):null;
  if(trip?.host)return;
  const visit=trip?.days?.length||past;
  const items=c.items.filter(i=>i.areaId&&AREAS.has(i.areaId)&&!AREAS.get(i.areaId).custom);
  if(past&&!items.length)return modal(tr('Past trips'),note(tr('Add or import a day with a mapped resort first.'))+action('trips',tr('Back to trips')));
  const selected=new Set(trip?.areas||(areaId?[areaId]:c.area&&!c.area.custom&&!past?[c.area.id]:[]));
  const saved=new Set(trip?.days||[]);
  const start=trip?.start||dateKey();
  const fmt=t=>dateLabel(t.date)+' · '+t.title;
  form(id?tr('Edit trip'):past?tr('Group past days'):tr('Plan a trip'),field('tripName',tr('Trip name'),trip?.name||'','text',`required maxlength="70" placeholder="${tr('Winter weekend')}"`)+
    (visit?note(tr('The dates and resorts follow the selected days. The group is local.'))+
      field('tripFindDay',tr('Find a recording'),'','search')+'<div class="trip-list" id="tripDays"></div>':
      '<div class="grid2">'+field('tripStart',tr('First day'),start,'date','required')+field('tripEnd',tr('Last day'),trip?.end||start,'date','required')+'</div>'+
      field('tripSearch',tr('Add resorts'),'','search','placeholder="Resort, region or country"')+
      '<div class="soc-nav" id="tripPicks"></div><div class="trip-list" id="tripPlaces"></div>')+
    note(trip?.members.length?tr('Changes update accepted members and pause temporary sharing on revised dates or resorts.'):tr('You decide whether to invite anyone after saving.')),
    tr('Save trip'),async()=>{
      const name=$('#tripName').value.trim();if(!name)throw new Error(tr('Name this trip.'));
      const matches=items.filter((d,i)=>saved.has(d.id));
      if(visit&&!matches.length)throw new Error(tr('Pick at least one saved day.'));
      const dates=matches.map(d=>d.date).sort();
      const plan={name,id,start:visit?dates[0]:$('#tripStart').value,end:visit?dates.at(-1):$('#tripEnd').value,
        areas:visit?[...new Set(matches.map(d=>d.areaId))]:[...selected]};
      if(plan.start>plan.end)throw new Error(tr('The end date must be on or after the first day.'));
      if(!plan.areas.length||plan.areas.length>20)throw new Error(tr('Choose one to 20 resorts.'));
      const t=await c.tripVault.write(plan,visit?[...saved]:[]);
      if(c.view==='logbook')c.showLibrary('logbook');
      view(c,t.id);
    },action('trips',tr('All trips'),'','quiet'));
  const render=()=>{
    if(visit){
      const q=$('#tripFindDay').value.toLowerCase();
      $('#tripDays').innerHTML=items.map((d,i)=>fmt(d).toLowerCase().includes(q)?check('td'+i,fmt(d),saved.has(d.id)):'').join('');
      $('#tripDays').onchange=e=>{const key=items[+e.target.id.slice(2)].id;if(e.target.checked)saved.add(key);else saved.delete(key);};
      return;
    }
    $('#tripPicks').innerHTML=[...selected].map(key=>`<button type="button" class="quiet" data-remove="${key}">${esc(AREAS.get(key)?.title)} ×</button>`).join('');
    for(const el of $('#tripPicks').children)el.onclick=()=>{selected.delete(el.dataset.remove);render();};
    const list=searchAreas($('#tripSearch').value,c.prefs.favorites).filter(a=>!a.custom&&!selected.has(a.id)).slice(0,40);
    $('#tripPlaces').innerHTML=list.map(a=>`<button type="button" class="feat-row" data-include="${a.id}"><span><b>${esc(a.title)}</b><small>${esc(a.country)}</small></span>+</button>`).join('')||note(tr('No more matches.'));
    for(const el of $('#tripPlaces').querySelectorAll('button'))el.onclick=()=>{selected.add(el.dataset.include);$('#tripSearch').value='';render();};
  };
  if(visit)$('#tripFindDay').oninput=render;
  else{
    $('#tripSearch').oninput=render;
    $('#tripStart').onchange=e=>{if($('#tripEnd').value<e.target.value)$('#tripEnd').value=e.target.value;};
  }
  render();
}
function condition(c,id){
  const a=AREAS.get(id);if(!a)return '';
  const {ops,weather:w}=c.conditions.entry(a);
  const lifts=ops?.lines.filter(x=>x.lift);
  const report=[a.region,w?tr('5 days · ')+snow(w.next,c.f)+' · '+ageText(w.time):'',
    ops?(currentOps(ops)?lifts.filter(l=>l.state==='open').length+tr(' of ')+lifts.length+tr(' lifts open'):tr('Status expired')):''].filter(Boolean);
  return line('conditions',a.title,report.join(' · ')||tr('Open conditions'),id);
}
function view(c,id){
  const t=c.tripVault.get(id),f=c.f,people=c.tripVault.members(t),sessions=c.tripVault.included(t);
  const your=totals(sessions);
  const guests=people.map(m=>{
    const f=c.friends.mesh?.get(m.id);
    const rows=(f?c.social.days(f):[]).filter(([date,a])=>t.start<=date&&date<=t.end&&t.areas.includes(a));
    const dates=[...new Set(rows.map(r=>r[0]))],days=dates.map(d=>combined(rows,d));
    const stats=totals(days.map(s=>({date:s.date,summary:s})));
    const best=[...days].sort((a,b)=>b.vertical-a.vertical)[0];
    return {f,m,days,stats,best};
  });
  const guestRows=guests.map(({m,f:peer,stats,best})=>line('tripMember',m.name,[
    m.id===t.host?tr('Organizer'):peer?.temp?tr('Trip contact'):peer?tr('Friend'):tr('Member'),
    stats.days?counted(stats.days,'day')+' · '+f.dist(stats.distance)+' '+f.km+' · '+f.height(stats.vertical)+' '+f.m+tr(' vertical · Best ')+dateLabel(best.date):tr('No shared days')
  ].join(' · '),m.id)).join('');
  const totalsText=stats=>'<div class="grid2">'+stat('calendar',tr('Days'),stats.days)+stat('ski',tr('Runs'),stats.runs)+stat('vertical',tr('Vertical'),f.height(stats.vertical),f.m)+stat('route',tr('Distance'),f.dist(stats.distance),f.km)+'</div>';
  const combinedDays=[...sessions,...guests.flatMap(g=>g.days.map(d=>({date:d.date,summary:d})))];
  const totalsByDay=new Map();
  for(const d of sessions)totalsByDay.set(d.date,(totalsByDay.get(d.date)||0)+d.summary.vertical);
  const [best]=[...totalsByDay.entries()].sort((a,b)=>b[1]-a[1]);
  const active=tripScope(t).expires>Date.now();
  c.currentTrip=t.id;
  modal(t.name,`<div class="flow">
    <div class="small-info"><strong>${esc(countdown(t))}</strong> · ${esc(pretty(t))}</div>
    ${group(!t.host?action('tripEdit',tr('Edit trip'),t.id):'',!t.host&&active?action('tripInvite',tr('Invite'),id,'primary'):'',
      active?action('tripJoin',tr('Invitations')):'',action('trips',tr('All trips'),'','quiet'))}
    <h3>${tr("Resorts & conditions")}</h3>
    <div class="rows">${t.areas.map(a=>condition(c,a)).join('')}</div>
    ${group(...t.areas.map(a=>action('choose',tr('Map · ')+(AREAS.get(a)?.title||a),a,'quiet')))}
    <h3>${tr("Participants ·")} ${people.length+1}</h3>
    ${guestRows?'<div class="rows">'+guestRows+'</div>':note(tr('Only you. Sharing is off by default.'))}
    <h3>${tr("Your trip")}</h3>
    ${sessions.length?totalsText(your)+note(tr('Most vertical · ')+dateLabel(best[0])+' · '+f.height(best[1])+' '+f.m):
      note(tr('Days at these resorts within the trip dates appear here.'))}
    ${combinedDays.length>sessions.length?`<h3>${tr("Group totals")}</h3>`+totalsText(totals(combinedDays))+
      note(tr('Includes your recordings and available opt-in summaries. One calendar date counts once.')):''}
    <div class="rows">${sessions.map(d=>line('day',d.title,[dateLabel(d.date),...(d.riders||[]).map(id=>c.friends.mesh?.get(id)?.name||people.find(x=>x.id===id)?.name)].filter(Boolean).join(' · '),d.id)).join('')}</div>
    ${action('leaveTrip',t.host?tr('Leave trip'):active?tr('Cancel trip'):tr('Remove trip'),t.id,'danger text-btn')}
    </div>`);
}
function member(c,id){
  const t=c.tripVault.get(c.currentTrip),p=c.tripVault.members(t).find(x=>x.id===id);
  if(!p)return view(c,t.id);
  const f=c.friends.mesh?.get(id),active=tripScope(t).expires>Date.now();
  modal(p.name,note(t.name+' · '+p.id)+
    note(tr('Both people must opt in to share. Checklist changes affect only your outgoing data. Temporary contacts end when you leave or when the trip ends.'))+
    group(f?action('friendProfile',tr('Contact & permissions'),id,'primary'):active?action('tempContact',tr('Use trip contact'),id):'',
      !f||f.temp?action('newInvite',tr('Request friendship')):'',!t.host?action('dropMember',tr('Remove from trip'),id,'outline danger'):'')+
    action('tripView',tr('Back to trip'),t.id,'quiet'));
}
export const tripActions={
  trips,tripView:view,tripMember:member,
  tripNew:(c,id)=>editor(c,'',id),
  oldTrip:c=>editor(c,'','',true),
  tripEdit:editor,
  async tripJoin(c){await c.friends.load(true);return c.act('inbox');},
  async tripInvite(c,id){await c.friends.load(true);return c.act('newInvite',id);},
  async tempContact(c,id){
    await c.friends.load(true);
    const t=c.tripVault.get(c.currentTrip),m=c.tripVault.members(t).find(x=>x.id===id);
    if(!m||tripScope(t).expires<=Date.now())throw new Error(tr('Trip contact no longer available.'));
    const f=c.social.contact(id,m.name,t);
    await c.friends.changed();c.friends.profile(f);
  },
  dropMember(c,id){
    const t=c.tripVault.get(c.currentTrip);
    form(tr('Remove participant?'),note(tr('This ends their temporary contact after sync. Permanent friendships are unchanged.')),tr('Remove'),async()=>{
      await c.tripVault.remove(t.id,id);await c.friends.changed();view(c,t.id);
    },action('tripView',tr('Keep'),t.id));
  },
  leaveTrip(c,id){
    const t=c.tripVault.get(id);
    form(t.host?tr('Leave trip?'):tr('Remove this trip?'),note(tr('Your recordings stay in your logbook. Temporary contacts end and the organizer or guests will be updated on the next exchange.')),t.host?tr('Leave'):tr('Remove'),async()=>{
      await c.tripVault.leave(id);await c.friends.changed();
      if(c.view==='logbook')c.showLibrary('logbook');trips(c);
    },action('tripView',tr('Keep trip'),id));
  }
};
