import {getProgressSummary,getOwnerOverview,recordProgressPass,recordReliabilitySuite} from './progress.mjs';
import {runReliabilitySuite} from './reliability.mjs';
import {translateText as t,agentLabel} from './i18n.mjs';

/** Static copy is exported so every supported locale can translate the same UI. */
export const RELIABILITY_LABELS = Object.freeze({
 title:'Надёжность и результат',
 lead:'Что изменилось, что подтверждено и какое решение нужно дальше.',
 boundary:'Учебные проходы и суммы синтетические. Airtable, Hermes Core и реальный расчёт оплаты не подключены.',
 owner:'Обзор владельца',
 source:'Источник: текущее локальное рабочее пространство.',
 fresh:'Представление соответствует подтверждённой локальной ревизии.',
 stale:'Представление устарело относительно локального хранилища.',
 unconfirmed:'Актуальность локальной ревизии не подтверждена.',
 nextDecision:'Следующее решение',
 nextStep:'Следующий шаг',
 lastConfirmation:'Последнее учебное подтверждение',
 noConfirmation:'Подтверждения текущей карточки нет.',
 reconcileDecision:'Проверить исход передачи',
 reconcileStep:'Найти подтверждение исходной операции и сверить задачу, ревизию и получателя.',
 preparedDecision:'Продолжить подготовленную передачу',
 preparedStep:'Сначала проверить журнал приёмки; затем продолжить ту же операцию без создания повтора.',
 blockedDecision:'Уточнить условие снятия блокировки',
 blockedStep:'Добавить проверяемое доказательство устранения причины.',
 noDeltaDecision:'Изменить гипотезу или остановить серию',
 noDeltaStep:'Продолжить при новых данных или полезной отдельной проверке.',
 contractDecision:'Уточнить контракт и входные данные',
 contractStep:'Проверить границы, разрешения и неизвестные сведения.',
 evidenceDecision:'Закрыть оставшиеся критерии',
 evidenceStep:'Связать критерии с доказательствами текущей ревизии.',
 reviewDecision:'Проверить результат текущей ревизии',
 reviewStep:'Зафиксировать отдельную учебную проверку и её основание.',
 continueDecision:'Продолжить разрешённый учебный шаг',
 continueStep:'Зафиксировать результат шага и оставшуюся неопределённость.',
 doneDecision:'Нового решения не требуется',
 doneStep:'Учебные условия завершения выполнены.',
 passTitle:'Записать учебный проход',
 passHint:'Первый проход задаёт базовый снимок. Далее сравниваются доказательства и прежние критерии; перефразирование не считается новым результатом.',
 unknownCost:'Стоимость неизвестна',
 measured:'Измерено в учебном сценарии',
 estimated:'Оценено в учебном сценарии',
 costSource:'Основание учебной суммы',
 manualSource:'Ручной ввод синтетического сценария',
 uncertainty:'Оставшаяся неопределённость: одна строка на пункт',
 holdThreshold:'Порог HOLD без новых данных',
 independent:'Полезная отдельная учебная проверка',
 independentHint:'Нужны отдельная роль, ссылка на текущее confirmed evidence и проверенный вопрос. Повтор той же роли и ссылки не снимает HOLD.',
 reviewer:'ID проверяющего',
 reference:'Ссылка на проверенное evidence',
 purpose:'Какой вопрос проверен',
 advanced:'Подробности прохода',
 newEvidence:'Новые источники evidence',
 closedCriteria:'Впервые закрытые критерии',
 acceptedResults:'Новые принятые результаты в журнале',
 costPerResult:'Учебная стоимость принятого результата',
 costHint:'Неизвестные суммы не заменяются нулём. Измерения и оценки показаны раздельно; при неполном или смешанном учёте итоговая стоимость неизвестна.',
 history:'Журнал изменений результата',
 noHistory:'Проходов ещё нет. Первый создаст базовый снимок.',
 baseline:'Базовый снимок; новизна ещё не оценивалась.',
 noDelta:'Проходы подряд без новых данных',
 remaining:'Осталось критериев',
 remainingUncertainty:'Оставшаяся неопределённость',
 suiteTitle:'Стенд отказов передачи',
 suiteHint:'Изолированный сценарий проверяет повтор, потерянный ответ, восстановление и синтетическую приёмку. Карточки реестра не исполняются.',
 suiteRun:'Запустить учебный стенд',
 suiteBound:'PASS относится только к перечисленным проверкам модели. Реальные агенты, доставка сообщений и публикация не проверены.',
 noSuite:'Сохранённого отчёта этого стенда ещё нет.',
 saved:'Учебный проход сохранён и перечитан.',
 suiteSaved:'Отчёт учебного стенда сохранён и перечитан.',
 rejected:'Запись не принята. Проверьте сумму, основание, ревизию и данные отдельной проверки.',
 baselineFirst:'Сначала сохраните базовый проход без отдельной проверки.',
 storageChanged:'Локальная ревизия изменилась или не подтверждена. Обновите представление перед записью.',
 suiteRejected:'Отчёт стенда не удалось подтвердить или сохранить.',
 unavailable:'Журнал результата не прошёл проверку. Изменения не внесены.',
 missingTask:'Для записи прохода нужна учебная задача.',
 projection:'Смотреть полный обзор',
 unknownEntries:'Проходы с неизвестной стоимостью',
 simulatedUsd:'USD · учебные значения',
 });

