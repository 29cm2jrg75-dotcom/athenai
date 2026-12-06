import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { createTask, attemptHandoff, BLOCKED_ACTIONS } from '../dist/core.mjs';
import { historyChanges, taskContentSignature } from '../dist/planning.mjs';
import { validatePublicWorkspace, publicDemoTimestamp } from '../dist/public-demo.mjs';
import { createWorkspaceStore } from '../dist/workspace-store.mjs';
import { createIndexedDatabaseDouble } from './workspace-store-double.mjs';
import {
  createReliabilityState, prepareStatusTransition, prepareOperation, markOperationUnknown,
  confirmOperation, reconcileOperation, verifyTransitionReceipt,
} from '../dist/reliability.mjs';

const AT = '2030-01-15T12:00:00.000Z';
const source = await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8');
const single = name => source.match(new RegExp('^(?:async )?function ' + name + '\\(.*$', 'm'))?.[0];
const multi = (name, next) => source.match(new RegExp('^(?:async )?function ' + name + '\\([\\s\\S]*?(?=\\n(?:async )?function ' + next + '\\()', 'm'))?.[0];
const functions = [single('event'), single('workspaceExportPayload'), single('serializeWorkspace'),
  multi('persist', 'change'), single('change'), multi('applyTransition', 'askTransition'),
  multi('modelHandoff', 'reconcileCurrentOperation'), multi('reconcileCurrentOperation', 'startHandoff'),
  multi('taskReliabilityHistory', 'validationView'), single('contractPart'), multi('saveDraft', 'showFormError')];
assert.ok(functions.every(Boolean), 'execute the actual application persistence and reliability handlers');
const clone = value => JSON.parse(JSON.stringify(value));
const validate = value => validatePublicWorkspace(clone(value));

function fixture() {
  const task = createTask({ task_id: 'APP-REL', title: 'Synthetic application route',
    scope: 'Read one synthetic fixture and return a local description.', knowledge: 'confirmed',
    status: 'inbox', created_at: AT, updated_at: AT,
    acceptance_criteria: [{ criterion_id: 'APP-CRITERION', text: 'Result names required fields.', met: false, evidence_ids: [] }] });
  return { schema_version: 1, mode: 'design-only', public_demo: true, tasks: [task],
    events: [{ event_id: 'APP-REQUEST', task_id: task.task_id, at: AT, type: 'init', actor: 'synthetic',
      revision: 1, summary: 'Synthetic request', changes: [] }],
    handoffs: [], decisions: [], claims: [], test_runs: [] };
}

async function harness({ state = fixture(), interruptCommit = 0, unverifiedCommit = 0 } = {}) {
  const double = createIndexedDatabaseDouble(), store = createWorkspaceStore({ indexedDB: double.indexedDB, validate });
  const initialization = await store.initialize({ seedRaw: JSON.stringify(state) });
  const messages = [], formErrors = [], committed = [];
  let commits = 0, serial = 0;
  const env = {
    JSON, TextEncoder, BLOCKED_ACTIONS, sources: [], publicDemoTimestamp, createReliabilityState,
    prepareStatusTransition, prepareOperation, markOperationUnknown, confirmOperation, reconcileOperation, verifyTransitionReceipt,
    attemptHandoff, historyChanges, taskContentSignature, copy: clone, validateWorkspace: validate,
    state: clone(state), selectedTaskId: 'APP-REL', storageSnapshot: initialization.snapshot,
    expectedStoredRaw: initialization.snapshot.raw, storageGood: true, storageBusy: false, storageUncertain: false,
    recoveryRaw: null, latestKnownRevision: initialization.snapshot.revision, backupReadConfirmed: true,
    loadError: '', storageChannel: null, demoTickSeconds: 0, draft: null, draftIsNew: false,
    dialogFeedback: null, lastValidation: null, taskViewTab: 'summary',
    uid: prefix => `${prefix}-APP-${++serial}`, now: () => AT,
    storageLabel() {}, renderNavigation() {}, render() {}, renderTaskDetails() {}, normalizeViewFilters() {},
    toast: (message, error) => messages.push({ message, error: Boolean(error) }),
    showFormError: message => formErrors.push(message),
    smallDialog: { close() {} }, taskDialog: {}, $$: () => [], bindDraft() {}, esc: value => String(value),
    workspaceStore: {
      async commit(options) {
        commits += 1;
        if (commits === interruptCommit) throw Error('Synthetic interrupted transaction before mutation');
        const result = await store.commit(options);
        committed.push(JSON.parse(result.snapshot.raw));
        if (commits === unverifiedCommit) return { status: 'committed_unverified', committedRevision: result.snapshot.revision, snapshot: null };
        return result;
      },
    },
  };
  env.currentTask = () => env.state.tasks.find(task => task.task_id === env.selectedTaskId);
  const run = code => runInNewContext(functions.join('\n') + '\n' + code, env, { timeout: 1000 });
  return { env, run, messages, formErrors, committed, store, double,
    commits: () => commits,
    async reload() {
      const snapshot = await store.read();
      env.state = JSON.parse(snapshot.raw); env.storageSnapshot = snapshot;
      env.expectedStoredRaw = snapshot.raw; env.storageGood = snapshot.valid;
      env.storageUncertain = false; env.loadError = ''; env.storageBusy = false;
    },
  };
}

