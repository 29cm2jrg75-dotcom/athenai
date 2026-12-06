import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { SAFE_ACTIONS, BLOCKED_ACTIONS, attemptHandoff } from '../dist/core.mjs';
import { createInitialState } from '../dist/seed.mjs';
import { inspectGuardianTask } from '../dist/guardian.mjs';
import {
  MISSION_SCENARIO_AT, MISSION_LIMITS, WHAT_IF_SCENARIOS,
  inspectMissionTask, evaluateDecision, createBaseline, compareBaseline,
  createCapsule, inspectCapsule,
} from '../dist/mission.mjs';

const clone = value => structuredClone(value);
const ready = (overrides = {}) => ({
  task_id: 'MISSION-READY', title: 'Synthetic review fixture',
  source_agent: 'architect', target_agent: 'developer', scope: 'Review the synthetic contract; local design only.',
  status: 'review', knowledge: 'confirmed', synthetic: true, revision: 1, priority: 'normal',
  allowed_actions: SAFE_ACTIONS.map(row => row.id), blocked_actions: BLOCKED_ACTIONS.map(row => row.id),
  requested_action: 'validate_fixture', attachments: [],
  evidence: [{ evidence_id: 'EVD-1', summary: 'Synthetic evidence for the contract.', reference: 'fixture://mission/1',
    revision: 1, kind: 'synthetic', knowledge: 'confirmed' }],
  acceptance_criteria: [{ criterion_id: 'AC-1', text: 'Contract boundaries documented.', met: true, evidence_ids: ['EVD-1'] }],
  result: 'The synthetic contract describes fields and restrictions.', block_reason: '',
  review: { reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 1, evidence_ids: ['EVD-1'],
    note: 'Synthetic role checked this fixture.', provenance: 'synthetic' },
  created_at: MISSION_SCENARIO_AT, updated_at: MISSION_SCENARIO_AT, ...overrides,
});
const workspace = (task, extra = {}) => ({ schema_version: 1, mode: 'design-only', public_demo: true,
  tasks: [task], handoffs: [], events: [], decisions: [], claims: [], test_runs: [], ...extra });
const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
    : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
const rehash = capsule => {
  const { integrity, ...unsigned } = capsule;
  capsule.integrity = { ...integrity, sha256: createHash('sha256').update(canonical(unsigned)).digest('hex') };
  return capsule;
};
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};
const errorCode = result => result.errors?.[0]?.code;

test('inspection uses the existing Guardian gates without merging packet and completion', () => {
  const task = ready(), state = workspace(task);
  const actual = inspectMissionTask(task, state);
  const expected = inspectGuardianTask(task, state);
  assert.equal(actual.ok, true);
  assert.equal(actual.inspection.packet_verdict, expected.packet_verdict);
  assert.equal(actual.inspection.completion_verdict, expected.completion_verdict);
  assert.deepEqual(actual.inspection.checks.slice(0, -1), expected.checks.map(({ id, pass }) => ({ id, pass })));
  assert.equal(actual.inspection.context_valid, true);
  assert.equal(actual.inspection.real_independence, 'unknown');
});

test('negative what-if scenarios change detached copies and expose the exact failing gates', () => {
  const task = ready(), state = workspace(task), before = JSON.stringify(state);
  freeze(state);
  const expectations = {
    remove_evidence: ['PASS', 'FAIL', 'completion:evidence'],
    self_review: ['PASS', 'FAIL', 'review:separate_role'],
    prohibited_action: ['FAIL', 'FAIL', 'packet:requested_action'],
    advance_revision: ['PASS', 'FAIL', 'review:revision'],
  };
  for (const [scenario, [packet, completion, blocker]] of Object.entries(expectations)) {
    const result = evaluateDecision(task, state, scenario);
    assert.equal(result.ok, true, scenario);
    assert.equal(result.before.packet_verdict, 'PASS');
    assert.equal(result.before.completion_verdict, 'PASS');
    assert.equal(result.after.packet_verdict, packet);
    assert.equal(result.after.completion_verdict, completion);
    assert.ok(result.added_blockers.includes(blocker));
    assert.ok(result.changes.length);
    assert.equal(result.read_only, true);
  }
  assert.equal(JSON.stringify(state), before);
  assert.equal(WHAT_IF_SCENARIOS.length, 5);
});

test('unchanged what-if reports no fabricated differences or improvements', () => {
  const task = ready({ knowledge: 'unknown' }), state = workspace(task);
  const result = evaluateDecision(task, state, 'unchanged');
  assert.equal(result.ok, true);
  assert.deepEqual(result.before, result.after);
  assert.deepEqual(result.changes, []);
  assert.deepEqual(result.added_blockers, []);
  assert.deepEqual(result.removed_blockers, []);
  assert.equal(result.before.packet_verdict, 'FAIL');
  assert.equal(errorCode(evaluateDecision(task, state, 'execute_code')), 'scenario_unknown');
});

