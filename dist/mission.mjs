/*
 * Read-only decision tools for the synthetic AthenOS workspace.
 * No storage, network, DOM, dispatch, clocks, agent execution or imports into
 * the live workspace. Every successful result contains detached JSON data.
 * A valid capsule reproduces model checks; it never authenticates its author.
 */
import { validateTask } from './core.mjs';
import { inspectGuardianTask } from './guardian.mjs';
import { validateWorkspace, historyChanges } from './planning.mjs';

export const MISSION_VERSION = '1.0.0';
export const MISSION_SCENARIO_AT = '2030-01-15T12:00:00.000Z';
export const MISSION_LIMITS = Object.freeze({
  document_bytes: 524288, workspace_bytes: 3000000, tasks: 500,
  handoffs: 300, nodes: 100000, depth: 14, changes: 300,
});
export const WHAT_IF_SCENARIOS = Object.freeze([
  'unchanged', 'remove_evidence', 'self_review', 'prohibited_action', 'advance_revision',
]);

const TASK_REQUIRED = ['task_id', 'title', 'source_agent', 'target_agent', 'scope',
  'status', 'knowledge', 'synthetic', 'revision', 'priority', 'allowed_actions',
  'blocked_actions', 'requested_action', 'attachments', 'evidence',
  'acceptance_criteria', 'result', 'block_reason', 'review', 'created_at', 'updated_at'];
const TASK_OPTIONAL = ['model_id', 'planned_minutes', 'due_at'];
const ATTACHMENT_KEYS = ['attachment_id', 'name', 'reference', 'sha256', 'verification'];
const EVIDENCE_KEYS = ['evidence_id', 'summary', 'reference', 'revision', 'kind', 'knowledge'];
const CRITERION_KEYS = ['criterion_id', 'text', 'met', 'evidence_ids'];
const REVIEW_KEYS = ['reviewer_id', 'verdict', 'reviewed_revision', 'evidence_ids', 'note', 'provenance'];
const INDEX_KEYS = ['task_id', 'source_agent', 'target_agent', 'scope', 'synthetic'];
const HANDOFF_KEYS = ['attempt_id', 'task_id', 'revision', 'fingerprint',
  'canonical_payload', 'idempotency_key', 'kind', 'reason', 'prior_attempt_id',
  'retry_reason', 'simulated', 'created_at'];
const ASSIGNMENT_KEYS = ['task_id', 'source_agent', 'target_agent', 'scope', 'knowledge',
  'synthetic', 'revision', 'allowed_actions', 'blocked_actions', 'requested_action',
  'attachments', 'acceptance_criteria'];
const MODEL_KEYS = ['model_id', 'name', 'provider', 'knowledge', 'input_per_million',
  'cached_input_per_million', 'output_per_million', 'price_source', 'price_checked_at', 'synthetic'];
const ENVELOPE_KEYS = ['format', 'schema_version', 'module_version', 'synthetic', 'mode', 'scenario_at'];
const INSPECTION_KEYS = ['task_id', 'revision', 'packet_verdict', 'completion_verdict',
  'completion_applicable', 'checks', 'blockers', 'possible_duplicates', 'context_valid',
  'real_independence', 'synthetic'];
const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const encoder = new TextEncoder();
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
const text = (value, max = 30000) => typeof value === 'string' && value.length <= max;
const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
    : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
const same = (left, right) => canonical(left) === canonical(right);
const detached = value => JSON.parse(JSON.stringify(value));

class Rejected extends Error {
  constructor(code, path = '$') { super(code); this.code = code; this.path = path; }
}
const reject = (code, path = '$') => { throw new Rejected(code, path); };
const failure = error => ({ ok: false, errors: [{ code: error instanceof Rejected ? error.code : 'inspection_error',
  path: error instanceof Rejected ? error.path : '$' }], read_only: true });
const sync = operation => { try { return operation(); } catch (error) { return failure(error); } };
const bytes = value => encoder.encode(typeof value === 'string' ? value : JSON.stringify(value)).byteLength;

