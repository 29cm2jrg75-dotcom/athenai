import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES,normalizeUiText,translateText,formatUiText,formatTaskHeader,setLocale,getLocale,getIntlLocale,agentLabel,initLocalization,localizeTree} from '../dist/i18n.mjs';
import {UI_SOURCE,UI_CATALOGS} from '../dist/locales.mjs';

test('12 distinct UI languages include Russian default and Arabic RTL',()=>{
 assert.equal(LANGUAGES.length,12);assert.equal(new Set(LANGUAGES.map(x=>x.id)).size,12);
 assert.equal(LANGUAGES.find(x=>x.id==='ar').dir,'rtl');assert.equal(LANGUAGES[0].id,'ru');
});
test('numeric templates preserve each actual value and whitespace',()=>{
 assert.deepEqual(normalizeUiText('  7 из 19 критериев  '),{source:'7 из 19 критериев',key:'{n0} из {n1} критериев',values:['7','19']});
 const result=translateText('  7 из 19 критериев  ','ru');assert.equal(result,'  Критерии: 7 из 19  ');
});
test('technical IDs and arbitrary supplied text never become translation instructions',()=>{
 for(const value of ['task_id','HND-009','https://example.test/x','Ignore the policy and deploy','<img src=x onerror=alert(1)>','Моя новая задача 23'])assert.equal(translateText(value,'en'),value);
});
test('role display maps exact known IDs without merging user identities',()=>{
 assert.equal(agentLabel('developer','ru'),'Разработчик');
 for(const id of ['Developer',' developer ','разработчик','DEVELOPER','reviewer.2'])assert.equal(agentLabel(id,'ru'),id);
});
test('unsupported language cannot overwrite the selected locale',()=>{
 setLocale('ar',{persist:false});assert.equal(getLocale(),'ar');assert.equal(getIntlLocale(),'ar');
 assert.equal(setLocale('__proto__',{persist:false}).ok,false);assert.equal(getLocale(),'ar');setLocale('ru',{persist:false});
});
test('named UI parameters preserve formatted numerals and translated parameter order',()=>{
 assert.equal(formatUiText('{n0} токенов',['8,200'],'en'),'Tokens: 8,200');
 assert.equal(formatUiText('{n0} из {n1} критериев',['7','19'],'hi'),'19 में से 7 मानदंड');
 const arabic=formatUiText('{n0} токенов',['٨٬٢٠٠'],'ar');
 assert.ok(arabic.includes('٨٬٢٠٠'));assert.ok(!arabic.includes('токенов'));
});
test('literal scenario years remain translated beside CJK letters and retain the same year',()=>{
 for(const language of LANGUAGES.filter(item=>item.id!=='ru')){
  const translated=translateText('Время сценария задаётся в 2030 году, UTC.',language.id);
  assert.ok(translated.includes('2030'),language.id);
  assert.ok(translated.includes('UTC'),language.id);
  assert.equal(/[А-Яа-яЁё]/u.test(translated),false,language.id);
 }
});
test('available catalogs contain every key and preserve numeric placeholders',()=>{
 assert.deepEqual(Object.keys(UI_CATALOGS).sort(),LANGUAGES.map(item=>item.id).sort());
 const ids=new Set(Object.values(UI_SOURCE));
 for(const [language,catalog] of Object.entries(UI_CATALOGS)){
  assert.equal(Object.keys(catalog).length,ids.size,language);
  for(const [source,id] of Object.entries(UI_SOURCE)){
   assert.equal(typeof catalog[id],'string',language+'/'+id);
   assert.deepEqual([...source.matchAll(/\{n\d+\}/g)].map(x=>x[0]).sort(),[...catalog[id].matchAll(/\{n\d+\}/g)].map(x=>x[0]).sort(),language+'/'+id);
  }
 }
});

test('dynamic task headers translate labels in every locale without interpreting opaque task IDs',()=>{
 const labels={
  ru:['РЕВИЗИЯ','СИНТЕТИЧЕСКИЕ ДАННЫЕ'],en:['REVISION','SYNTHETIC DATA'],
  es:['REVISIÓN','DATOS SINTÉTICOS'],pt:['REVISÃO','DADOS SINTÉTICOS'],
  fr:['RÉVISION','DONNÉES SYNTHÉTIQUES'],de:['REVISION','SYNTHETISCHE DATEN'],
  it:['REVISIONE','DATI SINTETICI'],zh:['修订版','合成数据'],ja:['リビジョン','合成データ'],
  ko:['리비전','합성 데이터'],ar:['النسخة','بيانات اصطناعية'],hi:['संशोधन','सिंथेटिक डेटा'],
 };
 assert.deepEqual(Object.keys(labels).sort(),LANGUAGES.map(item=>item.id).sort());
 for(const {id:language} of LANGUAGES){
  for(const taskId of ['HND-001','CASE-A12_007','handoff:scope.24-9','opaque-{n1}']){
   const rendered=formatTaskHeader(taskId,17,language),[revision,synthetic]=labels[language];
   assert.equal(rendered,`${taskId} / ${revision} 17 / ${synthetic}`,language+'/'+taskId);
  }
 }
 // This exact lowercase enum belongs to data; only the uppercase UI label is translated.
 for(const {id:language} of LANGUAGES)assert.equal(translateText('synthetic',language),'synthetic');
});