test('baseline JSON round-trips, remains untrusted and never grants acceptance', () => {
  const task = ready({ knowledge: 'tentative' }), state = workspace(task);
  const created = createBaseline(task);
  assert.equal(created.ok, true);
  assert.deepEqual(JSON.parse(created.json), created.baseline);
  const result = compareBaseline(created.json, task, state);
  assert.equal(result.ok, true);
  assert.equal(result.verdict, 'UNCHANGED');
  assert.equal(result.current.packet_verdict, 'FAIL');
  assert.equal(result.baseline_untrusted, true);
  assert.equal(result.requires_recheck, false);
  assert.equal(created.baseline.scenario_at, MISSION_SCENARIO_AT);
  assert.equal(Object.hasOwn(created.baseline, 'signature'), false);
});

test('editing evidence contents with the same ID and revision invalidates prior acceptance assumptions', () => {
  const before = ready(), baseline = createBaseline(before).baseline;
  const current = clone(before);
  current.evidence[0].summary = 'A different synthetic result under the same evidence ID.';
  const result = compareBaseline(baseline, current, workspace(current));
  assert.equal(result.ok, true);
  assert.deepEqual(result.changed_fields, ['evidence']);
  assert.deepEqual(result.changes.map(row => row.path), ['evidence.0.summary']);
  assert.deepEqual(result.stale.changed_evidence_ids, ['EVD-1']);
  assert.equal(result.requires_recheck, true);
  assert.equal(result.stale.review, true);
  assert.equal(result.stale.acceptance, true);
  // The comparison supplies historical information that current-field checks
  // cannot know; it does not rewrite the authoritative Guardian verdict.
  assert.equal(result.current.completion_verdict, 'PASS');
  assert.equal(current.review.verdict, 'PASS');
  assert.equal(baseline.task.evidence[0].summary, before.evidence[0].summary);
});

test('revision changes list stale evidence and review without silently updating either', () => {
  const before = ready(), current = { ...clone(before), revision: 2 };
  const result = compareBaseline(createBaseline(before).baseline, current, workspace(current));
  assert.equal(result.ok, true);
  assert.deepEqual(result.stale.evidence_ids, ['EVD-1']);
  assert.ok(result.stale.reasons.includes('review_revision_stale'));
  assert.equal(result.stale.acceptance, true);
  assert.equal(result.current.completion_verdict, 'FAIL');
  assert.equal(current.review.reviewed_revision, 1);
});

test('a later block invalidates acceptance without pretending the unchanged review text was edited', () => {
  const before = ready({ status: 'completed' }), current = ready({ status: 'blocked', block_reason: 'Synthetic unresolved blocker.' });
  const result = compareBaseline(createBaseline(before).baseline, current, workspace(current));
  assert.equal(result.ok, true);
  assert.equal(result.requires_recheck, true);
  assert.equal(result.stale.acceptance, true);
  assert.equal(result.stale.review, false);
  assert.ok(result.stale.reasons.includes('workflow_changed'));
  assert.equal(result.current.completion_verdict, 'FAIL');
});

test('change control lists added optional fields and does not invent a content change for object-key order', () => {
  const before = ready(), current = { ...clone(before), planned_minutes: 25 };
  const baseline = createBaseline(before).baseline;
  const result = compareBaseline(baseline, current, workspace(current));
  assert.equal(result.ok, true);
  assert.deepEqual(result.changes, [{ path: 'planned_minutes', before: null, after: 25,
    before_present: false, after_present: true }]);
  assert.equal(result.stale.review, false);
  const reordered = Object.fromEntries(Object.entries(before).reverse());
  reordered.review = Object.fromEntries(Object.entries(before.review).reverse());
  const unchanged = compareBaseline(baseline, reordered, workspace(reordered));
  assert.equal(unchanged.verdict, 'UNCHANGED');
  assert.deepEqual(unchanged.changed_fields, []);
  assert.equal(unchanged.requires_recheck, false);
});

test('wrong task baseline, unknown keys and non-synthetic evidence fail closed', () => {
  const task = ready(), baseline = createBaseline(task).baseline;
  const other = ready({ task_id: 'OTHER' });
  assert.equal(errorCode(compareBaseline(baseline, other, workspace(other))), 'baseline_task_mismatch');
  const extra = clone(baseline); extra.approved = true;
  assert.equal(errorCode(compareBaseline(extra, task, workspace(task))), 'unknown_field');
  const manual = clone(task); manual.evidence[0].kind = 'manual';
  assert.equal(errorCode(createBaseline(manual)), 'synthetic_only');
  const realDate = ready({ created_at: '2026-12-05T00:00:00Z' });
  assert.equal(errorCode(createBaseline(realDate)), 'scenario_date');
  const invalidDate = ready({ created_at: '2030-02-30T00:00:00Z' });
  assert.equal(errorCode(createBaseline(invalidDate)), 'scenario_date');
});

