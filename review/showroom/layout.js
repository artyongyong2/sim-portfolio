// Positions are based on conservative world-aligned footprints after scaling and yaw.
export function arrange(footprints,layout,spacing){
  if(footprints.length<2)return footprints.map(()=>[0,0]);
  const extents=footprints.map(pair=>Math.max(...pair)).sort((a,b)=>a-b);
  const gap=Math.max(extents[Math.floor(extents.length/2)]*.34,extents.at(-1)*.04)*spacing;
  if(layout==="circle"){
    const diameters=footprints.map(([w,d])=>Math.hypot(w,d));
    const largest=Math.max(...diameters);
    const r=(largest+gap)/(2*Math.sin(Math.PI/footprints.length));
    return footprints.map((_,i)=>{
      const angle=i*2*Math.PI/footprints.length;
      return [Math.sin(angle)*r,Math.cos(angle)*r];
    });
  }
  const shelves=columns=>Array.from({length:Math.ceil(footprints.length/columns)},(_,i)=>footprints.slice(i*columns,(i+1)*columns));
  const measure=shelf=>[shelf.reduce((sum,[w])=>sum+w,0)+gap*(shelf.length-1),Math.max(...shelf.map(([,d])=>d))];
  const cost=rows=>{
    const edges=rows.map(measure),width=Math.max(...edges.map(([w])=>w));
    const depth=edges.reduce((sum,[,d])=>sum+d,0)+gap*(rows.length-1);
    return Math.max(width/1.55,depth)*.75+Math.sqrt(width*depth)*.25;
  };
  const rows=layout==="line"?[footprints]:Array.from({length:footprints.length},(_,i)=>shelves(i+1)).reduce((best,rows)=>cost(rows)<cost(best)?rows:best);
  const centers=sizes=>{
    let edge=-(sizes.reduce((sum,n)=>sum+n,0)+gap*(sizes.length-1))/2;
    return sizes.map(size=>{const center=edge+size/2;edge+=size+gap;return center;});
  };
  const z=centers(rows.map(row=>measure(row)[1]));
  return rows.flatMap((row,i)=>centers(row.map(([w])=>w)).map(x=>[x,z[i]]));
}