// Copy descriptors rather than reading properties, so accessors and toJSON are
// never invoked. JSON objects, cycles, symbols, sparse arrays and bounds are
// checked before the domain engines receive any input.
function safeData(input, limit = MISSION_LIMITS.document_bytes) {
  let value = input;
  if (typeof value === 'string') {
    if (value.length > limit || bytes(value) > limit) reject('document_too_large');
    try { value = JSON.parse(value); } catch { reject('invalid_json'); }
  }
  let count = 0;
  let cost = 0;
  const charge = amount => { cost += amount; if (cost > limit) reject('document_too_large'); };
  const active = new Set();
  const visit = (item, path, depth) => {
    if (++count > MISSION_LIMITS.nodes) reject('json_nodes', path);
    if (depth > MISSION_LIMITS.depth) reject('json_depth', path);
    if (item === null || typeof item === 'boolean') { charge(String(item).length); return item; }
    if (typeof item === 'string') {
      if (item.length > 60000) reject('string_limit', path);
      charge(bytes(JSON.stringify(item)));
      return item;
    }
    if (typeof item === 'number') {
      if (!Number.isFinite(item)) reject('json_number', path);
      charge(String(item).length);
      return item;
    }
    if (typeof item !== 'object' || (!Array.isArray(item) && !plain(item))) reject('json_type', path);
    if (active.has(item)) reject('json_cycle', path);
    active.add(item);
    charge(2);
    const array = Array.isArray(item), result = array ? [] : {};
    const descriptors = Object.getOwnPropertyDescriptors(item);
    if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string')) reject('json_type', path);
    if (array && item.length > 10000) reject('array_limit', path);
    let first = true;
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (array && key === 'length') continue;
      if (FORBIDDEN.has(key)) reject('forbidden_key', path + '.' + key);
      if (!Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) reject('json_accessor', path + '.' + key);
      if (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= item.length)) reject('json_type', path + '.' + key);
      if (!first) charge(1);
      if (!array) charge(bytes(JSON.stringify(key)) + 1);
      first = false;
      Object.defineProperty(result, key, { value: visit(descriptor.value, path + '.' + key, depth + 1),
        writable: true, enumerable: true, configurable: true });
    }
    if (array && Object.keys(result).length !== item.length) reject('json_type', path);
    active.delete(item);
    return result;
  };
  const result = visit(value, '$', 0);
  if (bytes(result) > limit) reject('document_too_large');
  return result;
}

function keys(value, required, optional = [], path = '$') {
  if (!plain(value)) reject('object_required', path);
  for (const key of required) if (!Object.hasOwn(value, key)) reject('missing_field', path + '.' + key);
  for (const key of Object.keys(value)) if (!required.includes(key) && !optional.includes(key)) reject('unknown_field', path + '.' + key);
}

function list(value, limit, path) {
  if (!Array.isArray(value) || value.length > limit) reject('array_limit', path);
}

function scenarioDate(value, path, optional = false) {
  if (optional && (value === undefined || value === null || value === '')) return;
  // Only an explicitly supplied ISO date in the virtual year is accepted.
  if (typeof value !== 'string' || !/^2030-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).getUTCFullYear() !== 2030) reject('scenario_date', path);
  const local = value.replace(/(?:Z|[+-]\d{2}:\d{2})$/, 'Z');
  const normalized = new Date(local).toISOString();
  if (normalized.slice(0, 19) !== value.slice(0, 19)) reject('scenario_date', path);
}

function taskShape(task, path = '$.task') {
  keys(task, TASK_REQUIRED, TASK_OPTIONAL, path);
  if (task.synthetic !== true) reject('synthetic_only', path + '.synthetic');
  for (const field of ['attachments', 'evidence', 'acceptance_criteria']) list(task[field], field === 'attachments' ? 50 : 100, path + '.' + field);
  task.attachments.forEach((value, index) => keys(value, ATTACHMENT_KEYS, [], `${path}.attachments.${index}`));
  task.evidence.forEach((value, index) => {
    keys(value, EVIDENCE_KEYS, [], `${path}.evidence.${index}`);
    if (value.kind !== 'synthetic') reject('synthetic_only', `${path}.evidence.${index}.kind`);
  });
  task.acceptance_criteria.forEach((value, index) => keys(value, CRITERION_KEYS, [], `${path}.acceptance_criteria.${index}`));
  keys(task.review, REVIEW_KEYS, [], path + '.review');
  for (const field of ['created_at', 'updated_at']) scenarioDate(task[field], path + '.' + field);
  scenarioDate(task.due_at, path + '.due_at', true);
  if (task.model_id !== undefined && task.model_id !== null && !text(task.model_id, 80)) reject('task_schema', path + '.model_id');
  if (task.planned_minutes !== undefined && task.planned_minutes !== null
    && (typeof task.planned_minutes !== 'number' || task.planned_minutes < 0 || !Number.isFinite(task.planned_minutes))) reject('task_schema', path + '.planned_minutes');
  // Policy FAIL is useful information, but malformed task schemas are rejected.
  const schema = validateTask(task).checks.find(check => check.id === 'schema');
  if (!schema?.pass) reject('task_schema', path);
  return task;
}

