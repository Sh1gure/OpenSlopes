// Operator specifications cross-checked 28 Dec 2026 on https://klinovec.cz/mapa/
// Numeric entries are metres, then metres of fall or design riders per hour.
// Opening, grooming and snow conditions are deliberately never bundled here.
import {KLINOVEC,lineColor} from './atlas.js';
const trails={
  1:[2950,490],2:[1450,230],'2a':[250,50],3:[1500,285],'3a':[350,20],'3b':[500,50],
  4:[850,180],5:[450,90],6:[550,90],7:[300,60],8:[1650,243],9:[500,150],
  10:[1700,243],11:[500,70],12:[150,20],13:[600,80],14:[600,80],15:[700,80],
  16:[550,100],17:[550,100],18:[1200,255],19:[900,158],20:[300,97],21:[600,60],
  22:[500,80],23:[300,40],24:[5200,500],25:[800,210],26:[1700,280],27:[450,80],28:[3400,490]
};
const lifts={
  A:[2168,2400],B:[1250,2400],C:[1050,2400],D:[1240,2200],E:[700,900],F:[400,550],
  H:[500,450],I:[65,1200],J:[45,1200],K:[1000,1900],L:[550,1200],N:[1030,780],
  P:[730,870],R:[500,1200],S:[300,1200],T:[30,1200],U:[30,1200],V:[30,1600]
};
// These references lack a reliable matching centerline. Two polygons can be
// shown. Never attach a live opening to a belt solely by length or proximity.
const untraced={
  I:'Hugo I.',J:'Hugo II.',T:'MAX I.',U:'MAX II.',7:'SCROSS',12:'Dětský park u Huga',
  22:'Boží Dar · Hranice I + II',27:'SnowPark Neklid'
};
// Equipment and full-route grade from the same directory. Equipment does
// not imply current operation. Local trail sections may have other grades.
const advanced=new Set(['4','20','25','26']);
const intermediate=new Set(['1','3','8','9','15','16','17','18','19']);
const noSnowmaking=new Set(['3a','11','13','14','16','22','23','25','26']);
const published=new Map();
for(const table of [trails,lifts])for(const [ref,[length,value]] of Object.entries(table)){
  const lift=table===lifts;
  const details=lift?{capacity:value}:{
    drop:value,grade:advanced.has(ref)?'advanced':intermediate.has(ref)?'intermediate':'easy',
    snowmaking:!noSnowmaking.has(ref)
  };
  published.set(ref,Object.freeze({ref,lift,length,night:ref==='D'||ref==='2',...details}));
}
export function klSpec(area,line){
  if(area?.id!==KLINOVEC)return null;
  const row=published.get(String(line.ref));
  return row&&row.lift===line.lift?row:null;
}
export function klDirectory(area,lines){
  if(area?.id!==KLINOVEC)return [];
  const result=[];
  for(const [ref,spec] of published){
    const lift=spec.lift,sections=lines.filter(x=>x.lift===lift&&String(x.ref)===ref);
    // Keep an approved local removal in effect.
    if(!sections.length&&!Object.hasOwn(untraced,ref))continue;
    const base=sections[0],label=base?.label||untraced[ref],boundary=ref==='22'||ref==='27';
    const grade=base?.grade||(lift?'magic_carpet':'easy');
    const id=base?.id??((boundary?'area-':'catalog-')+ref);
    result.push({id,lift,ref,label,grade,boundary,sections,spec,length:spec.length,
      former:base?.former,color:lineColor(grade,area.scheme,lift),points:base?.points||[]});
  }
  return result;
}
// These points are used only for the viewport. Each highlight remains a
// separate path and a multi-section trail never gets a fictitious profile.
export function klSelection(entry){
  if(entry.sections.length<2)return entry.sections[0]||null;
  return {...entry,points:entry.sections.flatMap(l=>l.points),grouped:true};
}