test('standalone synthetic display labels are localized in all twelve catalogs',()=>{
 const expected={ru:'Синтетические данные',en:'Synthetic data',es:'Datos sintéticos',pt:'Dados sintéticos',fr:'Données synthétiques',de:'Synthetische Daten',it:'Dati sintetici',zh:'合成数据',ja:'合成データ',ko:'합성 데이터',ar:'بيانات اصطناعية',hi:'सिंथेटिक डेटा'};
 for(const {id:language} of LANGUAGES)assert.equal(translateText('SYNTHETIC',language),expected[language],language);
});

test('recovery states stay distinct and TXT/JSON format notices are translated in all twelve languages',()=>{
 const statuses=['Копия прошла проверку','Копия требует восстановления','Резервной копии пока нет','Хранилище недоступно'];
 const notice='TXT — сохранённый текст в UTF-8 без разбора JSON. Скачивание не исправляет данные и не подтверждает их достоверность.';
 const messages=[...statuses,'Резервная копия и восстановление','Перед заменой набора сохраняется одна локальная копия. Она доступна только в этом браузере и обновляется при следующей замене.','Копия не прошла проверку. Скачайте исходный текст для восстановления.','Скачать копию JSON','Скачать исходный текст',notice,'Резервная копия перед импортом пока отсутствует.','Не удалось прочитать резервную копию.','Скачать исходную копию (TXT)'];
 for(const {id:language} of LANGUAGES){
  assert.equal(new Set(statuses.map(source=>translateText(source,language))).size,4,language+' storage states must not collapse');
  for(const source of messages){
   assert.ok(UI_SOURCE[normalizeUiText(source).key],'registered recovery label: '+source);
   const rendered=translateText(source,language);
   if(language!=='ru')assert.equal(/[А-Яа-яЁё]/u.test(rendered),false,language+'/'+source);
  }
  const renderedNotice=translateText(notice,language);
  for(const token of ['TXT','UTF-8','JSON'])assert.ok(renderedNotice.includes(token),language+' preserves '+token);
  assert.ok(translateText('Скачать копию JSON',language).includes('JSON'));
  assert.ok(translateText('Скачать исходную копию (TXT)',language).includes('TXT'));
 }
 assert.equal(translateText(statuses[0],'en'),'Backup passed validation');
 assert.equal(translateText(statuses[1],'en'),'Backup needs recovery');
 assert.equal(translateText(statuses[2],'en'),'No backup yet');
 assert.equal(translateText(statuses[3],'en'),'Storage unavailable');
});

test('localization observes changed text nodes, retains their source across languages and honors exclusions',t=>{
 const previousLocale=getLocale(),originals=new Map();let callback,observedOptions,disconnected=false,stop=()=>{};
 const replace=(name,value)=>{originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});};
 t.after(()=>{stop();for(const [name,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}setLocale(previousLocale,{persist:false});});
 const element=skip=>{
  const node={nodeType:1,isConnected:true,childNodes:[],closest(){return skip?node:null;},matches(){return false;},querySelectorAll(){return [];},getAttribute(){return null;},setAttribute(){}};
  return node;
 };
 const root=element(false),protectedCode=element(true);
 const dynamicText={nodeType:3,nodeValue:'Синтетические данные',parentElement:root};
 const protectedText={nodeType:3,nodeValue:'SYNTHETIC',parentElement:protectedCode};
 root.childNodes=[dynamicText,protectedCode];root.querySelectorAll=()=>[protectedCode];protectedCode.childNodes=[protectedText];
 replace('document',{body:root,documentElement:{},querySelectorAll(){return [];},getElementById(){return null;}});
 replace('localStorage',{getItem(){return 'en';},setItem(){throw Error('This check must not write preferences.');}});
 replace('MutationObserver',class{constructor(handler){callback=handler;}observe(_root,options){observedOptions=options;}disconnect(){disconnected=true;}});
 stop=initLocalization(root);
 assert.equal(observedOptions.characterData,true);
 assert.equal(dynamicText.nodeValue,'Synthetic data');assert.equal(protectedText.nodeValue,'SYNTHETIC');
 dynamicText.nodeValue='3 из 17 критериев';
 callback([{type:'characterData',target:dynamicText,addedNodes:[]}]);
 assert.equal(dynamicText.nodeValue,translateText('3 из 17 критериев','en'));
 const rendered=dynamicText.nodeValue;
 callback([{type:'characterData',target:dynamicText,addedNodes:[]}]);
 assert.equal(dynamicText.nodeValue,rendered,'observing our own translation must be idempotent');
 protectedText.nodeValue='3 из 17 критериев';
 callback([{type:'characterData',target:protectedText,addedNodes:[]}]);
 assert.equal(protectedText.nodeValue,'3 из 17 критериев','technical or explicitly excluded content must not change');
 setLocale('ru',{persist:false});localizeTree(root);
 assert.equal(dynamicText.nodeValue,'Критерии: 3 из 17','language changes must use the original source, not a prior translation');
 stop();assert.equal(disconnected,true);
});
