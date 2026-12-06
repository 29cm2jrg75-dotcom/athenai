import test from 'node:test';
import assert from 'node:assert/strict';
import { createTask, attemptHandoff, validateWorkspace } from '../dist/core.mjs';
import { validatePublicWorkspace } from '../dist/public-demo.mjs';
import {
  createReliabilityState, validateReliability, prepareStatusTransition, verifyTransitionReceipt,
  prepareOperation, markOperationUnknown, confirmOperation, reconcileOperation,
  runAcceptanceScenario, runReliabilitySuite,
} from '../dist/reliability.mjs';

const AT = '2030-01-15T12:00:00.000Z';
const LATER = '2030-01-15T12:00:10.000Z';
const clone = value => JSON.parse(JSON.stringify(value));

function fixture() {
  const task = createTask({ task_id: 'TEST-REL', title: 'Synthetic transfer', scope: 'Read one synthetic fixture.',
    status: 'inbox', knowledge: 'confirmed', created_at: AT, updated_at: AT,
    acceptance_criteria: [{ criterion_id: 'AC-REL', text: 'Result names the required fields.', met: false, evidence_ids: [] }] });
  return { schema_version: 1, mode: 'design-only', public_demo: true, tasks: [task],
    events: [{ event_id: 'REQ-REL', task_id: task.task_id, at: AT, type: 'init', actor: 'synthetic',
      revision: 1, summary: 'Synthetic request', changes: [] }], handoffs: [], decisions: [], claims: [], test_runs: [] };
}

function transition(state, toStatus, suffix = '1') {
  const result = prepareStatusTransition(state, 'TEST-REL', toStatus, {
    sourceId: 'EVENT-' + suffix, receiptId: 'RECEIPT-' + suffix, at: AT,
  });
  assert.equal(result.ok, true, result.reason);
  state.tasks[0] = result.task; state.events.push(result.event); state.reliability = result.reliability;
  return result;
}

function preparedFixture() {
  const state = fixture();
  const result = prepareOperation(state, 'TEST-REL', { operationId: 'OP-REL', sourceId: 'REQ-REL', at: AT });
  assert.equal(result.ok, true, result.reason);
  state.reliability = result.reliability;
  return state;
}

function accept(state) {
  const result = attemptHandoff(state.tasks[0], { tasks: state.tasks, handoffs: state.handoffs });
  assert.equal(result.ok, true, result.reason);
  result.attempt.created_at = AT; state.handoffs.push(result.attempt);
  return result.attempt;
}

function unknown(state) {
  const result = markOperationUnknown(state, 'OP-REL', { at: AT, reason: 'Lost acknowledgement in a synthetic fixture.' });
  assert.equal(result.ok, true, result.reason);
  state.reliability = result.reliability;
  return result;
}

test('legacy workspace is valid without fabricating historical receipts', () => {
  const state = fixture();
  assert.deepEqual(validateReliability(state), { ok: true, errors: [] });
  assert.equal(Object.hasOwn(state, 'reliability'), false);
  assert.deepEqual(createReliabilityState(), { schema_version: 1, receipts: [], operations: [] });
});

test('bound transition returns three mutually linked records without mutating input', () => {
  const state = fixture(), before = JSON.stringify(state);
  const result = prepareStatusTransition(state, 'TEST-REL', 'assigned', { sourceId: 'EVENT-1', receiptId: 'RECEIPT-1', at: AT });
  assert.equal(result.ok, true, result.reason);
  assert.equal(JSON.stringify(state), before);
  assert.equal(result.event.event_id, result.receipt.source_id);
  assert.equal(result.event.receipt_binding.receipt_id, result.receipt.receipt_id);
  assert.equal(result.receipt.target_id, state.tasks[0].target_agent);
  assert.equal(result.receipt.target_object_id, 'task:TEST-REL');
  assert.equal(result.task.status, 'assigned');
  assert.equal(result.task.updated_at, AT);
  assert.equal(result.receipt.synthetic, true);
});

