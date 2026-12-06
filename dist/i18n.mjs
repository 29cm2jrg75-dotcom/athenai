import {UI_SOURCE,UI_CATALOGS} from './locales.mjs';

export const LANGUAGES=Object.freeze([
 {id:'ru',label:'Русский',intl:'ru-RU',dir:'ltr'},
 {id:'en',label:'English',intl:'en-US',dir:'ltr'},
 {id:'es',label:'Español',intl:'es-ES',dir:'ltr'},
 {id:'pt',label:'Português',intl:'pt-BR',dir:'ltr'},
 {id:'fr',label:'Français',intl:'fr-FR',dir:'ltr'},
 {id:'de',label:'Deutsch',intl:'de-DE',dir:'ltr'},
 {id:'it',label:'Italiano',intl:'it-IT',dir:'ltr'},
 {id:'zh',label:'简体中文',intl:'zh-CN',dir:'ltr'},
 {id:'ja',label:'日本語',intl:'ja-JP',dir:'ltr'},
 {id:'ko',label:'한국어',intl:'ko-KR',dir:'ltr'},
 {id:'ar',label:'العربية',intl:'ar',dir:'rtl'},
 {id:'hi',label:'हिन्दी',intl:'hi-IN',dir:'ltr'},
].map(Object.freeze));
const KEY='athenos.ui.locale';
const languageIds=new Set(LANGUAGES.map(item=>item.id));
let current='ru';
const textSources=new WeakMap();
const attributeSources=new WeakMap();
const numericPattern=/(?<![\p{L}\p{N}_{])\p{Nd}+(?:[.,٫]\p{Nd}+)?(?![\p{L}\p{N}_}])/gu;
const excluded='script,style,pre,code,kbd,[data-no-i18n],[translate="no"],.scope-box,.task-title-button,.task-subline,.board-card h3,.board-reason,.board-agent,.activity-item p,.claim-description';

