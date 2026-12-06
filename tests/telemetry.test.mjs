import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiState, createModel, createUsage, validateApi, priceUsage, summarizeApi, startDesignTimer, stopDesignTimer, elapsedDesignMs } from '../dist/telemetry.mjs';

const NOW = '2026-12-05T12:00:00.000Z';
const tasks = [{ task_id: 'HND-001', target_agent: 'developer' }, { task_id: 'HND-002', target_agent: 'architect' }];
const snapshot = overrides => ({ input_per_million: 2, cached_input_per_million: 0.5, output_per_million: 8, currency: 'USD', source: 'Синтетический тариф для арифметики.', knowledge: 'tentative', ...overrides });
const model = overrides => createModel({ model_id: 'MODEL-1', name: 'Тестовая модель', provider: 'Синтетический провайдер', ...overrides });
const usage = overrides => createUsage({ usage_id: 'USE-1', task_id: 'HND-001', model_id: 'MODEL-1', input_tokens: 100000, cached_input_tokens: 25000, output_tokens: 20000, calls: 2, kind: 'synthetic', at: NOW, pricing_snapshot: snapshot(), ...overrides });
const api = (entries = [usage()]) => ({ ...createApiState(), models: [model()], usage: entries });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

test('empty API state has no fabricated usage or spend', () => {
  const state = createApiState();
  assert.deepEqual(validateApi(state, { tasks }), { ok: true, errors: [] });
  const result = summarizeApi(state, { tasks });
  assert.equal(result.entries, 0);
  assert.equal(result.total_tokens, 0);
  assert.equal(result.cost_usd, null);
  assert.equal(result.known_cost_usd, 0);
  assert.equal(result.priced, false);
  assert.equal(result.remaining_budget_usd, null);
});

test('cached input is a subset of input and is never double counted', () => {
  const result = priceUsage(usage());
  assert.equal(result.input_tokens, 100000);
  assert.equal(result.cached_input_tokens, 25000);
  assert.equal(result.uncached_input_tokens, 75000);
  assert.equal(result.total_tokens, 120000);
  near(result.cost_usd, 0.3225);
  assert.equal(result.priced, true);
});

test('cache larger than input is rejected', () => {
  const invalid = usage({ cached_input_tokens: 100001 });
  assert.throws(() => priceUsage(invalid), /Cached/);
  assert.equal(validateApi(api([invalid]), { tasks }).ok, false);
});

test('absent tariff only invalidates a nonzero component', () => {
  const noCache = usage({ cached_input_tokens: 0, pricing_snapshot: snapshot({ cached_input_per_million: null }) });
  assert.equal(priceUsage(noCache).priced, true);
  near(priceUsage(noCache).cost_usd, 0.36);
  const usedCache = usage({ pricing_snapshot: snapshot({ cached_input_per_million: null }) });
  assert.equal(priceUsage(usedCache).priced, false);
  assert.equal(priceUsage(usedCache).cost_usd, null);
});

test('entirely cached input does not require the uncached input tariff', () => {
  const entry = usage({ input_tokens: 100000, cached_input_tokens: 100000, output_tokens: 0, pricing_snapshot: snapshot({ input_per_million: null, output_per_million: null }) });
  near(priceUsage(entry).cost_usd, 0.05);
});

test('zero token usage has zero cost without any token rate', () => {
  const entry = usage({ input_tokens: 0, cached_input_tokens: 0, output_tokens: 0, pricing_snapshot: snapshot({ input_per_million: null, cached_input_per_million: null, output_per_million: null }) });
  assert.equal(priceUsage(entry).priced, true);
  assert.equal(priceUsage(entry).cost_usd, 0);
});

test('model rate changes do not reprice historical usage snapshots', () => {
  const state = api();
  const before = summarizeApi(state, { tasks });
  state.models[0].input_per_million = 9999;
  state.models[0].output_per_million = 9999;
  const after = summarizeApi(state, { tasks });
  assert.equal(before.cost_usd, after.cost_usd);
  assert.equal(priceUsage(state.usage[0], state.models[0]).cost_usd, before.cost_usd);
});

test('missing snapshot does not fall back to current model pricing', () => {
  const entry = usage(); delete entry.pricing_snapshot;
  assert.equal(priceUsage(entry, model({ input_per_million: 0, output_per_million: 0 })).priced, false);
  assert.equal(validateApi(api([entry]), { tasks }).ok, false);
});

test('mixed currency and nonfinite/negative rates are rejected', () => {
  for (const invalid of [snapshot({ currency: 'RUB' }), snapshot({ input_per_million: -1 }), snapshot({ input_per_million: Infinity })]) {
    assert.throws(() => priceUsage(usage({ pricing_snapshot: invalid })));
    assert.equal(validateApi(api([usage({ pricing_snapshot: invalid })]), { tasks }).ok, false);
  }
});

