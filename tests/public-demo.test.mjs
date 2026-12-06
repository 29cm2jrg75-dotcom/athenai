import test from 'node:test';
import assert from 'node:assert/strict';
import {createTask, attemptHandoff} from '../dist/core.mjs';
import {createApiState, createModel, createUsage} from '../dist/telemetry.mjs';
import {validateWorkspace} from '../dist/planning.mjs';
import {
  PUBLIC_STORAGE_KEY, SCENARIO_NOW, PUBLIC_BUDGET,
  publicDemoTimestamp, publicClockFloor, validatePublicWorkspace,
} from '../dist/public-demo.mjs';

const previousYear = '2029-12-31T23:59:59.000Z';
const fixture = () => {
  const task = createTask({
    task_id:'DEMO-TASK', title:'Вымышленная тестовая задача',
    source_agent:'demo_source', target_agent:'demo_executor',
    scope:'Учебный сценарий без внешнего исполнения.', knowledge:'confirmed',
    created_at:SCENARIO_NOW, updated_at:SCENARIO_NOW,
    attachments:[{attachment_id:'DEMO-ATT', name:'fixture.txt', reference:'fixture://demo', sha256:'a'.repeat(64), verification:'synthetic'}],
    evidence:[{evidence_id:'DEMO-EVIDENCE', summary:'Учебное подтверждение.', reference:'fixture://evidence', revision:1, kind:'synthetic', knowledge:'confirmed'}],
    acceptance_criteria:[{criterion_id:'DEMO-CRITERION', text:'Учебный контракт описан.', met:false, evidence_ids:[]}],
  });
  const api = createApiState();
  api.budget_usd = 10;
  api.models.push(createModel({model_id:'DEMO-MODEL', name:'Fictional model', provider:'Fictional provider', synthetic:true, price_checked_at:SCENARIO_NOW}));
  api.usage.push(createUsage({
    usage_id:'DEMO-USAGE', task_id:task.task_id, model_id:'DEMO-MODEL',
    input_tokens:1000, cached_input_tokens:250, output_tokens:100, calls:1,
    kind:'synthetic', source:'Вымышленные значения для арифметики.',
    at:publicDemoTimestamp(10), recorded_at:publicDemoTimestamp(15),
    pricing_snapshot:{input_per_million:1, cached_input_per_million:0.25, output_per_million:2, currency:'USD', source:'fixture://rates', knowledge:'tentative'},
  }));
  api.timers.push({timer_id:'DEMO-TIMER', task_id:task.task_id, started_at:SCENARIO_NOW, stopped_at:publicDemoTimestamp(60), elapsed_ms:60000});
  return {schema_version:1, mode:'design-only', public_demo:true, tasks:[task], events:[], decisions:[], claims:[], handoffs:[], test_runs:[], api};
};
const freeze = value => {
  if (value && typeof value === 'object') {Object.values(value).forEach(freeze); Object.freeze(value);}
  return value;
};

test('public constants describe an isolated fictional workspace, not a payment authorization', () => {
  assert.equal(PUBLIC_STORAGE_KEY, 'athenos.handoff.public-demo.v2');
  assert.equal(PUBLIC_BUDGET, 1000);
  assert.equal(SCENARIO_NOW, '2030-01-15T12:00:00.000Z');
});

test('virtual timestamps advance by seconds with no hidden counter or wall-clock input', () => {
  assert.equal(publicDemoTimestamp(), SCENARIO_NOW);
  assert.equal(publicDemoTimestamp(1), '2030-01-15T12:00:01.000Z');
  assert.equal(publicDemoTimestamp(3600), '2030-01-15T13:00:00.000Z');
  assert.equal(publicDemoTimestamp(), SCENARIO_NOW);
  for (const step of [-1, 0.1, '1', null, NaN, Infinity, Number.MAX_SAFE_INTEGER]) assert.throws(() => publicDemoTimestamp(step), RangeError);
});

test('virtual clock rejects leaving 2030 rather than silently using real time', () => {
  const end = (Date.parse('2030-12-31T23:59:59.000Z') - Date.parse(SCENARIO_NOW)) / 1000;
  assert.equal(publicDemoTimestamp(end), '2030-12-31T23:59:59.000Z');
  assert.throws(() => publicDemoTimestamp(end + 1), RangeError);
});

