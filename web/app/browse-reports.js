import { AREAS,KLINOVEC } from './atlas.js';
import { currentOps,operationsURL } from './weather.js';
import { inHubRegion,hubReport } from './czech-hub.js';
import { euroReport,reportWindow } from './euro-report.js';
import { europeanArea,readHub,readRadar,detailURL,resolveRadar,reportCount } from './discovery.js';
import { fetchPublicOps,readDirectoryJSON } from './public-source.js';

export function previewCounts(feed,now=Date.now()){
  if(!currentOps(feed,now)||!Array.isArray(feed.lines))return null;
  const trails=reportCount(feed,false),lifts=reportCount(feed,true);
  // A partial Klínovec table still refers to the same fixed map inventory.
  if(feed.area===KLINOVEC){
    if(trails)trails.total=31;
    if(lifts)lifts.total=18;
  }
  return {trails,lifts};
}

// Only the shared directories and the five existing public feeds are read
// for browsing. Named detail files are verified on demand for visible rows.
export class BrowseReports {
  constructor(cached,redraw){
    this.redraw=redraw;
    this.feeds=new Map();
    this.expired=new Set();
    this.pending=new Set();
    this.next=new Map();
    this.failed=new Set();
    this.visible=new Set();
    this.checking=new Set();
    this.regional=[...AREAS.values()].filter(inHubRegion);
    for(const feed of Array.isArray(cached)?cached:[]){
      if(AREAS.has(feed?.area)&&currentOps(feed))this.store(feed);
    }
  }
  store(feed,preview=null){
    if(!currentOps(feed))return;
    const id=feed.area,old=this.feeds.get(id);
    if(currentOps(old?.feed)){
      if(old.feed.source!=='LiftRadar'&&feed.source==='LiftRadar')return;
      if(old.feed.source===feed.source){
        if(old.feed.issued>feed.issued)return;
        // Reparse older cached records whose expiry was shortened by the
        // change date, even if the directory still has the same check.
        if(old.feed.issued===feed.issued&&!old.preview&&preview&&
           old.feed.expires===feed.expires&&old.feed.updatedAt!==undefined)return;
      }
    }
    const counts=previewCounts(feed);
    if(!counts)return;
    this.expired.delete(id);
    this.feeds.set(id,{feed,preview,...counts});
  }
  async load(key,task){
    if(this.pending.has(key)||this.next.get(key)>Date.now())return;
    this.pending.add(key);
    try{
      this.next.set(key,await task());
      this.failed.delete(key);
    }catch{
      this.next.set(key,Date.now()+60000);
      this.failed.add(key);
    }finally{
      this.pending.delete(key);
      this.redraw();
    }
  }
  refresh(country){
    if(document.hidden)return;
    for(const [id,{feed}] of this.feeds)if(!currentOps(feed)){
      this.feeds.delete(id);
      this.expired.add(id);
    }
    if(!country||europeanArea({iso:country}))this.load('directory',async()=>{
      const {matched,until}=await readRadar(readDirectoryJSON);
      for(const [id,row] of matched){
        if(!europeanArea(AREAS.get(id)))continue;
        if(row.status==='no_report'&&this.feeds.get(id)?.feed.source==='LiftRadar')this.feeds.delete(id);
        if(!['open','closed'].includes(row.status))continue;
        try{
          const preview=detailURL(row)?{row,until}:null;
          // A directory may give only distances. Allow the detail file to
          // supply individual states, without inventing a count from km.
          const feed=preview&&row.slopes?.open==null&&row.lifts?.open==null?
            {area:id,source:'LiftRadar',...reportWindow(row),lines:[]}:euroReport(id,row);
          this.store({...feed,reportName:row.name},preview);
        }catch(e){if(e.code==='report-expired')this.expired.add(id);}
      }
      return until;
    });
    if(!country||country==='CZ')this.load('regional',async()=>{
      const {data,until}=await readHub(readDirectoryJSON);
      for(const a of this.regional){
        const feed=hubReport(a,data);
        if(feed)this.store(feed);
      }
      return until;
    });
    for(const id of Object.keys(operationsURL)){
      if(country&&AREAS.get(id)?.iso!==country)continue;
      this.load(id,async()=>{
        let feed=this.feeds.get(id)?.feed;
        if(!currentOps(feed)||feed.issued+300000<=Date.now())feed=await fetchPublicOps(id);
        if(currentOps(feed))this.store(feed);
        else this.expired.add(id);
        return Math.min(Date.now()+300000,currentOps(feed)?feed.expires:Infinity);
      });
    }
    this.redraw();
  }
  // Checked totals are usable immediately. Visible rows may also have
  // individual states or a separate last-change time in the detail file.
  verify(ids){
    this.visible=new Set(ids);
    this.pump();
  }
  pump(){
    if(document.hidden)return;
    for(const id of this.visible){
      if(this.checking.size>=3)break;
      const item=this.feeds.get(id);
      if(!item?.preview||this.checking.has(id))continue;
      const {row,until}=item.preview;
      this.checking.add(id);
      resolveRadar(id,row,readDirectoryJSON,until).then(feed=>{
        if(this.feeds.get(id)!==item)return;
        this.feeds.delete(id);
        if(currentOps(feed))this.store(feed);
        else this.expired.add(id);
      }).catch(e=>{
        if(this.feeds.get(id)!==item)return;
        this.feeds.delete(id);
        if(e.code==='report-expired')this.expired.add(id);
      }).finally(()=>{
        this.checking.delete(id);
        this.redraw();
        this.pump();
      });
    }
  }
}
