import { tr,userLocale,counted } from './locale.js';
import { $,esc,dateLabel,stat,duration } from './ui.js';
import { action,group,field,line,check,form,note,select } from './controls.js';
import { modal,close } from './sheets.js';
import { seasonOf,totals,analyze } from './analysis.js';
import { dailyRows,combined,ladder,seasonRows,placePayload,trackPayload,readTrack } from './sharing.js';
import { seasonName } from './logbook.js';
import { timedLeg } from './laps.js';
import { compareTracks } from './comparison.js';
import { AREAS } from './atlas.js';
import { uid } from './storage.js';
import { stamp } from './mountain-info.js';
const permanent=c=>c.friends.mesh?.friends.filter(f=>!f.temp)||[];
const eligible=c=>permanent(c).map(p=>[p.id,p.name]);
const title=day=>dateLabel(day.date)+' · '+day.title;
const noFriends=()=>modal(tr('Choose a friend'),note(tr('Add a permanent friend to share this item.'))+action('friends',tr('Friends'),'','primary'));
const delivery=(c,id)=>note((c.social.ready?tr('The next inbox sync sends this update.'):tr('Use Personal exchange to pass an encrypted file or turn on the personal inbox on both devices.'))+
  tr(' Removing access sends a withdrawal on the next exchange. Previously saved or exported copies may remain.'))+
  group(action('postFiles',tr('Personal exchange'),id),action('postHealth',tr('Delivery status')));
const noFeed=c=>c.social.ready?'':tr(' Personal exchange is available until you enable online delivery.');
const getChecks=(prefix,values)=>values.filter((_,i)=>$('#'+prefix+i)?.checked);
async function mapShare(c,itemId='',friendId=''){
  await c.friends.load(true);
  const items=c.library.own(),people=eligible(c);
  if(!items.length)return modal(tr('Share a place'),note(tr('Save a place, route or area first.'))+action('mapLibrary',tr('Open library')));
  if(!people.length)return noFriends();
  const collections=[...new Set(items.map(t=>t.collection).filter(Boolean))];
  form(tr('Share with a friend'),select('mapRecipient',tr('Recipient'),people,friendId||people[0][0])+
    (collections.length?select('collectionChoice',tr('Select a collection'),[['',tr('Choose individual items')],...collections.map(k=>[k,k])],''):'')+
    '<div class="trip-list" id="placeChecks">'+items.map((p,i)=>check('offerPlace'+i,p.name+(p.collection?' · '+p.collection:''),itemId===p.id)).join('')+'</div>'+
    check('keepShared',tr('Send future edits to these items'))+check('sendPlaceNotes',tr('Include notes'))+
    note(tr('This shares the selected names, coordinates, colors, symbols and collection names. A saved route can reveal a precise location.')+noFeed(c)),
    tr('Share selected items'),async()=>{
      const selected=getChecks('offerPlace',items);
      if(!selected.length)throw new Error(tr('Select at least one map item.'));
      const notes=$('#sendPlaceNotes').checked,sync=$('#keepShared').checked,id=$('#mapRecipient').value;
      const g=c.social.grant(id);
      const places=[...g.places.filter(p=>!selected.some(x=>x.id===p.id)),...selected.map(p=>({id:p.id,notes,sync,...(!sync?{value:placePayload(p,notes)}:{})}))];
      await c.social.setGrant(id,{...g,places});sharedItems(c,id);
    },action('mapLibrary',tr('Library'),'','quiet'));
  const box=$('#collectionChoice');
  if(box)box.onchange=()=>items.forEach((v,i)=>$('#offerPlace'+i).checked=!!box.value&&box.value===v.collection);
}
function sharedItems(c,id){
  const peer=c.social.peer(id),grant=c.social.grant(id),sent=grant.places,received=c.library.list.filter(v=>v.owner===id);
  c.sharedID=id;
  modal(peer.name+tr(' · Places'),action('addPlaces',tr('Share more items'),id,'primary')+
    `<h3>${tr("From you")}</h3>`+(sent.length?sent.map(p=>{
      const value=p.sync?c.library.own().find(x=>x.id===p.id):p.value;
      return `<div class="split-row"><span><b>${esc(value?.name||tr('Removed'))}</b><small>${p.sync?tr('Follows edits'):tr('One copy')}${p.notes?tr(' · With notes'):''}</small></span>${action('revokePlace',tr('Revoke'),p.id,'danger text-btn')}</div>`;
    }).join(''):note(tr('No shared items.')))+
    `<h3>${tr("From")} `+esc(peer.name)+'</h3>'+received.map(p=>line('placeCard',p.name,p.type,p.id)).join('')+
    (!received.length?note(tr('No items received yet.')):'')+delivery(c,id));
}
async function riders(c){
  await c.friends.load(true);const s=c.social,d=c.session;
  if(!d||d.sample)return;
  const peers=s.mesh.friends;
  if(!peers.length)return noFriends();
  const candidates=peers.map(p=>{
    const g=s.grant(p.id),send=(p.share||g.days)&&dailyRows(c.items,p).some(row=>row[0]===d.date&&row[1]===d.areaId);
    return !!d.areaId&&send&&s.days(p).some(row=>row[0]===d.date&&row[1]===d.areaId);
  });
  form(tr('Rode together'),note(tr('Tags stay in your logbook. Suggestions use a shared date and resort only when both people have chosen to send summaries.'))+
    peers.map((p,i)=>check('rider'+i,p.name+(candidates[i]?tr(' · Same date & resort'):''),d.riders?.includes(p.id))).join(''),
    tr('Save riders'),async()=>c.updateDay({riders:getChecks('rider',peers).map(f=>f.id)}));
}
const measures={vertical:'Vertical',distance:'Distance',runs:'Runs',days:'Days',lifts:'Lifts',areas:'Resorts',moving:'Moving time',top:'Top speed'};
const metric=(f,key,n)=>n==null?'—':key==='moving'?duration(Math.round(Math.abs(n))):key==='top'?f.speed(Math.abs(n)/10)+' '+f.kph:
  key==='vertical'?f.height(Math.abs(n))+' '+f.m:key==='distance'?f.dist(Math.abs(n))+' '+f.km:String(Math.abs(n));