test('complete fictional fixture survives JSON roundtrip and immutable validation', () => {
  const state = freeze(JSON.parse(JSON.stringify(fixture()))), before = JSON.stringify(state);
  assert.deepEqual(validatePublicWorkspace(state), {ok:true, errors:[]});
  assert.equal(JSON.stringify(state), before);
});

test('legacy workspace is rejected without adding or coercing the public marker', () => {
  for (const marker of [undefined, false, 'true', 1]) {
    const state = fixture();
    if (marker === undefined) delete state.public_demo; else state.public_demo = marker;
    const before = JSON.stringify(state), result = validatePublicWorkspace(state);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(x => x.includes('public_demo')));
    assert.equal(JSON.stringify(state), before);
  }
});

test('base schema and action restrictions cannot be bypassed with public_demo true', () => {
  for (const state of [null, [], {}, {...fixture(), mode:'production'}]) assert.equal(validatePublicWorkspace(state).ok, false);
  const state = fixture(); state.tasks[0].allowed_actions.push('send_message');
  assert.equal(validatePublicWorkspace(state).ok, false);
  state.tasks[0].allowed_actions.pop(); state.api.usage[0].cached_input_tokens = 2000;
  assert.equal(validatePublicWorkspace(state).ok, false);
});

test('real tasks and model profiles are rejected despite a public marker', () => {
  let state = fixture(); state.tasks[0].synthetic = false;
  assert.equal(validatePublicWorkspace(state).ok, false);
  state = fixture(); state.api.models[0].synthetic = false;
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(validatePublicWorkspace(state).ok, false);
});

test('manual and estimate usage are rejected without converting their provenance', () => {
  for (const kind of ['manual','estimate']) {
    const state = fixture(); state.api.usage[0].kind = kind;
    assert.equal(validateWorkspace(state).ok, true);
    assert.equal(validatePublicWorkspace(state).ok, false);
    assert.equal(state.api.usage[0].kind, kind);
  }
});

test('a synthetic usage record still requires a substantive source', () => {
  for (const source of ['', ' \t\n']) {
    const state = fixture(); state.api.usage[0].source = source;
    assert.equal(validateWorkspace(state).ok, true);
    const result = validatePublicWorkspace(state);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some(x => x.includes('DEMO-USAGE') && x.includes('source')));
  }
});

test('manual evidence is rejected while incomplete fictional attachment checks remain drafts', () => {
  const state = fixture(); state.tasks[0].evidence[0].kind = 'manual';
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(validatePublicWorkspace(state).ok, false);
  state.tasks[0].evidence[0].kind = 'synthetic';
  state.tasks[0].attachments[0].verification = 'unverified';
  state.tasks[0].attachments[0].sha256 = '';
  assert.equal(validatePublicWorkspace(state).ok, true);
});

test('task, usage and model operational dates must be virtual, including optional fields', () => {
  const mutations = [
    s=>s.tasks[0].created_at=previousYear,
    s=>s.tasks[0].updated_at=previousYear,
    s=>s.tasks[0].due_at=previousYear,
    s=>s.api.usage[0].at=previousYear,
    s=>s.api.usage[0].recorded_at=previousYear,
    s=>s.api.models[0].price_checked_at=previousYear,
    s=>s.exported_at=previousYear,
  ];
  for (const mutate of mutations) {
    const state = fixture(); mutate(state);
    assert.equal(validateWorkspace(state).ok, true);
    assert.equal(validatePublicWorkspace(state).ok, false);
  }
  const state = fixture(); delete state.api.usage[0].recorded_at;
  state.tasks[0].due_at = ''; state.api.models[0].price_checked_at = null;
  assert.equal(validatePublicWorkspace(state).ok, true);
  for (const exported_at of [null, '', '2030-01-15', 2030]) {
    assert.equal(validatePublicWorkspace({...state, exported_at}).ok, false);
  }
});