test('a committed bound transition can be recomputed against the current task', () => {
  const state = fixture(), result = transition(state, 'assigned');
  assert.deepEqual(validateReliability(state), { ok: true, errors: [] });
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(verifyTransitionReceipt(state, result.receipt, { taskId: 'TEST-REL', revision: 1,
    targetId: 'developer', targetObjectId: 'task:TEST-REL', toStatus: 'assigned' }).ok, true);
});

test('uncommitted source/receipt is not sufficient proof', () => {
  const state = fixture();
  const result = prepareStatusTransition(state, 'TEST-REL', 'assigned', { sourceId: 'EVENT-1', receiptId: 'RECEIPT-1', at: AT });
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'SOURCE_AMBIGUOUS');
  state.events.push(result.event);
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'RECEIPT_AMBIGUOUS');
});

for (const [label, expected] of [
  ['different task', { taskId: 'OTHER-TASK' }], ['different revision', { revision: 2 }],
  ['different executor', { targetId: 'other' }], ['different object', { targetObjectId: 'task:other' }],
  ['different status', { toStatus: 'completed' }],
]) test('receipt cannot authorize ' + label, () => {
  const state = fixture(), result = transition(state, 'assigned');
  assert.equal(verifyTransitionReceipt(state, result.receipt, expected).code, 'EXPECTED_BINDING');
});

test('duplicate sources and duplicate receipt identifiers fail closed', () => {
  const state = fixture(), result = transition(state, 'assigned');
  state.events.push(clone(result.event));
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'SOURCE_AMBIGUOUS');
  assert.equal(validateReliability(state).ok, false);
  state.events.pop(); state.reliability.receipts.push(clone(result.receipt));
  assert.equal(validateReliability(state).ok, false);
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'RECEIPT_AMBIGUOUS');
});

test('a stale receipt remains historical but cannot confirm the new revision', () => {
  const state = fixture(), result = transition(state, 'assigned');
  state.tasks[0].revision = 2; state.tasks[0].scope = 'New work under a new revision.';
  assert.deepEqual(validateReliability(state), { ok: true, errors: [] });
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'STALE_RECEIPT');
  assert.equal(state.reliability.receipts.length, 1);
});

function blockedFixture() {
  const state = fixture();
  const result = prepareStatusTransition(state, 'TEST-REL', 'blocked', {
    sourceId: 'BLOCK-EVENT', receiptId: 'BLOCK-RECEIPT', at: AT,
    blockReason: 'Synthetic dependency remains unresolved.',
  });
  assert.equal(result.ok, true, result.reason);
  state.tasks[0] = result.task; state.events.push(result.event); state.reliability = result.reliability;
  return state;
}

const unsafeSnapshotChanges = [
  ['non-virtual creation date', snapshot => { snapshot.created_at = '2026-12-06T12:00:00Z'; }],
  ['non-virtual update date', snapshot => { snapshot.updated_at = '2026-12-06T12:00:00Z'; }],
  ['non-virtual optional due date', snapshot => { snapshot.due_at = '2026-12-06T12:00:00Z'; }],
  ['manual evidence', snapshot => { snapshot.evidence = [{ evidence_id: 'M', summary: 'Claimed manual evidence',
    reference: 'fixture:manual', revision: 1, kind: 'manual', knowledge: 'confirmed' }]; }],
  ['unsafe allowed action', snapshot => { snapshot.allowed_actions = ['send_message']; }],
  ['removed global prohibition', snapshot => { snapshot.blocked_actions = snapshot.blocked_actions.filter(action => action !== 'send_message'); }],
  ['unsafe requested action', snapshot => { snapshot.requested_action = 'send_message'; }],
];