const signed=(f,key,v)=>v==null?'—':v===0?tr('Tie'):(v>0?'+':'−')+metric(f,key,v);
function compareDays(c,id){
  const peer=c.social.peer(id),rows=c.social.days(peer),days=[...new Set(rows.map(r=>r[0]))].sort().reverse();
  if(!days.length)return modal(tr('Shared days'),note(tr('No available summaries from ')+peer.name+'. Your own days are private until you choose to share.')+
    action('sharing',tr('Sharing choices'),id));
  const options=days.map(v=>[v,dateLabel(v)]);
  modal(peer.name+tr(' · Days'),select('compareDate',tr('Day'),options,days[0])+'<div class="flow" id="dayRivals"></div>'+
    note(tr('Totals combine available summaries on the same calendar date. A contact may share only their latest entries.'))+
    group(action('friendsBoard',tr('Seasons')),action('sharing',tr('Sharing choices'),id)));
  const render=()=>{
    const date=$('#compareDate').value,shared=combined(rows,date);
    const mine=c.items.filter(d=>d.date===date),me=mine.length?totals(mine):null;
    $('#dayRivals').innerHTML=note(shared.areas.map(key=>AREAS.get(key)?.title).filter(Boolean).join(' · ')||tr('No resort specified'))+
      `<div class="os-table"><table><thead><tr><th>${tr("Stats")}</th><th>${tr("You")}</th><th>`+esc(peer.name)+'</th></tr></thead><tbody>'+
      ['runs','vertical','distance','moving'].map(k=>'<tr><td>'+tr(measures[k])+'</td><td>'+metric(c.f,k,me?.[k])+'</td><td>'+metric(c.f,k,shared[k])+'</td></tr>').join('')+
      '</tbody></table></div>'+mine.map(d=>line('day',d.title,d.riders?.includes(id)?tr('Rode together'):tr('Your recording'),d.id)).join('');
  };
  $('#compareDate').onchange=render;render();
}
function board(c){
  const s=c.social,month=c.prefs.startMonth,f=c.f;
  const available=permanent(c).filter(p=>s.grant(p.id).scores&&s.s.data[p.id]?.years);
  const allowSpeed=available.some(p=>s.grant(p.id).speed&&s.s.data[p.id].years.some(d=>d.top!=null));
  const people=[{name:tr('You'),id:'self',years:seasonRows(c.items,month,allowSpeed)},...available.map(p=>({
    name:p.name,id:p.id,years:s.s.data[p.id].years.map(row=>s.grant(p.id).speed?row:{...row,top:undefined})}))];
  const years=[...new Set(people.flatMap(p=>p.years.filter(v=>v.startMonth===month).map(v=>v.year)))].sort((a,b)=>b-a);
  if(!years.length)years.push(seasonOf(new Date().toISOString().slice(0,10),month));
  modal(tr('Season comparisons'),'<div class="grid2">'+
    select('leaderYear',tr('Season'),years.map(y=>[y,seasonName(y,month)]),years[0])+
    select('leaderMetric',tr('Rank by'),Object.entries(measures).filter(([k])=>k!=='top'||allowSpeed).map(([k,s])=>[k,tr(s)]),'vertical')+'</div>'+
    '<div id="leaders" class="rows"></div>'+note(tr('Private totals use the same season start month. Tied values share a rank. The change is from the preceding season. Both people must enable rankings to compare speed.'))+
    (available.length?select('against',tr('Head to head'),available.map(p=>[p.id,p.name]),available[0].id)+'<div class="data-list" id="versus"></div>':
      note(tr('Enable season totals for one another under Sharing & alerts.')))+
    group(action('trips',tr('Trips')),action('postHealth',tr('Delivery settings')))+
    permanent(c).map(p=>line('sharing',p.name,s.grant(p.id).scores?tr('Season totals on'):tr('Season totals off'),p.id)).join(''));
  const render=()=>{
    const year=+$('#leaderYear').value,key=$('#leaderMetric').value;
    const rows=ladder(people,key,year,month);
    $('#leaders').innerHTML=rows.map(({name,current,delta,rank})=>`<div class="split-row"><span><b>${rank}. ${esc(name)}</b>
      <small>${delta===null?tr('No prior season'):delta===0?tr('Unchanged'):signed(f,key,delta)+tr(' on last year')}</small></span><b>${metric(f,key,current)}</b></div>`).join('')||note(tr('No shared figures in this season.'));
    if($('#against')){
      const other=$('#against').value;
      $('#versus').innerHTML=Object.entries(measures).map(([k,label])=>{
        const values=ladder(people,k,year,month),a=values.find(p=>p.id==='self'),b=values.find(p=>p.id===other);
        return !a||!b?'':'<span>'+tr(label)+` ${tr("· You / friend")}</span><b>`+metric(f,k,a.current)+' / '+metric(f,k,b.current)+' ('+signed(f,k,a.current-b.current)+')</b>';
      }).join('')||note(tr('No matching season.'));
    }
  };
  for(const el of document.querySelectorAll('#sheet select'))el.oninput=render;render();
}
async function sharePortion(c,recipient=''){
  await c.friends.load(true);
  const a=c.analysis,day=c.session,people=eligible(c);
  if(!people.length)return noFriends();
  if(!day||day.sample||!a)return modal(tr('Track sharing'),note(tr('Open a recorded day to share a track section.')));
  const pts=a.points;
  const time=p=>new Date(p.t).toLocaleTimeString(userLocale());
  const legs=a.legs.map((l,i)=>[i,(l.kind==='lift'?tr('Lift'):l.kind==='run'?tr('Run'):tr('Section'))+' '+(l.number||'')+' · '+time(pts[l.from])+' – '+time(pts[l.to])]);
  const selected=c.map.leg?a.legs.indexOf(c.map.leg):a.legs.findIndex(l=>l.kind==='run');
  form(tr('Share a recorded section'),select('trackRecipient',tr('Friend'),people,recipient||people[0][0])+
    select('shareLeg',tr('Start with'),[...legs,['day',tr('Full recording')]],selected>=0?selected:0)+
    field('shareFrom',tr('First point'),0,'range','min="0" max="'+(pts.length-1)+'" step="1"')+
    field('shareTo',tr('Last point'),pts.length-1,'range','min="0" max="'+(pts.length-1)+'" step="1"')+
    '<div class="small-info" id="shareWindow"></div>'+
    note(tr('This person receives precise coordinates, times, elevations, date and resort for this section only. They can infer speed and keep a copy. Access expires in seven days.')+noFeed(c))+
    check('approveTrack',tr('I agree to share this section with the selected person')),
    tr('Share this section'),async()=>{
      if(!$('#approveTrack').checked)throw new Error(tr('Review the selection and confirm sharing.'));
      const [from,to]=range();if(from>=to)throw new Error(tr('Choose a later end point.'));
      const track=trackPayload(uid(),day,pts.slice(from,to+1)),id=$('#trackRecipient').value;
      const grant=c.social.grant(id);
      await c.social.setGrant(id,{...grant,tracks:[...grant.tracks,track]});privateTracks(c,id);
    });
  const range=()=>[+$('#shareFrom').value,+$('#shareTo').value];
  const preview=()=>{
    $('#approveTrack').checked=false;
    const [from,to]=range();
    $('#shareWindow').textContent=from>=to?tr('Move the end point after the start.'):dateLabel(day.date)+' · '+time(pts[from])+' – '+time(pts[to])+' · '+counted(to-from+1,'fix');
  };
  const leg=()=>{
    const row=a.legs[+$('#shareLeg').value];
    $('#shareFrom').value=row?.from??0;$('#shareTo').value=row?.to??(pts.length-1);preview();
  };
  for(const id of ['shareFrom','shareTo','trackRecipient'])$('#'+id).oninput=preview;
  $('#shareLeg').onchange=leg;leg();
}
const trackTitle=t=>dateLabel(t.date)+' · '+(AREAS.get(t.area)?.title||'Track');
function privateTracks(c,id){
  const peer=c.social.peer(id);c.sharedID=id;
  const out=c.social.grant(id).tracks,inside=c.social.s.data[id]?.tracks||[];
  const items=list=>list.filter(t=>t.until>Date.now()).map(t=>`<div class="split-row">
    <span><b>${esc(trackTitle(t))}</b><small>${t.positions.length} ${tr("fixes · expires")} ${stamp(t.until)}</small></span>
    ${list===out?action('revokeTrack',tr('Revoke'),t.id,'danger text-btn'):action('openReplay',tr('Replay'),t.id,'quiet')}</div>`).join('');
  modal(tr('Shared tracks · ')+peer.name,group(action('groupReplay',tr('Group replay')),action('peerLaps',tr('Compare two runs')))+
    `<h3>${tr("From")} `+esc(peer.name)+'</h3>'+(items(inside)||note(tr('No shared track sections.')))+
    `<h3>${tr("From you")}</h3>`+(items(out)||note(tr('Open a recorded day → Day options → Share a recorded section.')))+
    (c.session&&!c.session.sample&&!c.session.manual?action('sharePortion',tr('Share from this day'),id):action('logbook',tr('Go to logbook')))+
    delivery(c,id));
}
function sharedSeries(c){
  const tracks=[];
  for(const f of permanent(c)){
    for(const t of c.social.s.data[f.id]?.tracks||[])if(t.until>Date.now())tracks.push({name:f.name,area:t.area,label:f.name+' · '+trackTitle(t),date:t.date,id:t.id,owner:f.id});
  }
  return tracks;
}
async function seriesData(c,item){
  if(!item)throw new Error(tr('Choose a recording.'));
  if(!item.owner){
    const d=await c.db.sessionById(item.id);
    return analyze(d.points,d.corrections,d);
  }
  const track=c.social.s.data[item.owner]?.tracks?.find(t=>t.id===item.id);
  if(!track||track.until<=Date.now())throw new Error(tr('This track is no longer shared.'));
  return analyze(readTrack(track));
}
const localSeries=c=>c.items.filter(d=>!d.manual).map(d=>({name:tr('You'),area:d.areaId,label:tr('You · ')+title(d),date:d.date,id:d.id}));
function replay(c,chosen=''){
  const tracks=sharedSeries(c);
  if(!tracks.length)return modal(tr('Group replay'),note(tr('A friend needs to share a track section first.')));
  const days=[...new Set(tracks.map(t=>t.date))].sort().reverse();
  const options=days.map(v=>[v,dateLabel(v)]);
  let items=[];
  form(tr('Group replay'),select('replayDate',tr('Calendar day'),options,tracks.find(t=>t.id===chosen)?.date||days[0])+
    '<div class="trip-list" id="groupSelect"></div>'+
    note(tr('This plays recordings in local time. Each person’s marker appears only during the approved interval. Nothing is sent back.')),tr('Open replay'),async()=>{
      const selected=getChecks('series',items);
      if(!selected.some(t=>t.owner)||selected.length>6)throw new Error(tr('Choose a shared track and at most six recordings.'));
      const results=[];
      for(const row of selected){
        const d=await seriesData(c,row);
        if(d.points.length<2)throw new Error(tr('Not enough usable fixes.'));
        results.push({name:row.name,area:row.area,points:d.points.map((p,i)=>({...p,z:d.heights[i],v:d.speeds[i]})),f:c.f});
      }
      compareTracks(results,{sync:true,guide:c.guide});
    });
  const render=()=>{
    items=[...tracks,...localSeries(c)].filter(t=>t.date===$('#replayDate').value);
    $('#groupSelect').innerHTML=items.map((t,i)=>check('series'+i,t.label,chosen?chosen===t.id:i<2)).join('');
  };
  $('#replayDate').oninput=render;render();
}
function peerLaps(c){
  const tracks=sharedSeries(c),series=[...localSeries(c),...tracks];
  if(!tracks.length||series.length<2)return modal(tr('Compare two runs'),note(tr('Select a shared section and another recording. Both need at least two GPS points.')));
  const list=series.map((r,i)=>[i,r.label]);
  form(tr('Compare two runs'),select('peerFirst',tr('First track'),list,0)+'<div id="peerFirstLeg"></div>'+
    select('peerSecond',tr('Second track'),list,series.length-1)+'<div id="peerSecondLeg"></div>'+
    note(tr('Both runs start together. You can compare the full approved section if the clip has no complete run.')),tr('Compare'),async()=>{
      if($('#peerFirst').value===$('#peerSecond').value)throw new Error(tr('Choose two different tracks.'));
      const results=[];
      for(const id of ['peerFirst','peerSecond']){
        const item=series[+$('#'+id).value],data=await seriesData(c,item);
        const choice=$('#'+id+'Number');if(!choice)throw new Error(tr('Wait for the recordings to load.'));
        const leg=data.legs[+choice.value];
        const pts=leg?timedLeg(data,leg):data.points.map((p,i)=>({...p,z:data.heights[i],v:data.speeds[i]}));
        if(!leg&&!item.owner)throw new Error(tr('Choose a local recording containing a run.'));
        results.push({area:item.area,name:item.name+(leg?tr(' · Run ')+leg.number:tr(' · Shared section')),f:c.f,points:pts});
      }
      if(results.some(s=>s.points.length<2))throw new Error(tr('Not enough usable fixes.'));
      compareTracks(results,{guide:c.guide});
    });
  for(const id of ['peerFirst','peerSecond']){
    const field=$('#'+id),holder=$('#'+id+'Leg');
    const changed=async()=>{
      const index=+field.value;
      holder.textContent=tr('Reading track…');
      try{
        const data=await seriesData(c,series[index]);
        if(+field.value!==index)return;
        const runs=data.legs.map((l,i)=>[i,tr('Run ')+l.number+' · '+duration(l.seconds)]).filter(([i])=>data.legs[i].kind==='run');
        if(series[index].owner)runs.push(['shared',tr('Shared section')]);
        holder.innerHTML=runs.length?select(id+'Number',tr('Section'),runs,runs[0][0]):note(tr('No runs detected.'));
      }catch(e){holder.textContent=e.message;}
    };
    field.onchange=changed;changed();
  }
}
export const sharingActions={
  mapShare,addPlaces:(c,id)=>mapShare(c,'',id),sharedItems,sharePortion,privateTracks,
  async revokePlace(c,key){
    const id=c.sharedID,g=c.social.grant(id);
    await c.social.setGrant(id,{...g,places:g.places.filter(p=>p.id!==key)});sharedItems(c,id);
  },
  async revokeTrack(c,key){
    const id=c.sharedID,g=c.social.grant(id);
    await c.social.setGrant(id,{...g,tracks:g.tracks.filter(t=>t.id!==key)});privateTracks(c,id);
  },
  riders,compareDays,friendsBoard:board,groupReplay:replay,openReplay:replay,peerLaps
};
