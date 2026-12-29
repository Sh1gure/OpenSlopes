import { isCzech } from './locale.js';
import { DEG, METRES, deltaLon } from './analysis.js';
export const mod=(n,x)=>((n%x)+x)%x;
const clamp=v=>Math.min(1,Math.max(0,v));
export const compass=deg=>(isCzech()?['S','SV','V','JV','J','JZ','Z','SZ']:['N','NE','E','SE','S','SW','W','NW'])[Math.round(mod(deg,360)/45)%8];
export function bearing(a,b){
  const d=deltaLon(b.lon,a.lon)*DEG;
  return mod(Math.atan2(Math.sin(d)*Math.cos(b.lat*DEG),
    Math.cos(a.lat*DEG)*Math.sin(b.lat*DEG)-Math.sin(a.lat*DEG)*Math.cos(b.lat*DEG)*Math.cos(d))/DEG,360);
}
export function localRelief(grid,p) {
  if(!grid)return null;
  const {lon,lat}=p,z=grid.elevation(lon,lat);
  if(z==null)return null;
  const dx=grid.dx,dy=grid.dy;
  const east=grid.elevation(lon+dx,lat),west=grid.elevation(lon-dx,lat);
  const north=grid.elevation(lon,lat+dy),south=grid.elevation(lon,lat-dy);
  if([east,west,north,south].some(v=>v==null))return null;
  const width=dx*METRES*Math.cos(lat*DEG),height=dy*METRES;
  const gx=(east-west)/(2*width),gy=(north-south)/(2*height);
  const gradient=Math.hypot(gx,gy),angle=Math.atan(gradient)/DEG;
  const aspect=gradient<.002?null:mod(Math.atan2(-gx,-gy)/DEG,360);
  const ridge=((2*z-east-west)/width+(2*z-north-south)/height)*.5;
  return {z,gx,gy,angle,aspect,ridge,spacing:Math.max(width,height),lon,lat};
}

// NOAA fractional-year approximation. Axes are east, north, up. The time
// parameter is an instant in UTC, independent of the phone's time zone.
export function sunlight(lat,lon,instant) {
  const d=new Date(instant),y=d.getUTCFullYear(),start=Date.UTC(y,0,1);
  const gamma=Math.PI*2*(d.getTime()-start-43200000)/(Date.UTC(y+1,0,1)-start);
  const sin=Math.sin,cos=Math.cos;
  const correction=229.18*(.000075+.001868*cos(gamma)-.032077*sin(gamma)-.014615*cos(2*gamma)-.040849*sin(2*gamma));
  const decl=.006918-.399912*cos(gamma)+.070257*sin(gamma)-.006758*cos(2*gamma)+.000907*sin(2*gamma)-.002697*cos(3*gamma)+.00148*sin(3*gamma);
  const ha=((d.getUTCHours()*60+d.getUTCMinutes()+correction)/4+lon-180)*DEG;
  const phi=lat*DEG;
  const east=-cos(decl)*sin(ha),north=cos(phi)*sin(decl)-sin(phi)*cos(decl)*cos(ha),up=sin(phi)*sin(decl)+cos(phi)*cos(decl)*cos(ha);
  return {east,north,up,az:mod(Math.atan2(east,north)/DEG,360),elevation:Math.asin(up)/DEG,instant};
}
export function sunSchedule(point,date,step=30){
  const start=Date.parse(date+'T00:00:00Z')-Math.round(point.lon/15)*3600000;
  return Array.from({length:Math.ceil(1440/step)},(_,i)=>sunlight(point.lat,point.lon,start+i*step*60000));
}
export function exposure(grid,p,sun,trees=null){
  if(!p||sun.up<=0)return 0;
  const flux=(sun.up-p.gx*sun.east-p.gy*sun.north)/Math.hypot(1,p.gx,p.gy);
  if(flux<=0)return 0;
  const horiz=Math.hypot(sun.east,sun.north);
  if(horiz<.01)return flux;
  const dx=sun.east/(horiz*METRES*Math.cos(p.lat*DEG)),dy=sun.north/(horiz*METRES);
  for(let m=p.spacing;m<=5400;m=m*1.35+30){
    const lon=p.lon+m*dx,lat=p.lat+m*dy,z=grid.elevation(lon,lat);
    if(z==null)break;
    if(z+(trees?.(lon,lat)?12:0)>p.z+m*sun.up/horiz)return 0;
  }
  return flux*(trees?.(p.lon,p.lat)?.45:1);
}
export function model(grid,p,schedule,sun,wind,trees,full=true){
  if(!p)return null;
  let first=null,flux=0,lit=0;
  const light=exposure(grid,p,sun,trees);
  if(full)for(const s of schedule){
    const v=exposure(grid,p,s,trees);
    if(v>0){first??=s.instant;flux+=v;lit+=s.stepHours??(24/schedule.length);}
  }
  const cover=!!trees?.(p.lon,p.lat);
  const lee=p.aspect==null?0:-Math.cos((p.aspect-wind)*DEG);
  return {...p,first,light,hours:lit,cover,
    shade:1-clamp(flux*3.1/schedule.length),
    wind:clamp(.42+.43*lee*Math.min(1,p.angle/22)-p.ridge*.95)*(cover?.5:1)};
}
export function slopeLegend(angle){
  if(angle<3)return 'Flat';
  if(angle>=52)return 'Very steep or abrupt drop';
  if(angle>=40)return 'Steep';
  return 'Slope';
}
export const terrainTypes=[
  ['slope','Steepness','Blue flats · amber steep · red extreme'],
  ['aspect','Aspect','N blue · E green · S orange · W purple'],
  ['extreme','Flats & drops','Blue under 3° · orange 40°+ · red 52°+'],
  ['ridge','Ridges & gullies','Warm ridges · blue gullies'],
  ['first','First sunlight','Yellow early · purple late · dark shaded'],
  ['light','Sunlight & shadows','Bright sunlight · dark shadow'],
  ['shade','Snow preservation','Blue for less modeled solar exposure'],
  ['wind','Wind loading','Purple for more modeled shelter and leeward drift']
];
export function terrainColor(key,v,schedule){
  const t=v.angle;
  switch(key) {
    case 'slope':return t<3?'#3ea8eb':t<15?'#3fb589':t<25?'#c3d74f':t<30?'#fed34c':t<35?'#f5923d':t<40?'#e75332':t<52?'#c42a60':'#601450';
    case 'aspect':return v.aspect==null?'#b3c5cd':['#2872c7','#009eaa','#54b060','#e3c841','#ff8634','#d95152','#9d4aaa','#5f56c4'][Math.round(v.aspect/45)%8];
    case 'extreme':return t<3?'#208fe0':t>=52?'#c50f41':t>=40?'#f39224':null;
    case 'ridge':return Math.abs(v.ridge)<.02?null:v.ridge>0?'#d9713e':'#167eb7';
    case 'first':return v.first==null?'#303545':'hsl('+(52-135*clamp((v.first-schedule[0].instant)/3600000/8-.7))+' 85% 58%)';
    case 'light':return v.light===0?'#192953':'hsl(47 95% '+(48+33*v.light)+'%)';
    case 'shade':return 'hsl('+(35+183*v.shade)+' 69% '+(64-v.shade*15)+'%)';
    case 'wind':return 'hsl('+(189+128*v.wind)+' 77% '+(80-v.wind*39)+'%)';
  }
}
