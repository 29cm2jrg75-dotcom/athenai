import test from 'node:test';
import assert from 'node:assert/strict';
import { createTask } from '../dist/core.mjs';
import { createApiState, createModel, createUsage } from '../dist/telemetry.mjs';
import { criteriaSummary, deriveAttention, filterUsage, budgetSummary, cacheEconomics } from '../dist/insights.mjs';

const NOW = '2026-12-05T12:00:00.000Z';
const task = overrides => createTask({ task_id: 'TASK-1', title: 'Синтетическая задача', scope: 'Прочитать встроенный образец.', knowledge: 'confirmed',
  acceptance_criteria: [{ criterion_id: 'AC-1', text: 'Описан результат.', met: true, evidence_ids: ['EV-1'] }],
  evidence: [{ evidence_id: 'EV-1', summary: 'Синтетический результат.', reference: 'fixture://result', revision: 1, kind: 'synthetic', knowledge: 'confirmed' }],
  ...overrides,
});
const state = tasks => ({ tasks, claims: [], handoffs: [] });
const rates = overrides => ({ input_per_million: 2, cached_input_per_million: 0.5, output_per_million: 8, currency: 'USD', source: 'Синтетический тариф.', knowledge: 'tentative', ...overrides });
const row = overrides => createUsage({ usage_id: 'USE-1', task_id: 'TASK-1', model_id: 'MODEL-1', input_tokens: 100000, cached_input_tokens: 50000, output_tokens: 10000, calls: 1, kind: 'manual', source: 'Ручной учебный ввод; провайдер не проверен.', at: NOW, pricing_snapshot: rates(), ...overrides });
const api = rows => ({ ...createApiState(), budget_usd: 10, models: [createModel({ model_id: 'MODEL-1' }), createModel({ model_id: 'MODEL-2' })], usage: rows });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('criteria only count met items backed by every current confirmed evidence reference', () => {
  const t = task({ acceptance_criteria: [
    { criterion_id: 'AC-1', text: 'Текущий.', met: true, evidence_ids: ['EV-1'] },
    { criterion_id: 'AC-2', text: 'Частично отсутствует.', met: true, evidence_ids: ['EV-1', 'EV-MISSING'] },
    { criterion_id: 'AC-3', text: 'Не отмечен.', met: false, evidence_ids: ['EV-1'] },
    { criterion_id: 'AC-4', text: 'Без evidence.', met: true, evidence_ids: [] },
  ] });
  const before = JSON.stringify(t), result = criteriaSummary(t);
  assert.equal(result.done, 1);
  assert.equal(result.total, 4);
  assert.equal(result.percent, 25);
  assert.deepEqual(result.items[1].missing_evidence_ids, ['EV-MISSING']);
  assert.equal(JSON.stringify(t), before);
});

test('old revision or tentative evidence cannot inflate criterion progress', () => {
  const stale = task({ revision: 2 });
  assert.equal(criteriaSummary(stale).done, 0);
  const tentative = task(); tentative.evidence[0].knowledge = 'tentative';
  assert.equal(criteriaSummary(tentative).done, 0);
  const empty = task({ acceptance_criteria: [] });
  assert.equal(criteriaSummary(empty).percent, null);
});

test('attention distinguishes reasons from task count and never changes state', () => {
  const s = state([task({ status: 'blocked', block_reason: 'Вложение не проверено.', due_at: '2026-12-04T12:00:00Z' })]);
  s.claims.push({ claim_id: 'UNK-1', task_id: 'TASK-1', title: 'Совместимость неизвестна.', knowledge: 'unknown', blocking: true, implication: 'Реальное продолжение требует проверки.', next_step: 'Уточнить ОС.' });
  const before = JSON.stringify(s), result = deriveAttention(s, NOW);
  assert.equal(result.counts.blocked, 1);
  assert.equal(result.counts.overdue, 1);
  assert.equal(result.counts.unknown, 1);
  assert.equal(result.total, 3);
  assert.equal(result.task_count, 1);
  assert.equal(result.items[0].kind, 'blocked');
  assert.equal(JSON.stringify(s), before);
});

test('completed tasks and exact deadline are not marked overdue', () => {
  const s = state([task({ task_id: 'DONE', status: 'completed', due_at: '2026-12-01T12:00:00Z' }), task({ task_id: 'EXACT', due_at: NOW })]);
  assert.equal(deriveAttention(s, NOW).counts.overdue, 0);
  s.tasks[1].due_at = '2026-12-05T15:59:59.999+04:00';
  assert.equal(deriveAttention(s, NOW).counts.overdue, 1);
});

test('review attention identifies missing result/evidence and pending guardian separately', () => {
  const s = state([task({ status: 'review', result: '', evidence: [] })]);
  const result = deriveAttention(s, NOW);
  assert.equal(result.counts.contract, 1);
  assert.equal(result.counts.review, 1);
  assert.match(result.items.find(x => x.kind === 'contract').detail, /результат/);
  assert.match(result.items.find(x => x.kind === 'review').detail, /не подтверждены/);
});

test('nonblocking unknown and tentative claims do not invent blockers', () => {
  const s = state([task()]);
  s.claims = [{ claim_id: 'A', knowledge: 'unknown', blocking: false }, { claim_id: 'B', knowledge: 'tentative', blocking: true }];
  assert.equal(deriveAttention(s, NOW).counts.unknown, 0);
});

test('period all preserves future estimates and erroneous future manual records', () => {
  const data = api([row(), row({ usage_id: 'FUTURE', kind: 'estimate', at: '2026-12-06T12:00:00Z' }), row({ usage_id: 'FUTURE-MANUAL', at: '2026-12-07T12:00:00Z' })]);
  assert.equal(filterUsage(data, { nowISO: NOW }).length, 3);
  assert.equal(filterUsage(data, { period: '7d', nowISO: NOW }).length, 1);
});

