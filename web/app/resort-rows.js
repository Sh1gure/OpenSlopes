import { KLINOVEC,lineColor,normalize } from './atlas.js';
import { currentOps,mapOps } from './weather.js';
import { klDirectory,klSelection,klSpec } from './ore.js';
import ore from './ore-geometry.json' with {type:'json'};

// One row per operator listing. Where we only have maps, never turn a
// segment count or a geometrically close line into an opening report.
export function directory(area,lines,ops,now=Date.now()){
  const fresh=ops?.area===area.id&&currentOps(ops,now)?ops:null;
  const byLine=mapOps(fresh,lines);
  if(area.id===KLINOVEC){
    const rows=klDirectory(area,lines).map(entry=>{
      const {ref,lift,spec}=entry;
      const report=fresh?.lines.find(r=>r.lift===lift&&r.ref===ref);
      const poly=entry.boundary&&ore.areas.find(x=>x.ref===ref);
      if(poly&&report)byLine['area-'+ref]=report;
      const selection=poly?{...entry,points:poly.border.map(([lon,lat])=>({lon,lat}))}:klSelection(entry);
      return {...entry,report,selection,grade:spec.grade,color:lineColor(spec.grade,area.scheme,lift),
        name:report?.name||entry.label,key:ref};
    });
    // A report may arrive before the first map block or on a slow connection
    // where geometry never downloads. Keep its known listings accessible.
    if(!lines.length&&fresh){
      for(const report of fresh.lines){
        if(rows.some(r=>r.ref===report.ref&&r.lift===report.lift))continue;
        const spec=klSpec(area,report);
        if(!spec)continue;
        const {ref,lift,name}=report;
        rows.push({ref,lift,name,report,sections:[],selection:null,key:ref,spec,grade:spec.grade,
          length:spec.length,color:lineColor(spec.grade,area.scheme,lift)});
      }
      rows.sort((a,b)=>a.ref.localeCompare(b.ref,'en',{numeric:true}));
    }
    return {rows,byLine};
  }
  if(fresh){
    const rows=fresh.lines.map((report,i)=>{
      const sections=lines.filter(x=>byLine[x.id]===report);
      const first=sections[0];
      return {...first,sections,report,ref:report.ref||first?.ref,name:report.name,lift:report.lift,key:'o'+i,
        length:report.length??(sections.length===1?first.length:null),selection:klSelection({sections})};
    });
    // The directory may have totals only or individual lifts but no trails.
    // Keep the map list for each missing category, without assigning status.
    if(fresh.totals){
      for(const lift of [true,false]){
        if(rows.some(r=>r.lift===lift))continue;
        for(const l of lines)if(l.lift===lift)rows.push({...l,sections:[l],selection:l,name:l.label,key:'m'+l.id});
      }
    }
    return {rows,byLine};
  }
  return {rows:lines.map(l=>({...l,sections:[l],selection:l,name:l.label,key:'m'+l.id})),byLine};
}
export function matchesRow(row,q){
  const words=normalize(q).trim().split(/\s+/);
  const index=normalize([row.ref,row.name,row.label,row.former].filter(Boolean).join(' '));
  return words.every(w=>index.includes(w));
}
