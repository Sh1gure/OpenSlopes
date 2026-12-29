export const defaultGrant=()=>({days:false,cards:false,scores:false,speed:false,places:[],tracks:[],picture:false});
export function sharedDaysFor(f,data,channel){
  const web=data?.days;
  if(!web?.length)return f.days||[];
  if(!f.days?.length||channel?.read>=f.version)return web;
  return f.days;
}
