/*
 * Progress is a journal of explicitly entered synthetic observations.
 * No provider billing, external execution, receipt authentication or persistence.
 * Derived decisions are always recomputed; imported totals are never trusted.
 */
import {validateTask, escapeMarkdownText} from './core.mjs';
import {criteriaSummary} from './insights.mjs';
import {inspectGuardianTask} from './guardian.mjs';
import {verifyTransitionReceipt} from './reliability.mjs';

export const PROGRESS_LIMITS = Object.freeze({passes:500, suiteRuns:50, checks:200, uncertainty:20});
const plain = x => Boolean(x && typeof x === 'object' && !Array.isArray(x) && [Object.prototype, null].includes(Object.getPrototypeOf(x)));
const nonempty = (x, max=2000) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
const string = (x, max=2000) => typeof x === 'string' && x.length <= max;
const id = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(x);
const revision = x => Number.isSafeInteger(x) && x >= 1 && x <= 1000000;
const storageRevision = x => x === null || Number.isSafeInteger(x) && x >= 0;
const date = x => typeof x === 'string' && /^2030-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(x) && Number.isFinite(Date.parse(x)) && new Date(x).getUTCFullYear() === 2030 && Date.parse(x) <= Date.parse('2030-12-31T23:59:59.000Z');
const copy = x => JSON.parse(JSON.stringify(x));
const normalize = x => String(x).normalize('NFKC').trim().replace(/\s+/gu, ' ');
const role = x => normalize(x).toLowerCase();
const unique = xs => new Set(xs).size === xs.length;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const keys = (value, allowed) => plain(value) && Object.keys(value).every(key => allowed.includes(key));
const TASK_FIELDS = ['task_id','title','source_agent','target_agent','scope','status','knowledge','synthetic','revision','priority','allowed_actions','blocked_actions','requested_action','attachments','evidence','acceptance_criteria','result','block_reason','review','created_at','updated_at'];
const empty = () => ({schemaVersion:1, settings:{holdThreshold:2}, passes:[], suiteRuns:[]});
const fail = code => {throw new TypeError(code);};

function snapshotValid(task) {
  if (!keys(task, TASK_FIELDS) || !date(task.created_at) || !date(task.updated_at)) return false;
  const validation = validateTask(task, {tasks:[task], handoffs:[]});
  return ['schema','allowlist','denylist','requested_action','sandbox'].every(id=>validation.checks.find(check=>check.id===id)?.pass===true) && task.synthetic === true && task.evidence.every(item => item.kind === 'synthetic');
}

/** Includes evidence/criteria as they were; prose changes do not imply novelty. */
export function captureProgressSnapshot(task) {
  const snapshot = Object.fromEntries(TASK_FIELDS.map(key => [key, copy(task?.[key] ?? null)]));
  if (!snapshotValid(snapshot)) fail('PROGRESS_INVALID_TASK');
  return snapshot;
}

function confirmedSources(task) {
  const sources = new Map();
  for (const item of task.evidence) {
    if (item.kind !== 'synthetic' || item.revision !== task.revision || item.knowledge !== 'confirmed') continue;
    const reference = normalize(item.reference);
    if (!sources.has(reference)) sources.set(reference, []);
    sources.get(reference).push(item.evidence_id);
  }
  return sources;
}
const accepted = task => task.status === 'completed' && inspectGuardianTask(task, {tasks:[task],handoffs:[]}).completion_verdict === 'PASS';
const doneCriteria = task => new Set(criteriaSummary(task).items.filter(item => item.done).map(item => item.criterion_id));

export function evidenceDelta(before, after) {
  if (!snapshotValid(before) || !snapshotValid(after) || before.task_id !== after.task_id || before.revision !== after.revision) fail('PROGRESS_SNAPSHOT_CONTEXT');
  const oldSources = confirmedSources(before), newSources = confirmedSources(after);
  const oldCriteria = new Map(before.acceptance_criteria.map(item => [item.criterion_id,item]));
  const newCriteria = new Map(after.acceptance_criteria.map(item => [item.criterion_id,item]));
  const oldDone = doneCriteria(before), newDone = doneCriteria(after);
  const unchangedDefinition = criterionId => oldCriteria.has(criterionId) && newCriteria.has(criterionId) && normalize(oldCriteria.get(criterionId).text) === normalize(newCriteria.get(criterionId).text);
  return {
    addedEvidence:[...newSources].filter(([reference]) => !oldSources.has(reference)).map(([reference,evidenceIds]) => ({reference,evidenceIds})),
    removedEvidence:[...oldSources.keys()].filter(reference => !newSources.has(reference)),
    closedCriteria:[...newDone].filter(criterionId => !oldDone.has(criterionId) && unchangedDefinition(criterionId)),
    reopenedCriteria:[...oldDone].filter(criterionId => !newDone.has(criterionId)),
    addedCriteria:[...newCriteria.keys()].filter(criterionId => !oldCriteria.has(criterionId)),
    changedCriteria:[...newCriteria.keys()].filter(criterionId => oldCriteria.has(criterionId) && !unchangedDefinition(criterionId)),
    acceptedResult:!accepted(before) && accepted(after),
  };
}

