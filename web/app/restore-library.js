import {tr} from './locale.js';
import {geometry} from './geo.js';
import {tripPlan} from './sharing.js';
import {uid} from './storage.js';

function combine(current,items,limit){
  const merged=new Map(current.map(item=>[item.id,item]));
  for(const item of items)if(!merged.has(item.id))merged.set(item.id,item);
  if(merged.size>limit)throw new Error(tr('Your library would exceed its storage limit. Restore a smaller set first.'));
  return [...merged.values()];
}

// Prepare the optional collections before writing any day or setting. Never
// import shared copies, participants or grants from a logbook archive.
export function restoredSettings(extras){
  const now=Date.now(),places=[],trips=[];
  for(const entry of extras){
    const paths=entry.places??[],plans=entry.trips??[];
    if(!Array.isArray(paths)||!Array.isArray(plans)||paths.length>3000||plans.length>400)
      throw new Error(tr('Check the saved places and trip plans in this file.'));
    for(const input of paths){
      if(input?.owner)continue;
      const item=geometry(input);
      const id=/^[a-f0-9]{32}$/.test(input.id)?input.id:uid();
      places.push({...item,id,updated:now});
    }
    for(const plan of plans){
      if(plan?.host)continue;
      const days=Array.isArray(plan?.days)?plan.days.filter(k=>typeof k==='string'&&k.length<=80):[];
      trips.push({...tripPlan(plan),days,members:[],updated:now});
    }
  }
  const changes={};
  if(places.length)changes.places=current=>{
    const merged=combine(current||[],places,3000);
    if(merged.reduce((count,row)=>count+row.points.length,0)>1200000)
      throw new Error(tr('Library storage limit reached. Export a collection first.'));
    return merged;
  };
  if(trips.length)changes.trips=current=>({
    trips:combine(current?.trips||[],trips,400),notices:current?.notices||[]
  });
  return changes;
}