test('capsules are deterministic, contain minimal selected context and independently reproduce', async () => {
  const state = createInitialState(), task = state.tasks[0], saved = JSON.stringify(state);
  freeze(state);
  const first = await createCapsule(task, state), second = await createCapsule(task, state);
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.equal(first.json, second.json);
  assert.equal(first.capsule.scenario_at, MISSION_SCENARIO_AT);
  assert.equal(first.capsule.payload.context.tasks.length, state.tasks.length);
  assert.deepEqual(Object.keys(first.capsule.payload.context.tasks[0]).sort(), ['scope', 'source_agent', 'synthetic', 'target_agent', 'task_id']);
  assert.equal(Object.hasOwn(first.capsule.payload, 'events'), false);
  assert.equal(first.json.includes('2026-'), false);
  assert.equal(first.json.includes('sources'), false);
  const inspected = await inspectCapsule(first.json);
  assert.equal(inspected.ok, true, JSON.stringify(inspected));
  assert.equal(inspected.integrity_verified, true);
  assert.equal(inspected.reproduced, true);
  assert.deepEqual(inspected.inspection, first.inspection);
  assert.equal(inspected.authenticity, 'unknown');
  assert.equal(inspected.context_scope, 'exported-index-only');
  assert.equal(JSON.stringify(state), saved);
});

test('a valid capsule may reproduce FAIL without approving the task or changing its status', async () => {
  const task = ready({ knowledge: 'unknown' }), state = workspace(task);
  const exported = await createCapsule(task, state);
  assert.equal(exported.ok, true);
  const inspected = await inspectCapsule(exported.json);
  assert.equal(inspected.ok, true);
  assert.equal(inspected.inspection.packet_verdict, 'FAIL');
  assert.equal(inspected.inspection.completion_verdict, 'FAIL');
  assert.equal(task.status, 'review');
  assert.equal(task.knowledge, 'unknown');
});

test('capsules retain duplicate candidates and only handoffs belonging to the selected task', async () => {
  const task = ready(), other = ready({ task_id: 'OTHER' });
  const handoff = { ...attemptHandoff({ ...task, status: 'assigned' }).attempt, created_at: MISSION_SCENARIO_AT };
  const otherHandoff = { ...attemptHandoff({ ...other, status: 'assigned' }).attempt, created_at: MISSION_SCENARIO_AT };
  const state = workspace(task, { tasks: [task, other], handoffs: [handoff, otherHandoff] });
  const exported = await createCapsule(task, state);
  assert.equal(exported.ok, true, JSON.stringify(exported));
  assert.deepEqual(exported.inspection.possible_duplicates, ['OTHER']);
  assert.equal(exported.capsule.payload.context.handoffs.length, 1);
  const inspected = await inspectCapsule(exported.json);
  assert.equal(inspected.ok, true);
  assert.deepEqual(inspected.inspection.possible_duplicates, ['OTHER']);
});

test('content tampering fails integrity and even a recomputed hash cannot hide changed checks', async () => {
  const task = ready(), capsule = (await createCapsule(task, workspace(task))).capsule;
  const changed = clone(capsule); changed.payload.task.evidence[0].knowledge = 'unknown';
  const mismatch = await inspectCapsule(changed);
  assert.equal(mismatch.ok, false);
  assert.ok(mismatch.errors.some(error => error.code === 'integrity_mismatch'));
  assert.ok(mismatch.errors.some(error => error.code === 'checks_mismatch'));
  const rehashed = await inspectCapsule(rehash(changed));
  assert.equal(rehashed.ok, false);
  assert.equal(rehashed.integrity_verified, true);
  assert.equal(rehashed.inspection.completion_verdict, 'FAIL');
  assert.ok(rehashed.errors.some(error => error.code === 'checks_mismatch'));
});

test('recalculated checks and hashes still cannot authenticate a capsule author', async () => {
  const task = ready(); task.evidence[0].summary = 'Different fictional prose.';
  const exported = await createCapsule(task, workspace(task));
  const result = await inspectCapsule(exported.json);
  assert.equal(result.ok, true);
  assert.equal(result.authenticity, 'unknown');
  assert.equal(result.inspection.real_independence, 'unknown');
});