for (const [label, mutate] of unsafeSnapshotChanges) test('public import rejects ' + label + ' in historical blocked receipt', () => {
  const state = blockedFixture();
  state.tasks[0].revision = 2;
  assert.deepEqual(validatePublicWorkspace(state), { ok: true, errors: [] });
  const receipt = state.reliability.receipts[0];
  mutate(receipt.task_snapshot);
  const before = JSON.stringify(state);
  // The current task and outer schema remain safe; the imported historical
  // snapshot must be checked independently of blocked-transition readiness.
  assert.equal(validateWorkspace(state).ok, true);
  assert.equal(validatePublicWorkspace(state).ok, false);
  assert.equal(verifyTransitionReceipt(state, receipt).code, 'SNAPSHOT_PUBLIC_BOUNDARY');
  assert.equal(JSON.stringify(state), before);
});

test('public import applies the same snapshot boundary to prepared operation history', () => {
  for (const [label, mutate] of unsafeSnapshotChanges) {
    const state = preparedFixture();
    state.tasks[0].revision = 2;
    assert.deepEqual(validatePublicWorkspace(state), { ok: true, errors: [] });
    mutate(state.reliability.operations[0].task_snapshot);
    assert.equal(validateWorkspace(state).ok, true, label);
    assert.equal(validatePublicWorkspace(state).ok, false, label);
    const confirmation = confirmOperation(state, 'OP-REL', { at: LATER });
    assert.equal(confirmation.code, 'RELIABILITY_INVALID', label);
    assert.match(confirmation.reason, /историческ/i, label);
  }
});

test('blocking an unfinished public task preserves unknown knowledge and unverified attachments', () => {
  const state = fixture();
  state.tasks[0].knowledge = 'unknown';
  state.tasks[0].attachments = [{ attachment_id: 'UNVERIFIED', name: 'Pending fixture',
    reference: 'fixture:pending', sha256: '', verification: 'unverified' }];
  const result = prepareStatusTransition(state, 'TEST-REL', 'blocked', {
    sourceId: 'BLOCK-EVENT', receiptId: 'BLOCK-RECEIPT', at: AT,
    blockReason: 'The synthetic attachment has not been verified.',
  });
  assert.equal(result.ok, true, result.reason);
  state.tasks[0] = result.task; state.events.push(result.event); state.reliability = result.reliability;
  assert.equal(result.receipt.task_snapshot.knowledge, 'unknown');
  assert.equal(result.receipt.task_snapshot.attachments[0].verification, 'unverified');
  assert.deepEqual(validatePublicWorkspace(state), { ok: true, errors: [] });
  assert.equal(verifyTransitionReceipt(state, result.receipt).ok, true);
  state.tasks[0].revision = 2;
  assert.deepEqual(validatePublicWorkspace(state), { ok: true, errors: [] });
});

test('same-revision changed content cannot reuse proof even if status is unchanged', () => {
  const state = fixture(), result = transition(state, 'assigned');
  state.tasks[0].scope = 'A different scope pretending to be the same revision.';
  assert.equal(verifyTransitionReceipt(state, result.receipt).code, 'STALE_RECEIPT');
});

test('source target/source result tampering is detected by independent replay', () => {
  const state = fixture(); transition(state, 'assigned');
  state.events.at(-1).receipt_binding.target_id = 'wrong';
  assert.equal(validateReliability(state).ok, false);
  state.events.at(-1).receipt_binding.target_id = 'developer';
  state.events.at(-1).summary = 'Unconditional success';
  assert.equal(validateReliability(state).ok, false);
});

test('completion requires the actual core result, criterion evidence and synthetic reviewer', () => {
  const state = fixture(); state.tasks[0].status = 'review';
  const result = prepareStatusTransition(state, 'TEST-REL', 'completed', { sourceId: 'EVENT-1', receiptId: 'RECEIPT-1', at: AT });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'TRANSITION_REJECTED');
  assert.equal(Object.hasOwn(state, 'reliability'), false);
});

