import { tr,decimal } from './locale.js';
import { $, esc } from './ui.js';
import { icon } from './icons.js';
import { modal } from './sheets.js';
import { download, native, call } from './recorder.js';
import { fromByteArray } from 'base64-js';

export function action(key,label,value='',cls='outline',symbol='') {
  return `<button type="button" class="${cls}" data-act="${esc(key)}" data-value="${esc(value)}">${symbol?icon(symbol,18):''}${esc(label)}</button>`;
}
export function line(key,title,detail='',value='',symbol='right') {
  return `<button class="feat-row" type="button" data-act="${esc(key)}" data-value="${esc(value)}"><span><b>${esc(title)}</b>${detail?`<small>${esc(detail)}</small>`:''}</span>${icon(symbol,18)}</button>`;
}
export const choices=(items,selected)=>items.map(([v,t])=>`<option value="${esc(v)}" ${String(selected)===String(v)?'selected':''}>${esc(t)}</option>`).join('');
export const select=(id,label,items,value)=>`<label class="field">${esc(label)}<select id="${esc(id)}">${choices(items,value)}</select></label>`;
export const field=(id,label,value='',type='text',attrs='')=>`<label class="field">${esc(label)}<input type="${type}" id="${id}" value="${esc(value)}" ${attrs}></label>`;
export const check=(id,label,checked=false)=>`<label class="opt"><input id="${id}" type="checkbox" ${checked?'checked':''}><span>${esc(label)}</span></label>`;
export const note=msg=>`<p class="hint">${esc(msg)}</p>`;
export const group=(...v)=>`<div class="action-grid">${v.join('')}</div>`;
export function form(title,fields,submit,handler,foot='',cls='') {
  modal(title,`<form id="osForm">${fields}<p id="formError" role="alert"></p><button class="primary full" type="submit">${esc(submit)}</button></form>${foot}`,cls);
  const el=$('#osForm'),button=el.querySelector('button[type=submit]'),err=$('#formError');
  el.onsubmit=async e=>{
    e.preventDefault();if(button.disabled)return;
    button.disabled=true;err.textContent='';
    try { await handler(el); }
    catch(error){err.textContent=error.message||tr('Unable to save.');}
    finally{button.disabled=false;}
  };
}
export async function binary(name,bytes,mime) {
  if(native)return call('export',{filename:name,mime,base64:fromByteArray(bytes)});
  return download(name,bytes,mime);
}
export const prettyBytes=n=>n>1e6?decimal(n/1048576)+' MB':Math.ceil(n/1024)+' KB';
export async function pickFiles(accept,multiple=false){
  return new Promise(resolve=>{
    const f=document.createElement('input');f.type='file';f.accept=accept;f.multiple=multiple;
    f.onchange=()=>resolve([...f.files]);f.oncancel=()=>resolve([]);f.click();
  });
}
export async function copyText(text,notify) {
  try {
    if(native)await call('copy',{text});
    else await navigator.clipboard.writeText(text);
    notify(tr('Copied'));
  }catch{modal(tr('Copy text'),`<textarea id="copyFallback" readonly rows="6">${esc(text)}</textarea>`);$('#copyFallback').select();}
}