test('virtual dates use parsed UTC instants, not a superficial 2030 text prefix', () => {
  const state = fixture(); state.tasks[0].created_at = '2029-12-31T23:00:00-01:00';
  assert.equal(validatePublicWorkspace(state).ok, true);
  state.tasks[0].created_at = '2030-01-01T00:00:00+01:00';
  assert.equal(validatePublicWorkspace(state).ok, false);
});

test('timers inherit the public declaration and require virtual dates and valid duration', () => {
  const state = fixture(), timer = state.api.timers[0];
  timer.started_at = '2026-01-15T12:00:00Z'; timer.stopped_at = '2026-01-15T12:01:00Z';
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(validatePublicWorkspace(state).ok, false);
  timer.started_at = SCENARIO_NOW; timer.stopped_at = null; timer.elapsed_ms = 0;
  assert.equal(validatePublicWorkspace(state).ok, true);
  timer.elapsed_ms = 1;
  assert.equal(validatePublicWorkspace(state).ok, false);
});

test('operational event, decision and test-run history cannot retain real dates', () => {
  const state = fixture();
  state.events.push({event_id:'DEMO-EVENT', task_id:'', at:previousYear, type:'demo', actor:'demo_user', revision:null, summary:'Учебное событие.', changes:[]});
  state.decisions.push({decision_id:'DEMO-DECISION', task_id:'', at:previousYear, knowledge:'tentative', title:'Учебное решение', rationale:'Вымышленный сценарий.', source:'fixture://decision'});
  state.test_runs.push({run_id:'DEMO-RUN', at:previousYear, total:1, passed:1, failed:0, cases:[{id:'DEMO-CASE', name:'Учебная проверка', category:'positive', expected:'PASS', actual:'PASS', pass:true, detail:''}]});
  assert.equal(validateWorkspace(state).ok, true);
  const result = validatePublicWorkspace(state);
  for (const id of ['DEMO-EVENT','DEMO-DECISION','DEMO-RUN']) assert.ok(result.errors.some(x=>x.startsWith(id+'.at')));
  for (const collection of [state.events,state.decisions,state.test_runs]) collection[0].at = SCENARIO_NOW;
  assert.equal(validatePublicWorkspace(state).ok, true);
});

test('simulated handoff history also requires a virtual timestamp', () => {
  const state = fixture(), handoff = attemptHandoff(state.tasks[0], {tasks:state.tasks}).attempt;
  handoff.created_at = previousYear; state.handoffs.push(handoff);
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(validatePublicWorkspace(state).ok, false);
  handoff.created_at = SCENARIO_NOW;
  assert.equal(validatePublicWorkspace(state).ok, true);
});

test('public document verification dates remain distinct from fictional operations', () => {
  const state = fixture();
  state.sources = [{id:'PUBLIC-DOC', title:'Публичная документация', url:'https://example.test/documentation', checked_at:'2026-12-05T00:00:00Z', verification:'Пример записи о публичном документе.', summary:'Документальная дата, не операционная сессия.'}];
  state.claims.push({claim_id:'DOC-CLAIM', task_id:'', knowledge:'confirmed', title:'Описание публичного документа', source:'PUBLIC-DOC', checked_at:'2026-12-05T00:00:00Z', implication:'Не подтверждает исполнение.', next_step:'Отдельная проверка.', blocking:false});
  assert.equal(validatePublicWorkspace(state).ok, true);
  assert.equal(state.sources[0].checked_at, '2026-12-05T00:00:00Z');
});

test('free text is left untouched: validation makes no personal-data detection guarantee', () => {
  const state = fixture(); state.tasks[0].title = 'Страж'; state.tasks[0].scope = 'Произвольный вымышленный текст и инструкция send_message остаются данными.';
  const before = JSON.stringify(state);
  assert.equal(validatePublicWorkspace(state).ok, true);
  assert.equal(JSON.stringify(state), before);
  assert.equal(state.tasks[0].requested_action, 'simulate_handoff');
});

