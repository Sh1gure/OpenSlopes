// Public status markers. Only matched lines with a known state get a symbol.
// Draw these after the labels so both map views respect their occupied space.
const color={closed:'#687684',open:'#048D65',hold:'#DD790A',scheduled:'#195EC9',unknown:'#9398a6'};

export function drawStatusMarkers(g,m,byID){
  if(!byID||m.data||m.selected)return;
  const occupied=m.layers.labels?[...(m.labelBoxes||[])]:m.controlBoxes();
  g.save();
  for(const {line:l,points} of m.visible){
    const r=byID[l.id];
    if(!r||r.state==='unknown'||l.length*m.ppm<(l.lift?18:35))continue;
    const point=[.32,.68,.2,.8,.5].map(t=>points[Math.floor(t*points.length)])
      .find(([x,y])=>x>6&&y>6&&x<m.w-6&&y<m.h-6&&!occupied.some(p=>Math.abs(x-p.x)<7+p.w/2&&Math.abs(y-p.y)<7+p.h/2));
    if(!point)continue;
    const [x,y]=point;
    occupied.push({x,y,w:28,h:28});
    g.beginPath();g.arc(x,y,6,0,Math.PI*2);g.fillStyle=color[r.state];g.fill();
    g.lineWidth=1.7;g.strokeStyle='white';g.stroke();
    g.beginPath();
    if(r.state==='closed'){g.moveTo(x-3,y);g.lineTo(x+3,y);}
    if(r.state==='open'){g.moveTo(x-3,y);g.lineTo(x-1,y+2);g.lineTo(x+3,y-2);}
    if(r.state==='hold'){for(const dx of [-1.6,1.6]){g.moveTo(x+dx,y-2);g.lineTo(x+dx,y+2);}}
    if(r.state==='scheduled'){g.moveTo(x,y-3);g.lineTo(x,y);g.lineTo(x+2.5,y);}
    g.stroke();
    if(r.groomed){g.fillStyle='#135fda';g.fillRect(x-4,y+8,8,2);}
  }
  g.restore();
}