function validCheck(check, task) {
  if (check === null) return true;
  return keys(check,['reviewerId','reference','purpose','completed','useful']) && nonempty(check.reviewerId,300) && nonempty(check.reference,2000) && nonempty(check.purpose,2000) && check.completed === true && check.useful === true
    && ![role(task.source_agent),role(task.target_agent)].includes(role(check.reviewerId)) && confirmedSources(task).has(normalize(check.reference));
}
const checkKey = check => check ? role(check.reviewerId)+'\u0000'+normalize(check.reference) : '';
function validCost(cost) {
  return keys(cost,['status','usd','source','provenance']) && cost.provenance === 'synthetic' && ['measured','estimated','unknown'].includes(cost.status) && string(cost.source,2000)
    && (cost.status === 'unknown' ? cost.usd === null : typeof cost.usd === 'number' && Number.isFinite(cost.usd) && cost.usd >= 0 && cost.usd <= 1e9 && nonempty(cost.source,2000));
}
function validReport(report) {
  if (!keys(report,['runId','at','workspaceRevision','synthetic','boundary','total','passed','failed','cases','scenario']) || !id(report.runId) || !date(report.at) || !storageRevision(report.workspaceRevision) || report.synthetic !== true || report.boundary !== 'simulation-only') return false;
  if (!Number.isSafeInteger(report.total) || report.total < 1 || report.total > PROGRESS_LIMITS.checks || !Number.isSafeInteger(report.passed) || report.passed < 0 || !Number.isSafeInteger(report.failed) || report.failed < 0 || report.passed + report.failed !== report.total || !Array.isArray(report.cases) || report.cases.length !== report.total || !unique(report.cases.map(item => item?.id))) return false;
  if (report.cases.some(item => !keys(item,['id','name','category','expected','actual','pass','detail']) || !id(item.id) || !nonempty(item.name,1000) || !['positive','negative'].includes(item.category) || !nonempty(item.expected,1000) || !nonempty(item.actual,1000) || typeof item.pass !== 'boolean' || item.pass !== (item.expected === item.actual) || !string(item.detail,12000))) return false;
  if (report.cases.filter(item => item.pass).length !== report.passed) return false;
  return Array.isArray(report.scenario) && report.scenario.length >= 1 && report.scenario.length <= 30 && unique(report.scenario.map(item=>item?.step)) && report.scenario.every(item => keys(item,['step','status','detail']) && nonempty(item.step,1000) && ['PASS','HOLD','FAIL'].includes(item.status) && string(item.detail,12000));
}

