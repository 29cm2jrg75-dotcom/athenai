/* Local, session-only synthetic files. No filesystem, storage or network access. */
export const FILE_LIMITS = Object.freeze({fileBytes:524288,totalBytes:2097152,count:12,jsonDepth:24,jsonNodes:20000});
export const FILE_TYPES = Object.freeze({txt:'text/plain;charset=utf-8',md:'text/plain;charset=utf-8',csv:'text/csv;charset=utf-8',json:'application/json;charset=utf-8'});
export const FILE_ERRORS = Object.freeze({
 declaration:'Подтвердите, что файл содержит только вымышленные данные.',
 name:'Имя файла или расширение не поддерживается.',
 type:'Разрешены только TXT, MD, CSV и JSON.',
 size:'Файл пуст или превышает ограничение размера.',
 encoding:'Нужен текст UTF-8 без управляющих символов.',
 json:'JSON некорректен, слишком сложен или содержит запрещённые ключи.',
 marker:'В JSON нужен корневой маркер synthetic: true или public_demo: true.',
 csv:'CSV некорректен или содержит формулу. Используйте обычный текст в ячейках.',
 secret:'Обнаружен похожий на секрет фрагмент. Используйте только вымышленный пример.',
 count:'Достигнут лимит файлов в этой вкладке.',
 total:'Превышен общий объём файлов в этой вкладке.',
 hash:'Не удалось проверить SHA-256. Файл не добавлен.',
 integrity:'Содержимое изменилось: проверка SHA-256 не пройдена.',
 timestamp:'Для файла нужна дата виртуального сценария 2030.',
 index:'Номер учебного файла некорректен.',
});
const fail=code=>({ok:false,code,error:FILE_ERRORS[code]});
const encoder=new TextEncoder();
const forbiddenControls=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
const prototypeKeys=new Set(['__proto__','prototype','constructor']);
const secretPattern=/(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}|\bAuthorization\s*:\s*Bearer\s+\S{16,}|\bAKIA[0-9A-Z]{16}\b)/u;

/** Input name is checked, never retained. Only the safe extension is returned. */
export function inspectFileName(name){
 if(typeof name!=='string'||!name.length||name.length>200||name!==name.trim()||/[\/\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(name))return fail('name');
 const match=/^([^\.]+)\.([A-Za-z]+)$/u.exec(name);
 if(!match||!match[1].trim()||match[1].startsWith('~'))return fail('name');
 const extension=match[2].toLowerCase();
 return Object.hasOwn(FILE_TYPES,extension)?{ok:true,extension}:fail('type');
}

/** Bounded JSON walk, without merging values into application objects. */
export function inspectJsonText(text){
 let value;try{value=JSON.parse(text);}catch{return fail('json');}
 if(!value||Array.isArray(value)||typeof value!=='object'||(value.synthetic!==true&&value.public_demo!==true))return fail('marker');
 const pending=[{value,depth:0}];let visited=0;
 while(pending.length){
  const row=pending.pop();visited++;
  if(visited>FILE_LIMITS.jsonNodes||row.depth>FILE_LIMITS.jsonDepth)return fail('json');
  if(row.value&&typeof row.value==='object'){
   for(const [key,child]of Object.entries(row.value)){
    if(prototypeKeys.has(key))return fail('json');
    pending.push({value:child,depth:row.depth+1});
   }
  }
 }
 return {ok:true};
}

/** Strict comma/semicolon-separated CSV. Formula-like cells are rejected. */
export function inspectCsvText(text){
 // Determine the separator across the complete file, ignoring quoted content.
 // Mixed separators and unquoted tabs are ambiguous in spreadsheet importers.
 // Reject them rather than allowing a second column parser to expose a formula.
 let scanningQuote=false,commas=0,semicolons=0;
 for(let index=0;index<text.length;index++){
  const char=text[index];
  if(char==='"'){
   if(scanningQuote&&text[index+1]==='"'){index++;continue;}
   scanningQuote=!scanningQuote;continue;
  }
  if(scanningQuote)continue;
  if(char==='\t')return fail('csv');
  if(char===',')commas++;
  if(char===';')semicolons++;
  if(commas&&semicolons)return fail('csv');
 }
 const delimiter=semicolons?';':',';
 let cell='',quoted=false,afterQuote=false,atStart=true,anyCell=false;
 const check=()=>{anyCell=true;const bad=/^[\s\uFEFF]*[=+@-]/u.test(cell)||/^[\t\r\n]/u.test(cell);cell='';atStart=true;afterQuote=false;return !bad;};
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){if(char==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;afterQuote=true;}}else cell+=char;continue;}
  if(char==='"'){if(!atStart||afterQuote)return fail('csv');quoted=true;atStart=false;continue;}
  if(char===delimiter||char==='\n'||char==='\r'){
   if(!check())return fail('csv');
   if(char==='\r'&&text[i+1]==='\n')i++;
   continue;
  }
  if(afterQuote)return fail('csv');
  cell+=char;atStart=false;
 }
 if(quoted||!check()||!anyCell)return fail('csv');
 return {ok:true};
}

