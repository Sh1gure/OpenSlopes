// Public reading destinations. Both the server and phone can work with short
// keys. Do not accept client-supplied URLs or forward authentication headers.
export const operationsURL={
  bcdeff232b:'https://klinovec.cz/aktualne-z-klinovce/',
  '19291bcc85':'https://www.whistlerblackcomb.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx',
  '88a22ba234':'https://www.vail.com/the-mountain/mountain-conditions/terrain-and-lift-status',
  '27206747b0':'https://www.breckenridge.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx',
  '3dad9d62b1':'https://www.parkcitymountain.com/the-mountain/mountain-conditions/terrain-and-lift-status'
};
// Phone-only direct reads. Keep these out of the web and relay source allowlists.
export const additionalOperatorURLs={
  '1185f0916c':'https://www.beavercreek.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx',
  '7d855b81e1':'https://www.keystoneresort.com/the-mountain/mountain-conditions/terrain-and-lift-status',
  '3f61859b47':'https://www.skiheavenly.com/the-mountain/mountain-conditions/terrain-and-lift-status',
  '717fe0e81e':'https://www.northstarcalifornia.com/the-mountain/mountain-conditions/terrain-and-lift-status',
  '718db266e6':'https://www.kirkwood.com/the-mountain/mountain-conditions/terrain-and-lift-status',
  'c7ba44969d':'https://www.skicb.com/the-mountain/mountain-conditions/lift-and-terrain-status.aspx',
  '53a4f73eff':'https://www.stevenspass.com/the-mountain/mountain-conditions/lift-and-terrain-status.aspx',
  '250dde2234':'https://www.stowe.com/the-mountain/mountain-conditions/terrain-and-lift-status.aspx',
  'd4448911ef':'https://www.okemo.com/the-mountain/mountain-conditions/lift-and-terrain-status.aspx',
  '74dd4473e2':'https://www.mountsnow.com/the-mountain/mountain-conditions/lift-and-terrain-status.aspx',
  '0220b9172b':'https://www.huntermtn.com/the-mountain/mountain-conditions/lift-and-terrain-status',
  '513237f93d':'https://www.attitash.com/the-mountain/mountain-conditions/lift-and-terrain-status'
};
export const surfaceList=['Powder','Packed powder','Groomed','Hardpack','Icy','Spring snow','Wet','Mixed'];
export const bcRoot='https://www.env.gov.bc.ca/wsd/data_searches/snow/asws/data/';
export const sources={
  ...operationsURL,
  imis:'https://measurement-api.slf.ch/public/api/imis/stations',
  imisDaily:'https://measurement-api.slf.ch/public/api/imis/daily-snow?period_in_days=7',
  bcSites:'https://delivery.maps.gov.bc.ca/arcgis/rest/services/whse/bcgw_pub_whse_water_management/MapServer/31/query?where=1%3D1&outFields=*&outSR=4326&f=geojson',
  bcDaily:bcRoot+'SWDaily.csv',bcHistory:bcRoot+'SW_DailyArchive.csv',
  eaAvalanche:'https://avalanche.report/bulletins/latest/EUREGIO_en_CAAMLv6.json',
  czGiants:'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved/krkonose',
  czJeseniky:'https://www.horskasluzba.cz/cz/pocasi-na-horach/lavinova-predpoved/jeseniky',
  czZones:'https://regions.avalanches.org/micro-regions/latest/CZ_micro-regions.geojson.json',
  chAvalanche:'https://aws.slf.ch/api/bulletin/caaml/en/json',
  chAreas:'https://aws.slf.ch/api/warningregion/warnregionDefinition/current/geojson'
};
export function sourceURL(k){
  if(typeof k!=='string')return null;
  if(Object.hasOwn(sources,k))return sources[k];
  const cz=/^cz-(11420|11430|11301156001)-(20\d\d(?:0[1-9]|1[012]))$/.exec(k);
  if(cz){
    const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit'}).format(Date.now()).replace('-','');
    return 'https://opendata.chmi.cz/meteorology/climate/recent/data/daily/'+(cz[2]===month?'':cz[2].slice(4)+'/')+'dly-0-203-0-'+cz[1]+'-'+cz[2]+'.json';
  }
  if(/^bc-[1-9][A-Z]\d\dP$/.test(k))return bcRoot+'SnowAll/'+k.slice(3)+'.csv';
  if(['AT-07','AT-02','IT-32-BZ','IT-32-TN'].includes(k))return 'https://regions.avalanches.org/micro-regions/latest/'+k+'_micro-regions.geojson.json';
  return null;
}
export function maxPublic(k){return k==='bcHistory'?8500000:k==='chAvalanche'?7600000:4000000;}