test('token counts and calls require safe nonnegative integers', () => {
  for (const invalid of [-1, 1.5, '1000', Number.MAX_SAFE_INTEGER + 1, NaN]) {
    const entry = usage({ input_tokens: invalid });
    assert.equal(validateApi(api([entry]), { tasks }).ok, false);
    assert.throws(() => priceUsage(entry));
  }
  assert.throws(() => priceUsage(usage({ calls: 0 })), /вызов/);
  assert.throws(() => priceUsage(usage({ input_tokens: Number.MAX_SAFE_INTEGER, output_tokens: 1 })), /диапазон/);
});

test('one unknown cost preserves known subtotal but total cost remains unknown', () => {
  const state = api([usage(), usage({ usage_id: 'USE-2', pricing_snapshot: snapshot({ output_per_million: null }) })]);
  state.budget_usd = 10;
  const result = summarizeApi(state, { tasks });
  assert.equal(result.cost_usd, null);
  near(result.known_cost_usd, 0.3225);
  assert.equal(result.unpriced_entries, 1);
  assert.equal(result.entries, 2);
  assert.equal(result.remaining_budget_usd, null);
  assert.equal(result.total_tokens, 240000);
});

test('kind filter separates manual, estimates, and synthetic records', () => {
  const state = api([
    usage({ usage_id: 'USE-1', kind: 'manual', source: 'Ручной перенос отчёта, провайдер не подключён.' }),
    usage({ usage_id: 'USE-2', kind: 'estimate' }),
    usage({ usage_id: 'USE-3', kind: 'synthetic' }),
  ]);
  assert.equal(summarizeApi(state, { tasks }).entries, 3);
  for (const kind of ['manual', 'estimate', 'synthetic']) assert.equal(summarizeApi(state, { tasks, kind }).entries, 1);
  assert.throws(() => summarizeApi(state, { tasks, kind: 'verified_api' }));
});

test('grouped model and agent totals agree with the selected records', () => {
  const state = api([usage(), usage({ usage_id: 'USE-2', model_id: 'MODEL-2', task_id: 'HND-002' })]);
  state.models.push(model({ model_id: 'MODEL-2' }));
  const result = summarizeApi(state, { tasks });
  assert.equal(result.by_model.length, 2);
  assert.equal(result.by_agent.length, 2);
  assert.equal(result.by_agent.find(x => x.agent_id === 'architect').total_tokens, 120000);
  assert.equal(result.by_model.reduce((sum, x) => sum + x.total_tokens, 0), result.total_tokens);
});

test('UI usage with assignment and recording snapshots validates', () => {
  const entry = usage({ agent_id: 'developer', recorded_at: '2026-12-05T12:05:00.000Z' });
  const state = api([entry]);
  assert.equal(validateApi(state, { tasks }).ok, true);
  assert.equal(summarizeApi(state, { tasks }).by_agent[0].agent_id, 'developer');
  assert.equal(Object.hasOwn(createUsage(), 'recorded_at'), false);
  assert.equal(Object.hasOwn(createUsage(), 'agent_id'), false);
});

test('invalid optional agent or recording snapshot is rejected', () => {
  for (const agent_id of [null, 42, {}, [], '   ', 'x'.repeat(301)]) {
    assert.equal(validateApi(api([usage({ agent_id })]), { tasks }).ok, false);
  }
  for (const recorded_at of [null, '', '2026-12-05', 123]) {
    assert.equal(validateApi(api([usage({ recorded_at })]), { tasks }).ok, false);
  }
});

test('historical role snapshots preserve valid Unicode and spaced task names without merging', () => {
  const declaredRoles = ['разработчик', 'Review Agent', ' review agent ', 'A'.repeat(300), '<role fixture>'];
  const entries = declaredRoles.map((agent_id, index) => usage({ usage_id: 'ROLE-' + index, agent_id }));
  const state = api(entries);
  assert.equal(validateApi(state, { tasks }).ok, true);
  const restored = JSON.parse(JSON.stringify(state));
  assert.equal(validateApi(restored, { tasks }).ok, true);
  const groups = summarizeApi(restored, { tasks }).by_agent;
  assert.equal(groups.length, declaredRoles.length);
  for (const declared of declaredRoles) assert.equal(groups.find(group => group.agent_id === declared)?.entries, 1);
  assert.deepEqual(restored.usage.map(entry => entry.agent_id), declaredRoles);
});

test('reassignment cannot rewrite historical agent grouping with an explicit snapshot', () => {
  const state = api([usage({ agent_id: 'developer', recorded_at: NOW })]);
  const reassigned = tasks.map(task => ({ ...task, target_agent: 'new_executor' }));
  assert.equal(summarizeApi(state, { tasks: reassigned }).by_agent[0].agent_id, 'developer');
  const legacy = api([usage()]);
  assert.equal(summarizeApi(legacy, { tasks: reassigned }).by_agent[0].agent_id, 'new_executor');
  const explicitUnknown = api([usage({ agent_id: '' })]);
  assert.equal(validateApi(explicitUnknown, { tasks }).ok, true);
  assert.equal(summarizeApi(explicitUnknown, { tasks: reassigned }).by_agent[0].agent_id, 'unassigned');
});

test('budget is nullable, nonnegative, and remaining amount can be negative', () => {
  const state = api(); state.budget_usd = 0.1;
  near(summarizeApi(state, { tasks }).remaining_budget_usd, -0.2225);
  state.budget_usd = -1;
  assert.equal(validateApi(state, { tasks }).ok, false);
});