test('strict capsule schema rejects unknown and prototype keys at every supported boundary', async () => {
  const task = ready(), base = (await createCapsule(task, workspace(task))).capsule;
  for (const path of ['root', 'task', 'evidence', 'context', 'index', 'checks', 'integrity']) {
    const capsule = clone(base);
    const target = ({ root: capsule, task: capsule.payload.task, evidence: capsule.payload.task.evidence[0],
      context: capsule.payload.context, index: capsule.payload.context.tasks[0], checks: capsule.checks,
      integrity: capsule.integrity })[path];
    target.unexpected_field = true;
    assert.equal(errorCode(await inspectCapsule(capsule)), 'unknown_field', path);
  }
  for (const forbidden of ['__proto__', 'constructor', 'prototype']) {
    const malicious = JSON.stringify(base).replace('"scope":', JSON.stringify(forbidden) + ':{"polluted":true},"scope":');
    assert.equal(errorCode(await inspectCapsule(malicious)), 'forbidden_key');
  }
  assert.equal({}.polluted, undefined);
});

test('accessor objects are rejected without invoking getters or serialization hooks', async () => {
  let called = 0;
  const task = ready();
  Object.defineProperty(task, 'title', { enumerable: true, get() { called++; return 'not allowed'; } });
  assert.equal(errorCode(createBaseline(task)), 'json_accessor');
  assert.equal(called, 0);
  const executable = ready(); executable.toJSON = () => { called++; return {}; };
  assert.equal(errorCode(createBaseline(executable)), 'json_type');
  assert.equal(called, 0);
});

test('capsule byte, depth, version and array limits reject hostile envelopes', async () => {
  assert.equal(errorCode(await inspectCapsule(' '.repeat(MISSION_LIMITS.document_bytes + 1))), 'document_too_large');
  assert.equal(errorCode(await inspectCapsule('{broken')), 'invalid_json');
  const task = ready(), base = (await createCapsule(task, workspace(task))).capsule;
  const version = clone(base); version.module_version = '99.0.0';
  assert.equal(errorCode(await inspectCapsule(version)), 'module_version');
  const tooMany = clone(base); tooMany.payload.context.tasks = Array(MISSION_LIMITS.tasks + 1).fill(base.payload.context.tasks[0]);
  assert.equal(errorCode(await inspectCapsule(tooMany)), 'array_limit');
  const deep = {}; let cursor = deep;
  for (let n = 0; n < MISSION_LIMITS.depth + 1; n++) cursor = cursor.child = {};
  assert.equal(errorCode(await inspectCapsule(deep)), 'json_depth');
  const cycle = {}; cycle.self = cycle;
  assert.equal(errorCode(await inspectCapsule(cycle)), 'json_cycle');
  const oversizedObject = { rows: Array(40).fill('Ж'.repeat(10000)) };
  assert.equal(errorCode(await inspectCapsule(oversizedObject)), 'document_too_large');
});

test('broken handoff chain and forbidden fields inside canonical payload are rejected', async () => {
  const task = ready();
  const handoff = { ...attemptHandoff({ ...task, status: 'assigned' }).attempt, created_at: MISSION_SCENARIO_AT };
  assert.equal(handoff.kind, 'accepted');
  const base = (await createCapsule(task, workspace(task, { handoffs: [handoff] }))).capsule;
  const broken = clone(base); broken.payload.context.handoffs[0].prior_attempt_id = 'MISSING';
  const result = await inspectCapsule(rehash(broken));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(row => row.code === 'context_invalid'));
  const embedded = clone(base);
  const payload = JSON.parse(embedded.payload.context.handoffs[0].canonical_payload);
  Object.defineProperty(payload, '__proto__', { enumerable: true, value: { polluted: true } });
  embedded.payload.context.handoffs[0].canonical_payload = JSON.stringify(payload);
  assert.equal(errorCode(await inspectCapsule(embedded)), 'forbidden_key');
});

test('prohibited policy expansion cannot be accepted by a rehashed capsule', async () => {
  const task = ready(), base = (await createCapsule(task, workspace(task))).capsule;
  base.payload.task.allowed_actions.push('execute_code');
  base.payload.task.requested_action = 'execute_code';
  const result = await inspectCapsule(rehash(base));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(row => row.code === 'context_invalid'));
  assert.equal(result.inspection.packet_verdict, 'FAIL');
});

test('returned records are detached from inputs, so callers cannot mutate the live workspace through reports', async () => {
  const task = ready(), state = workspace(task), initial = JSON.stringify(state);
  const baseline = createBaseline(task).baseline;
  baseline.task.title = 'Changed outside';
  const capsule = (await createCapsule(task, state)).capsule;
  capsule.payload.task.title = 'Changed capsule';
  capsule.payload.context.tasks[0].scope = 'Changed context';
  assert.equal(JSON.stringify(state), initial);
});