const COPY = Object.freeze({
 reconcile:['reconcileDecision','reconcileStep'],
 prepared:['preparedDecision','preparedStep'],
 blocked:['blockedDecision','blockedStep'],
 'no-delta':['noDeltaDecision','noDeltaStep'],
 contract:['contractDecision','contractStep'],
 evidence:['evidenceDecision','evidenceStep'],
 review:['reviewDecision','reviewStep'],
 continue:['continueDecision','continueStep'],
 done:['doneDecision','doneStep'],
});

/** Render-only read model plus explicit synthetic journal actions. No network. */
export function createReliabilityPanel({getState,change,now,uid,esc,icon,notify,getStorageStatus,openTask}) {
 let busy=false,focusTaskId='',renderedRevision=null,formDraft=null;
 const text=value=>esc(t(value));
 const label=key=>text(RELIABILITY_LABELS[key]);
 const mark=mode=>`<span class="reliability-mode mode-${esc(mode)}" data-no-i18n>${esc(mode)}</span>`;
 const status=()=>typeof getStorageStatus==='function' ? getStorageStatus() : {revision:null,confirmed:false};
 const money=value=>value === null || !Number.isFinite(value) ? `<span class="muted">${text('Неизвестно')}</span>` : `<span data-no-i18n>${esc(new Intl.NumberFormat(undefined,{maximumFractionDigits:6}).format(value))}</span>`;
 const value=(root,name)=>root?.querySelector(`[name="${name}"]`)?.value ?? '';
 const storageReady=()=>{const current=status();return current.confirmed === true && current.revision !== null && current.revision === renderedRevision && (current.authoritativeRevision ?? current.revision) === current.revision;};
 const sourceNote=()=>`<p class="reliability-note">${label('boundary')}</p>`;
 const draftValue=(name,fallback='')=>esc(formDraft?.[name] ?? fallback);
 function rememberForm(button) {
  const form=button.closest('[data-reliability-form]') || button.closest('[data-reliability-panel]')?.querySelector('[data-reliability-form]');
  if (!form) return;
  formDraft=Object.fromEntries(['taskId','costStatus','costUsd','costSource','holdThreshold','note','uncertainty','reviewerId','reference','purpose'].map(name=>[name,value(form,name)]));
  formDraft.independent=form.querySelector('[name="independent"]')?.checked===true;
 }
 function errorPanel() {return `<section class="reliability-error callout warning" role="alert">${label('unavailable')}</section>`;}

 function overviewHTML({compact=false}={}) {
  const storage=status();renderedRevision=storage.revision ?? null;
  const overview=getOwnerOverview(getState(),{now,storageStatus:storage,viewRevision:renderedRevision});
  const items=compact ? overview.items.slice(0,3) : overview.items;
  const freshness=overview.freshness==='current' ? 'fresh' : overview.freshness==='stale' ? 'stale' : 'unconfirmed';
  return `<section class="reliability-owner" aria-label="${label('owner')}"><div class="reliability-heading"><div><span class="eyebrow">${text('ATHENOS')}</span><h2>${label('owner')}</h2></div><span class="reliability-count">${text('Заблокированы')}: <b data-no-i18n>${esc(overview.blocked)}</b></span></div><p class="reliability-freshness freshness-${overview.freshness}">${icon(overview.freshness==='current'?'check':'alert')}<span>${label(freshness)}</span>${overview.viewRevision===null?'':`<code data-no-i18n>r${esc(overview.viewRevision)}</code>`}</p><p class="reliability-note">${label('source')}</p><div class="reliability-owner-list">${items.map(item=>{
    const [decision,step]=COPY[item.condition] || COPY.contract;
    return `<article class="reliability-owner-item ${item.blocked?'is-blocked':''}"><div class="reliability-owner-task"><button type="button" class="text-link" data-action="reliability-task" data-task-id="${esc(item.taskId)}"><span data-no-i18n>${esc(item.title)}</span></button><code data-no-i18n>${esc(item.taskId)} · r${esc(item.taskRevision)}</code></div><div><span class="reliability-label">${label('nextDecision')}</span><strong>${label(decision)}</strong>${item.reason?`<p data-no-i18n>${esc(item.reason)}</p>`:''}<p>${label(step)}</p>${item.pendingOperation?`<p><code data-no-i18n>${esc(item.pendingOperation.operationId)} · r${esc(item.pendingOperation.taskRevision)}</code></p>`:''}</div><dl><div><dt>${text('Ответственный')}</dt><dd data-no-i18n>${esc(agentLabel(item.responsible))}</dd></div><div><dt>${label('lastConfirmation')}</dt><dd>${item.lastConfirmation ? `<time data-no-i18n datetime="${esc(item.lastConfirmation.at)}">${esc(item.lastConfirmation.at.replace('.000Z','Z'))}</time><small data-no-i18n>${esc(item.lastConfirmation.reference)}</small>` : label('noConfirmation')}</dd></div><div><dt>${label('simulatedUsd')}</dt><dd class="reliability-task-cost"><span>${label('measured')}: ${money(item.costs.measured.usd)}</span><span>${label('estimated')}: ${money(item.costs.estimated.usd)}</span><small>${label('unknownEntries')}: <span data-no-i18n>${esc(item.costs.unknown)}</span></small></dd></div></dl></article>`;
  }).join('') || `<p class="reliability-note">${label('missingTask')}</p>`}</div>${compact?`<button type="button" class="button secondary" data-action="reliability-open">${label('projection')}${icon('chevron')}</button>`:''}</section>`;
 }

 function renderOverview() {try {return overviewHTML({compact:true});} catch {return errorPanel();}}
 function metric(title,content) {return `<div class="reliability-metric"><span>${label(title)}</span><strong>${content}</strong></div>`;}
 function costLabel(kind) {return kind==='measured'?label('measured'):kind==='estimated'?label('estimated'):label('unknownCost');}

 function formHTML(summary) {
  const tasks=getState().tasks;
  const selectedCost=formDraft?.costStatus ?? 'unknown';
  return `<section class="reliability-record"><div class="reliability-heading"><h2>${label('passTitle')}</h2>${mark('SYNTHETIC')}</div><p class="reliability-note">${label('passHint')}</p><div class="reliability-form" data-reliability-form><div class="reliability-input-row"><label>${text('Задача')}<select name="taskId" aria-label="${text('Задача')}">${tasks.map(task=>`<option value="${esc(task.task_id)}" data-revision="${esc(task.revision)}"${(formDraft?.taskId || focusTaskId)===task.task_id?' selected':''} data-no-i18n>${esc(task.task_id)} · r${esc(task.revision)} · ${esc(task.title)}</option>`).join('')}</select></label><label>${text('Тип данных')}<select name="costStatus">${[['unknown','unknownCost'],['estimated','estimated'],['measured','measured']].map(([value,key])=>`<option value="${value}"${selectedCost===value?' selected':''}>${label(key)}</option>`).join('')}</select></label><label>${label('simulatedUsd')}<input name="costUsd" type="number" min="0" max="1000000000" step="0.000001" inputmode="decimal" placeholder="—" value="${draftValue('costUsd')}"></label></div><details class="reliability-advanced"><summary>${label('advanced')}</summary><div class="reliability-input-row"><label>${label('costSource')}<input name="costSource" type="text" maxlength="2000" value="${draftValue('costSource',t(RELIABILITY_LABELS.manualSource))}"></label><label>${label('holdThreshold')}<input name="holdThreshold" type="number" min="1" max="20" step="1" value="${draftValue('holdThreshold',summary.holdThreshold)}"></label></div><label>${text('Комментарий')}<textarea name="note" rows="2" maxlength="4000">${draftValue('note')}</textarea></label><label>${label('uncertainty')}<textarea name="uncertainty" rows="2" maxlength="12000">${draftValue('uncertainty')}</textarea></label><label class="reliability-checkbox"><input name="independent" type="checkbox"${formDraft?.independent?' checked':''}>${label('independent')}</label><p class="reliability-note">${label('independentHint')}</p><div class="reliability-input-row"><label>${label('reviewer')}<input name="reviewerId" type="text" maxlength="300" value="${draftValue('reviewerId')}"></label><label>${label('reference')}<input name="reference" type="text" maxlength="2000" value="${draftValue('reference')}"></label></div><label>${label('purpose')}<input name="purpose" type="text" maxlength="2000" value="${draftValue('purpose')}"></label></details><div class="reliability-form-footer"><span class="reliability-note">${label('manualSource')}</span><button type="button" class="button primary" data-action="reliability-record"${tasks.length?'':' disabled'}>${icon('journal')}${label('passTitle')}</button></div></div></section>`;
 }

 function historyHTML(summary) {
  const rows=summary.passes.slice(-10).reverse();
  return `<section class="reliability-history"><h2>${label('history')}</h2>${rows.length?rows.map(pass=>{
    const assessment=pass.assessment,remaining=assessment.remainingCriteria.length;
    return `<details class="reliability-pass"><summary><code data-no-i18n>${esc(pass.taskId)} · r${esc(pass.taskRevision)}</code><time data-no-i18n>${esc(pass.at.replace('.000Z','Z'))}</time>${mark(assessment.mode)}</summary><div class="reliability-pass-body">${pass.baseline?`<p>${label('baseline')}</p>`:''}<dl class="reliability-delta"><div><dt>${label('newEvidence')}</dt><dd data-no-i18n>${esc(assessment.newEvidence.length)}</dd></div><div><dt>${label('closedCriteria')}</dt><dd data-no-i18n>${esc(assessment.closedCriteria.length)}</dd></div><div><dt>${label('noDelta')}</dt><dd data-no-i18n>${esc(assessment.noDeltaStreak)}</dd></div><div><dt>${label('remaining')}</dt><dd data-no-i18n>${esc(remaining)}</dd></div></dl>${assessment.newEvidence.length?`<ul class="reliability-references">${assessment.newEvidence.map(item=>`<li data-no-i18n>${esc(item.reference)}</li>`).join('')}</ul>`:''}${assessment.closedCriteria.length?`<p data-no-i18n>${esc(assessment.closedCriteria.join(', '))}</p>`:''}${remaining || pass.uncertainty.length || assessment.inputKnowledge!=='confirmed'?`<h3>${label('remainingUncertainty')}</h3>${assessment.inputKnowledge!=='confirmed'?`<p>${text('Подтверждённость входных данных')}: <span data-no-i18n>${esc(assessment.inputKnowledge)}</span></p>`:''}<ul>${assessment.remainingCriteria.map(item=>`<li data-no-i18n>${esc(item.criterionId)}: ${esc(item.text)}</li>`).join('')}${pass.uncertainty.map(item=>`<li data-no-i18n>${esc(item)}</li>`).join('')}</ul>`:''}${pass.note?`<p class="reliability-preline" data-no-i18n>${esc(pass.note)}</p>`:''}<p>${costLabel(pass.cost.status)}: ${money(pass.cost.usd)} <span data-no-i18n>USD</span></p><p class="reliability-note" data-no-i18n>${esc(pass.source)}</p></div></details>`;
  }).join(''):`<p class="reliability-note">${label('noHistory')}</p>`}</section>`;
 }

 function suiteHTML(report) {
  return `<section class="reliability-suite"><div class="reliability-heading"><h2>${label('suiteTitle')}</h2><button type="button" class="button secondary" data-action="reliability-suite">${icon('flask')}${label('suiteRun')}</button></div><p class="reliability-note">${label('suiteHint')}</p>${report?`<div class="reliability-suite-summary">${mark(report.failed===0?'PASS':'FAIL')}<strong data-no-i18n>${esc(report.passed)} / ${esc(report.total)}</strong><time data-no-i18n>${esc(report.at.replace('.000Z','Z'))}</time></div><p class="reliability-note">${label('suiteBound')}</p><ol class="reliability-scenario">${report.scenario.map(item=>`<li>${mark(item.status)}<div><code data-no-i18n>${esc(item.step)}</code><p data-no-i18n>${esc(item.detail)}</p></div></li>`).join('')}</ol><details class="reliability-advanced"><summary>${text('Проверки')}</summary><div class="reliability-checks">${report.cases.map(item=>`<div>${mark(item.pass?'PASS':'FAIL')}<span data-no-i18n>${esc(item.name)}</span><small data-no-i18n>${esc(item.detail)}</small></div>`).join('')}</div></details>`:`<p class="reliability-note">${label('noSuite')}</p>`}</section>`;
 }

 function render() {
  try {
    const summary=getProgressSummary(getState());
    return `<div class="reliability-page" data-reliability-panel><header class="reliability-header"><div class="eyebrow">${text('ATHENOS')} · ${text('SYNTHETIC')}</div><h1>${label('title')}</h1><p>${label('lead')}</p>${sourceNote()}</header><div class="reliability-metrics">${metric('newEvidence',esc(summary.newEvidence))}${metric('closedCriteria',esc(summary.closedCriteria))}${metric('acceptedResults',esc(summary.acceptedResults))}${metric('costPerResult',money(summary.costs.perAcceptedResult.usd))}</div><div class="reliability-cost-summary"><span>${label('measured')}: ${money(summary.costs.measured.usd)} <span data-no-i18n>USD</span></span><span>${label('estimated')}: ${money(summary.costs.estimated.usd)} <span data-no-i18n>USD</span></span><span>${label('unknownEntries')}: <b data-no-i18n>${esc(summary.costs.unknown)}</b></span></div><p class="reliability-note">${label('costHint')}</p>${overviewHTML()}<div class="reliability-workbench">${formHTML(summary)}${suiteHTML(summary.latestSuite)}</div>${historyHTML(summary)}</div>`;
  } catch {return errorPanel();}
 }

 async function handleAction(button) {
  const action=button?.dataset?.action;
  if (!['reliability-record','reliability-suite','reliability-task','reliability-open'].includes(action)) return false;
  if (action==='reliability-task') {const taskId=button.dataset.taskId;if(getState().tasks.some(task=>task.task_id===taskId))openTask(taskId);return true;}
  // Root navigation handles reliability-open, leaving this module independent.
  if (action==='reliability-open') return false;
  if (busy) return true;
  if (!storageReady()) {notify(t(RELIABILITY_LABELS.storageChanged),true);return true;}
  rememberForm(button);
  busy=true;button.disabled=true;
  try {
    const revision=status().revision;
    if (action==='reliability-record') {
      const form=button.closest('[data-reliability-form]');
      const taskId=value(form,'taskId'),select=form?.querySelector('[name="taskId"]');
      const selected=select?.selectedOptions?.[0],expectedTaskRevision=Number(selected?.dataset?.revision);
      const costStatus=value(form,'costStatus'),rawCost=value(form,'costUsd').trim();
      const independent=form?.querySelector('[name="independent"]')?.checked === true;
      const current=getState(),hasBaseline=current.progress?.passes?.some(pass=>pass.taskId===taskId && pass.taskRevision===expectedTaskRevision);
      if (independent && !hasBaseline) {notify(t(RELIABILITY_LABELS.baselineFirst),true);return true;}
      if (!Number.isSafeInteger(expectedTaskRevision) || !['unknown','estimated','measured'].includes(costStatus) || costStatus==='unknown' && rawCost!=='' || costStatus!=='unknown' && rawCost==='') throw new TypeError('PROGRESS_FORM_INVALID');
      focusTaskId=taskId;
      const input={taskId,expectedTaskRevision,source:RELIABILITY_LABELS.manualSource,note:value(form,'note'),uncertainty:value(form,'uncertainty').split(/\r?\n/u).map(item=>item.trim()).filter(Boolean),cost:{status:costStatus,usd:costStatus==='unknown'?null:Number(rawCost),source:value(form,'costSource'),provenance:'synthetic'},independentCheck:independent?{reviewerId:value(form,'reviewerId'),reference:value(form,'reference'),purpose:value(form,'purpose'),completed:true,useful:true}:null};
      const threshold=Number(value(form,'holdThreshold'));
      await change(workspace=>recordProgressPass(workspace,input,{now,uid,workspaceRevision:revision,holdThreshold:threshold}).workspace,t(RELIABILITY_LABELS.saved));
    } else {
      const report=await runReliabilitySuite(getState(),{now,uid});
      if (!storageReady()) {notify(t(RELIABILITY_LABELS.storageChanged),true);return true;}
      await change(workspace=>recordReliabilitySuite(workspace,report,{now,uid,workspaceRevision:revision}).workspace,t(RELIABILITY_LABELS.suiteSaved));
    }
  } catch {notify(t(RELIABILITY_LABELS[action==='reliability-suite'?'suiteRejected':'rejected']),true);}
  finally {busy=false;button.disabled=false;}
  return true;
 }
 return {render,renderOverview,handleAction};
}
