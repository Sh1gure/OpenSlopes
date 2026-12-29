// Klínovec publishes a number and a short map link for each ski-school
// meeting place. Use chair terminals A (1) and D (3 and 4) as public OSM
// landmarks. The side entrance (2) comes from the school's published link.
// None of these markers is a specific conveyor or a parking-space location.
import {tr} from './locale.js';
import {action,group,line,note} from './controls.js';
import {esc} from './ui.js';
import {modal} from './sheets.js';
import {icon} from './icons.js';
import {KLINOVEC} from './atlas.js';

const school='https://klinovec.cz/lyzarska-skola/';
const arrival='https://klinovec.cz/kde-nas-najdete/';
const maps=[
  ['Dětský park u Huga',12.94293,50.38509,'mekosusuve','Hugo park beginner začátečníci Jáchymov'],
  ['Lyžařská škola',12.94209,50.38515,'huzelagenu','budova školy entrance Jáchymov 1065'],
  ['Dámská · horní stanice',12.96966,50.39657,'cupegegalu','upper top summit vrchol'],
  ['Dámská · dolní stanice',12.98326,50.40319,'caludarose','lower base bottom Loučná']
];
export const meetings=maps.map(([label,lon,lat,code,alias],i)=>({
  kind:'meeting_point',meeting:i+1,name:(i+1)+' · '+label,lon,lat,link:'https://mapy.cz/s/'+code,
  alias:alias+' meeting point ski school sraz místo setkání výuka lyžařská škola MP'+(i+1)
}));
const places=[
  ['Loučná pod Klínovcem','P1 · P2 · P3','B · CineStar Express / C · Přemostěná / D · Dámská',['B','C','D']],
  ['Jáchymov','P4 · P5','A · Mapy.com Express',['A']],
  ['Neklid','P6 · P7','K · Štikovka / N · VL 1000',['K','N']]
];
export const arrivalIndex=places.map(([name,group,,refs],i)=>({
  id:KLINOVEC,arrival:i,label:group+' · '+name,kind:'Parking',
  key:[name,group,'parking car park parkoviště příjezd',...refs].join(' ')
}));
function describe(n){
  switch(n){
    case 1:return tr('Jáchymov · children’s park near chair A');
    case 2:return tr('Jáchymov 1065 · side entrance by chair A');
    case 3:return tr('Summit · top of chair D');
    case 4:return tr('Loučná · base of chair D');
  }
}
function row(key,id,badge,title,detail){
  return `<button type="button" class="meet-row" aria-label="${esc([badge,title,detail].join(' · '))}" data-act="${key}" data-value="${id}">
    <span>${esc(badge)}</span><span><b>${esc(title)}</b><small>${esc(detail)}</small></span>${icon('right',16)}
  </button>`;
}
function direction(url,title){return action('link',title,url,'quiet');}
export function arrivals(c,selected){
  const area=places[selected];
  if(area){
    const [name,groupLabel,,refs]=area;
    const points=selected===0?[4]:selected===1?[1,2]:[];
    const lines=c.map.area?.id===KLINOVEC?c.map.lines.filter(l=>l.lift&&refs.includes(l.ref)):[];
    return modal(name,note(tr('Parking')+' · '+groupLabel)+
      note(tr('Check the signs when you arrive. The links below show nearby lifts and meeting areas. Individual parking spaces and availability are unknown.'))+
      (lines.length?'<h3>'+tr('Nearby lifts')+'</h3><div class="rows">'+lines.map(l=>line('oreLine',l.ref+' · '+l.label,tr('Show lift'),l.ref)).join('')+'</div>':'')+
      points.map(i=>line('meeting',meetings[i-1].name,describe(i),i)).join('')+
      group(direction(arrival,tr('Driving directions')),direction('https://klinovec.cz/skibus/',tr('Ski bus')))+
      action('arrivals',tr('All meeting points'),'','outline full'));
  }
  modal(tr('Meeting points & parking'),`<div class="kl-meet flow">
    <h3>Klínovec · ${tr('Ski school')}</h3>
    <div class="rows">${meetings.map(p=>row('meeting',p.meeting,p.meeting,maps[p.meeting-1][0],describe(p.meeting))).join('')}</div>
    ${note(tr('Check the meeting number on your booking. The map shows approximate areas.'))}
    <h3>${tr('Parking')}</h3>
    <div class="rows">${places.map(([town,label,near],i)=>row('parking',i,label.replaceAll(' · ',' '),town,near)).join('')}</div>
    ${group(direction(school,tr('Ski school')),direction(arrival,tr('Driving directions')))}
    ${action('guide',tr('Resort guide'),KLINOVEC,'outline full')}
  </div>`);
}
export function meetingCard(guide,p){
  const c=guide.c,available=!c.recording.meta||c.area?.id===KLINOVEC;
  c.focusPoint=p;guide.pointShown=p;
  modal(p.name,`<div class="kl-meet flow">
    <h3>Klínovec · ${tr('Ski school')}</h3>
    <p>${esc(describe(p.meeting))}</p>
    ${note(tr('Approximate area only. Confirm the meeting sign and number on your booking.'))}
    ${available?action('showPoi',tr('Show meeting area'),'','primary full','pin'):note(tr('This place is outside your recording map.'))}
    ${group(action('savePoi',tr('Save place')),action('arrivals',tr('All meeting points')))}
    ${guide.mark?.meeting===p.meeting?action('clearMeeting',tr('Clear meeting area'),'','outline full'):''}
    ${group(direction(p.link,tr('School’s map link')),direction(school,tr('Ski school')))}
  </div>`);
}
export function contextFor(ref,lines){
  if(['I','J','12'].includes(ref))return line('meeting',meetings[0].name,describe(1),1);
  if(['T','U'].includes(ref))return note(tr('MAX is by the Dámská base. Check with the school for conveyor locations.'))+
    (lines.some(l=>l.lift&&l.ref==='D')?line('oreLine','D · Dámská',tr('Show the nearby chairlift'),'D'):'')+
    direction('https://www.jpkklinovec.cz/cz_jpk-klinovec-jpk-max-klinovec-2',tr('MAX children’s park'));
  if(ref==='7'&&lines.some(l=>l.lift&&l.ref==='F'))return line('oreLine','F · MiniAreál',tr('Show the nearby lift'),'F');
  return '';
}