/** Optional extension; validation never corrects, imports or writes a record. */
export function validateProgress(workspace) {
  const errors = [];
  try {
    if (!plain(workspace)) return {ok:false,errors:['progress: workspace должен быть объектом.']};
    if (!Object.hasOwn(workspace,'progress')) return {ok:true,errors:[]};
    const progress = workspace.progress;
    if (!keys(progress,['schemaVersion','settings','passes','suiteRuns']) || progress.schemaVersion !== 1 || !keys(progress.settings,['holdThreshold']) || !Number.isSafeInteger(progress.settings.holdThreshold) || progress.settings.holdThreshold < 1 || progress.settings.holdThreshold > 20 || !Array.isArray(progress.passes) || progress.passes.length > PROGRESS_LIMITS.passes || !Array.isArray(progress.suiteRuns) || progress.suiteRuns.length > PROGRESS_LIMITS.suiteRuns) return {ok:false,errors:['progress: некорректная схема или превышен лимит журнала.']};
    const tasks = new Map((workspace.tasks || []).map(task => [task.task_id,task]));
    const previous = new Map(); let latestAt = -Infinity;
    if (!unique(progress.passes.map(pass => pass?.passId))) errors.push('progress: повторяется passId.');
    for (const pass of progress.passes) {
      if (!keys(pass,['passId','taskId','taskRevision','at','workspaceRevision','provenance','inputKind','source','note','baseline','before','after','uncertainty','cost','independentCheck']) || !id(pass.passId) || !id(pass.taskId) || !revision(pass.taskRevision) || !date(pass.at) || !storageRevision(pass.workspaceRevision) || pass.provenance !== 'synthetic' || pass.inputKind !== 'manual-synthetic' || !nonempty(pass.source,2000) || !string(pass.note,4000) || typeof pass.baseline !== 'boolean' || !snapshotValid(pass.before) || !snapshotValid(pass.after) || !Array.isArray(pass.uncertainty) || pass.uncertainty.length > PROGRESS_LIMITS.uncertainty || pass.uncertainty.some(item => !nonempty(item,2000)) || !validCost(pass.cost) || !validCheck(pass.independentCheck,pass.after)) {errors.push('progress: некорректный учебный проход.');continue;}
      const task = tasks.get(pass.taskId), key = pass.taskId+':'+pass.taskRevision, prior = previous.get(key);
      if (!task || pass.taskRevision > task.revision || pass.before.task_id !== pass.taskId || pass.after.task_id !== pass.taskId || pass.before.revision !== pass.taskRevision || pass.after.revision !== pass.taskRevision) errors.push('progress: проход не связан с существующей ревизией задачи.');
      if (Date.parse(pass.at) < latestAt || Date.parse(pass.at) < Date.parse(pass.after.updated_at) || Date.parse(pass.at) < Date.parse(pass.before.updated_at)) errors.push('progress: нарушен порядок виртуальных дат.');
      if (prior ? pass.baseline || !same(pass.before,prior.after) : !pass.baseline || !same(pass.before,pass.after)) errors.push('progress: снимок до прохода не совпадает с предыдущей записью.');
      if (pass.baseline && pass.independentCheck !== null) errors.push('progress: базовый снимок не является независимой проверкой.');
      previous.set(key,pass); latestAt = Date.parse(pass.at);
    }
    if (!unique(progress.suiteRuns.map(run => run?.runId))) errors.push('progress: повторяется runId.');
    latestAt = -Infinity;
    for (const report of progress.suiteRuns) {
      if (!validReport(report)) errors.push('progress: некорректный отчёт учебного стенда.');
      else if (Date.parse(report.at) < latestAt) errors.push('progress: нарушен порядок отчётов стенда.');
      latestAt = Date.parse(report.at);
    }
  } catch {errors.push('progress: данные не удалось проверить.');}
  return {ok:errors.length === 0,errors:errors.slice(0,30)};
}

export function normalizeProgress(workspace) {
  const validation = validateProgress(workspace);
  if (!validation.ok) fail('PROGRESS_INVALID_JOURNAL');
  return workspace.progress ? copy(workspace.progress) : empty();
}

function assessSeries(passes, threshold) {
  const seenEvidence = new Set(), seenClosed = new Set(), seenChecks = new Set();
  let noDeltaStreak = 0, seenAccepted = false;
  return passes.map(pass => {
    const delta = evidenceDelta(pass.before,pass.after);
    const newEvidence = pass.baseline ? [] : delta.addedEvidence.filter(item => !seenEvidence.has(item.reference));
    const closedCriteria = pass.baseline ? [] : delta.closedCriteria.filter(item => !seenClosed.has(item));
    const acceptedResult = !pass.baseline && delta.acceptedResult && !seenAccepted;
    const usefulIndependentCheck = !pass.baseline && pass.independentCheck !== null && !seenChecks.has(checkKey(pass.independentCheck));
    const materialDelta = newEvidence.length > 0 || closedCriteria.length > 0 || acceptedResult;
    if (pass.baseline || materialDelta || usefulIndependentCheck) noDeltaStreak = 0; else noDeltaStreak += 1;
    for (const reference of confirmedSources(pass.after).keys()) seenEvidence.add(reference);
    for (const criterionId of doneCriteria(pass.after)) seenClosed.add(criterionId);
    if (pass.independentCheck) seenChecks.add(checkKey(pass.independentCheck));
    seenAccepted ||= accepted(pass.after);
    const mode = accepted(pass.after) ? 'DONE' : pass.after.status === 'blocked' || noDeltaStreak >= threshold ? 'HOLD' : materialDelta ? 'ACTIVATE' : 'STABILIZE';
    const remainingCriteria=criteriaSummary(pass.after).items.filter(item=>!item.done).map(item=>({criterionId:item.criterion_id,text:item.text}));
    return {passId:pass.passId,delta,newEvidence,closedCriteria,acceptedResult,usefulIndependentCheck,materialDelta,noDeltaStreak,mode,baseline:pass.baseline,remainingCriteria,inputKnowledge:pass.after.knowledge};
  });
}

