import test from 'node:test';
import assert from 'node:assert/strict';
import {FILE_LIMITS,inspectFileName,inspectFileBytes,inspectJsonText,inspectCsvText,fileFingerprint,prepareLocalFile,addLocalFile,verifyLocalFile,sampleLocalFile} from '../dist/files.mjs';
import {createFileVault} from '../dist/files-ui.mjs';

const encode=value=>new TextEncoder().encode(value);
const input=(name,text)=>({name,bytes:encode(text),declaredSynthetic:true});
const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

test('Only supported unambiguous filenames are accepted; original names never survive preparation',async()=>{
 assert.deepEqual(inspectFileName('Учебный пример.JSON'),{ok:true,extension:'json'});
 for(const name of ['../test.txt','folder/test.txt','folder\\test.txt','.json','file.csv.json','file.txt ','file\u202e.txt','test.html','test.svg','test.zip','test.exe','test'])assert.equal(inspectFileName(name).ok,false,name);
 const result=await prepareLocalFile(input('fictional-person.txt','fictional text'),{index:9});
 assert.equal(result.ok,true);assert.equal(result.record.name,'demo-file-0009.txt');
 assert.equal(JSON.stringify(result.record).includes('fictional-person'),false);
});

test('File declarations cannot be omitted or made truthy with strings',()=>{
 for(const declaredSynthetic of [false,undefined,'true',1])assert.equal(inspectFileBytes({...input('test.txt','hello'),declaredSynthetic}).code,'declaration');
});

test('Empty, oversized, invalid UTF-8, binary controls and bidi overrides are rejected',()=>{
 for(const bytes of [new Uint8Array(),new Uint8Array(FILE_LIMITS.fileBytes+1),new Uint8Array([0xc3,0x28]),encode('a\0b'),encode('a\u0007b'),encode('a\u202eb')])assert.equal(inspectFileBytes({name:'demo.txt',bytes,declaredSynthetic:true}).ok,false);
 assert.equal(inspectFileBytes(input('demo.txt','Plain\ntext\twith tabs\r\n')).ok,true);
});

test('JSON requires a synthetic root object and rejects pollution keys at any depth',()=>{
 for(const text of ['{"x":1}','[]','null','{"synthetic":"true"}','{"synthetic":true,"__proto__":{"a":1}}','{"synthetic":true,"nested":{"constructor":true}}','{"public_demo":true,"x":[{"prototype":1}]}'])assert.equal(inspectJsonText(text).ok,false,text);
 assert.equal(inspectJsonText('{"public_demo":true,"items":[{"task_id":"DEMO-001"}]}').ok,true);
 assert.equal(inspectJsonText('{"synthetic":true,"broken":').ok,false);
});

test('Deep and wide JSON cannot evade complexity limits',()=>{
 let nested={value:1};for(let i=0;i<FILE_LIMITS.jsonDepth;i++)nested={nested};
 assert.equal(inspectJsonText(JSON.stringify({synthetic:true,nested})).code,'json');
 assert.equal(inspectJsonText(JSON.stringify({synthetic:true,items:Array(FILE_LIMITS.jsonNodes).fill(1)})).code,'json');
});

test('CSV rejects formula injection through quoted and whitespace-prefixed cells',()=>{
 for(const csv of ['a,b\n1,=SUM(1)','a,b\n1,"+cmd"','a,b\n1,  @SUM(1)','a,b\n1,\t=1','a;b\n1;-1+2','a,b\n1,"\n=1"','a,b\n1,"unterminated','a,b\n1,"valid"tail'])assert.equal(inspectCsvText(csv).code,'csv',csv);
 for(const csv of ['synthetic,task\ntrue,DEMO-001\n','a,b\n1,"comma, inside"\n','a;b\n"fictional";"two ""quotes"""\n'])assert.equal(inspectCsvText(csv).ok,true,csv);
});

test('CSV rejects mixed delimiters that could hide a formula under a second spreadsheet parser',()=>{
 for(const csv of ['name;description,extra\nitem;=1+1\n','name,description;extra\nitem,=1+1\n','name\nitem;=1+1\n'])assert.equal(inspectFileBytes(input('demo.csv',csv)).code,'csv',csv);
 // Separators inside quoted text remain ordinary content in valid CSV.
 assert.equal(inspectFileBytes(input('demo.csv','name;"description,extra"\nitem;"fictional, text"\n')).ok,true);
 assert.equal(inspectFileBytes(input('demo.csv','name,"description;extra"\nitem,"fictional; text"\n')).ok,true);
});

test('TSV disguised as CSV is rejected before spreadsheet tab parsing can expose formulas',()=>{
 for(const csv of ['name\tvalue\nitem\t=1+1\n','name,value\nitem\t=1+1,plain\n','name,value\nitem,"\t=1+1"\n'])assert.equal(inspectFileBytes(input('demo.csv',csv)).code,'csv',csv);
 assert.equal(inspectFileBytes(input('demo.csv','name,value\nitem,"fictional\tannotation"\n')).ok,true);
});

test('Recognizable secret-shaped fragments are rejected without claiming complete PII detection',()=>{
 assert.equal(inspectFileBytes(input('demo.txt','-----BEGIN ' + 'PRIVATE KEY-----\nfictional\n')).code,'secret');
 assert.equal(inspectFileBytes(input('demo.txt','sk-proj-' + 'A'.repeat(32))).code,'secret');
 assert.equal(inspectFileBytes(input('demo.txt','Fictional account: demo@example.test')).ok,true);
});

