import test from 'node:test';
import assert from 'node:assert/strict';
import {createInitialState} from '../dist/seed.mjs';
import {createApiState,createModel,createUsage} from '../dist/telemetry.mjs';
import {validateWorkspace,resourceSpecification,budgetRatio,historyChanges,taskContentSignature,normalizeReportFilters} from '../dist/planning.mjs';
import {escapeMarkdownText} from '../dist/core.mjs';

test('absent legacy api remains valid; malformed present api is rejected',()=>{
  const state=createInitialState();delete state.api;
  assert.equal(validateWorkspace(state).ok,true);
  for(const api of [false,0,'',null,[],{}])assert.equal(validateWorkspace({...state,api}).ok,false);
});
test('resource plans require registered models and explicit timestamp zones',()=>{
  const state=createInitialState();state.api=createApiState();
  for(const values of [{model_id:'missing'},{model_id:2},{planned_minutes:-1},{planned_minutes:'30'},{due_at:'2026-12-06T12:00:00'},{due_at:42}]){
    const invalid=structuredClone(state);Object.assign(invalid.tasks[0],values);
    assert.equal(validateWorkspace(invalid).ok,false,JSON.stringify(values));
  }
  state.api.models.push(createModel({model_id:'MODEL-PLAN'}));
  Object.assign(state.tasks[0],{model_id:'MODEL-PLAN',planned_minutes:30,due_at:'2026-12-06T12:00:00+04:00'});
  assert.equal(validateWorkspace(state).ok,true);
});
test('resource export includes source, usage snapshots, timing and plan fields',()=>{
  const state=createInitialState();state.api=createApiState();state.api.budget_usd=500;
  state.api.models.push(createModel({model_id:'MODEL-EXPORT'}));
  state.tasks[0].model_id='MODEL-EXPORT';state.tasks[0].planned_minutes=45;
  state.api.usage.push(createUsage({usage_id:'USAGE-EXPORT',task_id:state.tasks[0].task_id,model_id:'MODEL-EXPORT',agent_id:state.tasks[0].target_agent,source:'Тест происхождения',recorded_at:'2026-12-05T12:00:00Z'}));
  const restored=JSON.parse(JSON.stringify(state));assert.equal(validateWorkspace(restored).ok,true);
  const output=resourceSpecification(restored);
  for(const term of ['MODEL-EXPORT','USAGE-EXPORT','pricing_snapshot','recorded_at','Тест происхождения','500 USD','45','unknown'])assert.ok(output.includes(escapeMarkdownText(term)),term);
});

test('resource Markdown treats model and usage strings as untrusted text',()=>{
  const state=createInitialState();state.api=createApiState();
  const hostile='<img src=x onerror=alert(1)> ![audit fixture](https://example.test/track)';
  state.api.models.push(createModel({model_id:'M-ESCAPE',price_source:hostile,name:hostile}));
  state.api.usage.push(createUsage({usage_id:'U-ESCAPE',task_id:state.tasks[0].task_id,model_id:'M-ESCAPE',source:hostile,pricing_snapshot:{input_per_million:1,cached_input_per_million:null,output_per_million:1,currency:'USD',source:hostile,knowledge:'tentative'}}));
  state.api.timers.push({timer_id:'T-ESCAPE',task_id:state.tasks[0].task_id,started_at:'2026-12-05T12:00:00Z',stopped_at:'2026-12-05T12:01:00Z',elapsed_ms:60000});
  assert.equal(validateWorkspace(state).ok,true);
  const before=JSON.stringify(state),output=resourceSpecification(state);
  assert.equal(output.includes('<img'),false);
  assert.equal(output.includes('![audit fixture]('),false);
  for(const row of [...state.api.models,...state.api.usage,...state.api.timers])assert.ok(output.includes(escapeMarkdownText(JSON.stringify(row))));
  assert.equal(JSON.stringify(state),before);
});
test('budget ratios handle cents, zero, unknown and overspend without false zero',()=>{
  assert.equal(budgetRatio(.1,.05),.5);
  assert.equal(budgetRatio(.1,.3),1);
  assert.equal(budgetRatio(0,.01),1);
  assert.equal(budgetRatio(0,0),0);
  assert.equal(budgetRatio(500,null),null);
  assert.equal(budgetRatio(null,.05),null);
});

test('a fictional demo budget is not a real spending authorization',()=>{const state=createInitialState();state.api=createApiState();state.api.budget_usd=1000;assert.equal(validateWorkspace(state).ok,true);state.api.budget_usd=-1;assert.equal(validateWorkspace(state).ok,false);});

test('first resource-plan edit records JSON-safe absent previous values',()=>{
  const state=createInitialState(),before=structuredClone(state.tasks[0]);
  state.api.models.push(createModel({model_id:'MODEL-FIRST'}));
  Object.assign(state.tasks[0],{model_id:'MODEL-FIRST',planned_minutes:45,due_at:'2026-12-07T18:00:00+04:00'});
  const changes=historyChanges(before,state.tasks[0]);
  assert.equal(changes.length,3);assert.ok(changes.every(x=>x.before===null));
  state.events.push({event_id:'EVT-FIRST-PLAN',task_id:before.task_id,at:'2026-12-05T13:00:00Z',type:'edit',actor:'local_user',summary:'План ресурсов',revision:before.revision,changes});
  assert.equal(validateWorkspace(state).ok,true);
  assert.deepEqual(JSON.parse(JSON.stringify(changes)),changes);
});

test('opening resource fields or changing only update time does not create an edit',()=>{
  const old=createInitialState().tasks[0],edited=structuredClone(old);
  edited.updated_at='2026-12-05T13:50:00Z';edited.model_id='';edited.due_at='';edited.planned_minutes=null;
  assert.equal(taskContentSignature(old),taskContentSignature(edited));
  edited.scope+=' Дополнительное требование.';
  assert.notEqual(taskContentSignature(old),taskContentSignature(edited));
});

test('import resets missing report references while preserving valid independent filters',()=>{
  const api=createApiState();api.models.push(createModel({model_id:'M2'}));
  const tasks=[{task_id:'T2'}];
  assert.deepEqual(normalizeReportFilters(api,tasks,{model_id:'M1',task_id:'T1',kind:'manual',period:'7d'}),{model_id:'all',task_id:'all',kind:'manual',period:'7d'});
  assert.deepEqual(normalizeReportFilters(api,tasks,{model_id:'M2',task_id:'T2',kind:'wrong',period:'wrong'}),{model_id:'M2',task_id:'T2',kind:'estimate',period:'all'});
});