/** First record anchors a baseline; later records compare with its saved history. */
export function recordProgressPass(workspace,input,{now,uid,workspaceRevision=null,holdThreshold}={}) {
  if (workspace?.public_demo !== true || workspace?.mode !== 'design-only') fail('PROGRESS_SYNTHETIC_ONLY');
  const progress = normalizeProgress(workspace);
  if (progress.passes.length >= PROGRESS_LIMITS.passes) fail('PROGRESS_JOURNAL_FULL');
  if (holdThreshold !== undefined) progress.settings.holdThreshold = holdThreshold;
  const task = workspace.tasks.find(task => task.task_id === input?.taskId);
  if (!task || input.expectedTaskRevision !== undefined && task.revision !== input.expectedTaskRevision) fail('PROGRESS_TASK_CHANGED');
  const after = captureProgressSnapshot(task);
  const history = progress.passes.filter(pass => pass.taskId === task.task_id && pass.taskRevision === task.revision);
  const before = history.length ? copy(history.at(-1).after) : copy(after);
  const at = typeof now === 'function' ? now() : now;
  const passId = typeof uid === 'function' ? uid('PROGRESS') : input.passId;
  const cost = input.cost === undefined ? {status:'unknown',usd:null,source:'',provenance:'synthetic'} : copy(input.cost);
  const pass = {passId,taskId:task.task_id,taskRevision:task.revision,at,workspaceRevision,provenance:'synthetic',inputKind:'manual-synthetic',source:input.source,note:input.note ?? '',baseline:history.length === 0,before,after,uncertainty:copy(input.uncertainty ?? []),cost,independentCheck:copy(input.independentCheck ?? null)};
  progress.passes.push(pass);
  const next = {...workspace,progress};
  const validation = validateProgress(next);
  if (!validation.ok) fail('PROGRESS_RECORD_REJECTED');
  return {workspace:next,pass:copy(pass),assessment:assessSeries([...history,pass],progress.settings.holdThreshold).at(-1)};
}

export function recordReliabilitySuite(workspace,report,{now,uid,workspaceRevision=null}={}) {
  if (workspace?.public_demo !== true || workspace?.mode !== 'design-only') fail('PROGRESS_SYNTHETIC_ONLY');
  const progress = normalizeProgress(workspace);
  if (progress.suiteRuns.length >= PROGRESS_LIMITS.suiteRuns) fail('PROGRESS_SUITE_JOURNAL_FULL');
  if (!plain(report) || report.synthetic !== true || report.boundary !== 'simulation-only') fail('PROGRESS_SUITE_BOUNDARY');
  const run = {runId:typeof uid === 'function' ? uid('RELIABILITY') : undefined,at:typeof now === 'function' ? now() : now,workspaceRevision,synthetic:true,boundary:'simulation-only',total:report.total,passed:report.passed,failed:report.failed,cases:copy(report.cases),scenario:copy(report.scenario)};
  if (!validReport(run)) fail('PROGRESS_INVALID_SUITE');
  progress.suiteRuns.push(run);
  const next = {...workspace,progress};
  if (!validateProgress(next).ok) fail('PROGRESS_SUITE_REJECTED');
  return {workspace:next,report:copy(run)};
}

function costSummary(passes,acceptedResults) {
  const parts = status => {const rows=passes.filter(pass => pass.cost.status === status);return {entries:rows.length,usd:rows.length ? rows.reduce((sum,pass) => sum+pass.cost.usd,0) : null};};
  const measured=parts('measured'),estimated=parts('estimated'),unknown=passes.filter(pass => pass.cost.status === 'unknown').length;
  const homogeneous = passes.length > 0 && unknown === 0 && (measured.entries === passes.length || estimated.entries === passes.length);
  return {provenance:'synthetic',measured,estimated,unknown,totalUsd:homogeneous ? measured.usd ?? estimated.usd : null,
    perAcceptedResult:{status:!acceptedResults ? 'no-result' : !passes.length || unknown ? 'unknown' : !homogeneous ? 'mixed-basis' : measured.entries ? 'measured' : 'estimated',usd:acceptedResults && homogeneous ? (measured.usd ?? estimated.usd)/acceptedResults : null}};
}