test('future or pre-snapshot timestamps and reused source ids are rejected', () => {
  const state = fixture();
  assert.equal(prepareStatusTransition(state, 'TEST-REL', 'assigned', { sourceId: 'REQ-REL', receiptId: 'PROOF', at: AT }).ok, false);
  assert.equal(prepareStatusTransition(state, 'TEST-REL', 'assigned', { sourceId: 'NEW-REL', receiptId: 'PROOF', at: '2026-01-01T00:00:00Z' }).ok, false);
  state.tasks[0].updated_at = LATER;
  assert.equal(prepareStatusTransition(state, 'TEST-REL', 'assigned', { sourceId: 'NEW-REL', receiptId: 'PROOF', at: AT }).code, 'RECEIPT_TIME');
});

test('deleting proofs or dropping the extension cannot silently downgrade new event history', () => {
  const state = fixture(); transition(state, 'assigned');
  const missing = clone(state); missing.reliability.receipts = [];
  assert.equal(validateReliability(missing).ok, false);
  delete missing.reliability;
  assert.equal(validateReliability(missing).ok, false);
});

test('task status must match the latest checked transition in its current revision', () => {
  const state = fixture(); transition(state, 'assigned');
  state.tasks[0].status = 'in_progress';
  assert.equal(validateReliability(state).ok, false);
});

test('imported history cannot reorder individually valid transitions into an impossible chain', () => {
  const state = runAcceptanceScenario().workspace;
  const first = state.events[1]; state.events[1] = state.events[2]; state.events[2] = first;
  assert.equal(validateReliability(state).ok, false);
});

test('normal handoff is prepared and confirmed without inventing lost acknowledgement', () => {
  const state = preparedFixture(); const accepted = accept(state);
  const result = confirmOperation(state, 'OP-REL', { at: LATER });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.operation.state, 'confirmed');
  assert.equal(result.operation.unknown_at, null);
  assert.equal(result.operation.unknown_reason, '');
  assert.equal(result.operation.accepted_attempt_id, accepted.attempt_id);
  state.reliability = result.reliability;
  assert.deepEqual(validateReliability(state), { ok: true, errors: [] });
  assert.equal(confirmOperation(state, 'OP-REL', { at: LATER }).duplicate, true);
  assert.equal(markOperationUnknown(state, 'OP-REL', { at: LATER, reason: 'Late failure' }).code, 'ALREADY_RECONCILED');
});

test('preparation and ordinary confirmation never create an accepted handoff', () => {
  const state = preparedFixture(), before = JSON.stringify(state);
  assert.equal(state.handoffs.length, 0);
  assert.equal(confirmOperation(state, 'OP-REL', { at: AT }).code, 'ACCEPTANCE_UNCONFIRMED');
  assert.equal(JSON.stringify(state), before);
});

test('same logical operation is reused even when caller supplies a new attempt id', () => {
  const state = preparedFixture();
  const result = prepareOperation(state, 'TEST-REL', { operationId: 'NEW-OP-ID', sourceId: 'REQ-REL', at: AT });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.duplicate, true);
  assert.equal(result.operation.operation_id, 'OP-REL');
  assert.equal(result.reliability.operations.length, 1);
});

test('same operation id with different content cannot silently become a new intent', () => {
  const state = preparedFixture(); state.tasks[0].scope = 'Changed scope';
  const result = prepareOperation(state, 'TEST-REL', { operationId: 'OP-REL', sourceId: 'REQ-REL', at: AT });
  assert.equal(result.code, 'INTENT_CONFLICT');
});

test('unknown outcome survives restart and blocks both original and new operation ids', () => {
  const state = preparedFixture(); unknown(state);
  const restarted = clone(state), before = JSON.stringify(restarted);
  for (const operationId of ['OP-REL', 'NEW-OP-ID']) {
    const result = prepareOperation(restarted, 'TEST-REL', { operationId, sourceId: 'REQ-REL', at: AT });
    assert.equal(result.code, 'OUTCOME_UNKNOWN');
  }
  assert.equal(JSON.stringify(restarted), before);
  assert.equal(confirmOperation(restarted, 'OP-REL', { at: AT }).code, 'OUTCOME_UNKNOWN');
});