test('rolling intervals use parsed instants with inclusive boundaries', () => {
  const data = api([
    row({ usage_id: 'START', at: '2026-11-28T16:00:00+04:00' }),
    row({ usage_id: 'BEFORE', at: '2026-11-28T11:59:59.999Z' }),
    row({ usage_id: 'END', at: '2026-12-05T16:00:00+04:00' }),
    row({ usage_id: 'AFTER', at: '2026-12-05T12:00:00.001Z' }),
  ]);
  assert.deepEqual(filterUsage(data, { period: '7d', nowISO: NOW }).map(x => x.usage_id), ['START', 'END']);
});

test('model, task, and provenance filters compose without mixing manual and synthetic', () => {
  const data = api([row(), row({ usage_id: 'SYN', kind: 'synthetic' }), row({ usage_id: 'OTHER-MODEL', model_id: 'MODEL-2' }), row({ usage_id: 'OTHER-TASK', task_id: 'TASK-2' })]);
  const before = JSON.stringify(data);
  const result = filterUsage(data, { kind: 'manual', model_id: 'MODEL-1', task_id: 'TASK-1', nowISO: NOW });
  assert.deepEqual(result.map(x => x.usage_id), ['USE-1']);
  assert.equal(JSON.stringify(data), before);
  assert.throws(() => filterUsage(data, { period: 'week', nowISO: NOW }));
  assert.throws(() => filterUsage(data, { nowISO: '2026-12-05' }));
});

test('budget always includes all models, tasks, dates for selected kind', () => {
  const data = api([row(), row({ usage_id: 'OLD', model_id: 'MODEL-2', task_id: 'TASK-2', at: '2026-01-01T00:00:00Z' }), row({ usage_id: 'FUTURE', at: '2026-12-06T00:00:00Z' })]);
  const report = budgetSummary(data, { kind: 'manual', model_id: 'MODEL-1', task_id: 'TASK-1', period: '7d', nowISO: NOW });
  assert.equal(report.entries, 3);
  assert.equal(report.future_count, 1);
  near(report.cost_usd, 0.615);
  near(report.remaining_budget_usd, 9.385);
  assert.equal(report.scope, 'all_models_all_tasks_all_dates');
});

test('all-kind budget never combines forecasts, manual rows, and synthetic rows as spend', () => {
  const data = api([row(), row({ usage_id: 'EST', kind: 'estimate' }), row({ usage_id: 'SYN', kind: 'synthetic' })]);
  const report = budgetSummary(data, { kind: 'all', nowISO: NOW });
  assert.equal(report.cost_usd, null);
  assert.equal(report.known_cost_usd, null);
  assert.equal(report.remaining_budget_usd, null);
  assert.equal(report.by_kind.length, 3);
  for (const group of report.by_kind) near(group.cost_usd, 0.205);
});

test('unknown tariffs preserve an incomplete global budget instead of false remaining funds', () => {
  const data = api([row(), row({ usage_id: 'UNKNOWN', pricing_snapshot: rates({ output_per_million: null }) })]);
  const report = budgetSummary(data, { kind: 'manual', nowISO: NOW });
  assert.equal(report.cost_usd, null);
  near(report.known_cost_usd, 0.205);
  assert.equal(report.remaining_budget_usd, null);
});

test('cache economics uses only each historical snapshot and input counterfactual', () => {
  const data = api([row()]);
  data.models[0].input_per_million = 99999;
  const economics = cacheEconomics(data, { kind: 'manual', nowISO: NOW });
  near(economics.cache_share, 0.5);
  near(economics.baseline_input_cost_usd, 0.2);
  near(economics.actual_input_cost_usd, 0.125);
  near(economics.potential_savings_usd, 0.075);
  near(economics.potential_savings_pct, 37.5);
  assert.equal(economics.priced_entries, 1);
});

test('fully cached usage still needs uncached baseline rate to claim potential savings', () => {
  const data = api([row({ cached_input_tokens: 100000, pricing_snapshot: rates({ input_per_million: null }) })]);
  const economics = cacheEconomics(data, { kind: 'manual', nowISO: NOW });
  assert.equal(economics.cache_share, 1);
  assert.equal(economics.potential_savings_usd, null);
  assert.equal(economics.unpriced_entries, 1);
});

test('missing output tariff means row is not fully priced and savings remain unknown', () => {
  const data = api([row({ pricing_snapshot: rates({ output_per_million: null }) })]);
  const economics = cacheEconomics(data, { kind: 'manual', nowISO: NOW });
  assert.equal(economics.potential_savings_usd, null);
  assert.equal(economics.priced_entries, 0);
});

test('cache surcharge is negative savings and zero baseline has no invented percentage', () => {
  const data = api([row({ pricing_snapshot: rates({ input_per_million: 0, cached_input_per_million: 2 }) })]);
  const economics = cacheEconomics(data, { kind: 'manual', nowISO: NOW });
  near(economics.potential_savings_usd, -0.1);
  assert.equal(economics.potential_savings_pct, null);
});

test('empty economics and all-kind view do not invent aggregate efficiency', () => {
  const empty = cacheEconomics(api([]), { kind: 'manual', nowISO: NOW });
  assert.equal(empty.cache_share, null);
  assert.equal(empty.potential_savings_usd, null);
  const mixed = cacheEconomics(api([row(), row({ usage_id: 'SYN', kind: 'synthetic' })]), { nowISO: NOW });
  assert.equal(mixed.cache_share, null);
  assert.equal(mixed.potential_savings_usd, null);
  assert.equal(mixed.by_kind.find(x => x.kind === 'manual').potential_savings_usd > 0, true);
});
