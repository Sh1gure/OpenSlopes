// Orthographic relief renderer. Rasterize the elevation grid once per view mode,
// then pan/zoom the cached canvas. The same projection is used for vector paths.
import { DEG, METRES } from './analysis.js';
const clamp = (x, a, b) => Math.min(b, Math.max(x, a));
export const TILT = 38 * DEG;
export const BASE = 2000;

export function shade(grid, tilted, contours, dark=false, satellite=false) {
  const { w, h, dx, dy, z, north, south } = grid;
  const scale = grid.key==='ore'?1:grid.local?Math.min(11,1180/Math.max(w,h)):Math.min(2.5,2450/Math.max(w,h));
  const width = Math.round((w-1) * scale), rows = Math.round((h-1)*scale);
  const xMeters = dx * METRES * Math.cos((north + south) / 2 * DEG);
  const yMeters = dy * METRES;
  const shear = tilted ? Math.tan(TILT) * rows / ((h - 1) * yMeters) : 0;
  const padding = Math.ceil(3000 * shear);
  const interval=grid.interval||100;
  const image=satellite?grid.imagery:null;
  const bounds=image?.bounds;
  const u=bounds?image.w/(bounds.east-bounds.west):0;
  const v=bounds?image.h/(bounds.north-bounds.south):0;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = rows + padding*2;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, canvas.height);
  const pixels = img.data;
  const light = new Float32Array(w*h);
  const horizontal = new Float32Array(w*h);
  const vertical = new Float32Array(w*h);

  // Diffuse light from the upper left and a broad skylight. Use a second,
  // wider baseline to darken cirques and highlight ridgelines.
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j*w + i;
      const gx = (z[k+(i < w-1 ? 1 : 0)] - z[k-(i > 0 ? 1 : 0)]) / (2*xMeters);
      const gy = (z[k+(j < h-1 ? w : 0)] - z[k-(j > 0 ? w : 0)]) / (2*yMeters);
      const slope = Math.hypot(gx,gy);
      const diffuse = (0.66*gx + 0.53*gy + 0.54) / Math.sqrt(1 + slope*slope);
      const r = Math.min(i,j,w-1-i,h-1-j,7);
      const ridge = r ? (4*z[k] - z[k+r]-z[k-r]-z[k+r*w]-z[k-r*w])/(4*r*yMeters) : 0;
      const intensity = 0.45 + diffuse*0.67 + ridge*0.63 - Math.min(0.13, slope*.08);
      light[k] = clamp(intensity, 0, 1);
      horizontal[k] = gx;
      vertical[k] = gy;
    }
  }

  const blend = (v,k,ax,ay) =>
    (v[k]*(1-ax) + v[k+1]*ax)*(1-ay) + (v[k+w]*(1-ax) + v[k+w+1]*ax)*ay;
  let noise = 62838663;
  for (let x=0; x<width; x++) {
    const fx = x * (w-1)/width, ix = Math.floor(fx), ax = fx-ix;
    const ixPhoto=image?Math.floor(bounds?(grid.west+fx*dx-bounds.west)*u:x*image.w/width):0;
    let last = -1;
    for (let y=0; y<rows; y++) {
      const fy = y * (h-1)/rows, iy = Math.floor(fy), ay = fy-iy, k=iy*w+ix;
      const height = blend(z,k,ax,ay);
      const target = padding + Math.round(y - (height-BASE)*shear);
      const sun = blend(light,k,ax,ay);
      const gx = blend(horizontal,k,ax,ay), gy = blend(vertical,k,ax,ay);
      const slope = Math.sqrt(gx*gx+gy*gy);
      const valley = clamp((2240 - height)/850,0,1);
      const crag = clamp((slope-.79)*1.6,0,1);
      const rock = crag * (.7-.3*sun);
      noise = (Math.imul(noise,1664525) + 1013904223)|0;
      const grain = (noise / 2147483648) * (2+rock*22);
      const dist = Math.abs(height - interval*Math.round(height/interval));
      const spacing = Math.max(0.5,slope * yMeters / scale);
      const contour = contours ? Math.max(0, 1-dist/(spacing*1.1)) * (dist === Math.abs(height-500*Math.round(height/500)) ? 23 : 12) : 0;
      const ink = grain - contour;
      const red = 141 + sun*116 - valley*36 - rock*65 + ink;
      const green = 175 + sun*81 - valley*9 - rock*80 + ink;
      const blue = 203 + sun*49 - valley*19 - rock*86 + ink;
      const iyPhoto=image?Math.floor(bounds?(bounds.north-grid.north+fy*dy)*v:y*image.h/rows):0;
      const idx=image&&ixPhoto>=0&&iyPhoto>=0&&ixPhoto<image.w&&iyPhoto<image.h?4*(ixPhoto+iyPhoto*image.w):-1;
      const brightness=(.66+.48*sun)*(dark?.66:1);
      const opacity=idx>=0&&image.pixels[idx]+image.pixels[idx+1]+image.pixels[idx+2]>3 ? .85*image.pixels[idx+3]/255:0;
      const mix=(channel,base)=>opacity?base*(1-opacity)+opacity*(image.pixels[idx+channel]*brightness-contour*.65):base;
      if (last < 0 || target < last) last = target - 1;
      for (let yy = last+1; yy <= target; yy++) {
        const pos = (yy*width+x)*4;
        pixels[pos] = mix(0,dark?red*.29-14:red);
        pixels[pos+1] = mix(1,dark?green*.39-11:green);
        pixels[pos+2] = mix(2,dark?blue*.48-10:blue);
        pixels[pos+3] = grid.background?255*Math.min(1,x/58,(width-x)/58,y/58,(rows-y)/58):255;
      }
      last = target;
    }
  }
  ctx.putImageData(img,0,0);
  return { canvas, pad: (north-south)*padding/rows };
}

// Draw a scale grid when a route is outside bundled elevation coverage.
export function gridPaper(ctx, w, h, cx, cy, ppm,dark=false) {
  const meters = [10,20,50,100,200,500,1000,2000,5000,10000,50000].find(n => n*ppm>=44) || 100000;
  const pitch = meters * ppm;
  ctx.strokeStyle = dark?'#294152':'#d7e3ed';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i=cx%pitch; i<w; i+=pitch) {
    ctx.moveTo(i,0); ctx.lineTo(i,h);
  }
  for (let i=cy%pitch; i<h; i+=pitch) {
    ctx.moveTo(0,i); ctx.lineTo(w,i);
  }
  ctx.stroke();
}