test('actual app route survives lost response and reload, then completes with bound status sources', async () => {
  const app = await harness();
  await app.run("applyTransition('assigned');");
  await app.run("modelHandoff('', '', true);");
  assert.equal(app.env.state.reliability.operations[0].state, 'unknown');
  assert.equal(app.env.state.handoffs.filter(row => row.kind === 'accepted').length, 1);
  assert.equal(app.committed[1].reliability.operations[0].state, 'prepared', 'intent is committed before the accepted journal entry');
  assert.equal(app.committed[1].handoffs.length, 0);
  const count = app.commits();
  await app.reload();
  await app.run('modelHandoff();');
  assert.equal(app.commits(), count, 'unknown outcome cannot run again after reloading');
  await app.run('reconcileCurrentOperation();');
  assert.equal(app.env.state.reliability.operations[0].state, 'reconciled');
  assert.equal(app.env.state.handoffs.filter(row => row.kind === 'accepted').length, 1);
  await app.run("applyTransition('in_progress');");

  // Use the real editor path: adding a work product creates r2 and invalidates
  // the old review. The next editor save explicitly supplies current r2 evidence.
  app.env.draft = clone(app.env.state.tasks[0]);
  app.env.draft.result = 'A synthetic description names the requested fields.';
  app.env.draft.evidence = [{ evidence_id: 'APP-EVIDENCE', summary: 'Required fields appear in the sample.',
    reference: 'fixture://app-result', revision: 1, kind: 'synthetic', knowledge: 'confirmed' }];
  await app.run('saveDraft();');
  assert.deepEqual(app.formErrors, []);
  assert.equal(app.env.state.tasks[0].revision, 2);
  assert.equal(app.env.state.tasks[0].review.verdict, 'UNREVIEWED');
  app.env.draft = clone(app.env.state.tasks[0]);
  app.env.draft.acceptance_criteria[0].met = true;
  app.env.draft.acceptance_criteria[0].evidence_ids = ['APP-EVIDENCE'];
  app.env.draft.review = { reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 2,
    evidence_ids: ['APP-EVIDENCE'], note: 'Separate synthetic role checked result and criterion.', provenance: 'synthetic' };
  await app.run('saveDraft();');
  assert.deepEqual(app.formErrors, []);
  await app.run("applyTransition('review');");
  await app.run("applyTransition('completed');");
  assert.equal(app.env.state.tasks[0].status, 'completed');
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] });
  assert.equal(app.env.state.reliability.receipts.length, 4);
  assert.equal(verifyTransitionReceipt(app.env.state, app.env.state.reliability.receipts.at(-1), {
    taskId: 'APP-REL', revision: 2, toStatus: 'completed',
  }).ok, true);
  assert.ok(app.env.state.reliability.receipts.some(row => row.revision === 1), 'historical receipts survive revision edits');
});

