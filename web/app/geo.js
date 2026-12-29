import { tr } from './locale.js';
import { DEG, METRES, distance, deltaLon } from './analysis.js';
import { esc } from './ui.js';

const palette=['#016cea','#c7395d','#0a8067','#9054bd','#c05f11'];
export const symbols=['Pin','Meet','Food','Trailhead','Base','Summit','Parking','Lookout'];
export const colors=palette;
export function isCoordinate(p){
  return p && Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180;
}
export function geometry(input) {
  if(!['place','route','area'].includes(input?.type))throw new Error(tr('Unsupported map item.'));
  const minimum={place:1,route:2,area:3}[input.type];
  if(!Array.isArray(input.points)||input.points.length<minimum||input.points.length>50000||
    (input.type==='place'&&input.points.length!==1))throw new Error(tr('Check the number of points. Each route needs 2 to 50,000 points.'));
  const points=input.points.map(p=>{
    if(!isCoordinate(p))throw new Error(tr('Coordinates are outside the map.'));
    return {lat:p.lat,lon:p.lon,...(Number.isFinite(p.z)&&p.z<10000&&p.z>=-600?{z:p.z}:{}),...(p.break&&input.type==='route'?{break:true}:{})};
  });
  const clean=(s,len)=>String(s||'').trim().slice(0,len);
  return {type:input.type,name:clean(input.name,100)||'Untitled '+input.type,points,notes:clean(input.notes,2000),
    color:/^#[0-9a-f]{6}$/i.test(input.color)?input.color:palette[0],symbol:symbols.includes(input.symbol)?input.symbol:'Pin',
    collection:clean(input.collection,80),hidden:input.hidden===true};
}
export function pieces(item){
  const paths=[];
  for(const p of item.points){
    if(!paths.length||p.break)paths.push([]);
    paths.at(-1).push(p);
  }
  if(item.type==='area'&&distance(item.points[0],item.points.at(-1))>.01)paths[0].push(item.points[0]);
  return paths;
}
const point=c=>({lon:c[0],lat:c[1],z:c[2]});
const coord=p=>[p.lon,p.lat,...(p.z!=null?[p.z]:[])];
function asGeoJSON(obj){
  const result=[];
  function unpack(item,props={},depth=0){
    if(!item||depth>5||result.length>=500)throw new Error(tr('Empty or oversized GeoJSON collection.'));
    const c=item.coordinates;
    switch(item.type){
      case 'FeatureCollection':return item.features.forEach(f=>unpack(f,{},depth+1));
      case 'GeometryCollection':return item.geometries.forEach(f=>unpack(f,props,depth+1));
      case 'Feature':return unpack(item.geometry,item.properties||{},depth+1);
      case 'MultiPoint':case 'MultiPolygon':return c.forEach(coordinates=>unpack({type:item.type.slice(5),coordinates},props,depth+1));
      case 'MultiLineString':result.push(geometry({...props,type:'route',points:c.flatMap((l,i)=>l.map((p,j)=>({...point(p),break:i>0&&!j})))}));return;
      case 'LineString':result.push(geometry({...props,type:'route',points:c.map(point)}));return;
      case 'Polygon':
        if(c.length!==1)throw new Error(tr('Split polygons with holes before importing.'));
        result.push(geometry({...props,type:'area',points:c[0].map(point)}));return;
      case 'Point':result.push(geometry({...props,type:'place',points:[point(c)]}));return;
      default:throw new Error(tr('Choose a GPX, KML or GeoJSON map file.'));
    }
  }
  unpack(obj);return result;
}
export function importGeometry(text){
  if(text.length>20000000||/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error(tr('Choose a plain map file under 20 MB.'));
  if(text.trimStart().startsWith('{'))return asGeoJSON(JSON.parse(text));
  const root=new DOMParser().parseFromString(text,'application/xml').documentElement;
  const all=(e,key)=>[...e.getElementsByTagNameNS('*',key)];
  const label=(e,key)=>[...e.children].find(n=>n.localName===key)?.textContent?.trim()||'';
  const results=[];
  const xyz=p=>{
    if(!p.hasAttribute('lat')||!p.hasAttribute('lon'))throw new Error(tr('Invalid GPX coordinates.'));
    return {lat:+p.getAttribute('lat'),lon:+p.getAttribute('lon'),z:label(p,'ele')?Number(label(p,'ele')):null};
  };
  if(root.localName==='gpx'){
    for(const node of [...all(root,'wpt'),...all(root,'rte'),...all(root,'trk')]){
      const type=node.localName==='wpt'?'place':'route',points=[];
      if(type==='place')points.push(xyz(node));
      if(node.localName==='rte')points.push(...all(node,'rtept').map(xyz));
      if(node.localName==='trk')for(const s of all(node,'trkseg')){
        const batch=all(s,'trkpt').map(xyz);
        if(batch.length&&points.length)batch[0].break=true;
        points.push(...batch);
      }
      results.push(geometry({type,name:label(node,'name'),notes:label(node,'desc'),points}));
    }
  }else if(root.localName==='kml'){
    for(const node of all(root,'Placemark')){
      if(all(node,'innerBoundaryIs').length)throw new Error(tr('Split polygons with holes before importing.'));
      for(const [name,type] of [['Point','place'],['LineString','route'],['Polygon','area']]){
        for(const elem of all(node,name)){
          const coords=all(elem,'coordinates')[0]?.textContent.trim();
          if(!coords)continue;
          results.push(geometry({name:label(node,'name'),notes:label(node,'description'),type,points:coords.split(/\s+/).map(s=>point(s.split(',').map(Number)))}));
        }
      }
    }
  }
  if(!results.length||results.length>500)throw new Error(tr('Choose a map file with 1 to 500 places, routes or areas.'));
  return results;
}
export function exportGeometry(list,format) {
  if(format==='geojson')return JSON.stringify({type:'FeatureCollection',features:list.map(item=>{
    const paths=pieces(item).map(ps=>ps.map(coord)),kind=item.type;
    const type=kind==='area'?'Polygon':kind==='place'?'Point':paths.length===1?'LineString':'MultiLineString';
    const {name,notes,color,symbol,collection}=item;
    return {type:'Feature',properties:{name,notes,color,symbol,collection},
      geometry:{type,coordinates:type==='Point'?paths[0][0]:type==='LineString'?paths[0]:paths}};
  })});
  const xml='<?xml version="1.0" encoding="UTF-8"?>';
  if(format==='kml')return xml+'<kml xmlns="http://www.opengis.net/kml/2.2"><Document>'+list.flatMap(item=>pieces(item).map(ps=>{
    const coords='<coordinates>'+ps.map(p=>coord(p).join(',')).join(' ')+'</coordinates>';
    const geo=item.type==='place'?'<Point>'+coords+'</Point>':item.type==='area'?
      '<Polygon><outerBoundaryIs><LinearRing>'+coords+'</LinearRing></outerBoundaryIs></Polygon>':'<LineString>'+coords+'</LineString>';
    return '<Placemark><name>'+esc(item.name)+'</name><description>'+esc(item.notes)+'</description>'+geo+'</Placemark>';
  })).join('')+'</Document></kml>';
  const gp=(tag,p,data='')=>`<${tag} lat="${p.lat}" lon="${p.lon}">${p.z==null?'':'<ele>'+p.z+'</ele>'}${data}</${tag}>`;
  const name=d=>'<name>'+esc(d.name)+'</name><desc>'+esc(d.notes)+'</desc>';
  const lines=list.filter(x=>x.type!=='place');
  return xml+'<gpx version="1.1" creator="OpenSlopes" xmlns="http://www.topografix.com/GPX/1/1">'+
    list.filter(x=>x.type==='place').map(item=>gp('wpt',item.points[0],name(item))).join('')+
    lines.map(item=>format==='route'?pieces(item).map(ps=>'<rte>'+name(item)+ps.map(p=>gp('rtept',p)).join('')+'</rte>').join(''):
      '<trk>'+name(item)+pieces(item).map(ps=>'<trkseg>'+ps.map(p=>gp('trkpt',p)).join('')+'</trkseg>').join('')+'</trk>').join('')+'</gpx>';
}

export function routeStats(points,grid){
  let length=0,up=0,down=0,max=-Infinity,low=Infinity,flat=0;
  const elevation=[],grade=[],distances=[],angles=[],sampled=[];
  const step=Math.max(15,Math.min(80,grid?grid.dy*METRES:25));
  function push(p,a){
    const d=a&&!p.break?distance(a,p):0;
    length+=d;
    const z=p.z??grid?.elevation(p.lon,p.lat)??null;
    const prev=elevation.at(-1);
    let g=null;
    if(z!=null){
      max=Math.max(max,z);low=Math.min(low,z);
      if(prev!=null&&d>0){
        const dz=z-prev;up+=Math.max(dz,0);down+=Math.max(-dz,0);
        g=100*dz/d;
        if(Math.abs(g)<5)flat+=d;
        if(d>2)angles.push(Math.atan(Math.abs(g)/100)/DEG);
      }
    }
    elevation.push(z);grade.push(g);distances.push(length);sampled.push({...p,z});
  }
  for(const [i,p] of points.entries()){
    if(!i||p.break){push(p);continue;}
    const a=points[i-1],n=Math.min(60,Math.max(1,Math.ceil(distance(a,p)/step)));
    const parts=sampled.length>8000?1:n;
    for(let j=1;j<=parts;j++){
      const t=j/parts;
      push(j===parts?p:{lat:a.lat+(p.lat-a.lat)*t,lon:deltaLon(a.lon+deltaLon(p.lon,a.lon)*t,0),
        z:a.z==null||p.z==null?null:a.z+(p.z-a.z)*t},sampled.at(-1));
    }
  }
  return {length,up,down,max:Number.isFinite(max)?max:null,low:Number.isFinite(low)?low:null,
    flat,elevation,grade,distances,sampled,angle:angles.length?angles.reduce((a,b)=>a+b)/angles.length:null,
    steep:angles.reduce((a,b)=>Math.max(a,b),0)};
}

// A graph of explicit path vertices. A crossing with no shared node is not a junction.
export function snapPath(a,b,paths,max=95) {
  const edges=new Map(),vertices=new Map();
  const id=p=>p.lat.toFixed(5)+','+p.lon.toFixed(5);
  for(const path of paths){
    let last;
    for(const p of path.points){
      const k=id(p);
      if(!vertices.has(k)){vertices.set(k,p);edges.set(k,[]);}
      if(last&&!p.break){
        const cost=distance(vertices.get(last),p);
        edges.get(last).push([k,cost]);edges.get(k).push([last,cost]);
      }
      last=k;
    }
  }
  function nearest(p){
    let best=max,key;
    for(const [id,q] of vertices){const d=distance(p,q);if(d<best){key=id;best=d;}}
    return key;
  }
  const start=nearest(a),end=nearest(b);
  if(!start||!end||start===end)return null;
  const open=[[start,0]],cost=new Map([[start,0]]),prev=new Map(),done=new Set();
  while(open.length&&done.size<30000){
    const [curr]=open.pop();
    if(done.has(curr))continue;
    if(curr===end){
      const line=[];
      for(let v=end;v;v=prev.get(v))line.push(vertices.get(v));
      return line.reverse();
    }
    done.add(curr);
    for(const [k,d] of edges.get(curr)){
      const g=cost.get(curr)+d;
      if(g>=(cost.get(k)??Infinity))continue;
      cost.set(k,g);prev.set(k,curr);
      const h=g+distance(vertices.get(k),vertices.get(end));
      let lo=0,hi=open.length;
      while(lo<hi){const j=(lo+hi)>>1;if(open[j][1]>h)lo=j+1;else hi=j;}
      open.splice(lo,0,[k,h]);
    }
  }
  return null;
}
