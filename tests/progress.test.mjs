import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState} from '../dist/seed.mjs';
import {runReliabilitySuite,runAcceptanceScenario,prepareStatusTransition,validateReliability,prepareOperation,markOperationUnknown} from '../dist/reliability.mjs';
import {captureProgressSnapshot,evidenceDelta,validateProgress,normalizeProgress,recordProgressPass,recordReliabilitySuite,getProgressSummary,getOwnerOverview,progressSpecification} from '../dist/progress.mjs';

const AT='2030-02-01T12:00:00.000Z';
const TASK='HND-004';
const base=()=>createInitialState();
const cost=(status='unknown',usd=null)=>({status,usd,source:status==='unknown'?'':'fixture:synthetic-cost',provenance:'synthetic'});
const options=(id='PASS-1',extra={})=>({now:AT,uid:()=>id,workspaceRevision:7,...extra});
const enter=(state,id,extra={},opts={})=>recordProgressPass(state,{taskId:TASK,source:'Explicit manual synthetic test input',...extra},options(id,opts));
const task=state=>state.tasks.find(item=>item.task_id===TASK);
const addEvidence=(state,reference='fixture:new-source',evidenceId='PROGRESS-EVIDENCE')=>{
 task(state).evidence.push({evidence_id:evidenceId,summary:'Synthetic observation',reference,revision:task(state).revision,kind:'synthetic',knowledge:'confirmed'});
 return evidenceId;
};
const markCriterion=(state,evidenceId,index=0)=>Object.assign(task(state).acceptance_criteria[index],{met:true,evidence_ids:[evidenceId]});

test('optional progress validation and summary never mutate a legacy synthetic workspace',()=>{
 const state=base(),before=JSON.stringify(state);
 assert.deepEqual(validateProgress(state),{ok:true,errors:[]});
 const normalized=normalizeProgress(state),summary=getProgressSummary(state);
 assert.equal(normalized.settings.holdThreshold,2);assert.equal(summary.passes.length,0);
 assert.equal(summary.costs.totalUsd,null);assert.equal(summary.costs.measured.usd,null);assert.equal(summary.costs.estimated.usd,null);
 assert.equal(summary.costs.perAcceptedResult.usd,null);assert.equal(JSON.stringify(state),before);
});

test('first pass is a baseline with explicit synthetic provenance and immutable snapshots',()=>{
 const state=base(),before=structuredClone(state),result=enter(state,'P-BASE');
 assert.deepEqual(state,before);assert.equal(state.progress,undefined);
 assert.equal(result.pass.baseline,true);assert.equal(result.pass.provenance,'synthetic');assert.equal(result.pass.inputKind,'manual-synthetic');
 assert.deepEqual(result.pass.before,result.pass.after);assert.equal(result.assessment.materialDelta,false);assert.equal(result.assessment.noDeltaStreak,0);
 assert.equal(result.pass.cost.status,'unknown');assert.equal(result.pass.cost.usd,null);
 result.pass.after.title='Changed return copy';assert.notEqual(result.workspace.progress.passes[0].after.title,result.pass.after.title);
 assert.equal(validateProgress(result.workspace).ok,true);
});

test('two unchanged passes after baseline yield HOLD; a configured threshold is applied',()=>{
 let state=enter(base(),'P-0').workspace;
 const first=enter(state,'P-1');assert.equal(first.assessment.mode,'STABILIZE');assert.equal(first.assessment.noDeltaStreak,1);
 const second=enter(first.workspace,'P-2');assert.equal(second.assessment.mode,'HOLD');assert.equal(second.assessment.noDeltaStreak,2);
 state=enter(base(),'P-3',{}, {holdThreshold:3}).workspace;
 state=enter(state,'P-4').workspace;
 assert.equal(enter(state,'P-5').assessment.mode,'STABILIZE');
 assert.equal(enter(enter(state,'P-6').workspace,'P-7').assessment.mode,'HOLD');
});