// Keep approximate meeting areas visually distinct from individual GPS
// positions, including on the aerial layer and when the map is tilted.
export function drawMeeting(guide,ctx,boxes){
  const m=guide.map,p=guide.mark,button=document.getElementById('meetingLabel');
  m.meetingObstacle=null;
  if(!p?.meeting){button.hidden=true;return;}
  const [x,y]=m.point(p);
  const a=(p.meeting===1?80:p.meeting===2?35:65)*m.ppm,b=a*(m.tilt?.7:1),frame=m.frame;
  const left=frame.x-frame.w/2,right=left+frame.w,top=frame.y-frame.h/2,bottom=top+frame.h;
  if(x+a<left||x-a>right||y+b<top||y-b>bottom){button.hidden=true;return;}
  ctx.save();
  ctx.beginPath();ctx.ellipse(x,y,a,b,0,0,Math.PI*2);
  ctx.fillStyle='#ffae1b2b';ctx.fill();
  ctx.strokeStyle='#fff9ec';ctx.lineWidth=3.7;ctx.stroke();
  ctx.strokeStyle='#8c3400';ctx.setLineDash([6,4]);ctx.lineWidth=2;ctx.stroke();
  ctx.setLineDash([]);
  if(x>=left&&x<=right&&y>=top&&y<=bottom){
    const short=p.meeting+' · '+['Hugo','Jáchymov','Dámská','Dámská'][p.meeting-1];
    if(button.dataset.value!==String(p.meeting)){
      button.dataset.value=p.meeting;
      button.setAttribute('aria-label',tr('Meeting area')+' '+p.name);
    }
    button.style.maxWidth=Math.max(60,frame.w-34)+'px';
    button.hidden=false;
    const fixed=m.controlBoxes();
    // Try the full name first. On very small screens, keep the number
    // and destination legible between the compass and the location tools.
    for(const text of [tr('Meeting area')+' '+short,short,String(p.meeting)]){
      if(button.textContent!==text)button.textContent=text;
      const w=button.offsetWidth,h=button.offsetHeight;
      if(button.scrollWidth>button.clientWidth+1)continue;
      const px=Math.max(left+12+w/2,Math.min(x,right-12-w/2));
      const available=py=>py>=top+h/2+4&&py<=bottom-h/2-4&&
        !fixed.some(box=>Math.abs(box.x-px)<(w+box.w)/2+5&&Math.abs(box.y-py)<(h+box.h)/2+5);
      const reach=Math.min(frame.h*.4,b+h/2);
      const choices=[reach,-reach,reach-15,-reach+15,reach-32,-reach+32,0].map(offset=>y+offset);
      choices.push(top+h/2+5,bottom-h/2-5);
      const py=choices.find(v=>Math.abs(v-y)<=reach+10&&available(v));
      if(py===undefined)continue;
      button.style.left=px+'px';button.style.top=py+'px';
      m.meetingObstacle={x:px,y:py,w,h};boxes.push(m.meetingObstacle);
      break;
    }
    if(!m.meetingObstacle)button.hidden=true;
  }else button.hidden=true;
  ctx.restore();
}