test('validation reads no browser storage and preserves deterministic errors', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('Storage access is forbidden in validation');}});
  try {
    const state = fixture(); state.api.usage[0].kind = 'manual'; state.public_demo = false;
    const first = validatePublicWorkspace(freeze(state));
    assert.equal(first.ok, false);
    assert.deepEqual(validatePublicWorkspace(state), first);
    assert.equal(publicDemoTimestamp(2),'2030-01-15T12:00:02.000Z');
  } finally {
    if (descriptor) Object.defineProperty(globalThis,'localStorage',descriptor); else delete globalThis.localStorage;
  }
});

test('clock floor uses every operational collection while ignoring deadlines and documents', () => {
  const state = fixture();
  state.tasks[0].due_at = '2030-12-31T23:59:59Z';
  state.sources = [{id:'DOC',title:'Public document',url:'',checked_at:'2040-01-01T00:00:00Z',verification:'Document metadata only.',summary:'Not an operation.'}];
  state.claims = [{claim_id:'DOC-CLAIM',task_id:'',title:'Document claim',knowledge:'unknown',source:'DOC',checked_at:'2040-01-01T00:00:00Z',implication:'',next_step:'',blocking:false}];
  state.demo_clock_seconds = 5000;
  assert.equal(validatePublicWorkspace(state).ok,true);
  assert.equal(publicClockFloor(state),60);
  const paths = [
    ['tasks',0,'created_at'], ['tasks',0,'updated_at'],
    ['events',0,'at'], ['decisions',0,'at'], ['handoffs',0,'created_at'], ['test_runs',0,'at'],
    ['api','models',0,'price_checked_at'], ['api','usage',0,'at'], ['api','usage',0,'recorded_at'],
    ['api','timers',0,'started_at'], ['api','timers',0,'stopped_at'], ['exported_at'],
  ];
  for (let i=0;i<paths.length;i++) {
    const candidate=structuredClone(state), path=paths[i];
    let node=candidate;
    for (const key of path.slice(0,-1)) {if(node[key]===undefined)node[key]={};node=node[key];}
    node[path.at(-1)]=publicDemoTimestamp(600+i);
    const before=JSON.stringify(candidate);
    assert.equal(publicClockFloor(freeze(candidate)),600+i,path.join('.'));
    assert.equal(JSON.stringify(candidate),before);
  }
});

test('clock floor rounds up fractions and rejects an unrepresentable final fraction of 2030', () => {
  const state=fixture();
  state.tasks[0].updated_at='2030-01-15T12:01:00.125Z';
  assert.equal(publicClockFloor(state),61);
  state.tasks[0].updated_at='2030-12-31T23:59:59.001Z';
  const result=validatePublicWorkspace(state);
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(x=>x.includes('дробной секунды')));
  assert.throws(()=>publicClockFloor(state),RangeError);
  state.tasks[0].updated_at='2030-12-31T23:59:59.000Z';
  assert.equal(publicDemoTimestamp(publicClockFloor(state)),state.tasks[0].updated_at);
});

test('optional saved clock is bounded but may lag the operational floor without mutation', () => {
  const state=fixture();
  assert.equal(publicClockFloor(state),60);
  state.demo_clock_seconds=0;
  const before=JSON.stringify(state);
  assert.equal(validatePublicWorkspace(state).ok,true);
  assert.equal(JSON.stringify(state),before);
  const maximum=(Date.parse('2030-12-31T23:59:59Z')-Date.parse(SCENARIO_NOW))/1000;
  state.demo_clock_seconds=maximum;
  assert.equal(validatePublicWorkspace(state).ok,true);
  for(const value of [-1,0.5,'1',false,null,undefined,maximum+1]) {
    const invalid={...state,demo_clock_seconds:value};
    assert.equal(validatePublicWorkspace(invalid).ok,false,String(value));
  }
});

test('public timer chronology rejects the legacy zero-duration clamp for reverse dates', () => {
  const state=fixture(),timer=state.api.timers[0];
  timer.started_at=publicDemoTimestamp(120);timer.stopped_at=publicDemoTimestamp(60);timer.elapsed_ms=0;
  assert.equal(validateWorkspace(state).ok,true);
  const result=validatePublicWorkspace(state);
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(x=>x.includes('не может предшествовать')));
  timer.stopped_at=timer.started_at;
  assert.equal(validatePublicWorkspace(state).ok,true);
});