/** Pure validation. The synthetic declaration is a user assertion, not PII detection. */
export function inspectFileBytes({name,bytes,declaredSynthetic=false}={}){
 if(declaredSynthetic!==true)return fail('declaration');
 const filename=inspectFileName(name);if(!filename.ok)return filename;
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>FILE_LIMITS.fileBytes)return fail('size');
 let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{return fail('encoding');}
 if(!text.trim()||forbiddenControls.test(text))return fail('encoding');
 if(secretPattern.test(text))return fail('secret');
 if(filename.extension==='json'){const result=inspectJsonText(text);if(!result.ok)return result;}
 if(filename.extension==='csv'){const result=inspectCsvText(text);if(!result.ok)return result;}
 return {ok:true,extension:filename.extension,text,bytes:new Uint8Array(bytes)};
}

export async function fileFingerprint(bytes,subtle=globalThis.crypto?.subtle){
 if(!(bytes instanceof Uint8Array)||!subtle?.digest)throw Error(FILE_ERRORS.hash);
 const digest=await subtle.digest('SHA-256',new Uint8Array(bytes));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export async function prepareLocalFile(input,{index=1,at='2030-01-15T12:00:00.000Z',subtle=globalThis.crypto?.subtle}={}){
 const checked=inspectFileBytes(input);if(!checked.ok)return checked;
 if(!Number.isSafeInteger(index)||index<1||index>999999)return fail('index');
 if(typeof at!=='string'||!/^2030-\d\d-\d\dT/u.test(at)||!Number.isFinite(Date.parse(at))||new Date(at).getUTCFullYear()!==2030)return fail('timestamp');
 let sha256;try{sha256=await fileFingerprint(checked.bytes,subtle);}catch{return fail('hash');}
 const suffix=String(index).padStart(4,'0');
 return {ok:true,record:{id:'FILE-'+suffix,name:'demo-file-'+suffix+'.'+checked.extension,extension:checked.extension,text:checked.text,bytes:checked.bytes,size:checked.bytes.byteLength,sha256,synthetic:true,loaded_at:at}};
}

export function addLocalFile(files,record){
 const duplicate=files.find(file=>file.sha256===record.sha256);
 if(duplicate)return {ok:true,duplicate:true,record:duplicate,files};
 if(files.length>=FILE_LIMITS.count)return fail('count');
 if(files.reduce((sum,file)=>sum+file.size,0)+record.size>FILE_LIMITS.totalBytes)return fail('total');
 return {ok:true,duplicate:false,record,files:[...files,{...record,bytes:new Uint8Array(record.bytes)}]};
}

export async function verifyLocalFile(record,subtle=globalThis.crypto?.subtle){
 if(!record||!(record.bytes instanceof Uint8Array)||record.bytes.byteLength!==record.size)return fail('integrity');
 try{return await fileFingerprint(record.bytes,subtle)===record.sha256?{ok:true}:fail('integrity');}catch{return fail('hash');}
}

export function sampleLocalFile(extension='json'){
 const examples={
  json:JSON.stringify({synthetic:true,task_id:'DEMO-001',source_agent:'architect',target_agent:'developer',scope:'Review a fictional handoff',allowed_actions:['read','validate'],blocked_actions:['send','deploy'],evidence:[],acceptance_criteria:['No external calls'],status:'inbox'},null,2)+'\n',
  csv:'synthetic,task_id,agent,status\ntrue,DEMO-001,architect,inbox\ntrue,DEMO-002,guardian,review\n',
  md:'# Synthetic handoff note\n\nAll names and records are fictional.\n\n- Scope: local read-only review\n- Result: review pending\n- External delivery: disabled\n',
  txt:'SYNTHETIC EXAMPLE\nTask: DEMO-001\nAction: local read-only review\nNo external messages or API calls.\n',
 };
 if(!Object.hasOwn(examples,extension))throw Error(FILE_ERRORS.type);
 return {name:'synthetic-example.'+extension,bytes:encoder.encode(examples[extension]),declaredSynthetic:true};
}
