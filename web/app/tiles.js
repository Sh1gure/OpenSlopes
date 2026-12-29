import { tr } from './locale.js';
import { DEG,METRES } from './analysis.js';
import { bounds,terrainSpacing } from './atlas.js';
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const u=(lon,n)=>n*(lon+180)/360;
const v=(lat,n)=>n*(1-Math.asinh(Math.tan(lat*DEG))/Math.PI)/2;
export const contains=(box,p)=>!!p&&p.lon>=box.west&&p.lon<=box.east&&p.lat>=box.south&&p.lat<=box.north;

export function matchingPacks(index,point,area,lines,preferred){
  if(!point)return [];
  if(preferred)return index.filter(m=>m.id===preferred&&contains(m,point));
  // A small download near the summit must not cut off the rest of the
  // mountain. For automatic display, require the entire network.
  return index.filter(m=>contains(m,point)&&(!area||contains(m,area)&&
    lines.every(l=>l.points.every(p=>contains(m,p)))))
    .sort((a,b)=>terrainSpacing(a,point.lat)-terrainSpacing(b,point.lat)||b.saved-a.saved);
}

export function terrainWithPack(base,pack,point){
  if(!pack)return base;
  if(!base||terrainSpacing(pack,point.lat)<terrainSpacing(base,point.lat))return pack;
  if(!pack.imagery)return base;
  // Use a lower resolution pack's dated image with the finer elevations.
  const {west,south,east,north}=pack;
  return {...base,key:base.key+'-'+pack.key,date:pack.date,
    imagery:{...pack.imagery,bounds:{west,south,east,north}}};
}

export function extent(points,padding=1300){
  const b=bounds(points);
  if(!b||Math.abs(b.lat)>84||Math.max(b.w,b.h)>130000)throw new Error(tr('Choose a region under 130 km across and below 84° latitude.'));
  const dx=(b.w/2+padding)/METRES/Math.cos(b.lat*DEG),dy=(b.h/2+padding)/METRES;
  if(Math.abs(b.lon)+dx>=180||Math.abs(b.lat)+dy>=85)throw new Error(tr('Split this region at the date line or move it away from the pole.'));
  return {west:b.lon-dx,east:b.lon+dx,north:b.lat+dy,south:b.lat-dy};
}
export function tilePlan(box,zoom){
  const n=2**zoom;
  const x0=u(box.west,n)*256-.5,x1=u(box.east,n)*256-.5;
  const y0=v(box.north,n)*256-.5,y1=v(box.south,n)*256-.5;
  const minX=clamp(Math.floor(x0/256),0,n-1),maxX=clamp(Math.floor((x1+1)/256),0,n-1);
  const minY=clamp(Math.floor(y0/256),0,n-1),maxY=clamp(Math.floor((y1+1)/256),0,n-1);
  const step=Math.max(1,(x1-x0)/1500,(y1-y0)/1500);
  const w=Math.ceil((x1-x0)/step)+1,h=Math.ceil((y1-y0)/step)+1;
  const tiles=[];
  for(let x=minX;x<=maxX;x++)for(let y=minY;y<=maxY;y++)tiles.push({x,y,zoom});
  const dy=(box.north-box.south)/(h-1),dx=(box.east-box.west)/(w-1);
  return {...box,w,h,dx,dy,tiles,n,zoom,spacing:Math.round(dy*METRES)};
}
export function planPack(box,detail=13,imagery=false){
  let dem;
  for(let z=clamp(detail,10,13);z>=8;z--){
    dem=tilePlan(box,z);if(dem.tiles.length<=36)break;
  }
  if(!dem||dem.tiles.length>36)throw new Error(tr('Choose a smaller region.'));
  const photo=imagery?tilePlan(box,9):null;
  const count=dem.tiles.length+(photo?.tiles.length||0);
  return {dem,photo,count,estimated:dem.w*dem.h*2+(photo?photo.w*photo.h*4:0)+1800,transfer:dem.tiles.length*135000+(photo?.tiles.length||0)*30000};
}
export function tileURL({zoom,x,y},date){
  if(date)return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${date}/GoogleMapsCompatible_Level9/${zoom}/${y}/${x}.jpg`;
  return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`;
}
export function decodeTiles(plan,tiles,photo=false){
  const {w,h,west,north,dx,dy,n}=plan;
  const dest=photo?new Uint8ClampedArray(w*h*4):new Int16Array(w*h);
  const pixel=(x,y)=>{
    x=clamp(x,0,n*256-1);y=clamp(y,0,n*256-1);
    const data=tiles.get((x>>8)*n+(y>>8)),k=4*((y&255)*256+(x&255));
    if(!data||data[k+3]!==255)throw new Error(tr('Missing pixels in a downloaded tile.'));
    return {data,k};
  };
  const height=(x,y)=>{
    const {data,k}=pixel(x,y);
    return data[k]*256+data[k+1]-32768+data[k+2]/256;
  };
  for(let j=0;j<h;j++){
    const py=v(north-dy*j,n)*256-.5,y=Math.floor(py),ry=py-y;
    for(let i=0;i<w;i++){
      const px=u(west+dx*i,n)*256-.5,x=Math.floor(px),rx=px-x;
      const k=j*w+i;
      if(photo){
        const {data,k:p}=pixel(Math.round(px),Math.round(py));
        for(let c=0;c<4;c++)dest[k*4+c]=data[p+c];
      }else{
        const z=(1-ry)*((1-rx)*height(x,y)+rx*height(x+1,y))+ry*((1-rx)*height(x,y+1)+rx*height(x+1,y+1));
        if(!Number.isFinite(z)||z< -12000||z>9000)throw new Error(tr('Invalid terrain heights. Existing data kept.'));
        dest[k]=Math.round(z);
      }
    }
  }
  return dest;
}
export async function checksum(arr){
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',arr));
  return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export async function verifyPack(pack){
  const {meta,z,photo}=pack||{};
  if(!meta||!(z instanceof Int16Array)||meta.w*meta.h!==z.length||await checksum(z)!==meta.hash)throw new Error(tr('Terrain verification failed. Refresh this pack.'));
  if(meta.imagery&&(!(photo instanceof Uint8ClampedArray)||photo.length!==meta.pw*meta.ph*4||await checksum(photo)!==meta.photoHash))throw new Error(tr('Imagery verification failed. Refresh this pack.'));
  return pack;
}
export function makeGrid(pack){
  const {meta,z}=pack;
  const {w,h,west,north,east,south}=meta;
  const dx=(east-west)/(w-1),dy=(north-south)/(h-1);
  function elevation(lon,lat){
    if(!contains(meta,{lon,lat}))return null;
    const px=(lon-west)/dx,py=(north-lat)/dy;
    const x=Math.min(w-2,Math.floor(px)),y=Math.min(h-2,Math.floor(py)),k=y*w+x,a=px-x,b=py-y;
    return (1-b)*((1-a)*z[k]+a*z[k+1])+b*((1-a)*z[k+w]+a*z[k+w+1]);
  }
  return {...meta,key:meta.id+'-'+meta.saved,local:false,w,h,z,dx,dy,interval:meta.spacing<=35?50:100,elevation};
}