export function normalizeUiText(value){
 const values=[];
 const source=String(value??'').replace(/\s+/gu,' ').trim();
 const key=source.replace(numericPattern,match=>{const index=values.push(match)-1;return `{n${index}}`;});
 return {source,key,values};
}
export function getLocale(){return current;}
export function getIntlLocale(){return LANGUAGES.find(item=>item.id===current)?.intl||'ru-RU';}
export function requestedLocaleFromUrl(value){
 try{const values=new URL(value).searchParams.getAll('lang');return values.length===1&&languageIds.has(values[0])?values[0]:null;}catch{return null;}
}
export function publicDocumentHref(kind,language=current){
 if(!['about','guide','scenarios'].includes(kind))return null;
 const locale=languageIds.has(language)?language:'ru';
 if(kind==='scenarios')return './'+(locale==='ru'?'':'en/')+'scenarios/';
 return './'+(locale==='ru'?'':locale+'/')+kind+'/';
}
export function normalizeAppliedLocaleUrl(value,language){
 if(!languageIds.has(language)||requestedLocaleFromUrl(value)!==language)return null;
 const url=new URL(value);url.searchParams.delete('lang');return url.href;
}
export function updatePublicDocumentLinks(root,language=current){
 if(!root?.querySelectorAll)return;
 const locale=languageIds.has(language)?language:'ru';
 for(const link of root.querySelectorAll('a[data-public-doc]')){
  const kind=link.dataset.publicDoc,href=publicDocumentHref(kind,locale);if(!href)continue;
  if(link.dataset.offlineDocument){
   const currentHref=link.getAttribute('href')||'';
   if(currentHref.startsWith('blob:'))link.setAttribute('href',currentHref.split('#')[0]+'#'+locale+'-'+kind);
  }else link.setAttribute('href',href);
  if(kind==='scenarios'){
   link.setAttribute('hreflang',locale==='ru'?'ru':'en');
   link.textContent=locale==='ru'?'Сценарии · примеры и результаты':'Scenarios · examples and results (English)';
  }else link.setAttribute('hreflang',locale==='zh'?'zh-Hans':locale);
 }
}
export function translateText(value,language=current){
 const original=String(value??'');
 const {key,values}=normalizeUiText(original);
 const id=UI_SOURCE[key];
 if(!id)return original;
 const locale=languageIds.has(language)?language:'ru';
 const translated=(UI_CATALOGS[locale]?.[id]??UI_CATALOGS.ru[id]).replace(/\{n(\d+)\}/g,(_,index)=>values[Number(index)]??'');
 const leading=original.match(/^\s*/u)[0],trailing=original.match(/\s*$/u)[0];
 return leading+translated+trailing;
}
export function formatUiText(template,values=[],language=current){
 const locale=languageIds.has(language)?language:'ru';
 const id=UI_SOURCE[template];
 const source=id?(UI_CATALOGS[locale]?.[id]??UI_CATALOGS.ru[id]):template;
 return source.replace(/\{n(\d+)\}/g,(slot,index)=>values[Number(index)]==null?slot:String(values[Number(index)]));
}
// Task IDs are opaque display values, not numeric translation templates. Keep
// every byte of the ID while translating the surrounding interface labels.
export function formatTaskHeader(taskId,revision,language=current){
 return formatUiText('{n0} / REVISION {n1} / SYNTHETIC',[taskId,revision],language);
}
export function agentLabel(id,language=current){
 const roles={architect:'Архитектор',developer:'Разработчик',guardian:'Страж',compatibility_reviewer:'Проверяющий совместимость',spec_author:'Автор спецификации',local_user:'Локальный пользователь'};
 return Object.hasOwn(roles,id)?translateText(roles[id],language):id;
}
export function setLocale(language,{persist=true}={}){
 if(!languageIds.has(language))return {ok:false,language:current,saved:false};
 current=language;let saved=false;
 if(persist){try{localStorage.setItem(KEY,current);saved=localStorage.getItem(KEY)===current;}catch{/* UI remains usable for the current session. */}}
 if(typeof document!=='undefined'){
  document.documentElement.lang=current;
  document.documentElement.dir=LANGUAGES.find(item=>item.id===current).dir;
  document.title=current==='ru'?'HaLab — лаборатория передачи задач между ИИ-агентами · AthenOS':'AthenOS · HaLab · '+translateText('HANDOFF LAB',current);
  updatePublicDocumentLinks(document,current);
  const selector=document.getElementById('language-select');if(selector){selector.value=current;selector.setAttribute('aria-label',translateText('Язык интерфейса',current));}
 }
 return {ok:true,language:current,saved};
}
export function localizeTree(root){
 if(!root||typeof document==='undefined')return;
 const elements=root.nodeType===1?[root,...root.querySelectorAll('*')]:[...root.querySelectorAll('*')];
 for(const element of elements){
  if(element.closest(excluded))continue;
  for(const node of element.childNodes){
   if(element.matches('input,textarea')||node.nodeType!==3||!node.nodeValue?.trim())continue;
   const previous=textSources.get(node);
   const original=previous&&node.nodeValue===previous.rendered?previous.original:node.nodeValue;
   const rendered=translateText(original);
   textSources.set(node,{original,rendered});
   if(node.nodeValue!==rendered)node.nodeValue=rendered;
  }
  let attributes=attributeSources.get(element);if(!attributes){attributes={};attributeSources.set(element,attributes);}
  for(const name of ['aria-label','placeholder','title']){
   const value=element.getAttribute(name);if(!value)continue;
   const previous=attributes[name],original=previous&&value===previous.rendered?previous.original:value;
   const rendered=translateText(original);attributes[name]={original,rendered};
   if(value!==rendered)element.setAttribute(name,rendered);
  }
 }
}
export function initLocalization(root=document){
 try{const saved=localStorage.getItem(KEY);if(languageIds.has(saved))current=saved;}catch{/* Russian is the default. */}
 let requested=null;try{requested=requestedLocaleFromUrl(window.location.href);}catch{/* No window in isolated tests. */}
 if(requested)current=requested;
 const applied=setLocale(current,{persist:Boolean(requested)});localizeTree(root);
 // Remove only an applied, allowlisted language parameter. No navigation or redirect.
 if(requested&&applied.ok&&document.documentElement.lang===requested){
  try{const normalized=normalizeAppliedLocaleUrl(window.location.href,requested);if(normalized)window.history.replaceState(window.history.state,'',normalized);}catch{/* The applied language remains usable if history changes are unavailable. */}
 }
 const observer=new MutationObserver(records=>{
  const nodes=new Set();
  for(const record of records){
   if(record.type==='attributes'){if(!record.target.closest(excluded))nodes.add(record.target);continue;}
   if(record.type==='characterData'){nodes.add(record.target.parentElement);continue;}
   for(const added of record.addedNodes)nodes.add(added.nodeType===1?added:added.parentElement);
  }
  for(const node of nodes)if(node?.isConnected)localizeTree(node);
 });
 observer.observe(root===document?document.body:root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['aria-label','title','placeholder']});
 return ()=>observer.disconnect();
}