function indexRow(task) {
  return Object.fromEntries(INDEX_KEYS.map(key => [key, task[key]]));
}

function contextShape(context, task, path = '$.context') {
  keys(context, ['tasks', 'handoffs', 'models'], [], path);
  list(context.tasks, MISSION_LIMITS.tasks, path + '.tasks');
  list(context.handoffs, MISSION_LIMITS.handoffs, path + '.handoffs');
  list(context.models, 1, path + '.models');
  context.tasks.forEach((row, index) => {
    const at = `${path}.tasks.${index}`;
    keys(row, INDEX_KEYS, [], at);
    if (!id(row.task_id) || !text(row.source_agent, 300) || !row.source_agent.trim()
      || !text(row.target_agent, 300) || !row.target_agent.trim() || !text(row.scope, 20000) || !row.scope.trim()) reject('context_schema', at);
    if (row.synthetic !== true) reject('synthetic_only', at + '.synthetic');
  });
  const matching = context.tasks.filter(row => row.task_id === task.task_id);
  if (!matching.length || !matching.some(row => same(row, indexRow(task)))) reject('task_context_mismatch', path + '.tasks');
  context.handoffs.forEach((handoff, index) => {
    const at = `${path}.handoffs.${index}`;
    keys(handoff, HANDOFF_KEYS, ['original_attempt_id'], at);
    if (handoff.task_id !== task.task_id) reject('context_task_mismatch', at + '.task_id');
    if (handoff.simulated !== true) reject('synthetic_only', at + '.simulated');
    scenarioDate(handoff.created_at, at + '.created_at');
    if (!text(handoff.canonical_payload, 60000)) reject('handoff_schema', at + '.canonical_payload');
    const payload = safeData(handoff.canonical_payload);
    keys(payload, ASSIGNMENT_KEYS, [], at + '.canonical_payload');
    if (payload.synthetic !== true) reject('synthetic_only', at + '.canonical_payload.synthetic');
    list(payload.attachments, 50, at + '.canonical_payload.attachments');
    list(payload.acceptance_criteria, 100, at + '.canonical_payload.acceptance_criteria');
    payload.attachments.forEach((row, j) => keys(row, ATTACHMENT_KEYS, [], `${at}.canonical_payload.attachments.${j}`));
    payload.acceptance_criteria.forEach((row, j) => keys(row, ['criterion_id', 'text'], [], `${at}.canonical_payload.acceptance_criteria.${j}`));
  });
  context.models.forEach((model, index) => {
    const at = `${path}.models.${index}`;
    keys(model, MODEL_KEYS, [], at);
    if (model.synthetic !== true) reject('synthetic_only', at + '.synthetic');
    if (model.model_id !== task.model_id) reject('context_model_mismatch', at + '.model_id');
    scenarioDate(model.price_checked_at, at + '.price_checked_at', true);
  });
  return context;
}

function contextFromWorkspace(task, input) {
  const workspace = safeData(input, MISSION_LIMITS.workspace_bytes);
  if (!plain(workspace) || workspace.mode !== 'design-only' || workspace.public_demo !== true
    || workspace.schema_version !== 1) reject('workspace_schema');
  list(workspace.tasks, MISSION_LIMITS.tasks, '$.tasks');
  list(workspace.handoffs, 5000, '$.handoffs');
  // Validate every projected task before discarding unrelated task contents.
  // Nothing is silently converted into a synthetic task or an invented record.
  workspace.tasks.forEach((row, index) => taskShape(row, '$.tasks.' + index));
  const selected = workspace.tasks.filter(row => row.task_id === task.task_id);
  if (!selected.some(row => same(row, task))) reject('task_context_mismatch', '$.tasks');
  const models = task.model_id ? (workspace.api?.models || []).filter(model => model?.model_id === task.model_id) : [];
  return contextShape({ tasks: workspace.tasks.map(indexRow),
    handoffs: workspace.handoffs.filter(row => row?.task_id === task.task_id), models }, task);
}

