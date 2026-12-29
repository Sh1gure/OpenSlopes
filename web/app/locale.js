import cs from './cs.json' with {type:'json'};

// Localize only UI strings. Names, links, input values, identifiers and saved
// data keep their original form, even when they happen to match a label.
let locale='en';
const regions=new Map();
export const isCzech=()=>locale==='cs';
export const userLocale=()=>isCzech()?'cs-CZ':'en-GB';
export const numberLocale=()=>isCzech()?'cs-CZ':'en-US';
export function tr(text){
  if(!isCzech()||typeof text!=='string')return text;
  if(Object.hasOwn(cs,text))return cs[text];
  const key=text.trim();
  return key!==text&&Object.hasOwn(cs,key)?text.replace(key,()=>cs[key]):text;
}
export function localCountry(area,language=locale){
  const key=area?.iso;
  if(language!=='cs'||!key||!/^[A-Z]{2}$/.test(key)||!Intl.DisplayNames)return area?.country;
  if(!regions.has(key))regions.set(key,new Intl.DisplayNames('cs',{type:'region',fallback:'none'}).of(key));
  return regions.get(key)||area?.country;
}
export const decimal=(n,digits=1)=>isCzech()?n.toFixed(digits).replace('.',','):n.toFixed(digits);
const plurals={
  'invalid row skipped':['vynechaný chybný řádek','vynechané chybné řádky','vynechaných chybných řádků'],
  'matching run or lift label':['shodné označení jízdy či vleku','shodná označení jízd či vleků','shodných označení jízd či vleků'],
  'recording break':['přerušení záznamu','přerušení záznamu','přerušení záznamu'],
  'discarded fix':['vyřazené měření','vyřazená měření','vyřazených měření'],
  day:['den','dny','dní'],run:['jízda','jízdy','jízd'],lift:['vlek','vleky','vleků'],
  'ski area':['areál','areály','areálů'],'saved session':['uložený záznam','uložené záznamy','uložených záznamů'],
  'trail segment':['úsek sjezdovky','úseky sjezdovek','úseků sjezdovek'],
  'new day':['nový den','nové dny','nových dní'],point:['bod','body','bodů'],
  fix:['měření','měření','měření'],friend:['přítel','přátelé','přátel'],place:['místo','místa','míst'],
  route:['trasa','trasy','tras'],member:['člen','členové','členů'],trip:['výlet','výlety','výletů'],
  tile:['dlaždice','dlaždice','dlaždic'],section:['úsek','úseky','úseků'],
  session:['záznam','záznamy','záznamů'],track:['trasa','trasy','tras']
};
export function counted(n,key,plural=key+(key.endsWith('x')?'es':'s')){
  const noun=isCzech()&&plurals[key]?plurals[key][n===1?0:n>=2&&n<=4?1:2]:n===1?key:plural;
  return n.toLocaleString(numberLocale())+' '+noun;
}
export function setLanguage(value){
  const next=value==='system'?globalThis.navigator?.language:value;
  locale=next?.startsWith('cs')?'cs':'en';
  if(typeof document==='undefined')return;
  document.documentElement.lang=locale;
  const set=(sel,label)=>document.querySelector(sel)?.setAttribute('aria-label',tr(label));
  set('#mapView','Ski map');
  set('#map','Trail map. Pan with arrows, zoom with plus and minus, or press Home to refit.');
  set('#compass','Orientation and heading');
  const north=document.querySelector('#compass');
  if(north)north.title=tr('Orientation and heading');
  const loading=document.querySelector('#loading');
  if(loading)loading.textContent=tr('Loading offline map…');
}