test('File fingerprint is SHA-256 of exact original bytes, including BOM and line endings',async()=>{
 assert.equal(await fileFingerprint(encode('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
 const source=new Uint8Array([0xef,0xbb,0xbf,...encode('text\r\n')]);
 const result=await prepareLocalFile({name:'demo.txt',bytes:source,declaredSynthetic:true});
 assert.equal(result.ok,true);assert.deepEqual(result.record.bytes,source);assert.equal(result.record.text,'text\r\n');
 source[3]=0x41;assert.notDeepEqual(result.record.bytes,source);
 assert.equal((await verifyLocalFile(result.record)).ok,true);
});

test('Only valid fictional clock metadata and safe sequence numbers are accepted',async()=>{
 const source=sampleLocalFile();
 assert.equal((await prepareLocalFile(source,{at:'2026-01-15T12:00:00Z'})).code,'timestamp');
 assert.equal((await prepareLocalFile(source,{at:'2030-not-a-date'})).code,'timestamp');
 assert.equal((await prepareLocalFile(source,{index:0})).code,'index');
 assert.equal((await prepareLocalFile(source,{index:2.5})).code,'index');
 assert.equal((await prepareLocalFile(source,{subtle:null})).code,'hash');
});

test('Duplicate bytes reuse the original record instead of creating another file',async()=>{
 const first=(await prepareLocalFile(sampleLocalFile('txt'),{index:1})).record;
 const second=(await prepareLocalFile({...sampleLocalFile('txt'),name:'other.txt'},{index:2})).record;
 const saved=addLocalFile([],first),duplicate=addLocalFile(saved.files,second);
 assert.equal(duplicate.ok,true);assert.equal(duplicate.duplicate,true);assert.equal(duplicate.record.id,first.id);assert.equal(duplicate.files,saved.files);
 first.bytes[0]=0;assert.notEqual(saved.files[0].bytes[0],0);
});

test('Vault count and total-byte caps are enforced without mutation',async()=>{
 const record=(await prepareLocalFile(sampleLocalFile())).record;
 const full=Array.from({length:FILE_LIMITS.count},(_,i)=>({...record,id:'FILE-'+i,sha256:String(i)}));
 assert.equal(addLocalFile(full,record).code,'count');assert.equal(full.length,FILE_LIMITS.count);
 assert.equal(addLocalFile([{...record,size:FILE_LIMITS.totalBytes,sha256:'other'}],record).code,'total');
});

test('Modified bytes or length fail verification before a download is prepared',async()=>{
 const record=(await prepareLocalFile(sampleLocalFile())).record;
 record.bytes[0]^=1;assert.equal((await verifyLocalFile(record)).code,'integrity');
 record.size++;assert.equal((await verifyLocalFile(record)).code,'integrity');
});

test('All built-in downloadable examples pass the same validator',async()=>{
 for(const extension of ['txt','md','csv','json'])assert.equal((await prepareLocalFile(sampleLocalFile(extension))).ok,true,extension);
 assert.throws(()=>sampleLocalFile('html'));
});

test('Vault controller is session-only, renders clear boundaries, and uses confirmed deletion',async()=>{
 let changes=0;const messages=[];
 const vault=createFileVault({esc:escape,icon:()=>'',now:()=> '2030-01-15T12:00:00.000Z',onChange:()=>changes++,notify:(text,error)=>messages.push({text,error})});
 assert.match(vault.render(),/После обновления страницы/);
 assert.equal(vault.handleAction('other-action'),false);
 assert.equal(vault.handleChange({target:{id:'other'}}),false);
 vault.handleAction('files-sample-add');
 for(let i=0;i<20&&!vault.render().includes('demo-file-0001.json');i++)await new Promise(resolve=>setTimeout(resolve,2));
 assert.match(vault.render(),/demo-file-0001.json/);assert.ok(changes>0);
 vault.handleAction('files-clear');assert.match(vault.render(),/Очистить все файлы/);assert.match(vault.render(),/demo-file-0001.json/);
 vault.handleAction('files-cancel-remove');assert.match(vault.render(),/demo-file-0001.json/);
 vault.handleAction('files-clear');vault.handleAction('files-confirm-remove');assert.doesNotMatch(vault.render(),/demo-file-0001.json/);
 assert.match(messages.at(-1).text,/проверено/);
 const fresh=createFileVault({esc:escape,icon:()=>'',now:()=> '2030-01-15T12:00:00.000Z'});assert.match(fresh.render(),/Вкладка пока пуста/);
});

test('Preview always escapes input markup and never retains the original upload name',async()=>{
 const vault=createFileVault({esc:escape,icon:()=>'',now:()=> '2030-01-15T12:00:00.000Z'});
 vault.handleChange({target:{id:'files-synthetic',checked:true}});
 const original=input('private-original.txt','<img src=x onerror=alert(1)>\n<script>bad()</script>');
 vault.handleChange({target:{id:'files-upload',files:[{name:original.name,size:original.bytes.length,arrayBuffer:async()=>original.bytes.buffer}]}});
 for(let i=0;i<20&&!vault.render().includes('demo-file-0001.txt');i++)await new Promise(resolve=>setTimeout(resolve,2));
 const html=vault.render();
 assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/);
 assert.doesNotMatch(html,/<img|<script>|private-original/u);
});