test('paraphrased prose and renamed evidence with the same reference never manufacture novelty',()=>{
 let state=base();addEvidence(state);state=enter(state,'P-BASE').workspace;
 task(state).title='A different title';task(state).result='A longer paraphrase of unchanged information';
 task(state).evidence[0].summary='Reworded statement with the same source';task(state).evidence[0].evidence_id='RENAMED';
 task(state).evidence.push({...task(state).evidence[0],evidence_id:'ALIAS',reference:'  fixture:new-source  '});
 const result=enter(state,'P-TEXT');assert.equal(result.assessment.newEvidence.length,0);assert.equal(result.assessment.materialDelta,false);assert.equal(result.assessment.noDeltaStreak,1);
});

test('only new confirmed sources of the current revision contribute evidence delta',()=>{
 let state=enter(base(),'P-BASE').workspace;
 addEvidence(state,'fixture:confirmed','NEW');addEvidence(state,'fixture:unknown','UNKNOWN');
 task(state).evidence.find(item=>item.evidence_id==='UNKNOWN').knowledge='unknown';
 addEvidence(state,'fixture:stale','STALE');task(state).evidence.find(item=>item.evidence_id==='STALE').revision=2;
 const result=enter(state,'P-NEW');assert.deepEqual(result.assessment.newEvidence.map(item=>item.reference),['fixture:confirmed']);
 assert.equal(result.assessment.mode,'ACTIVATE');assert.equal(result.assessment.noDeltaStreak,0);
});

test('criterion closure requires existing unchanged criteria and current confirmed evidence',()=>{
 let state=enter(base(),'P-BASE').workspace;const evidenceId=addEvidence(state);markCriterion(state,evidenceId);
 task(state).acceptance_criteria.push({criterion_id:'NEW-CRITERION',text:'Added as already met',met:true,evidence_ids:[evidenceId]});
 const result=enter(state,'P-CLOSED');assert.deepEqual(result.assessment.closedCriteria,['AC-007']);
 assert.deepEqual(result.assessment.delta.addedCriteria,['NEW-CRITERION']);
 state=enter(base(),'P-OTHER-BASE').workspace;task(state).acceptance_criteria[0].met=true;task(state).acceptance_criteria[0].evidence_ids=['MISSING'];
 assert.equal(enter(state,'P-NO-EVIDENCE').assessment.closedCriteria.length,0);
 state=enter(base(),'P-CHANGED-BASE').workspace;const changedEvidence=addEvidence(state);markCriterion(state,changedEvidence);task(state).acceptance_criteria[0].text='Different definition in same revision';
 assert.equal(enter(state,'P-CHANGED').assessment.closedCriteria.length,0);
});

test('removing and reintroducing a source or closing the same criterion again does not reset stagnation',()=>{
 let state=enter(base(),'P-BASE').workspace;const evidenceId=addEvidence(state);markCriterion(state,evidenceId);
 state=enter(state,'P-NEW').workspace;
 task(state).evidence=[];Object.assign(task(state).acceptance_criteria[0],{met:false,evidence_ids:[]});
 state=enter(state,'P-REMOVE').workspace;addEvidence(state);markCriterion(state,evidenceId);
 const repeated=enter(state,'P-RECYCLE');assert.equal(repeated.assessment.newEvidence.length,0);assert.equal(repeated.assessment.closedCriteria.length,0);
 assert.equal(repeated.assessment.mode,'HOLD');assert.equal(repeated.assessment.noDeltaStreak,2);
});

test('a useful distinct synthetic check resets HOLD once; paraphrasing the same check does not',()=>{
 let state=base();addEvidence(state);state=enter(state,'P-BASE').workspace;state=enter(state,'P-NONE-1').workspace;state=enter(state,'P-NONE-2').workspace;
 const independentCheck={reviewerId:'other_reviewer',reference:'fixture:new-source',purpose:'Check source linkage',completed:true,useful:true};
 let result=enter(state,'P-CHECK',{independentCheck});assert.equal(result.assessment.usefulIndependentCheck,true);assert.equal(result.assessment.mode,'STABILIZE');assert.equal(result.assessment.noDeltaStreak,0);
 result=enter(result.workspace,'P-CHECK-AGAIN',{independentCheck:{...independentCheck,purpose:'Same check with other wording'}});assert.equal(result.assessment.usefulIndependentCheck,false);assert.equal(result.assessment.noDeltaStreak,1);
 result=enter(result.workspace,'P-CHECK-TWICE',{independentCheck});assert.equal(result.assessment.mode,'HOLD');
});

