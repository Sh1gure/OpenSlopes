// An optional local orthophoto, resampled from ČÚZK's INSPIRE OI dataset.
// Map coordinates are EPSG:4326 after reprojection by tools/ortho.mjs.
import { bytes } from './atlas.js';
import { tr } from './locale.js';
import coverage from './ortho-info.json' with {type:'json'};

export const aerialYear=coverage.year;
export class AerialView{
  async load(){
    const {w,h}=coverage;
    const url=URL.createObjectURL(new Blob([await (await bytes('ortho-klinovec')).arrayBuffer()],{type:'image/jpeg'}));
    try{
      const picture=new Image();picture.src=url;await picture.decode();
      if(picture.naturalWidth!==w||picture.naturalHeight!==h)throw new Error();
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(picture,0,0);
      // The national survey has no data across parts of the border. Hide
      // empty cells, and soften the rectangular edge over the base terrain.
      const strip=128;
      for(let y=0;y<h;y+=strip){
        const part=ctx.getImageData(0,y,w,Math.min(strip,h-y)),v=part.data;
        for(let i=0,row=y;row<y+part.height;row++){
          const side=Math.min(1,row/116,(h-1-row)/116);
          for(let x=0;x<w;x++,i+=4){
            const sum=v[i]+v[i+1]+v[i+2];
            if(sum<15||sum>750)v[i+3]=0;
            else if(side<1||x<116||x>w-117)v[i+3]=255*Math.min(side,x/116,(w-1-x)/116);
          }
        }
        ctx.putImageData(part,0,y);
      }
      this.canvas=canvas;
      return this;
    }catch{throw new Error(tr('The aerial layer could not be opened. Try closing other maps.'));}
    finally{URL.revokeObjectURL(url);}
  }
  draw(ctx,map){
    const {north,south,west,east}=coverage;
    const {x,y}=map.frame,sx=map.scaleX,sy=map.scaleY;
    ctx.save();ctx.globalAlpha=map.dark?.74:.93;
    ctx.drawImage(this.canvas,x+(west-map.lon)*sx,y+(map.lat-north)*sy,(east-west)*sx,(north-south)*sy);
    ctx.restore();
  }
  // The tilt renderer uses the same elevation grid as trail and lift lines.
  // A half-size texture already exceeds the screen resolution of that grid.
  texture(){
    if(!this.photo){
      const canvas=document.createElement('canvas');
      const w=canvas.width=coverage.w/2,h=canvas.height=coverage.h/2;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(this.canvas,0,0,w,h);
      this.photo={w,h,pixels:ctx.getImageData(0,0,w,h).data,bounds:coverage};
      canvas.width=canvas.height=0;
    }
    return this.photo;
  }
  release(){
    if(this.canvas)this.canvas.width=this.canvas.height=0;
    this.canvas=null;this.photo=null;
  }
}
