import { aerialYear } from './aerial.js';
import { tr,counted,userLocale,numberLocale } from './locale.js';
import { $, esc, flag, place, featRow, button, gradeName } from './ui.js';
import { icon } from './icons.js';
import { AREAS, KLINOVEC, searchAreas, normalize } from './atlas.js';
import { native } from './recorder.js';
import notices from '../assets/NOTICES.txt';
const sheet=$('#sheet');

export function modal(title, content, cls='') {
  sheet.className=cls;
  sheet.innerHTML=`<div class="sheet-head"><h2 id="sheetTitle">${esc(title)}</h2>${button('close','close',tr('Close'))}</div>${content}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop=0;
}
export function close() { sheet.close(); }
// A dismissed preview must not retain an unlocked key, password or file
// picker callback. A new dialog can already be open when the event arrives.
sheet.addEventListener('close',()=>{if(!sheet.open)sheet.replaceChildren();});
sheet.addEventListener('click',e=>{
  if (e.target!==sheet) return;
  const r=sheet.getBoundingClientRect();
  if (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close();
});

export function problem(msg) {
  modal(tr('Couldn’t complete that'),`<p>${esc(msg)}</p><button class="primary full" data-act="close">OK</button>`);
}
const search = (id,hint) => `<label class="find">${icon('search')}<input id="${id}" type="search" autocapitalize="off" autocomplete="off" spellcheck="false" aria-label="${hint}" placeholder="${hint}"></label>`;
export function areasDialog(prefs,choose='choose') {
  modal(tr('Find a ski area'),`${search('areaQuery',tr('Name, region or country'))}
    <div id="areaResults" class="rows"></div>`,'search-sheet');
  const field=$('#areaQuery'),results=$('#areaResults');
  let limit=42;
  function show() {
    const query=field.value.trim();
    const areas=searchAreas(query,prefs.favorites);
    const count=counted(areas.length,'ski area');
    const subtitle=query?count:prefs.favorites.length?tr('Favorites'):tr('Featured ski areas');
    results.innerHTML=`<div class="eyebrow">${subtitle}</div>`+
      areas.slice(0,limit).map((a,i)=>`${!query && i===prefs.favorites.length && i>0?`<div class="eyebrow">${tr("More to explore")}</div>`:''}
      <button class="feat-row" data-act="${choose}" data-value="${a.id}">
        <span class="flag-wrap">${flag(a)||icon('mountain')}</span>
        <span><b>${esc(a.title)}</b><small>${place(a)}</small></span>
        ${prefs.favorites.includes(a.id)?icon('heart',17,true):icon('right',17)}</button>`).join('')+
      (areas.length>limit?`<button class="quiet full" id="moreAreas">${tr("Show more")}</button>`:'')+
      (!areas.length?`<p class="hint">${tr("No mapped ski area found. You can still record anywhere with GPS.")}</p>`:'');
    $('#moreAreas')?.addEventListener('click',()=>{limit+=42;show();});
  }
  field.addEventListener('input',()=>{limit=42;show();results.scrollTop=0;});
  field.addEventListener('keydown',e=>{ if (e.key==='Enter') results.querySelector('button')?.click(); });
  show();
  if (window.innerWidth>760) field.focus();
}

export function browseDialog(area, lines, f) {
  const lifts=lines.filter(x=>x.lift).length,runs=lines.length-lifts;
  const explanation=area.id===KLINOVEC?tr('The resort lists 18 lifts and belts. The map also shows nearby practice lifts.'):tr('Mapped lengths can include connectors and overlapping trails.');
  modal(tr('Trails & lifts'),`<p>${esc(area.title)} · ${counted(runs,'trail segment')} · ${counted(lifts,'lift')}</p><p class="hint">${explanation}</p>
    ${search('trailQuery',tr('Trail number, name or difficulty'))}
    <div id="filter" class="segments"><button aria-pressed="true">${tr("Trails")}</button><button aria-pressed="false">${tr("Lifts")}</button></div>
    <div class="rows" id="trails"></div>`,'search-sheet');
  const field=$('#trailQuery'),results=$('#trails');
  let lift=false;
  function show() {
    const q=normalize(field.value.trim());
    const matching=lines.filter(l=>l.lift===lift && (!q || normalize(l.label+' '+l.ref+' '+gradeName(l)).includes(q)));
    matching.sort((a,b)=>String(a.ref||a.name).localeCompare(String(b.ref||b.name),'en',{numeric:true}));
    results.innerHTML=matching.map(l=>featRow(l,f)).join('')||`<p class="hint">${tr("No matches in this list.")}</p>`;
    results.scrollTop=0;
  }
  $('#filter').querySelectorAll('button').forEach((el,i)=>el.onclick=()=>{
    for (const btn of $('#filter').children) btn.setAttribute('aria-pressed',String(btn===el));
    lift=!!i;show();
  });
  field.oninput=show;show();
}

const option=(key,sym,title,detail,checked)=>`<button data-act="layer" data-value="${key}" class="feat-row" role="switch" aria-checked="${checked}">${icon(sym)}<span><b>${title}</b><small>${detail}</small></span><i class="switch"></i></button>`;
export function layersDialog(map) {
  const l=map.layers;
  modal(tr('Map layers'),`<div class="action-grid">
    <button class="outline" data-act="explore">${tr("Terrain & history")}</button>
    <button class="outline" data-act="mapLibrary">${tr("Map library")}</button>
    <button class="outline" data-act="packs">${tr("Offline maps")}</button>
    <button class="outline" data-act="conditions">${tr("Conditions")}</button>
    </div><div class="rows">
    ${map.grid?`<button class="feat-row" data-act="sunSimulator">${icon('clock')}<span><b>${tr('Sunlight & shadows')}</b><small>${tr('Explore a date and time on the map')}</small></span>${icon('right')}</button>`:''}
    ${map.hasAerial?option('aerial','layers',tr('Aerial photo · Klínovec'),'ČÚZK · '+aerialYear+tr(' · Saved offline, no live conditions'),l.aerial):''}
    ${map.grid?option('relief','mountain',tr('Shaded terrain'),map.grid.local?tr('Regional elevation estimates'):tr('Elevation and landforms'),l.relief):`<p class="hint">${tr("Download terrain here to replace the distance grid.")}</p>`}
    ${map.grid&&l.relief?option('contours','layers',tr('Contours'),tr('Show heights at grid resolution'),l.contours):''}
    ${map.lines.length?option('runs','route',tr('Trails'),tr('Color by local difficulty'),l.runs)+option('lifts','lift',tr('Lifts'),tr('Stations and lift lines'),l.lifts)+option('labels','pin',tr('Labels'),tr('Trail numbers and place names'),l.labels):''}
    ${option('details','pin',tr('Local details'),tr('Paths, cliffs, trees and places where available'),l.details)}
    ${option('satellite','layers',tr('Satellite'),tr('Dated NASA imagery in downloaded packs'),l.satellite)}
    ${map.data?option('heat','speed',tr('Speed colors'),tr('Blue for slower sections, red for faster ones'),l.heat):''}
    </div>
    <p class="hint">${tr("The map is a snapshot. Check signs at the resort for closures and current trail conditions.")}</p>
    <button class="primary full" data-act="close">${tr("Done")}</button>`);
}

export function preferences(prefs, count,backup) {
  const cached=native || !!window.localFiles || (location.protocol!=='file:' && navigator.serviceWorker?.controller);
  const state=cached?tr('Available offline'):typeof __PACKAGED__!=='undefined' && __PACKAGED__?
    tr('Keep OpenSlopes online until the cache is ready.'):tr('Local development server');
  modal(tr('Settings'),`<div class="field"><label>${tr("Units")}</label>
      <div class="segments"><button data-act="units" data-value="metric" aria-pressed="${prefs.units==='metric'}">${tr("Metric")}</button><button data-act="units" data-value="imperial" aria-pressed="${prefs.units==='imperial'}">${tr("Imperial")}</button></div>
    </div>
    <div class="field"><label for="startMonth">${tr("Season starts in")}</label>
    <select id="startMonth">${Array.from({length:12},(_,i)=>`<option value="${i+1}" ${i+1===prefs.startMonth?'selected':''}>${new Date(2026,i,1).toLocaleString(userLocale(),{month:'long'})}</option>`).join('')}</select></div>
    <div class="sheet-tab"><button data-act="hemisphere" data-value="10">${tr("Northern · Oct")}</button><button data-act="hemisphere" data-value="4">${tr("Southern · Apr")}</button></div>
    <div class="rows">
    <button class="feat-row" data-act="support">${icon('info')}<span><b>${tr("Help & setup")}</b><small>${tr("Klínovec tour, permissions and device check")}</small></span>${icon('right',18)}</button>
    <button class="feat-row" data-act="appearance">${icon('settings')}<span><b>${tr("Display & controls")}</b><small>${tr("Language, theme, text, gloves and feedback")}</small></span>${icon('right',18)}</button>
    ${native?`<button class="feat-row" data-act="autoTrailStatus" role="switch" aria-checked="${prefs.autoTrailStatus!==false}">
      ${icon('lift')}<span><b>${tr('Automatic trail status')}</b><small>${tr('Resorts and LiftRadar receive your IP address and the requested report. Your GPS position stays private.')}</small></span>
      <b>${prefs.autoTrailStatus!==false?tr('On'):tr('Off')}</b></button>`:''}
    ${window.webkit?.messageHandlers?.openSlopes?`<button class="feat-row" data-act="watchPanel">${icon('clock')}<span><b>${tr("Watch & lock screen")}</b><small>${tr("Recorder, transfers and Live Activities")}</small></span>${icon('right',18)}</button>`:''}
    <button class="feat-row" data-act="fitnessSettings">${icon('heart')}<span><b>${tr("Heart rate & workouts")}</b><small>${tr("Sensors, personal zones and health permissions")}</small></span>${icon('right',18)}</button>
    <div class="feat-row offline-state">${icon('map')}<span><b>${AREAS.size.toLocaleString(numberLocale())} ${tr('ski areas')}</b><small id="mapsReady">${state}</small></span></div>
    ${backup?`<button class="feat-row" data-act="account">${icon('lock')}<span><b>${tr("Private backup & account")}</b><small>${esc(backup)}</small></span>${icon('right',18)}</button>`:''}
    <button class="feat-row" data-act="backupOptions">${icon('lock')}<span><b>${tr("Protected backup")}</b><small>${tr("Library and preferences · optional password")}</small></span>${icon('right',18)}</button>
    <button class="feat-row" data-act="backup" ${count?'':'disabled'}>${icon('download')}<span><b>${tr("Export backup")}</b><small>${counted(count,'saved session')} ${tr("· JSON with GPS tracks")}</small></span>${icon('right',18)}</button>
    <button class="feat-row" data-act="import">${icon('upload')}<span><b>${tr("Import recordings")}</b><small>${tr("GPX, Ski Tracks, Slopes or OpenSlopes backup")}</small></span>${icon('right',18)}</button>
    <button class="feat-row" data-act="credits">${icon('info')}<span><b>${tr("About OpenSlopes")}</b><small>${tr("Offline maps, privacy and licenses")}</small></span>${icon('right',18)}</button>
    </div>
    <p class="hint">${native?tr('Your library is local unless you enable backup. Back it up before uninstalling.'):tr('Your library is local unless you enable backup. Export it before clearing site data.')}</p>`);
}

export function credits() {
  modal(tr('About OpenSlopes'),`<p>${tr("Open-source software for skiing and snowboarding. Version 0.3.0 · MIT license.")}</p>
    <h3>${tr("Location & storage")}</h3>
    <p>${tr("GPS starts when you request a location or record. Accounts are optional. No analytics. GPX and logbook backups include precise tracks and times. Share them with care.")}</p>
    <p>${tr("Choose who receives day summaries and who can see your position. Live positions require a separate switch during recording. They travel directly over Bluetooth or through your optional encrypted internet relay.")}</p>
    <p>${tr("Friends see a timestamp and a last-known label after two minutes. Pins expire one hour after the GPS fix. Offline files, logbook backups and Bluetooth relays exclude friend positions.")}</p>
    <h3>${tr("Offline maps")}</h3>
    <p>${AREAS.size.toLocaleString(numberLocale())} ${tr("ski areas · December 2026 snapshot. Trail lines, lift locations and elevations are approximate. Check official reports and signs.")}</p>
    <p>OpenSkiData / OpenSkiMap.org with © OpenStreetMap contributors (ODbL 1.0), Skimap.org, Who’s On First and © Mapterhorn.</p>
    <p class="link-text">openstreetmap.org/copyright<br>openskimap.org · skimap.org<br>opendatacommons.org/licenses/odbl/1-0/</p>
    <p>${tr("Terrain Tiles by Mapzen, via AWS Open Data. See the full credits for regional sources and licenses.")}</p>
    <p>${tr("Klínovec uses ČÚZK DMR 5G elevation data and the 2025 Ortofoto ČR aerial survey, adapted under CC BY 4.0.")}</p>
    <p>${tr("Manrope by the Manrope Project Authors, SIL Open Font License 1.1.")}</p>
    <button class="outline full" data-act="notices">${tr("Map credits and licenses")}</button>
    <button class="outline full" data-act="close">${tr("Close")}</button>`);
}

export function licenses() {
  modal(tr('Map credits and licenses'),`<pre class="notices">${esc(notices)}</pre>
    <button class="outline full" data-act="credits">${tr("Back to About")}</button>`);
}
