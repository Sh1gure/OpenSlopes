import { $,esc } from './ui.js';
import { form,select,check,note } from './controls.js';
import { native,call } from './recorder.js';
import { tr,setLanguage } from './locale.js';

const root=document.documentElement;
const scheme=matchMedia('(prefers-color-scheme: dark)');
function palette(c){
  const dark=c.prefs.theme==='dark'||(c.prefs.theme!=='light'&&scheme.matches);
  root.dataset.theme=dark?'dark':'light';
  const hex=dark?'#122136':'#ffffff';
  document.querySelector('meta[name=theme-color]').content=hex;
  if(native)call('appearance',{dark,locale:root.lang}).catch(()=>{});
  if(!!c.map.dark!==dark){c.map.dark=dark;c.map.restyle();c.map.schedule();}
}
export function appearance(c){
  const p=c.prefs;
  setLanguage(p.language||'system');
  root.classList.toggle('contrast',!!p.contrast);
  root.classList.toggle('gloves',!!p.gloves);
  root.dataset.size=p.size||(p.large?'large':'normal');
  palette(c);
}
export function segments(){
  const list=window.viewport?.segments||window.visualViewport?.segments||[];
  const valid=[...list].filter(r=>r.width>205&&r.height>180);
  let split='';
  if(valid.length===2){
    const [a,b]=valid.sort((a,b)=>a.y-b.y||a.x-b.x);
    if(Math.abs(a.y-b.y)<3&&b.x>=a.x+a.width-1)split='book';
    if(Math.abs(a.x-b.x)<3&&b.y>=a.y+a.height-1)split='table';
    if(split){
      for(const [name,value] of Object.entries({paneX:b.x,paneY:b.y,paneWidth:a.width,viewWidth:b.width,paneHeight:a.height,viewHeight:b.height}))
        root.style.setProperty('--'+name,value+'px');
    }
  }
  if(root.dataset.fold!==split)root.dataset.fold=split;
  return split;
}
function appearanceOptions(c){
  const p=c.prefs;
  form(tr('Display & controls'),
    select('interfaceLanguage',tr('Language'),[['system',tr('Device language')],['cs','Čeština'],['en','English']],p.language||'system')+
    select('appTheme',tr('Theme'),[['system',tr('Match device')],['light',tr('Light')],['dark',tr('Dark')]],p.theme||'system')+
    select('typeSize',tr('Text size'),[['normal',tr('Standard')],['large',tr('Larger')],['largest',tr('Largest')]],p.size||(p.large?'large':'normal'))+
    check('strongContrast',tr('High contrast'),p.contrast)+check('gloves',tr('Bigger controls for gloves'),p.gloves)+
    check('tapFeedback',tr('Haptic feedback on supported devices'),p.haptics)+
    check('spoken',tr('Speak recording changes and warnings'),p.spoken)+
    note(tr('Speech uses the device voice. Test the volume before putting your phone away. Haptics and speech are optional.')),
    tr('Apply'),async()=>{
      Object.assign(p,{language:$('#interfaceLanguage').value,theme:$('#appTheme').value,size:$('#typeSize').value,
        contrast:$('#strongContrast').checked,gloves:$('#gloves').checked,haptics:$('#tapFeedback').checked,spoken:$('#spoken').checked});
      c.savePrefs();c.applyPrefs();c.close();await c.refresh();c.updateHeader?.();c.layout();
      c.feedback(tr('Display settings saved.'));
      c.notify(tr('Display settings saved.'));
    });
}
export function installAppearance(c){
  appearance(c);scheme.addEventListener('change',()=>palette(c));
  window.addEventListener('languagechange',()=>{if(!c.prefs.language||c.prefs.language==='system'){
    const lang=root.lang;
    appearance(c);
    if(lang!==root.lang){c.updateHeader?.();c.refresh().catch(c.handle);}
  }});
  c.feedback=(text='',feel=true)=>{
    const vibrate=feel&&c.prefs.haptics===true;
    const say=c.prefs.spoken?c.translate(text):'';
    if(!vibrate&&!say)return;
    if(native){call('feedback',{vibrate,text:say,language:root.lang}).catch(()=>{});return;}
    if(vibrate&&navigator.vibrate)navigator.vibrate(24);
    if(say&&window.speechSynthesis){
      const voice=new SpeechSynthesisUtterance(say);voice.lang=root.lang==='cs'?'cs-CZ':'en-GB';
      window.speechSynthesis.cancel();window.speechSynthesis.speak(voice);
    }
  };
  document.addEventListener('click',e=>{
    const button=e.target.closest('button:not(:disabled)');
    if(button&&c.prefs.haptics)c.feedback();
  },true);
}
export const appearanceActions={appearance:appearanceOptions};