test('a check cannot exempt self-review, missing sources, or a baseline',()=>{
 let state=base();addEvidence(state);
 const independentCheck={reviewerId:'other_reviewer',reference:'fixture:new-source',purpose:'Synthetic question',completed:true,useful:true};
 assert.throws(()=>enter(state,'P-CHECK',{independentCheck}));state=enter(state,'P-BASE').workspace;
 for(const change of [{reviewerId:task(state).target_agent.toUpperCase()},{reviewerId:task(state).source_agent},{reference:'fixture:missing'},{purpose:''},{completed:false},{useful:false}]) assert.throws(()=>enter(state,'P-INVALID',{independentCheck:{...independentCheck,...change}}));
});

test('captured old revisions remain valid history while future revisions and stale inputs are rejected',()=>{
 let state=enter(base(),'P-BASE').workspace;task(state).revision=2;
 assert.equal(validateProgress(state).ok,true);
 assert.throws(()=>enter(state,'P-STALE',{expectedTaskRevision:1}));
 const fresh=enter(state,'P-NEW-REV');assert.equal(fresh.pass.baseline,true);assert.equal(fresh.pass.taskRevision,2);
 const forged=structuredClone(fresh.workspace);task(forged).revision=1;assert.equal(validateProgress(forged).ok,false);
});

test('validation rejects spoofed derived decisions, broken history, non-synthetic records and real dates',()=>{
 let state=enter(base(),'P-BASE').workspace;state=enter(state,'P-NEXT').workspace;
 const changes=[s=>{s.progress.passes[1].assessment={mode:'DONE'};},s=>{s.progress.passes[1].before.title='Forged baseline';},s=>{s.progress.passes[0].provenance='real';},s=>{s.progress.passes[0].inputKind='provider';},s=>{s.progress.passes[0].at='2026-12-06T12:00:00Z';},s=>{s.progress.passes[1].passId=s.progress.passes[0].passId;},s=>{s.progress.passes[0].after.evidence[0]={};}];
 for(const edit of changes){const changed=structuredClone(state);edit(changed);assert.equal(validateProgress(changed).ok,false);}
 assert.equal(validateProgress(state).ok,true);
});

test('unknown is never coerced to zero and explicit measured/estimated values need a source',()=>{
 for(const invalid of [{...cost(),usd:0},{...cost('measured',1),source:''},cost('measured',-1),cost('estimated',Infinity),{...cost('estimated',1),provenance:'real'}]) assert.throws(()=>enter(base(),'P-INVALID',{cost:invalid}));
 const zero=enter(base(),'P-ZERO',{cost:cost('measured',0)}),unknown=enter(base(),'P-UNKNOWN');
 assert.equal(getProgressSummary(zero.workspace).costs.measured.usd,0);
 assert.equal(getProgressSummary(unknown.workspace).costs.measured.usd,null);
 assert.equal(getProgressSummary(unknown.workspace).costs.totalUsd,null);
 assert.equal(getProgressSummary(unknown.workspace).costs.unknown,1);
});

test('mixed bases and missing costs retain partial subtotals but never manufacture a total',()=>{
 let state=enter(base(),'P-MEASURED',{cost:cost('measured',2)}).workspace;
 state=enter(state,'P-ESTIMATED',{cost:cost('estimated',3)}).workspace;
 let summary=getProgressSummary(state);assert.equal(summary.costs.measured.usd,2);assert.equal(summary.costs.estimated.usd,3);assert.equal(summary.costs.totalUsd,null);
 state=enter(state,'P-UNKNOWN').workspace;summary=getProgressSummary(state);assert.equal(summary.costs.totalUsd,null);assert.equal(summary.costs.perAcceptedResult.usd,null);
});