test('live forward transitions stop for prepared or unknown operations while recording a block remains possible', () => {
  for (const phase of ['prepared', 'unknown']) {
    const state = preparedFixture();
    if (phase === 'unknown') unknown(state);
    const options = { sourceId: 'FORWARD-EVENT', receiptId: 'FORWARD-PROOF', at: AT };
    const advance = prepareStatusTransition(state, 'TEST-REL', 'assigned', options);
    assert.equal(advance.code, 'HANDOFF_UNRESOLVED');
    const blocked = prepareStatusTransition(state, 'TEST-REL', 'blocked', {
      ...options, blockReason: 'Resolve the interrupted synthetic handoff first.',
    });
    assert.equal(blocked.ok, true, blocked.reason);
    assert.equal(blocked.task.status, 'blocked');
  }
});

test('a later unresolved operation does not invalidate historical transition replay', () => {
  const state = fixture(), assigned = transition(state, 'assigned');
  const prepared = prepareOperation(state, 'TEST-REL', { operationId: 'OP-REL', sourceId: 'EVENT-1', at: AT });
  assert.equal(prepared.ok, true, prepared.reason);
  state.reliability = prepared.reliability;
  assert.deepEqual(validateReliability(state), { ok: true, errors: [] });
  assert.equal(verifyTransitionReceipt(state, assigned.receipt, { toStatus: 'assigned' }).ok, true);
  assert.equal(prepareStatusTransition(state, 'TEST-REL', 'in_progress', {
    sourceId: 'FORWARD-EVENT', receiptId: 'FORWARD-PROOF', at: AT,
  }).code, 'HANDOFF_UNRESOLVED');
});

test('missing acknowledgement cannot be replaced by an invented accepted result', () => {
  const state = preparedFixture(); unknown(state);
  const before = JSON.stringify(state);
  const result = reconcileOperation(state, 'OP-REL', { at: AT });
  assert.equal(result.code, 'ACCEPTANCE_UNCONFIRMED');
  assert.equal(JSON.stringify(state), before);
  assert.equal(state.reliability.operations[0].state, 'unknown');
});

test('reconciliation consumes exactly one matching accepted handoff without repeating it', () => {
  const state = preparedFixture(), accepted = accept(state); unknown(state);
  const restarted = clone(state), handoffsBefore = JSON.stringify(restarted.handoffs);
  const result = reconcileOperation(restarted, 'OP-REL', { at: LATER });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.operation.state, 'reconciled');
  assert.equal(result.operation.accepted_attempt_id, accepted.attempt_id);
  assert.equal(JSON.stringify(restarted.handoffs), handoffsBefore);
  restarted.reliability = result.reliability;
  assert.deepEqual(validateReliability(restarted), { ok: true, errors: [] });
  assert.equal(reconcileOperation(restarted, 'OP-REL', { at: LATER }).duplicate, true);
});

test('duplicate accepted results make recovery ambiguous', () => {
  const state = preparedFixture(), accepted = accept(state); unknown(state);
  state.handoffs.push({ ...accepted, attempt_id: 'SIM-DUPLICATED' });
  assert.equal(reconcileOperation(state, 'OP-REL', { at: AT }).code, 'ACCEPTANCE_UNCONFIRMED');
});

test('stale delayed result cannot advance the new task revision', () => {
  const state = preparedFixture(); accept(state); unknown(state);
  state.tasks[0].revision = 2;
  assert.equal(validateReliability(state).ok, true);
  assert.equal(reconcileOperation(state, 'OP-REL', { at: AT }).code, 'STALE_OPERATION');
  const operation = prepareOperation(state, 'TEST-REL', { operationId: 'NEXT-OP', sourceId: 'REQ-REL', at: AT });
  assert.equal(operation.code, 'PRIOR_OUTCOME_UNKNOWN');
});