test('actual handler resumes a prepared operation after accepted-entry transaction fails', async () => {
  const app = await harness({ interruptCommit: 2 });
  await app.run('modelHandoff();');
  assert.equal(app.env.state.reliability.operations[0].state, 'prepared');
  assert.equal(app.env.state.handoffs.length, 0);
  const originalOperationId = app.env.state.reliability.operations[0].operation_id;
  await app.reload();
  await app.run('modelHandoff();');
  assert.equal(app.env.state.reliability.operations.length, 1);
  assert.equal(app.env.state.reliability.operations[0].operation_id, originalOperationId);
  assert.equal(app.env.state.reliability.operations[0].state, 'confirmed');
  assert.equal(app.env.state.handoffs.filter(row => row.kind === 'accepted').length, 1);
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] });
});

test('interruption after accepted-entry commit reconciles without writing a duplicate handoff', async () => {
  const app = await harness({ interruptCommit: 3 });
  await app.run('modelHandoff();');
  assert.equal(app.env.state.reliability.operations[0].state, 'prepared');
  assert.equal(app.env.state.handoffs.length, 1);
  const handoffs = JSON.stringify(app.env.state.handoffs);
  await app.reload();
  await app.run('modelHandoff();');
  assert.equal(app.env.state.reliability.operations[0].state, 'confirmed');
  assert.equal(JSON.stringify(app.env.state.handoffs), handoffs);
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] });
});

test('uncertain accepted-entry readback stops the handler until canonical state is reloaded', async () => {
  const app = await harness({ unverifiedCommit: 2 });
  await app.run('modelHandoff();');
  assert.equal(app.env.storageUncertain, true);
  assert.equal(app.env.state.handoffs.length, 0, 'unverified result is not installed as confirmed in-memory state');
  assert.equal(JSON.parse((await app.store.read()).raw).handoffs.length, 1, 'accepted entry did commit despite missing readback');
  assert.equal(app.commits(), 2, 'no confirmation write follows uncertain commit');
  await app.reload(); await app.run('modelHandoff();');
  assert.equal(app.env.state.handoffs.length, 1);
  assert.equal(app.env.state.reliability.operations[0].state, 'confirmed');
});

test('legacy accepted handoff remains the original acceptance when using the new handler', async () => {
  const state = fixture(), accepted = attemptHandoff(state.tasks[0], { tasks: state.tasks, handoffs: [] }).attempt;
  accepted.created_at = AT; state.handoffs.push(accepted);
  const app = await harness({ state });
  await app.run('modelHandoff();');
  assert.equal(app.env.state.handoffs.filter(row => row.kind === 'accepted').length, 1);
  assert.equal(app.env.state.handoffs.filter(row => row.kind === 'duplicate').length, 1);
  assert.equal(app.env.state.reliability.operations[0].accepted_attempt_id, accepted.attempt_id);
  assert.equal(app.env.state.reliability.operations[0].state, 'confirmed');
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] });
});

test('actual editor rejects revision changes during prepared or unknown handoff while preserving the draft', async () => {
  for (const phase of ['prepared', 'unknown']) {
    const app = await harness(phase === 'prepared' ? { interruptCommit: 2 } : {});
    await app.run(phase === 'prepared' ? 'modelHandoff();' : "modelHandoff('', '', true);");
    assert.equal(app.env.state.reliability.operations[0].state, phase);
    const storedBefore = JSON.stringify(app.env.state), count = app.commits();
    app.env.draft = clone(app.env.state.tasks[0]);
    app.env.draft.scope = 'A revised scope while handoff remains unresolved.';
    await app.run('saveDraft();');
    assert.equal(JSON.stringify(app.env.state), storedBefore);
    assert.equal(app.commits(), count, 'rejected edit must not write a second version');
    assert.equal(app.env.draft.scope, 'A revised scope while handoff remains unresolved.');
    assert.equal(app.formErrors.length, 1);
    // The guard is deliberately limited to revision changes: ordinary priority
    // planning must remain editable without replacing the execution envelope.
    app.env.draft = clone(app.env.state.tasks[0]); app.env.draft.priority = 'high';
    await app.run('saveDraft();');
    assert.equal(app.env.state.tasks[0].priority, 'high');
    assert.equal(app.env.state.tasks[0].revision, 1);
  }
});

