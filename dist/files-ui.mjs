import {FILE_LIMITS,FILE_TYPES,FILE_ERRORS,prepareLocalFile,addLocalFile,verifyLocalFile,fileFingerprint,sampleLocalFile} from './files.mjs';

/** Session-only browser controller. No localStorage, cookies, fetch or external services. */
export function createFileVault({esc,icon,uiText=value=>value,formatUiText=(value,values)=>value.replace(/\{n(\d+)\}/g,(_,n)=>values[Number(n)]),now,notify=()=>{},onChange=()=>{}}){
 let files=[],nextIndex=1,selectedId='',declared=false,busy=false,notice='',detail='',error=false,pendingRemoval='';
 const t=value=>esc(uiText(value));
 const format=(value,...values)=>esc(formatUiText(value,values));
 const bytesLabel=value=>format('{n0} КиБ',(value/1024).toFixed(1));
 const announce=(message,isError=false)=>{notice=message;detail='';error=isError;notify(message,isError);onChange();};
 const selected=()=>files.find(file=>file.id===selectedId);
 function render(){
  const active=selected(),total=files.reduce((sum,file)=>sum+file.size,0);
  return `<div class="page-head"><div><div class="eyebrow">${icon('file')} ATHENOS / ${t('ЛОКАЛЬНЫЕ ФАЙЛЫ')}</div><h1>${t('Файлы и обмен')}</h1><p>${t('Учебные вложения, текстовый просмотр и проверяемые скачивания.')}</p></div><span class="badge synthetic">${t('Только эта вкладка')}</span></div>
   <div class="files-banner"><div class="files-banner-icon">${icon('shield')}</div><div><h2>${t('Данные остаются в памяти вкладки')}</h2><p>${t('На сервер файлы не отправляются. После обновления страницы они исчезнут. Скачайте нужные материалы заранее.')}</p></div></div>
   <div class="files-workspace"><section class="panel files-import-panel"><div class="panel-head"><h2>${t('Добавить учебный файл')}</h2><span class="badge tentative">TXT · MD · CSV · JSON</span></div><div class="panel-body">
   <label class="files-consent"><input type="checkbox" id="files-synthetic" ${declared?'checked':''} ${busy?'disabled':''}><span>${t('Я использую только вымышленные данные без личных сведений и секретов.')}</span></label>
   <div class="files-dropzone" data-files-dropzone="true"><div class="files-drop-symbol">${icon('file')}</div><strong>${t('Выберите или перетащите файл')}</strong><p>${t('До 512 КиБ на файл. Только текст UTF-8.')}</p><label class="button primary files-choose">${icon('plus')}<span>${t('Выбрать файлы')}</span><input id="files-upload" type="file" multiple accept=".txt,.md,.csv,.json" ${busy?'disabled':''} aria-label="${t('Выбрать учебные файлы')}"></label></div>
   <p class="files-help">${t('Имена заменяются на учебные. Содержимое автоматически не обезличивается: перед добавлением проверьте его самостоятельно.')}</p>
   <details class="files-rules"><summary>${t('Правила проверки')}</summary><ul><li>${t('Не более 12 файлов и 2 МиБ суммарно.')}</li><li>${t('HTML, SVG, архивы, исполняемые и двоичные файлы не принимаются.')}</li><li>${t('JSON должен содержать synthetic: true или public_demo: true. Формулы в CSV отклоняются.')}</li><li>${t('SHA-256 проверяет целостность, но не подтверждает безопасность или отсутствие личных данных.')}</li></ul></details>
   </div><div class="files-samples"><h3>${t('Начните с вымышленного примера')}</h3><div class="files-button-row"><button class="button secondary compact" data-action="files-sample-add" ${busy?'disabled':''}>${t('Добавить пример')}</button>${['json','csv','md','txt'].map(extension=>`<button class="button ghost compact" data-action="files-sample-download" data-id="${extension}" ${busy?'disabled':''}>${extension.toUpperCase()}</button>`).join('')}</div></div></section>
   <section class="panel files-list-panel"><div class="panel-head"><div><h2>${t('Файлы в этой вкладке')}</h2><p class="files-meta">${format('{n0} из {n1} файлов',files.length,FILE_LIMITS.count)} · ${bytesLabel(total)}</p></div><button class="button ghost compact" data-action="files-clear" ${!files.length||busy?'disabled':''}>${t('Очистить')}</button></div>
   <div class="files-list" role="list">${files.length?files.map(file=>`<button class="files-row ${file.id===selectedId?'selected':''}" data-action="files-select" data-id="${file.id}" aria-pressed="${file.id===selectedId}"><span class="files-type" aria-hidden="true">${file.extension.toUpperCase()}</span><span class="files-row-main"><strong data-no-i18n>${esc(file.name)}</strong><small>${bytesLabel(file.size)} · ${t('Заявлено: synthetic')}</small></span><span class="files-check">${icon('check')}</span></button>`).join(''):`<div class="empty-state">${icon('file')}<h3>${t('Вкладка пока пуста')}</h3><p>${t('Добавьте вымышленный пример или выберите локальный текстовый файл.')}</p></div>`}</div>
   ${notice?`<div class="files-notice ${error?'is-error':''}" role="${error?'alert':'status'}">${t(notice)}${detail?`<br>${t(detail)}`:''}</div>`:''}${busy?`<div class="files-busy" role="status">${t('Проверяем формат и целостность…')}</div>`:''}
   ${pendingRemoval?`<div class="files-confirm" role="group" aria-label="${t('Подтверждение удаления')}"><p>${t(pendingRemoval==='*'?'Очистить все файлы из памяти этой вкладки?':'Удалить выбранный файл из памяти вкладки?')}</p><div class="files-button-row"><button class="button danger" data-action="files-confirm-remove">${t('Подтвердить удаление')}</button><button class="button secondary" data-action="files-cancel-remove">${t('Отмена')}</button></div></div>`:''}
   </section></div>
   ${active?`<section class="panel files-preview"><div class="panel-head"><div><h2>${t('Текстовый просмотр')}</h2><p class="files-meta" data-no-i18n>${esc(active.name)}</p></div><div class="files-button-row"><button class="button primary" data-action="files-download" data-id="${active.id}" ${busy?'disabled':''}>${icon('download')}${t('Скачать файл')}</button><button class="button secondary" data-action="files-remove" data-id="${active.id}" ${busy?'disabled':''}>${t('Удалить')}</button></div></div><div class="files-hash"><span>SHA-256</span><code data-no-i18n>${esc(active.sha256)}</code></div><p class="files-preview-note">${t('Содержимое показывается как текст. Ссылки, разметка и код не исполняются.')}</p><pre class="files-content" tabindex="0" aria-label="${t('Содержимое учебного файла')}" data-no-i18n>${esc(active.text.slice(0,32000))}</pre>${active.text.length>32000?`<p class="files-preview-note">${t('Просмотр сокращён. При скачивании сохраняется весь проверенный файл.')}</p>`:''}</section>`:''}
   <div class="callout neutral">${icon('info')}<div>${t('Это локальный учебный обмен, а не защищённое облачное хранилище. Личный кабинет не ограничивает доступ к файлам этой вкладки.')}</div></div>`;
 }
 async function addInput(input){
  const result=await prepareLocalFile(input,{index:nextIndex,at:now()});
  if(!result.ok)return result;
  const added=addLocalFile(files,result.record);
  if(!added.ok)return added;
  files=added.files;selectedId=added.record.id;if(!added.duplicate)nextIndex++;
  return added;
 }
 async function loadFiles(fileList){
  if(busy)return;
  if(!declared){announce(FILE_ERRORS.declaration,true);return;}
  const incoming=Array.from(fileList||[]);
  if(!incoming.length)return;
  if(incoming.length>FILE_LIMITS.count){announce(FILE_ERRORS.count,true);return;}
  busy=true;pendingRemoval='';notice='';onChange();
  let added=0,duplicates=0,failed=0,lastError='';
  for(const file of incoming){
   try{
    if(file.size<1||file.size>FILE_LIMITS.fileBytes){failed++;lastError=FILE_ERRORS.size;continue;}
    const bytes=new Uint8Array(await file.arrayBuffer());
    const result=await addInput({name:file.name,bytes,declaredSynthetic:declared});
    if(!result.ok){failed++;lastError=result.error;}else if(result.duplicate)duplicates++;else added++;
   }catch{failed++;lastError=FILE_ERRORS.encoding;}
  }
  busy=false;
  if(failed){announce(added?'Часть файлов добавлена. Отклонённые файлы не сохранены.':'Файлы не добавлены.',true);detail=lastError;onChange();}
  else announce(added?'Файлы проверены и добавлены в память вкладки.':duplicates?'Повтор найден по SHA-256. Второй экземпляр не добавлен.':'Файлы не добавлены.');
 }
 async function downloadRecord(record){
  if(busy)return;
  busy=true;onChange();
  try{
   const checked=await verifyLocalFile(record);if(!checked.ok)throw Error(checked.error);
   const blob=new Blob([new Uint8Array(record.bytes)],{type:FILE_TYPES[record.extension]});
   if(await fileFingerprint(new Uint8Array(await blob.arrayBuffer()))!==record.sha256)throw Error(FILE_ERRORS.integrity);
   const url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=record.name;anchor.hidden=true;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
   busy=false;announce('Файл подготовлен и проверен. Проверьте скачивание в браузере.');
  }catch(cause){busy=false;announce(cause.message===FILE_ERRORS.integrity?FILE_ERRORS.integrity:FILE_ERRORS.hash,true);}
 }
 async function sampleAction(download,extension='json'){
  if(busy)return;
  if(download){const result=await prepareLocalFile(sampleLocalFile(extension),{index:nextIndex,at:now()});if(!result.ok){announce(result.error,true);return;}await downloadRecord(result.record);return;}
  busy=true;onChange();
  const result=await addInput(sampleLocalFile('json'));busy=false;
  announce(result.ok?(result.duplicate?'Повтор найден по SHA-256. Второй экземпляр не добавлен.':'Вымышленный пример добавлен в память вкладки.'):result.error,!result.ok);
 }
 function handleAction(action,id){
  if(!action?.startsWith('files-'))return false;
  if(busy)return true;
  if(action==='files-select'){selectedId=id;pendingRemoval='';onChange();}
  if(action==='files-download'){const record=files.find(file=>file.id===id);if(record)void downloadRecord(record);}
  if(action==='files-sample-add')void sampleAction(false).catch(()=>{busy=false;announce(FILE_ERRORS.hash,true);});
  if(action==='files-sample-download')void sampleAction(true,id).catch(()=>{busy=false;announce(FILE_ERRORS.hash,true);});
  if(action==='files-remove'){if(files.some(file=>file.id===id)){pendingRemoval=id;onChange();}}
  if(action==='files-clear'){if(files.length){pendingRemoval='*';onChange();}}
  if(action==='files-cancel-remove'){pendingRemoval='';onChange();}
  if(action==='files-confirm-remove'&&pendingRemoval){
   const target=pendingRemoval;
   files=target==='*'?[]:files.filter(file=>file.id!==target);pendingRemoval='';
   if(!files.some(file=>file.id===selectedId))selectedId=files[0]?.id||'';
   const verified=target==='*'?files.length===0:!files.some(file=>file.id===target);
   announce(verified?'Удаление из памяти вкладки проверено.':'Удаление не подтверждено.',!verified);
  }
  return true;
 }
 function handleChange(event){
  if(event.target.id==='files-synthetic'){declared=event.target.checked===true;return true;}
  if(event.target.id==='files-upload'){void loadFiles(event.target.files);return true;}
  return false;
 }
 function handleDrop(event){
  const zone=event.target?.closest?.('[data-files-dropzone]');if(!zone)return false;
  event.preventDefault();zone.classList.remove('dragging');void loadFiles(event.dataTransfer?.files);return true;
 }
 function handleDragover(event){const zone=event.target?.closest?.('[data-files-dropzone]');if(!zone)return false;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='copy';zone.classList.add('dragging');return true;}
 function handleDragleave(event){const zone=event.target?.closest?.('[data-files-dropzone]');if(!zone)return false;if(!zone.contains(event.relatedTarget))zone.classList.remove('dragging');return true;}
 return {render,handleAction,handleChange,handleDrop,handleDragover,handleDragleave,handleSubmit:()=>false};
}