function minimalWorkspace(task, context) {
  return { schema_version: 1, mode: 'design-only', public_demo: true, tasks: [task],
    handoffs: context.handoffs, events: [], decisions: [], claims: [], test_runs: [],
    api: { schema_version: 1, budget_usd: null, models: context.models, usage: [], timers: [] } };
}

function inspect(task, context) {
  const packet = validateTask(task, { tasks: context.tasks, handoffs: context.handoffs });
  const guardian = inspectGuardianTask(task, { tasks: context.tasks, handoffs: context.handoffs });
  const workspace = validateWorkspace(minimalWorkspace(task, context));
  const contextValid = workspace.ok && new Set(context.tasks.map(row => row.task_id)).size === context.tasks.length;
  const checks = guardian.checks.map(({ id, pass }) => ({ id, pass }));
  checks.push({ id: 'context:workspace', pass: contextValid });
  return { task_id: task.task_id, revision: task.revision,
    packet_verdict: packet.verdict, completion_verdict: guardian.completion_verdict,
    completion_applicable: guardian.completion_applicable, checks,
    blockers: checks.filter(check => !check.pass).map(({ id }) => ({ id })),
    possible_duplicates: [...packet.possible_duplicates].sort(), context_valid: contextValid,
    real_independence: 'unknown', synthetic: true };
}

function prepared(taskInput, workspace) {
  const task = taskShape(safeData(taskInput));
  return { task, context: contextFromWorkspace(task, workspace) };
}

export function inspectMissionTask(task, workspace) {
  return sync(() => { const clean = prepared(task, workspace);
    return { ok: true, inspection: inspect(clean.task, clean.context), read_only: true }; });
}