test('actual forward stage action is rejected while a handoff has unknown outcome', async () => {
  const app = await harness();
  await app.run("applyTransition('assigned');");
  await app.run("modelHandoff('', '', true);");
  const receiptCount = app.env.state.reliability.receipts.length;
  await app.run("applyTransition('in_progress');");
  assert.equal(app.env.state.tasks[0].status, 'assigned');
  assert.equal(app.env.state.reliability.receipts.length, receiptCount);
  assert.equal(app.env.state.events.at(-1).type, 'transition_rejected');
  await app.run("applyTransition('blocked', {blockReason:'Resolve the interrupted synthetic handoff first.'});");
  assert.equal(app.env.state.tasks[0].status, 'blocked');
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] });
  await app.run('reconcileCurrentOperation();');
  await app.run("applyTransition('assigned', {resolution:'Existing synthetic acceptance has been read.'});");
  assert.equal(app.env.state.tasks[0].status, 'assigned');
});

test('reconciliation selects the current revision when imported history includes an older unfinished preparation', async () => {
  const state = fixture();
  state.reliability = prepareOperation(state, 'APP-REL', { operationId: 'OLD-OP', sourceId: 'APP-REQUEST', at: AT }).reliability;
  state.tasks[0].revision = 2;
  state.events.push({ event_id: 'APP-REV2', task_id: 'APP-REL', revision: 2, at: AT,
    type: 'edit', actor: 'synthetic', summary: 'Imported second revision.', changes: [] });
  const current = prepareOperation(state, 'APP-REL', { operationId: 'CURRENT-OP', sourceId: 'APP-REV2', at: AT });
  assert.equal(current.ok, true, current.reason); state.reliability = current.reliability;
  const accepted = attemptHandoff(state.tasks[0], { tasks: state.tasks, handoffs: state.handoffs }).attempt;
  accepted.created_at = AT; state.handoffs.push(accepted);
  assert.deepEqual(validate(state), { ok: true, errors: [] });
  const app = await harness({ state });
  await app.run('reconcileCurrentOperation();');
  assert.equal(app.env.state.reliability.operations.find(row => row.operation_id === 'CURRENT-OP').state, 'confirmed');
  assert.equal(app.env.state.reliability.operations.find(row => row.operation_id === 'OLD-OP').state, 'prepared');
  assert.equal(app.env.state.handoffs.length, 1);
});

test('history labels only the latest receipt for the actual destination status as current', async () => {
  const app = await harness();
  await app.run("applyTransition('assigned');");
  await app.run("applyTransition('in_progress');");
  await app.run("applyTransition('blocked', {blockReason:'Synthetic fixture temporarily unavailable.'});");
  await app.run("applyTransition('assigned', {resolution:'Synthetic fixture restored.'});");
  const html = app.run('taskReliabilityHistory(currentTask());');
  assert.equal((html.match(/Текущее синтетическое подтверждение/g) || []).length, 1);
  const latest = app.env.state.reliability.receipts.at(-1);
  const currentRow = html.split('<p>').find(row => row.includes('Текущее синтетическое подтверждение'));
  assert.ok(currentRow.includes(latest.receipt_id));
  assert.equal(latest.to_status, app.env.state.tasks[0].status);
  app.env.state.reliability.receipts.reverse();
  assert.deepEqual(validate(app.env.state), { ok: true, errors: [] }, 'receipt array order is not the event chronology');
  const shuffled = app.run('taskReliabilityHistory(currentTask());');
  const shuffledCurrent = shuffled.split('<p>').find(row => row.includes('Текущее синтетическое подтверждение'));
  assert.ok(shuffledCurrent.includes(latest.receipt_id), 'source event order identifies the latest proof after a reordered import');
});