test('explicit task/model references and duplicate identifiers are checked', () => {
  assert.equal(validateApi(api(), { tasks: [] }).ok, false);
  assert.equal(validateApi(api()).ok, true);
  assert.equal(validateApi({ ...api(), models: [] }, { tasks }).ok, false);
  assert.equal(validateApi(api([usage(), usage()]), { tasks }).ok, false);
  const state = api(); state.models.push(model());
  assert.equal(validateApi(state, { tasks }).ok, false);
});

test('confirmed metadata needs sources and dates; manual usage needs provenance', () => {
  const state = api(); state.models[0].knowledge = 'confirmed';
  assert.equal(validateApi(state, { tasks }).ok, false);
  state.models[0].price_source = 'Вручную введённый источник.'; state.models[0].price_checked_at = NOW;
  assert.equal(validateApi(state, { tasks }).ok, true);
  assert.equal(validateApi(api([usage({ kind: 'manual', source: '' })]), { tasks }).ok, false);
  assert.equal(validateApi(api([usage({ pricing_snapshot: snapshot({ knowledge: 'confirmed', source: '' }) })]), { tasks }).ok, false);
});

test('strict telemetry shape excludes endpoints, keys, executable data, and broken dates', () => {
  assert.equal(validateApi({ ...createApiState(), api_key: 'placeholder' }).ok, false);
  const state = api(); state.models[0].endpoint = 'https://example.test';
  assert.equal(validateApi(state, { tasks }).ok, false);
  const fn = api(); fn.extra = () => true;
  assert.equal(validateApi(fn).ok, false);
  const cycle = api(); cycle.extra = cycle;
  assert.equal(validateApi(cycle).ok, false);
  assert.equal(validateApi(api([usage({ at: '2026-12-05' })]), { tasks }).ok, false);
});

test('start/stop design timer is immutable and does not change usage or tasks', () => {
  const state = api(); const before = JSON.stringify(state);
  const started = startDesignTimer(state, 'HND-001', NOW);
  assert.equal(started.ok, true);
  assert.equal(JSON.stringify(state), before);
  assert.deepEqual(started.api.usage, state.usage);
  assert.equal(elapsedDesignMs(started.api, '2026-12-05T12:01:30.000Z'), 90000);
  const stopped = stopDesignTimer(started.api, '2026-12-05T12:02:00.000Z');
  assert.equal(stopped.ok, true);
  assert.equal(stopped.api.timers[0].elapsed_ms, 120000);
  assert.equal(started.api.timers[0].stopped_at, null);
  assert.equal(validateApi(stopped.api, { tasks }).ok, true);
  assert.equal(elapsedDesignMs(stopped.api, '2026-12-05T13:00:00.000Z'), 120000);
});

test('only one timer may run and stopping twice does not add duration', () => {
  const started = startDesignTimer(createApiState(), 'HND-001', NOW);
  assert.equal(startDesignTimer(started.api, 'HND-002', NOW).ok, false);
  const stopped = stopDesignTimer(started.api, '2026-12-05T12:01:00.000Z');
  assert.equal(stopDesignTimer(stopped.api, '2026-12-05T12:02:00.000Z').ok, false);
  assert.equal(elapsedDesignMs(stopped.api, '2026-12-05T13:00:00.000Z'), 60000);
});

test('timer import rejects multiple active sessions or falsified duration', () => {
  const state = startDesignTimer(createApiState(), 'HND-001', NOW).api;
  state.timers.push({ ...state.timers[0], timer_id: 'TMR-OTHER', task_id: 'HND-002' });
  assert.equal(validateApi(state, { tasks }).ok, false);
  const stopped = stopDesignTimer(startDesignTimer(createApiState(), 'HND-001', NOW).api, '2026-12-05T12:01:00.000Z').api;
  stopped.timers[0].elapsed_ms = 999;
  assert.equal(validateApi(stopped, { tasks }).ok, false);
});

test('clock rollback is clamped to zero and never creates negative time', () => {
  const started = startDesignTimer(createApiState(), 'HND-001', NOW).api;
  assert.equal(elapsedDesignMs(started, '2026-12-05T11:59:00.000Z'), 0);
  const stopped = stopDesignTimer(started, '2026-12-05T11:59:00.000Z');
  assert.equal(stopped.ok, true);
  assert.equal(stopped.api.timers[0].elapsed_ms, 0);
  assert.equal(validateApi(stopped.api, { tasks }).ok, true);
});

test('stopped and ongoing design sessions sum without counting stopped sessions twice', () => {
  let state = startDesignTimer(createApiState(), 'HND-001', NOW).api;
  state = stopDesignTimer(state, '2026-12-05T12:01:00.000Z').api;
  state = startDesignTimer(state, 'HND-002', '2026-12-05T12:02:00.000Z').api;
  assert.equal(elapsedDesignMs(state, '2026-12-05T12:03:00.000Z'), 120000);
  assert.equal(validateApi(state, { tasks }).ok, true);
});