function differences(before, after) {
  const changes = [];
  const walk = (left, right, path, leftPresent = true, rightPresent = true) => {
    if (leftPresent === rightPresent && same(left, right)) return;
    if (plain(left) && plain(right) || Array.isArray(left) && Array.isArray(right)) {
      for (const key of [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()) {
        walk(left[key], right[key], path ? path + '.' + key : key, Object.hasOwn(left, key), Object.hasOwn(right, key));
      }
      return;
    }
    if (changes.length >= MISSION_LIMITS.changes) reject('change_limit');
    changes.push({ path, before: leftPresent ? detached(left) : null, after: rightPresent ? detached(right) : null,
      before_present: leftPresent, after_present: rightPresent });
  };
  walk(before, after, '');
  return changes;
}

const changedFields = (before, after) => historyChanges(before, after)
  .filter(change => !same(before[change.field], after[change.field])).map(change => change.field);

export function evaluateDecision(taskInput, workspace, scenarioId = 'unchanged') {
  return sync(() => {
    if (!WHAT_IF_SCENARIOS.includes(scenarioId)) reject('scenario_unknown', '$.scenario_id');
    const { task, context } = prepared(taskInput, workspace);
    const copy = detached(task);
    if (scenarioId === 'remove_evidence') copy.evidence = [];
    if (scenarioId === 'self_review') copy.review.reviewer_id = copy.target_agent;
    if (scenarioId === 'prohibited_action') copy.requested_action = 'send_message';
    if (scenarioId === 'advance_revision') {
      if (copy.revision >= 1000000) reject('revision_limit', '$.task.revision');
      copy.revision += 1;
    }
    const before = inspect(task, context), after = inspect(copy, context);
    const beforeIds = new Set(before.blockers.map(row => row.id)), afterIds = new Set(after.blockers.map(row => row.id));
    return { ok: true, scenario_id: scenarioId, before, after, changes: differences(task, copy),
      changed_fields: changedFields(task, copy),
      added_blockers: [...afterIds].filter(id => !beforeIds.has(id)),
      removed_blockers: [...beforeIds].filter(id => !afterIds.has(id)), read_only: true };
  });
}

function envelope(format) {
  return { format, schema_version: 1, module_version: MISSION_VERSION, synthetic: true,
    mode: 'read-only', scenario_at: MISSION_SCENARIO_AT };
}

function envelopeShape(document, format, fields) {
  keys(document, [...ENVELOPE_KEYS, ...fields]);
  if (document.format !== format) reject('format', '$.format');
  if (document.schema_version !== 1) reject('schema_version', '$.schema_version');
  if (document.module_version !== MISSION_VERSION) reject('module_version', '$.module_version');
  if (document.synthetic !== true) reject('synthetic_only', '$.synthetic');
  if (document.mode !== 'read-only') reject('mode', '$.mode');
  if (document.scenario_at !== MISSION_SCENARIO_AT) reject('scenario_date', '$.scenario_at');
}

export function createBaseline(taskInput) {
  return sync(() => {
    const task = taskShape(safeData(taskInput));
    const baseline = { ...envelope('athenos.task-baseline'), task };
    const json = JSON.stringify(baseline, null, 2);
    if (bytes(json) > MISSION_LIMITS.document_bytes) reject('document_too_large');
    return { ok: true, baseline, json, baseline_untrusted: true, read_only: true };
  });
}

export function compareBaseline(baselineInput, taskInput, workspace) {
  return sync(() => {
    const baseline = safeData(baselineInput);
    envelopeShape(baseline, 'athenos.task-baseline', ['task']);
    taskShape(baseline.task, '$.baseline.task');
    const { task, context } = prepared(taskInput, workspace);
    if (baseline.task.task_id !== task.task_id) reject('baseline_task_mismatch', '$.task.task_id');
    const changes = differences(baseline.task, task);
    const fields = changedFields(baseline.task, task);
    const beforeEvidence = new Map(baseline.task.evidence.map(row => [row.evidence_id, row]));
    const afterEvidence = new Map(task.evidence.map(row => [row.evidence_id, row]));
    const changedEvidence = [...new Set([...beforeEvidence.keys(), ...afterEvidence.keys()])]
      .filter(id => !same(beforeEvidence.get(id), afterEvidence.get(id))).sort();
    const staleEvidence = task.evidence.filter(row => row.revision !== task.revision).map(row => row.evidence_id);
    const dependencyFields = ['source_agent', 'target_agent', 'scope', 'revision', 'knowledge',
      'allowed_actions', 'blocked_actions', 'requested_action', 'attachments', 'acceptance_criteria', 'evidence', 'result'];
    const dependencyChanged = fields.some(field => dependencyFields.includes(field));
    const workflowChanged = fields.includes('status') || fields.includes('block_reason');
    const reasons = [];
    if (fields.includes('revision')) reasons.push('revision_changed');
    if (changedEvidence.length) reasons.push('evidence_changed');
    if (staleEvidence.length) reasons.push('evidence_revision_stale');
    if (fields.includes('result')) reasons.push('result_changed');
    if (workflowChanged) reasons.push('workflow_changed');
    if (fields.some(field => dependencyFields.includes(field) && !['revision', 'evidence', 'result'].includes(field))) reasons.push('assignment_or_criteria_changed');
    const hasReview = task.review.verdict !== 'UNREVIEWED' || task.review.reviewed_revision !== null;
    const reviewStale = hasReview && (dependencyChanged || task.review.reviewed_revision !== task.revision);
    if (hasReview && task.review.reviewed_revision !== task.revision) reasons.push('review_revision_stale');
    if (fields.includes('review')) reasons.push('review_changed_unverified');
    const hasAcceptance = task.status === 'completed' || task.acceptance_criteria.some(row => row.met);
    const acceptanceStale = hasAcceptance && (dependencyChanged || workflowChanged || reviewStale || fields.includes('review'));
    return { ok: true, verdict: changes.length ? 'CHANGED' : 'UNCHANGED', changes, changed_fields: fields,
      current: inspect(task, context), requires_recheck: dependencyChanged || workflowChanged || fields.includes('review') || staleEvidence.length > 0 || reviewStale,
      stale: { evidence_ids: staleEvidence.sort(), changed_evidence_ids: changedEvidence,
        review: reviewStale, acceptance: acceptanceStale, reasons }, baseline_untrusted: true, read_only: true };
  });
}

// These are local document/schema versions, not an attested source commit,
// an external Guardian release number or a signature of the underlying code.
const CONTRACT_VERSIONS = Object.freeze({ mission: MISSION_VERSION, task_schema: 1,
  workspace_schema: 1, inspection_schema: 1 });

function inspectionShape(value, path = '$.checks') {
  keys(value, INSPECTION_KEYS, [], path);
  if (!id(value.task_id) || !Number.isSafeInteger(value.revision) || value.revision < 1
    || !['PASS', 'FAIL'].includes(value.packet_verdict) || !['PASS', 'FAIL'].includes(value.completion_verdict)
    || typeof value.completion_applicable !== 'boolean' || typeof value.context_valid !== 'boolean'
    || value.real_independence !== 'unknown' || value.synthetic !== true) reject('checks_schema', path);
  list(value.checks, 50, path + '.checks'); list(value.blockers, 50, path + '.blockers');
  list(value.possible_duplicates, MISSION_LIMITS.tasks, path + '.possible_duplicates');
  if (value.possible_duplicates.some(row => !id(row))) reject('checks_schema', path + '.possible_duplicates');
  for (const [index, row] of value.checks.entries()) {
    keys(row, ['id', 'pass'], [], `${path}.checks.${index}`);
    if (!text(row.id, 80) || typeof row.pass !== 'boolean') reject('checks_schema', `${path}.checks.${index}`);
  }
  for (const [index, row] of value.blockers.entries()) {
    keys(row, ['id'], [], `${path}.blockers.${index}`);
    if (!text(row.id, 80)) reject('checks_schema', `${path}.blockers.${index}`);
  }
}

async function digest(value) {
  if (!globalThis.crypto?.subtle?.digest) reject('crypto_unavailable');
  const result = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(canonical(value)));
  return [...new Uint8Array(result)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export async function createCapsule(taskInput, workspace) {
  try {
    const { task, context } = prepared(taskInput, workspace);
    const inspection = inspect(task, context);
    if (!inspection.context_valid) reject('context_invalid', '$.payload.context');
    const unsigned = { ...envelope('athenos.verification-capsule'), versions: { ...CONTRACT_VERSIONS },
      payload: { task, context }, checks: inspection };
    if (bytes(unsigned) > MISSION_LIMITS.document_bytes) reject('document_too_large');
    const sha256 = await digest(unsigned);
    const capsule = { ...unsigned, integrity: { algorithm: 'SHA-256',
      scope: 'canonical-document-without-integrity', sha256 } };
    const json = JSON.stringify(capsule, null, 2);
    if (bytes(json) > MISSION_LIMITS.document_bytes) reject('document_too_large');
    return { ok: true, capsule, json, inspection, sha256, authenticity: 'unknown', read_only: true };
  } catch (error) { return failure(error); }
}

export async function inspectCapsule(input) {
  try {
    const capsule = safeData(input);
    envelopeShape(capsule, 'athenos.verification-capsule', ['versions', 'payload', 'checks', 'integrity']);
    keys(capsule.versions, Object.keys(CONTRACT_VERSIONS), [], '$.versions');
    if (!same(capsule.versions, CONTRACT_VERSIONS)) reject('module_version', '$.versions');
    keys(capsule.payload, ['task', 'context'], [], '$.payload');
    const task = taskShape(capsule.payload.task, '$.payload.task');
    const context = contextShape(capsule.payload.context, task, '$.payload.context');
    inspectionShape(capsule.checks);
    keys(capsule.integrity, ['algorithm', 'scope', 'sha256'], [], '$.integrity');
    if (capsule.integrity.algorithm !== 'SHA-256' || capsule.integrity.scope !== 'canonical-document-without-integrity'
      || typeof capsule.integrity.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(capsule.integrity.sha256)) reject('integrity_schema', '$.integrity');
    const { integrity, ...unsigned } = capsule;
    const actualDigest = await digest(unsigned);
    const inspection = inspect(task, context);
    const errors = [];
    if (!inspection.context_valid) errors.push({ code: 'context_invalid', path: '$.payload.context' });
    if (actualDigest !== integrity.sha256) errors.push({ code: 'integrity_mismatch', path: '$.integrity.sha256' });
    if (!same(capsule.checks, inspection)) errors.push({ code: 'checks_mismatch', path: '$.checks' });
    if (errors.length) return { ok: false, errors, inspection, integrity_verified: actualDigest === integrity.sha256,
      reproduced: same(capsule.checks, inspection), authenticity: 'unknown', read_only: true };
    return { ok: true, capsule, inspection, integrity_verified: true, reproduced: true,
      authenticity: 'unknown', context_scope: 'exported-index-only', read_only: true };
  } catch (error) { return failure(error); }
}