test('tampered acceptance payload or fingerprint cannot verify an outcome', () => {
  const state = preparedFixture(); accept(state); unknown(state);
  state.handoffs[0].fingerprint = 'fnv1a32:00000000';
  assert.equal(reconcileOperation(state, 'OP-REL', { at: AT }).code, 'ACCEPTANCE_UNCONFIRMED');
});

test('imported fake terminal operation and future revision are rejected', () => {
  const state = preparedFixture(), operation = state.reliability.operations[0];
  operation.state = 'confirmed'; operation.confirmed_at = AT; operation.accepted_attempt_id = 'MISSING';
  assert.equal(validateReliability(state).ok, false);
  const future = preparedFixture(); future.reliability.operations[0].revision = 9;
  assert.equal(validateReliability(future).ok, false);
});

test('legacy accepted handoff may be read as idempotent result of a later retry', () => {
  const state = fixture(); accept(state);
  const prepared = prepareOperation(state, 'TEST-REL', { operationId: 'OP-REL', sourceId: 'REQ-REL', at: LATER });
  assert.equal(prepared.ok, true, prepared.reason);
  state.reliability = prepared.reliability;
  const confirmed = confirmOperation(state, 'OP-REL', { at: LATER });
  assert.equal(confirmed.ok, true, confirmed.reason);
  assert.equal(state.handoffs.length, 1);
});

test('a later revision keeps the existing explicit retry reason and accepted predecessor requirement', () => {
  const state = fixture(), prior = accept(state);
  state.tasks[0].revision = 2;
  state.events.push({ event_id: 'REV-2', task_id: 'TEST-REL', at: LATER, type: 'revision', actor: 'synthetic',
    revision: 2, summary: 'A new revision was requested.', changes: [] });
  const options = { operationId: 'NEW-OP', sourceId: 'REV-2', at: LATER };
  assert.equal(prepareOperation(state, 'TEST-REL', options).code, 'HANDOFF_REJECTED');
  const result = prepareOperation(state, 'TEST-REL', { ...options, retryReason: 'Updated synthetic criteria.', priorAttemptId: prior.attempt_id });
  assert.equal(result.ok, true, result.reason);
  assert.equal(result.operation.revision, 2);
});

test('complete acceptance route remains a valid core workspace with one effect', () => {
  const result = runAcceptanceScenario();
  assert.equal(result.ok, true, JSON.stringify(result.steps));
  assert.equal(result.synthetic, true);
  assert.equal(result.boundary, 'simulation-only');
  assert.equal(result.workspace.tasks[0].status, 'completed');
  assert.equal(result.workspace.handoffs.filter(row => row.kind === 'accepted').length, 1);
  assert.equal(result.workspace.reliability.receipts.length, 4);
  assert.deepEqual(validateWorkspace(result.workspace), { ok: true, errors: [] });
  assert.deepEqual(validateReliability(result.workspace), { ok: true, errors: [] });
  assert.ok(result.steps.some(step => step.status === 'HOLD'));
});

test('built-in suite runs independent fixtures and does not mutate supplied workspace', () => {
  const state = fixture(), before = JSON.stringify(state), result = runReliabilitySuite(state, { now: AT });
  assert.equal(JSON.stringify(state), before);
  assert.equal(result.total, 10); assert.equal(result.passed, 10); assert.equal(result.failed, 0);
  assert.equal(result.synthetic, true); assert.equal(result.boundary, 'simulation-only');
  for (const item of result.cases) assert.equal(item.pass, item.expected === item.actual);
});

test('malformed public input fails closed without throwing', () => {
  for (const state of [null, [], { reliability: null }, { reliability: { schema_version: 1, receipts: {}, operations: [] } }]) {
    assert.doesNotThrow(() => validateReliability(state));
    assert.equal(validateReliability(state).ok, false);
  }
  assert.equal(verifyTransitionReceipt(fixture(), null).ok, false);
  assert.equal(prepareStatusTransition(null, 'X', 'completed').ok, false);
});