export function getProgressSummary(workspace) {
  const progress = normalizeProgress(workspace),series = new Map();
  for (const pass of progress.passes) {const key=pass.taskId+':'+pass.taskRevision;if (!series.has(key)) series.set(key,[]);series.get(key).push(pass);}
  const assessments = [...series.values()].flatMap(rows => assessSeries(rows,progress.settings.holdThreshold));
  const byId = new Map(assessments.map(item => [item.passId,item]));
  const acceptedResults = assessments.filter(item => item.acceptedResult).length;
  return {provenance:'synthetic',holdThreshold:progress.settings.holdThreshold,passes:progress.passes.map(pass => ({...copy(pass),assessment:byId.get(pass.passId)})),acceptedResults,
    newEvidence:assessments.reduce((sum,item) => sum+item.newEvidence.length,0),closedCriteria:assessments.reduce((sum,item) => sum+item.closedCriteria.length,0),costs:costSummary(progress.passes,acceptedResults),latestSuite:progress.suiteRuns.length ? copy(progress.suiteRuns.at(-1)) : null};
}

/** Read model of the current workspace, not a second editable registry. */
export function getOwnerOverview(workspace,{now,storageStatus={},viewRevision=storageStatus?.revision ?? null}={}) {
  const at = typeof now === 'function' ? now() : now;
  if (!date(at)) fail('PROGRESS_VIRTUAL_TIME_REQUIRED');
  const summary = getProgressSummary(workspace),authoritativeRevision=storageStatus?.authoritativeRevision ?? storageStatus?.revision ?? null;
  const knownRevisions=storageRevision(viewRevision) && viewRevision!==null && storageRevision(authoritativeRevision) && authoritativeRevision!==null;
  const freshness=storageStatus.stale===true || knownRevisions && viewRevision!==authoritativeRevision ? 'stale' : knownRevisions && storageStatus.confirmed===true ? 'current' : 'unknown';
  const items = workspace.tasks.map(task => {
    const taskPasses=summary.passes.filter(pass=>pass.taskId===task.task_id);
    const costs=costSummary(taskPasses,taskPasses.filter(pass=>pass.assessment.acceptedResult).length);
    const latest = summary.passes.filter(pass => pass.taskId === task.task_id && pass.taskRevision === task.revision).at(-1) ?? null;
    const inspection = inspectGuardianTask(task,{tasks:workspace.tasks,handoffs:workspace.handoffs || []}),criteria = criteriaSummary(task);
    const snapshot=captureProgressSnapshot(task),unrecorded=latest ? evidenceDelta(latest.after,snapshot) : null;
    const observed=summary.passes.filter(pass=>pass.taskId===task.task_id && pass.taskRevision===task.revision);
    const knownSources=new Set(observed.flatMap(pass=>[...confirmedSources(pass.after).keys()])),knownCriteria=new Set(observed.flatMap(pass=>[...doneCriteria(pass.after)]));
    const unrecordedProgress=unrecorded && (unrecorded.addedEvidence.some(item=>!knownSources.has(item.reference)) || unrecorded.closedCriteria.some(item=>!knownCriteria.has(item)) || unrecorded.acceptedResult);
    const hold = latest?.assessment.mode === 'HOLD' && !unrecordedProgress && !accepted(task);
    const closed = task.status === 'completed' && inspection.completion_verdict === 'PASS';
    const pendingOperations=(workspace.reliability?.operations || []).filter(operation=>operation.task_id===task.task_id && ['prepared','unknown'].includes(operation.state));
    const pendingOperation=pendingOperations.find(operation=>operation.state==='unknown') || pendingOperations[0] || null;
    let condition='continue',responsible=task.target_agent;
    if (pendingOperation) condition=pendingOperation.state==='unknown'?'reconcile':'prepared';
    else if (task.status === 'blocked') {condition='blocked';responsible=task.source_agent;}
    else if (hold) {condition='no-delta';responsible=task.source_agent;}
    else if (inspection.packet_verdict !== 'PASS' || task.status === 'inbox') {condition='contract';responsible=task.source_agent;}
    else if (task.status === 'review') {condition=criteria.pending > 0 ? 'evidence' : 'review';responsible=criteria.pending > 0 ? task.target_agent : task.review.reviewer_id;}
    else if (closed) condition='done';
    const uncertainty = [...(task.knowledge === 'confirmed' ? [] : ['input-'+task.knowledge]),...criteria.items.filter(item => !item.done).map(item => item.criterion_id),...(latest?.uncertainty || [])];
    // Virtual timestamps can tie. The validated source-event chain, rather
    // than import order of the receipts array, defines the latest transition.
    const sourceOrder=new Map((workspace.events || []).map((event,index)=>[event.event_id,index]));
    const receipts = (workspace.reliability?.receipts || []).filter(receipt => receipt.task_id === task.task_id && receipt.revision === task.revision && receipt.to_status === task.status && verifyTransitionReceipt(workspace,receipt,{taskId:task.task_id,revision:task.revision,targetId:task.target_agent,toStatus:task.status}).ok).sort((a,b) => sourceOrder.get(a.source_id)-sourceOrder.get(b.source_id));
    const lastReceipt = receipts.at(-1);
    const lastCheck = summary.passes.filter(pass => pass.taskId === task.task_id && pass.taskRevision === task.revision && pass.assessment.usefulIndependentCheck && same(pass.after,captureProgressSnapshot(task))).at(-1);
    return {taskId:task.task_id,title:task.title,taskRevision:task.revision,status:task.status,condition,responsible,blocked:task.status === 'blocked' || hold || pendingOperation!==null,reason:task.status === 'blocked' ? task.block_reason : '',criteria:{done:criteria.done,total:criteria.total},uncertainty,costs,
      pendingOperation:pendingOperation ? {operationId:pendingOperation.operation_id,taskRevision:pendingOperation.revision,state:pendingOperation.state} : null,
      lastConfirmation:lastReceipt ? {at:lastReceipt.observed_at,reference:lastReceipt.receipt_id,provenance:'synthetic',current:true,kind:'transition-receipt'} : lastCheck ? {at:lastCheck.at,reference:lastCheck.independentCheck.reference,provenance:'synthetic',current:true,kind:'manual-check'} : null,
      lastPass:latest ? {at:latest.at,passId:latest.passId,mode:latest.assessment.mode,current:same(latest.after,captureProgressSnapshot(task))} : null};
  });
  const order={reconcile:0,prepared:1,blocked:2,'no-delta':3,contract:4,evidence:5,review:6,continue:7,done:8};
  items.sort((a,b) => order[a.condition]-order[b.condition] || a.taskId.localeCompare(b.taskId));
  return {at,provenance:'synthetic',source:'local-workspace',viewRevision,authoritativeRevision,freshness,items,blocked:items.filter(item => item.blocked).length,externalConnections:{airtable:'not-connected',hermesCore:'not-connected'}};
}

