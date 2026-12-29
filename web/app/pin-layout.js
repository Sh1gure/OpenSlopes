// Calculate hit targets in CSS pixels. A friend's geographic anchor is
// never moved for layout. Only the name and timestamp move.
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function intersects(a,b,space=0){
  return Math.abs(a.x-b.x)*2<a.w+b.w+space*2&&Math.abs(a.y-b.y)*2<a.h+b.h+space*2;
}

export function placePins(pins,width,height,obstacles=[],rider=null){
  const anchors=pins.map(p=>({x:p.x,y:p.y,w:36,h:36}));
  const fixed=obstacles.concat(anchors);
  if(rider)fixed.push({...rider,w:62,h:62});
  const result=[];
  // Try above, below, beside, and then offsets along the nearest available
  // edge. A short leader connects offset labels back to the real GPS fix.
  for(const p of pins){
    let best=null,score=Infinity;
    for(const w of [...new Set([Math.min(p.w,width-16),Math.min(p.w,width-16,p.minimum)])]){
      if(w<108)continue;
      const h=p.h,up=20+h/2,side=20+w/2;
      const test=(x,y,cost)=>{
        x=clamp(x,w/2+6,width-w/2-6);
        if(y<h/2+4||y>height-h/2-4)return;
        const box={x,y,w,h};
        if(fixed.some(q=>intersects(q,box,2)))return;
        const dx=Math.max(0,Math.abs(x-p.x)-w/2),dy=Math.max(0,Math.abs(y-p.y)-h/2);
        const d=Math.hypot(dx,dy);
        const grade=d+Math.abs(x-p.x)*.045+cost+(p.w>w?8:0);
        if(grade>=score||d>103)return;
        best=box;score=grade;
      };
      for(const sign of [-1,1]){
        for(const extra of [0,14,30,51,70]){
          const y=p.y+sign*(up+extra);
          for(const dx of [0,-26,26,-54,54,-87,87])test(p.x+dx,y,(sign===1?1:0)+(dx?2:0));
        }
        for(const dy of [0,27,-27,48,-48])test(p.x+sign*side,p.y+dy,5);
      }
    }
    if(!best)continue;
    fixed.push(best);
    result.push({...best,pin:p,endX:clamp(p.x,best.x-best.w/2+8,best.x+best.w/2-8),
      endY:clamp(p.y,best.y-best.h/2+6,best.y+best.h/2-6)});
  }
  return result;
}
export function pinsAt(targets,x,y,now=Date.now()){
  return targets.filter(p=>p.expires>now&&Math.abs(p.x-x)<=p.w/2&&Math.abs(p.y-y)<=p.h/2)
    .sort((a,b)=>Math.hypot(a.x-x,a.y-y)-Math.hypot(b.x-x,b.y-y)).map(p=>p.id);
}

// Move the viewport as a whole so the start and end of the selected track
// stay clear of floating map buttons. Never displace individual GPS points.
export function routeOffset(ends,obstacles,roomX,roomY){
  const legal=(x,y)=>ends.every(([u,v])=>!obstacles.some(b=>
    Math.abs(u+x-b.x)<b.w/2+14 && Math.abs(v+y-b.y)<b.h/2+14));
  if(legal(0,0))return [0,0];
  const xs=new Set([0]),ys=new Set([0]);
  for(const [u,v] of ends)for(const b of obstacles){
    for(const side of [-1,1]){
      const x=b.x-u+side*(b.w/2+16),y=b.y-v+side*(b.h/2+16);
      if(Math.abs(x)<=roomX)xs.add(x);
      if(Math.abs(y)<=roomY)ys.add(y);
    }
  }
  let score=Infinity,best=null;
  for(const x of xs)for(const y of ys){
    const value=x*x+y*y;
    if(value<score&&legal(x,y)){best=[x,y];score=value;}
  }
  return best;
}
