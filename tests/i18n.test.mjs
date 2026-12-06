import test from 'node:test';
import assert from 'node:assert/strict';
import {LANGUAGES,normalizeUiText,translateText,formatUiText,setLocale,getLocale,getIntlLocale,agentLabel} from '../dist/i18n.mjs';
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