test('cost per result counts only a newly accepted task revision once within recorded history',()=>{
 let state=base();const completed=state.tasks.find(item=>item.task_id==='HND-007');completed.status='review';
 state=enter(state,'P-BASE',{taskId:completed.task_id,cost:cost('measured',0)}).workspace;
 state.tasks.find(item=>item.task_id===completed.task_id).status='completed';
 let result=enter(state,'P-DONE',{taskId:completed.task_id,cost:cost('measured',2)});assert.equal(result.assessment.acceptedResult,true);
 let summary=getProgressSummary(result.workspace);assert.equal(summary.acceptedResults,1);assert.deepEqual(summary.costs.perAcceptedResult,{status:'measured',usd:2});
 result=enter(result.workspace,'P-DONE-AGAIN',{taskId:completed.task_id,cost:cost('measured',1)});summary=getProgressSummary(result.workspace);assert.equal(summary.acceptedResults,1);assert.equal(summary.costs.perAcceptedResult.usd,3);assert.equal(result.assessment.mode,'DONE');
 const preexisting=enter(base(),'P-EXISTING',{taskId:'HND-007',cost:cost('measured',1)});assert.equal(getProgressSummary(preexisting.workspace).acceptedResults,0);
});

test('owner view distinguishes unknown, stale and confirmed revision without inventing confirmations',()=>{
 const state=base();
 let view=getOwnerOverview(state,{now:AT});assert.equal(view.freshness,'unknown');assert.ok(view.items.every(item=>item.lastConfirmation===null));
 view=getOwnerOverview(state,{now:AT,storageStatus:{revision:7,authoritativeRevision:8,confirmed:true}});assert.equal(view.freshness,'stale');
 view=getOwnerOverview(state,{now:AT,storageStatus:{revision:7,authoritativeRevision:8,confirmed:false}});assert.equal(view.freshness,'stale');
 view=getOwnerOverview(state,{now:AT,storageStatus:{revision:7,confirmed:true}});assert.equal(view.freshness,'current');assert.equal(view.source,'local-workspace');
 assert.deepEqual(view.externalConnections,{airtable:'not-connected',hermesCore:'not-connected'});
 assert.equal(view.items[0].condition,'blocked');assert.equal(view.items[0].responsible,state.tasks.find(item=>item.task_id===view.items[0].taskId).source_agent);
});

test('owner HOLD survives a title rewrite and clears only when unseen evidence changes the condition',()=>{
 let state=enter(base(),'P-BASE').workspace;state=enter(state,'P-NONE-1').workspace;state=enter(state,'P-NONE-2').workspace;
 task(state).title='Cosmetic renamed task';
 assert.equal(getOwnerOverview(state,{now:AT}).items.find(item=>item.taskId===TASK).condition,'no-delta');
 addEvidence(state);
 assert.notEqual(getOwnerOverview(state,{now:AT}).items.find(item=>item.taskId===TASK).condition,'no-delta');
});

test('owner confirmations use the verified synthetic receipt and are invalidated by content changes',()=>{
 const scenario=runAcceptanceScenario();assert.equal(scenario.ok,true);
 const view=getOwnerOverview(scenario.workspace,{now:AT});const confirmed=view.items.find(item=>item.lastConfirmation?.kind==='transition-receipt');
 assert.ok(confirmed,'end-to-end synthetic acceptance has a bound transition receipt');
 const changed=structuredClone(scenario.workspace);changed.tasks.find(item=>item.task_id===confirmed.taskId).scope+=' Changed scope';
 assert.equal(getOwnerOverview(changed,{now:AT}).items.find(item=>item.taskId===confirmed.taskId).lastConfirmation,null);
});