export function progressSpecification(workspace) {
  const summary=getProgressSummary(workspace),md=value=>escapeMarkdownText(value ?? 'unknown');
  const lines=['','## Надёжность и результат','','Все проходы, проверки и суммы — синтетические записи учебной модели. Реальные счета провайдера, Airtable и Hermes Core не подключены.','',
    'Новизна определяется по подтверждённым ссылкам evidence и закрытию прежних критериев. Перефразирование, переименование evidence и повтор ранее учтённого результата новизной не являются. Отсутствие данных о стоимости сохраняется как unknown.','',
    '| Проход | Задача / ревизия | Режим | Новое evidence | Закрытые критерии | Тип суммы | USD |','| --- | --- | --- | --- | --- | --- | --- |',
    ...summary.passes.map(pass=>`| ${md(pass.passId)} | ${md(pass.taskId)} / ${pass.taskRevision} | ${pass.assessment.mode} | ${pass.assessment.newEvidence.length} | ${pass.assessment.closedCriteria.length} | ${pass.cost.status} | ${md(pass.cost.usd)} |`),
    '',`Новых принятых результатов в журнале: ${summary.acceptedResults}. Порог HOLD: ${summary.holdThreshold} последовательных прохода без новых данных после базового снимка.`,
    '',`Учебная стоимость принятого результата: ${md(summary.costs.perAcceptedResult.usd)} USD (${summary.costs.perAcceptedResult.status}).`,
    '', 'Записи проходов и снимки до/после сохранены в progress экспортируемого workspace. Успех синтетического стенда не является подтверждением внешнего исполнения или независимой аттестацией.',''];
  return lines.join('\n');
}
