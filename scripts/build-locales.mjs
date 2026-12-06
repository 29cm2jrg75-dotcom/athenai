#!/usr/bin/env node
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=JSON.parse(await readFile(resolve(root,'i18n/source.json'),'utf8'));
const requested=['ru','en','es','pt','fr','de','it','zh','ja','ko','ar','hi'];
const partial=process.argv.includes('--partial');
const catalogs={};
const allSources=[...source];
const slots=s=>[...s.matchAll(/\{n\d+\}/g)].map(x=>x[0]).sort().join('|');
const literalNumber=/(?<![\p{L}\p{N}_{])\p{Nd}+(?:[.,٫]\p{Nd}+)?(?![\p{L}\p{N}_}])/gu;
function parameterize(row){
 const next=Math.max(-1,...[...row.source.matchAll(/\{n(\d+)\}/g)].map(match=>Number(match[1])))+1;
 const values=[];
 const source=row.source.replace(literalNumber,value=>`{n${next+values.push(value)-1}}`);
 if(!values.length)return row;
 const translations={};
 const translatedNumerals=new RegExp('\\{n\\d+\\}|'+[...new Set(values)].sort((a,b)=>b.length-a.length).map(value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|'),'gu');
 for(const [language,value] of Object.entries(row.translations)){
  const unused=values.map((number,index)=>({number,index}));
  translations[language]=value.replace(translatedNumerals,number=>{
   if(number.startsWith('{n'))return number;
   const found=unused.findIndex(entry=>entry.number===number);
   if(found<0)throw Error(`${language}: changed literal numeral in ${row.source}`);
   return `{n${next+unused.splice(found,1)[0].index}}`;
  });
  if(unused.length)throw Error(`${language}: missing literal numeral in ${row.source}`);
 }
 return {source,translations};
}
for(const language of requested){
 let data;try{data=JSON.parse(await readFile(resolve(root,`i18n/${language}.json`),'utf8'));}catch(error){if(partial&&error.code==='ENOENT')continue;throw error;}
 if(Object.keys(data).length!==source.length){if(partial)continue;throw Error(`${language}: expected ${source.length} entries, found ${Object.keys(data).length}`);}
 for(const row of source){if(typeof data[row.id]!=='string'||!data[row.id].trim())throw Error(`${language}/${row.id}: missing translation`);if(slots(data[row.id])!==slots(row.source))throw Error(`${language}/${row.id}: changed numeric placeholders`);}
 catalogs[language]=data;
}
if(!catalogs.ru)throw Error('Russian default catalog is required.');
const knownSources=new Set(source.map(row=>row.source));
for(const name of ['supplement','supplement-tests-a','supplement-tests-b','supplement-tests-c','supplement-dynamic','supplement-public-a','supplement-public-b','supplement-public-c','supplement-access','supplement-files','supplement-portability','supplement-server','supplement-server-links','supplement-copy','supplement-runtime','supplement-mission','supplement-sharing','supplement-reliability']){
 let rows;try{rows=JSON.parse(await readFile(resolve(root,`i18n/${name}.json`),'utf8'));}catch(error){if(partial&&error.code==='ENOENT')continue;throw error;}
 if(!Array.isArray(rows))throw Error(`${name}: expected an array`);
 for(const rawRow of rows){
  const row=parameterize(rawRow);
  if(typeof row.source!=='string'||!row.source.trim())throw Error(`${name}: missing source`);
  for(const language of requested){
   const value=row.translations?.[language];
   if(typeof value!=='string'||!value.trim())throw Error(`${name}/${language}: missing translation for ${row.source}`);
   if(slots(value)!==slots(row.source))throw Error(`${name}/${language}: changed numeric placeholders`);
  }
  if(knownSources.has(row.source))continue;
  const id=`x${String(allSources.length-source.length+1).padStart(4,'0')}`;
  allSources.push({id,source:row.source});knownSources.add(row.source);
  for(const language of Object.keys(catalogs))catalogs[language][id]=row.translations[language];
 }
}
const output='// Generated from reviewed local translation catalogs. No remote translation service.\nexport const UI_SOURCE='+JSON.stringify(Object.fromEntries(allSources.map(r=>[r.source,r.id])))+';\nexport const UI_CATALOGS='+JSON.stringify(catalogs)+';\n';
await writeFile(resolve(root,'dist/locales.mjs'),output);
console.log(JSON.stringify({languages:Object.keys(catalogs),base_entries:source.length,supplemental_entries:allSources.length-source.length,entries_per_language:allSources.length,bytes:Buffer.byteLength(output),complete:!partial&&Object.keys(catalogs).length===requested.length}));