test('owner chooses the latest source event when imported receipts reorder equal-time repeated statuses',()=>{
 let state=base();
 for(const [index,status] of ['blocked','assigned','blocked'].entries()) {
  const result=prepareStatusTransition(state,'HND-002',status,{sourceId:'EVT-TIE-'+index,receiptId:'R-TIE-'+index,at:AT,blockReason:'Synthetic blocker',resolution:'Synthetic resolution'});
  assert.equal(result.ok,true);
  state={...state,reliability:result.reliability,events:[...state.events,result.event],tasks:state.tasks.map(item=>item.task_id==='HND-002'?result.task:item)};
 }
 state.reliability.receipts.reverse();
 assert.equal(validateReliability(state).ok,true);
 assert.equal(getOwnerOverview(state,{now:AT}).items.find(item=>item.taskId==='HND-002').lastConfirmation.reference,'R-TIE-2');
});

test('owner costs stay scoped to each task and unresolved transfers take priority over continue',()=>{
 let state=enter(base(),'P-TASK-4',{cost:cost('measured',1)}).workspace;
 state=enter(state,'P-TASK-2',{taskId:'HND-002',cost:cost('estimated',2)}).workspace;
 let view=getOwnerOverview(state,{now:AT});
 assert.equal(view.items.find(item=>item.taskId===TASK).costs.measured.usd,1);
 assert.equal(view.items.find(item=>item.taskId===TASK).costs.estimated.usd,null);
 assert.equal(view.items.find(item=>item.taskId==='HND-002').costs.measured.usd,null);
 assert.equal(view.items.find(item=>item.taskId==='HND-002').costs.estimated.usd,2);
 assert.equal(view.items.find(item=>item.taskId==='HND-001').costs.totalUsd,null);
 const source=state.events.find(event=>event.task_id==='HND-002');
 const prepared=prepareOperation(state,'HND-002',{operationId:'OWNER-OP',sourceId:source.event_id,at:AT});
 assert.equal(prepared.ok,true);state={...state,reliability:prepared.reliability};
 view=getOwnerOverview(state,{now:AT});assert.equal(view.items[0].taskId,'HND-002');assert.equal(view.items[0].condition,'prepared');assert.equal(view.items[0].pendingOperation.operationId,'OWNER-OP');
 const lost=markOperationUnknown(state,'OWNER-OP',{at:AT,reason:'Synthetic lost response'});assert.equal(lost.ok,true);state={...state,reliability:lost.reliability};
 view=getOwnerOverview(state,{now:AT});assert.equal(view.items[0].condition,'reconcile');assert.equal(view.items[0].blocked,true);assert.equal(view.items[0].costs.estimated.usd,2);
});

test('suite reports are bounded synthetic records and do not replace user task data',()=>{
 const state=base(),before=structuredClone(state),report=runReliabilitySuite(state),result=recordReliabilitySuite(state,report,options('SUITE-1'));
 assert.deepEqual(state,before);assert.deepEqual(result.workspace.tasks,state.tasks);assert.equal(validateProgress(result.workspace).ok,true);
 assert.equal(result.report.synthetic,true);assert.equal(result.report.boundary,'simulation-only');assert.equal(getProgressSummary(result.workspace).latestSuite.runId,'SUITE-1');
 for(const edit of [r=>{r.synthetic=false;},r=>{r.passed++;},r=>{r.cases[0].pass=!r.cases[0].pass;},r=>{r.cases[0].script='untrusted';},r=>{r.scenario[0].href='javascript:alert(1)';}]){const changed=structuredClone(report);edit(changed);assert.throws(()=>recordReliabilitySuite(state,changed,options('SUITE-BAD')));}
});

test('cross-task and cross-revision delta is rejected and specification preserves unknown costs',()=>{
 const state=base(),first=captureProgressSnapshot(task(state)),other=captureProgressSnapshot(state.tasks[0]);
 assert.throws(()=>evidenceDelta(first,other));assert.throws(()=>evidenceDelta(first,{...first,revision:2}));
 const recorded=enter(state,'P-BASE');const exported=progressSpecification(recorded.workspace);
 assert.ok(exported.includes('unknown'));assert.ok(exported.includes('P\\-BASE'));assert.ok(exported.includes('Реальные счета провайдера'));
});
