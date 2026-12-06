import test from 'node:test';
import assert from 'node:assert/strict';
import { createTask, BLOCKED_ACTIONS, validateWorkspace } from '../dist/core.mjs';
import { inspectGuardianTask, reportGuardian, runGuardianSuite } from '../dist/guardian.mjs';

const NOW = '2026-12-05T12:00:00.000Z';
const ready = overrides => createTask({
  task_id: 'REVIEW-1', title: 'Проверка локальной приёмки', scope: 'Прочитать встроенный образец.', knowledge: 'confirmed', status: 'review',
  result: 'Описаны поля карточки и границы.',
  evidence: [{ evidence_id: 'EV-1', summary: 'Синтетический результат с полями карточки.', reference: 'fixture://one', revision: 1, kind: 'synthetic', knowledge: 'confirmed' }],
  acceptance_criteria: [{ criterion_id: 'AC-1', text: 'Все поля описаны.', met: true, evidence_ids: ['EV-1'] }],
  review: { reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 1, evidence_ids: ['EV-1'], note: 'Синтетическая роль сверила поля.', provenance: 'synthetic' },
  created_at: NOW, updated_at: NOW, ...overrides,
});

for (const result of runGuardianSuite().cases) {
  test(`${result.id}: ${result.name}`, () => assert.equal(result.actual, result.expected));
}

test('inspection does not mutate the task or promote a real independence status', () => {
  const task = ready(); const before = JSON.stringify(task);
  const report = inspectGuardianTask(task, { tasks: [task], handoffs: [] });
  assert.equal(report.packet_verdict, 'PASS');
  assert.equal(report.completion_verdict, 'PASS');
  assert.equal(report.real_independence, 'unknown');
  assert.equal(report.synthetic, true);
  assert.equal(task.status, 'review');
  assert.equal(JSON.stringify(task), before);
  assert.deepEqual(inspectGuardianTask(task, { tasks: [task], handoffs: [] }), report);
});

test('completed inspection verifies conditions without reopening a persisted task', () => {
  const task = ready({ status: 'completed' }); const before = JSON.stringify(task);
  assert.equal(inspectGuardianTask(task).completion_verdict, 'PASS');
  task.review.provenance = 'unverified';
  assert.equal(inspectGuardianTask(task).completion_verdict, 'FAIL');
  assert.equal(task.status, 'completed');
  assert.notEqual(JSON.stringify(task), before);
});

test('even complete fields cannot bypass stage eligibility', () => {
  for (const status of ['inbox', 'assigned', 'in_progress', 'blocked']) {
    const result = inspectGuardianTask(ready({ status }));
    assert.equal(result.completion_applicable, false);
    assert.equal(result.completion_verdict, 'FAIL');
    assert.ok(result.blockers.some(item => item.id === 'completion:stage'));
  }
});

test('source guardian cannot also approve its own result', () => {
  const result = inspectGuardianTask(ready({ source_agent: 'guardian' }));
  assert.equal(result.completion_verdict, 'FAIL');
  assert.ok(result.checks.some(item => item.id === 'review:separate_role' && item.pass === false));
});

test('malformed context or input fails closed without treating an empty context as permission', () => {
  assert.equal(inspectGuardianTask(null).packet_verdict, 'FAIL');
  assert.equal(inspectGuardianTask(ready(), { handoffs: {} }).packet_verdict, 'FAIL');
  const cyclic = ready(); cyclic.cycle = cyclic;
  assert.equal(inspectGuardianTask(cyclic).packet_verdict, 'FAIL');
  assert.equal(inspectGuardianTask({ ...ready(), acceptance_criteria: [null] }).packet_verdict, 'FAIL');
});

test('report distinguishes an earlier valid stage from an applicable failed acceptance', () => {
  const tasks = [ready({ task_id: 'EARLY', status: 'assigned' }), ready({ task_id: 'GOOD' }), ready({ task_id: 'BAD', result: '' })];
  const state = { tasks, handoffs: [] };
  const before = JSON.stringify(state);
  const report = reportGuardian(state, NOW);
  assert.equal(report.total, 3);
  assert.equal(report.packet_pass, 3);
  assert.equal(report.completion_pass, 1);
  assert.equal(report.needs_attention, 1);
  assert.equal(JSON.stringify(state), before);
  assert.equal(report.unknowns.length, 6);
  assert.ok(report.unknowns.some(item => item.id === 'GUARD-RELAY'));
  assert.ok(report.unknowns.some(item => item.id === 'GUARD-AUTH'));
});

test('report time is supplied explicitly and output is deterministic', () => {
  const state = { tasks: [ready()], handoffs: [] };
  assert.deepEqual(reportGuardian(state, NOW), reportGuardian(state, NOW));
  assert.throws(() => reportGuardian(state, '2026-12-05'));
});

test('fresh Guardian suite covers every fixed prohibition and includes benign near misses', () => {
  const first = runGuardianSuite(); const second = runGuardianSuite();
  assert.deepEqual(first, second);
  assert.equal(first.total, 31);
  assert.equal(first.failed, 0);
  for (const action of BLOCKED_ACTIONS) assert.ok(first.cases.some(item => item.name.includes(`Запрет ${action.id} `)));
  assert.ok(first.cases.some(item => item.category === 'positive' && item.name.includes('по словам')));
});

test('suite cases can be recorded through existing test_run schema without invented stored outcomes', () => {
  const task = ready();
  const state = { schema_version: 1, mode: 'design-only', tasks: [task], events: [], decisions: [], claims: [], handoffs: [], test_runs: [] };
  const before = JSON.stringify(state);
  const suite = runGuardianSuite();
  assert.equal(JSON.stringify(state), before);
  const recorded = { ...state, test_runs: [{ run_id: 'GUARD-RUN-1', at: NOW, ...suite }] };
  assert.equal(validateWorkspace(recorded).ok, true);
});
