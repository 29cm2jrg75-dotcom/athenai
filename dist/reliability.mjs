/*
 * Evidence-bound transitions and recoverable handoffs for the synthetic lab.
 * No network, external execution, real identity, or authenticity claims.
 * Stored receipts are replayable local model checks, never real-agent receipts.
 */
import { createTask, transitionTask, attemptHandoff, validateTask, SAFE_ACTIONS, BLOCKED_ACTIONS } from './core.mjs';

const DEFAULT_AT = '2030-01-15T12:00:00.000Z';
const MAX_ROWS = 1000;
const STATUS = new Set(['inbox', 'assigned', 'in_progress', 'blocked', 'review', 'completed']);
const SAFE_IDS = new Set(SAFE_ACTIONS.map(action => action.id));
const BLOCKED_IDS = new Set(BLOCKED_ACTIONS.map(action => action.id));
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
const attemptId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const text = (value, limit = 12000) => typeof value === 'string' && value.trim().length > 0 && value.length <= limit;
const at = value => typeof value === 'string' && value.length < 50
  && /^2030-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).getUTCFullYear() === 2030
  && Date.parse(value) <= Date.parse('2030-12-31T23:59:59.000Z');
const clone = value => JSON.parse(JSON.stringify(value));
const canonical = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
  : Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
    : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
const rows = value => Array.isArray(value) ? value : [];
const same = (left, right) => canonical(left) === canonical(right);
const unique = values => new Set(values).size === values.length;
const failure = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });
const taskFor = (state, taskId) => rows(state?.tasks).filter(task => task?.task_id === taskId);
const sourceFor = (state, sourceId) => rows(state?.events).filter(event => event?.event_id === sourceId);

function exactKeys(value, expected) {
  return plain(value) && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}

function content(task) {
  const result = clone(task);
  delete result.status;
  delete result.updated_at;
  // A block transition has its own checked reason; it does not change the task's work product.
  delete result.block_reason;
  return result;
}

function taskContext(state, snapshot) {
  return {
    tasks: rows(state?.tasks).filter(task => task?.task_id !== snapshot.task_id).concat([snapshot]),
    handoffs: rows(state?.handoffs),
  };
}

function currentState(state) {
  return state?.reliability === undefined ? createReliabilityState() : clone(state.reliability);
}

/**
 * Historical snapshots remain public synthetic data even when a blocked
 * transition deliberately accepts an unfinished task. Do not equate public
 * safety with readiness: unknown knowledge and unverified attachments can be
 * preserved as the reason for blocking. No import from public-demo is needed.
 */
function inspectPublicSnapshot(snapshot) {
  if (!plain(snapshot) || snapshot.synthetic !== true) {
    return failure('SNAPSHOT_PUBLIC_BOUNDARY', 'Исторический снимок должен оставаться синтетическим.');
  }
  const virtualDate = value => typeof value === 'string' && value.length < 50
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).getUTCFullYear() === 2030
    && Date.parse(value) <= Date.parse('2030-12-31T23:59:59.000Z');
  if (!virtualDate(snapshot.created_at) || !virtualDate(snapshot.updated_at)
    || snapshot.due_at !== undefined && snapshot.due_at !== null && snapshot.due_at !== '' && !virtualDate(snapshot.due_at)) {
    return failure('SNAPSHOT_PUBLIC_BOUNDARY', 'Операционные даты исторического снимка должны принадлежать учебному 2030 году.');
  }
  if (!Array.isArray(snapshot.evidence) || snapshot.evidence.some(item => !plain(item) || item.kind !== 'synthetic')) {
    return failure('SNAPSHOT_PUBLIC_BOUNDARY', 'Доказательства исторического снимка должны иметь синтетическое происхождение.');
  }
  if (!Array.isArray(snapshot.allowed_actions) || !snapshot.allowed_actions.every(action => SAFE_IDS.has(action))
    || !Array.isArray(snapshot.blocked_actions) || !snapshot.blocked_actions.every(action => BLOCKED_IDS.has(action))
    || ![...BLOCKED_IDS].every(action => snapshot.blocked_actions.includes(action)) || !SAFE_IDS.has(snapshot.requested_action)) {
    return failure('SNAPSHOT_PUBLIC_BOUNDARY', 'Исторический снимок не может расширять разрешения или снимать глобальные запреты.');
  }
  return { ok: true };
}

function checkTask(state, taskId) {
  const matches = taskFor(state, taskId);
  if (matches.length !== 1) return failure('TASK_AMBIGUOUS', 'Нужна ровно одна задача с указанным идентификатором.');
  const task = matches[0];
  if (task.synthetic !== true || !Number.isSafeInteger(task.revision) || task.revision < 1) {
    return failure('TASK_INVALID', 'Нужна синтетическая задача с корректной ревизией.');
  }
  return { ok: true, task };
}

function operationBinding(snapshot, state) {
  const candidate = attemptHandoff(snapshot, taskContext(state, snapshot));
  return {
    canonical_payload: candidate.attempt.canonical_payload,
    fingerprint: candidate.attempt.fingerprint,
    idempotency_key: candidate.attempt.idempotency_key,
  };
}

export function createReliabilityState() {
  return { schema_version: 1, receipts: [], operations: [] };
}

function inspectReceipt(state, receipt) {
  if (!exactKeys(receipt, ['receipt_id', 'source_id', 'task_id', 'revision', 'target_id', 'target_object_id',
    'from_status', 'to_status', 'observed_at', 'synthetic', 'task_snapshot', 'details'])) {
    return failure('RECEIPT_SCHEMA', 'Некорректная схема подтверждения перехода.');
  }
  if (!id(receipt.receipt_id) || !id(receipt.source_id) || !id(receipt.task_id) || receipt.synthetic !== true
    || !Number.isSafeInteger(receipt.revision) || receipt.revision < 1 || receipt.revision > 1000000
    || !text(receipt.target_id, 300) || receipt.target_object_id !== `task:${receipt.task_id}`
    || !STATUS.has(receipt.from_status) || !STATUS.has(receipt.to_status) || !at(receipt.observed_at)
    || !plain(receipt.task_snapshot) || !exactKeys(receipt.details, ['blockReason', 'resolution'])
    || typeof receipt.details.blockReason !== 'string' || receipt.details.blockReason.length > 30000
    || typeof receipt.details.resolution !== 'string' || receipt.details.resolution.length > 12000) {
    return failure('RECEIPT_SCHEMA', 'Подтверждение должно быть синтетическим и содержать полную привязку.');
  }
  const known = checkTask(state, receipt.task_id);
  if (!known.ok) return known;
  if (receipt.revision > known.task.revision) return failure('FUTURE_REVISION', 'Подтверждение ссылается на будущую ревизию.');
  const snapshot = receipt.task_snapshot;
  const publicSnapshot = inspectPublicSnapshot(snapshot);
  if (!publicSnapshot.ok) return publicSnapshot;
  if (snapshot.task_id !== receipt.task_id || snapshot.revision !== receipt.revision
    || snapshot.target_agent !== receipt.target_id || snapshot.status !== receipt.from_status || snapshot.synthetic !== true) {
    return failure('RECEIPT_BINDING', 'Снимок, задача, исполнитель и ревизия подтверждения не совпадают.');
  }
  const sources = sourceFor(state, receipt.source_id);
  if (sources.length !== 1) return failure('SOURCE_AMBIGUOUS', 'Источник подтверждения отсутствует или неоднозначен.');
  const source = sources[0];
  if (source.type !== 'synthetic_status_transition' || source.actor !== 'synthetic'
    || source.task_id !== receipt.task_id || source.revision !== receipt.revision || source.at !== receipt.observed_at
    || !same(source.changes, [{ field: 'status', before: receipt.from_status, after: receipt.to_status }])
    || !same(source.receipt_binding, { receipt_id: receipt.receipt_id, target_id: receipt.target_id,
      target_object_id: receipt.target_object_id, synthetic: true })) {
    return failure('SOURCE_BINDING', 'Событие-источник относится к другому переходу, объекту или исполнителю.');
  }
  if (Date.parse(receipt.observed_at) < Date.parse(snapshot.updated_at)
    || Date.parse(receipt.observed_at) < Date.parse(snapshot.created_at)) {
    return failure('RECEIPT_TIME', 'Подтверждение не может предшествовать снимку задачи.');
  }
  const checked = transitionTask(snapshot, receipt.to_status, { ...taskContext(state, snapshot), ...receipt.details });
  if (!checked.ok) return failure('MODEL_RECHECK_FAILED', checked.reason);
  if (source.summary !== checked.reason) return failure('SOURCE_RESULT', 'Содержательный результат источника не совпал с пересчётом.');
  return { ok: true, receipt, task: known.task, checked };
}

/** Verify a receipt for use against the current task; historical records stay in the journal. */
export function verifyTransitionReceipt(state, receipt, expected = {}) {
  try {
    const result = inspectReceipt(state, receipt);
    if (!result.ok) return result;
    const { task } = result;
    const candidates = rows(state?.reliability?.receipts).filter(item => item.receipt_id === receipt.receipt_id);
    if (candidates.length !== 1 || !same(candidates[0], receipt)) {
      return failure('RECEIPT_AMBIGUOUS', 'Нужно ровно одно сохранённое подтверждение с таким содержимым.');
    }
    if (rows(state.reliability.receipts).filter(item => item.source_id === receipt.source_id).length !== 1) {
      return failure('SOURCE_REUSED', 'Один источник не может подтверждать несколько переходов.');
    }
    if ((expected.taskId !== undefined && expected.taskId !== receipt.task_id)
      || (expected.revision !== undefined && expected.revision !== receipt.revision)
      || (expected.targetId !== undefined && expected.targetId !== receipt.target_id)
      || (expected.targetObjectId !== undefined && expected.targetObjectId !== receipt.target_object_id)
      || (expected.toStatus !== undefined && expected.toStatus !== receipt.to_status)) {
      return failure('EXPECTED_BINDING', 'Подтверждение не относится к запрошенной задаче, версии или цели.');
    }
    if (task.revision !== receipt.revision || task.target_agent !== receipt.target_id
      || !same(content(task), content(receipt.task_snapshot))) {
      return failure('STALE_RECEIPT', 'Содержимое или ревизия изменились; требуется новое подтверждение.');
    }
    if (![receipt.from_status, receipt.to_status].includes(task.status)) {
      return failure('STATUS_MOVED', 'Задача уже находится на другом этапе.');
    }
    return { ok: true, receipt, reason: 'Привязка и повторная проверка синтетического перехода совпали.' };
  } catch {
    return failure('RECEIPT_INVALID', 'Подтверждение невозможно безопасно проверить.');
  }
}

/** Return all three records for one atomic workspace commit. Does not mutate state. */
export function prepareStatusTransition(state, taskId, nextStatus, options = {}) {
  try {
    const checkedState = validateReliability(state);
    if (!checkedState.ok) return failure('RELIABILITY_INVALID', checkedState.errors.join(' '));
    const found = checkTask(state, taskId);
    if (!found.ok) return found;
    const { task } = found;
    if (nextStatus !== 'blocked' && rows(state?.reliability?.operations).some(operation =>
      operation.task_id === taskId && ['prepared', 'unknown'].includes(operation.state))) {
      return failure('HANDOFF_UNRESOLVED', 'Исход передачи ещё не подтверждён. Сначала продолжите подготовленную операцию или выполните сверку; можно зафиксировать блокировку.');
    }
    const { sourceId, receiptId, at: observedAt = DEFAULT_AT, blockReason = '', resolution = '' } = options;
    if (!id(sourceId) || !id(receiptId) || !at(observedAt) || sourceFor(state, sourceId).length
      || rows(state?.reliability?.receipts).some(item => item.receipt_id === receiptId)) {
      return failure('IDENTITY_CONFLICT', 'Нужны новые идентификаторы источника и подтверждения и учебное время.');
    }
    const checked = transitionTask(task, nextStatus, { ...taskContext(state, task), blockReason, resolution });
    if (!checked.ok) return failure('TRANSITION_REJECTED', checked.reason);
    const receipt = {
      receipt_id: receiptId, source_id: sourceId, task_id: task.task_id, revision: task.revision,
      target_id: task.target_agent, target_object_id: `task:${task.task_id}`,
      from_status: task.status, to_status: nextStatus, observed_at: observedAt, synthetic: true,
      task_snapshot: clone(task), details: { blockReason, resolution },
    };
    const event = {
      event_id: sourceId, task_id: task.task_id, at: observedAt, type: 'synthetic_status_transition', actor: 'synthetic',
      summary: checked.reason, revision: task.revision,
      changes: [{ field: 'status', before: task.status, after: nextStatus }],
      receipt_binding: { receipt_id: receiptId, target_id: task.target_agent,
        target_object_id: `task:${task.task_id}`, synthetic: true },
    };
    const reliability = currentState(state);
    if (reliability.receipts.length >= MAX_ROWS) return failure('RECEIPT_LIMIT', 'Достигнут предел журнала подтверждений; экспортируйте снимок.');
    reliability.receipts.push(receipt);
    const candidate = { ...state, events: [...rows(state.events), event], reliability };
    const verified = verifyTransitionReceipt(candidate, receipt, { taskId, revision: task.revision, toStatus: nextStatus });
    if (!verified.ok) return verified;
    return { ok: true, task: { ...checked.task, updated_at: observedAt }, event, receipt, reliability, reason: checked.reason };
  } catch {
    return failure('TRANSITION_INVALID', 'Переход невозможно безопасно подготовить.');
  }
}

function inspectOperation(state, operation) {
  if (!exactKeys(operation, ['operation_id', 'source_id', 'task_id', 'revision', 'target_id', 'target_object_id',
    'idempotency_key', 'canonical_payload', 'fingerprint', 'synthetic', 'task_snapshot', 'state',
    'prepared_at', 'unknown_at', 'confirmed_at', 'reconciled_at', 'unknown_reason', 'accepted_attempt_id'])) {
    return failure('OPERATION_SCHEMA', 'Некорректная схема операции передачи.');
  }
  if (!id(operation.operation_id) || !id(operation.source_id) || !id(operation.task_id) || operation.synthetic !== true
    || !Number.isSafeInteger(operation.revision) || operation.revision < 1 || operation.revision > 1000000
    || !text(operation.target_id, 300) || operation.target_object_id !== `task:${operation.task_id}`
    || !['prepared', 'unknown', 'confirmed', 'reconciled'].includes(operation.state) || !at(operation.prepared_at)
    || !plain(operation.task_snapshot) || !text(operation.canonical_payload, 60000) || !text(operation.fingerprint, 100)
    || operation.idempotency_key !== `${operation.task_id}:r${operation.revision}`) {
    return failure('OPERATION_SCHEMA', 'Операция должна содержать синтетический снимок и полную привязку.');
  }
  const found = checkTask(state, operation.task_id);
  if (!found.ok) return found;
  if (operation.revision > found.task.revision) return failure('FUTURE_REVISION', 'Операция ссылается на будущую ревизию.');
  const snapshot = operation.task_snapshot;
  const publicSnapshot = inspectPublicSnapshot(snapshot);
  if (!publicSnapshot.ok) return publicSnapshot;
  if (snapshot.task_id !== operation.task_id || snapshot.revision !== operation.revision
    || snapshot.target_agent !== operation.target_id || snapshot.synthetic !== true
    || !['inbox', 'assigned'].includes(snapshot.status)) return failure('OPERATION_BINDING', 'Снимок операции не совпал с её привязкой.');
  const validation = validateTask(snapshot, taskContext(state, snapshot));
  if (validation.verdict !== 'PASS' || !same(operationBinding(snapshot, state), {
    canonical_payload: operation.canonical_payload, fingerprint: operation.fingerprint, idempotency_key: operation.idempotency_key,
  })) return failure('OPERATION_INTENT', 'Содержимое исходной передачи не прошло повторную проверку.');
  const sources = sourceFor(state, operation.source_id);
  if (sources.length !== 1 || sources[0].task_id !== operation.task_id || sources[0].revision !== operation.revision
    || !at(sources[0].at) || Date.parse(sources[0].at) > Date.parse(operation.prepared_at)
    || Date.parse(operation.prepared_at) < Date.parse(snapshot.updated_at)) {
    return failure('OPERATION_SOURCE', 'Источник операции отсутствует, неоднозначен или относится к другой ревизии.');
  }
  if (operation.state === 'prepared') {
    if (operation.unknown_at !== null || operation.confirmed_at !== null || operation.reconciled_at !== null || operation.unknown_reason !== ''
      || operation.accepted_attempt_id !== '') return failure('OPERATION_STATE', 'Подготовленная операция ещё не имеет результата.');
  } else {
    if (operation.state === 'confirmed') {
      if (operation.unknown_at !== null || operation.unknown_reason !== '' || operation.reconciled_at !== null
        || !at(operation.confirmed_at) || Date.parse(operation.confirmed_at) < Date.parse(operation.prepared_at)) {
        return failure('OPERATION_STATE', 'Подтверждённая операция требует времени контрольного чтения.');
      }
    } else {
      if (!at(operation.unknown_at) || !text(operation.unknown_reason, 12000) || operation.confirmed_at !== null
        || Date.parse(operation.unknown_at) < Date.parse(operation.prepared_at)) {
        return failure('OPERATION_STATE', 'Неизвестный исход требует времени и причины.');
      }
      if (operation.state === 'unknown') {
        if (operation.reconciled_at !== null || operation.accepted_attempt_id !== '') return failure('OPERATION_STATE', 'Неизвестный исход не подтверждает приёмку.');
      } else if (!at(operation.reconciled_at) || Date.parse(operation.reconciled_at) < Date.parse(operation.unknown_at)) {
        return failure('OPERATION_STATE', 'Сверенный результат требует времени и ссылки на приёмку.');
      }
    }
    if (['confirmed', 'reconciled'].includes(operation.state)) {
      if (!attemptId(operation.accepted_attempt_id)) return failure('OPERATION_STATE', 'Подтверждённый результат требует ссылки на приёмку.');
      const accepted = rows(state.handoffs).filter(item => item?.kind === 'accepted'
        && item.task_id === operation.task_id && item.revision === operation.revision);
      if (accepted.length !== 1 || accepted[0].attempt_id !== operation.accepted_attempt_id || accepted[0].simulated !== true
        || accepted[0].canonical_payload !== operation.canonical_payload || accepted[0].fingerprint !== operation.fingerprint
        || accepted[0].idempotency_key !== operation.idempotency_key || !at(accepted[0].created_at)
        || Date.parse(accepted[0].created_at) > Date.parse(operation.confirmed_at || operation.reconciled_at)) {
        return failure('ACCEPTANCE_UNCONFIRMED', 'Единственная подходящая запись приёмки не подтверждена.');
      }
    }
  }
  return { ok: true, operation, task: found.task };
}

/** Additive validator. Absence of the extension preserves legacy workspaces. */
export function validateReliability(state) {
  const errors = [];
  try {
    if (!plain(state)) return { ok: false, errors: ['Workspace должен быть объектом.'] };
    if (state.reliability === undefined) return rows(state.events).some(event => event?.type === 'synthetic_status_transition')
      ? { ok: false, errors: ['События проверенных переходов требуют журнала подтверждений.'] }
      : { ok: true, errors: [] };
    const reliability = state.reliability;
    if (!exactKeys(reliability, ['schema_version', 'receipts', 'operations']) || reliability.schema_version !== 1
      || !Array.isArray(reliability.receipts) || !Array.isArray(reliability.operations)
      || reliability.receipts.length > MAX_ROWS || reliability.operations.length > MAX_ROWS) {
      return { ok: false, errors: ['Некорректная схема журнала надёжности или превышен лимит записей.'] };
    }
    if (!unique(reliability.receipts.map(item => item?.receipt_id))) errors.push('Повторяются receipt_id.');
    if (!unique(reliability.receipts.map(item => item?.source_id))) errors.push('Источник использован для нескольких подтверждений.');
    if (!unique(reliability.operations.map(item => item?.operation_id))) errors.push('Повторяются operation_id.');
    if (!unique(reliability.operations.map(item => item?.idempotency_key))) errors.push('Повторяется логическая операция одной ревизии.');
    for (const receipt of reliability.receipts) {
      const result = inspectReceipt(state, receipt);
      if (!result.ok) errors.push(`${receipt?.receipt_id || '?'}: ${result.reason}`);
    }
    for (const event of rows(state.events).filter(item => item?.type === 'synthetic_status_transition')) {
      const linked = reliability.receipts.filter(item => item?.source_id === event.event_id
        && item.receipt_id === event.receipt_binding?.receipt_id);
      if (linked.length !== 1) errors.push(`${event.event_id}: событие перехода потеряло единственное связанное подтверждение.`);
    }
    for (const operation of reliability.operations) {
      const result = inspectOperation(state, operation);
      if (!result.ok) errors.push(`${operation?.operation_id || '?'}: ${result.reason}`);
    }
    const chains = new Map();
    for (const receipt of reliability.receipts) {
      const key = `${receipt?.task_id}:r${receipt?.revision}`;
      if (!chains.has(key)) chains.set(key, []);
      chains.get(key).push(receipt);
    }
    for (const chain of chains.values()) {
      chain.sort((left, right) => rows(state.events).findIndex(event => event.event_id === left.source_id)
        - rows(state.events).findIndex(event => event.event_id === right.source_id));
      for (let index = 1; index < chain.length; index += 1) {
        const previous = chain[index - 1], current = chain[index];
        if (previous.to_status !== current.from_status || Date.parse(previous.observed_at) > Date.parse(current.observed_at)) {
          errors.push(`${current.receipt_id}: последовательность переходов текущей ревизии нарушена.`);
        }
      }
    }
    // Legacy completed fixtures are allowed. A task participating in the new
    // protocol may only finish its current revision with a matching final receipt.
    for (const task of rows(state.tasks)) {
      const current = reliability.receipts.filter(item => item?.task_id === task?.task_id && item.revision === task.revision);
      if (current.length) {
        const latest = current.reduce((left, right) => rows(state.events).findIndex(event => event.event_id === left.source_id)
          > rows(state.events).findIndex(event => event.event_id === right.source_id) ? left : right);
        if (latest.to_status !== task.status) errors.push(`${task.task_id}: текущий статус расходится с последним подтверждённым переходом.`);
      }
      if (task?.status === 'completed' && current.length > 0) {
        const finals = current.filter(item => item.to_status === 'completed');
        if (finals.length !== 1 || !same(content(finals[0].task_snapshot), content(task))) {
          errors.push(`${task.task_id}: завершение текущей ревизии не связано с единственным актуальным подтверждением.`);
        }
      }
    }
  } catch { errors.push('Журнал надёжности невозможно безопасно разобрать.'); }
  return { ok: errors.length === 0, errors: errors.slice(0, 50) };
}

/** Prepare before executing the simulator. No handoff is performed here. */
export function prepareOperation(state, taskId, { operationId, sourceId, at: preparedAt = DEFAULT_AT, retryReason = '', priorAttemptId = '' } = {}) {
  try {
    const checkedState = validateReliability(state);
    if (!checkedState.ok) return failure('RELIABILITY_INVALID', checkedState.errors.join(' '));
    const found = checkTask(state, taskId);
    if (!found.ok) return found;
    const { task } = found;
    if (!id(operationId) || !id(sourceId) || !at(preparedAt)) return failure('OPERATION_SCHEMA', 'Нужны идентификаторы операции, источника и учебное время.');
    const reliability = currentState(state), binding = operationBinding(task, state);
    const existingById = reliability.operations.find(item => item.operation_id === operationId);
    const existingByKey = reliability.operations.find(item => item.idempotency_key === binding.idempotency_key);
    const existing = existingById || existingByKey;
    if (existing) {
      if (existing.task_id !== taskId || existing.revision !== task.revision || existing.target_id !== task.target_agent
        || existing.canonical_payload !== binding.canonical_payload || (existingById && existingByKey && existingById !== existingByKey)) {
        return failure('INTENT_CONFLICT', 'Идентификатор операции уже связан с другим содержимым.');
      }
      if (existing.state === 'unknown') return failure('OUTCOME_UNKNOWN', 'Исход неизвестен: сначала проверьте принятую передачу. Повторный запуск остановлен.', { operation: clone(existing), reliability });
      return { ok: true, duplicate: true, operation: clone(existing), reliability,
        reason: 'Повтор с тем же намерением использует существующую операцию.' };
    }
    if (reliability.operations.some(item => item.task_id === taskId && item.state === 'unknown')) {
      return failure('PRIOR_OUTCOME_UNKNOWN', 'Сначала установите исход предыдущей операции этой задачи.');
    }
    const outcome = attemptHandoff(task, { ...taskContext(state, task), retryReason, priorAttemptId });
    if (!outcome.ok || !['inbox', 'assigned'].includes(task.status)) return failure('HANDOFF_REJECTED', outcome.reason);
    if (reliability.operations.length >= MAX_ROWS) return failure('OPERATION_LIMIT', 'Достигнут предел журнала операций; экспортируйте снимок.');
    const operation = { operation_id: operationId, source_id: sourceId, task_id: taskId, revision: task.revision,
      target_id: task.target_agent, target_object_id: `task:${taskId}`, ...binding, synthetic: true,
      task_snapshot: clone(task), state: 'prepared', prepared_at: preparedAt, unknown_at: null,
      confirmed_at: null, reconciled_at: null, unknown_reason: '', accepted_attempt_id: '' };
    const inspected = inspectOperation(state, operation);
    if (!inspected.ok) return inspected;
    reliability.operations.push(operation);
    return { ok: true, duplicate: false, operation, reliability, reason: 'Операция подготовлена; доставка ещё не подтверждена.' };
  } catch { return failure('OPERATION_INVALID', 'Операцию невозможно безопасно подготовить.'); }
}

export function markOperationUnknown(state, operationId, { at: unknownAt = DEFAULT_AT, reason = '' } = {}) {
  try {
    const validity = validateReliability(state);
    if (!validity.ok) return failure('RELIABILITY_INVALID', validity.errors.join(' '));
    const reliability = currentState(state), matches = reliability.operations.filter(item => item.operation_id === operationId);
    if (matches.length !== 1) return failure('OPERATION_AMBIGUOUS', 'Операция отсутствует или неоднозначна.');
    const operation = matches[0];
    if (['confirmed', 'reconciled'].includes(operation.state)) return failure('ALREADY_RECONCILED', 'Результат уже сверен; поздняя потеря ответа его не отменяет.');
    if (operation.state === 'unknown') return { ok: true, duplicate: true, operation, reliability, reason: 'Неизвестный исход уже зафиксирован; повтор не запущен.' };
    if (!at(unknownAt) || !text(reason, 12000) || Date.parse(unknownAt) < Date.parse(operation.prepared_at)) {
      return failure('UNKNOWN_DETAILS', 'Укажите время и содержательную причину неизвестного исхода.');
    }
    operation.state = 'unknown'; operation.unknown_at = unknownAt; operation.unknown_reason = reason;
    return { ok: true, duplicate: false, operation, reliability, reason: 'Исход неизвестен. Допустима проверка фактической приёмки; автоматический повтор остановлен.' };
  } catch { return failure('OPERATION_INVALID', 'Не удалось зафиксировать неизвестный исход.'); }
}

/** Record an ordinary acknowledged result by reading the accepted journal entry. */
export function confirmOperation(state, operationId, { at: confirmedAt = DEFAULT_AT } = {}) {
  try {
    const validity = validateReliability(state);
    if (!validity.ok) return failure('RELIABILITY_INVALID', validity.errors.join(' '));
    const reliability = currentState(state), matches = reliability.operations.filter(item => item.operation_id === operationId);
    if (matches.length !== 1) return failure('OPERATION_AMBIGUOUS', 'Операция отсутствует или неоднозначна.');
    const operation = matches[0], found = checkTask(state, operation.task_id);
    if (!found.ok) return found;
    if (found.task.revision !== operation.revision || found.task.target_agent !== operation.target_id
      || operationBinding(found.task, state).canonical_payload !== operation.canonical_payload) {
      return failure('STALE_OPERATION', 'Результат относится к прежней ревизии или другому исполнителю.');
    }
    if (['confirmed', 'reconciled'].includes(operation.state)) return { ok: true, duplicate: true, operation, reliability, reason: 'Приёмка этой операции уже подтверждена.' };
    if (operation.state === 'unknown') return failure('OUTCOME_UNKNOWN', 'Неизвестный исход требует отдельной сверки восстановления.');
    if (!at(confirmedAt) || Date.parse(confirmedAt) < Date.parse(operation.prepared_at)) return failure('CONFIRMATION_TIME', 'Некорректное время подтверждения.');
    const accepted = rows(state.handoffs).filter(item => item?.kind === 'accepted'
      && item.task_id === operation.task_id && item.revision === operation.revision);
    if (accepted.length !== 1) return failure('ACCEPTANCE_UNCONFIRMED', 'Единственная принятая передача не найдена.');
    operation.state = 'confirmed'; operation.confirmed_at = confirmedAt; operation.accepted_attempt_id = accepted[0].attempt_id;
    const inspected = inspectOperation(state, operation);
    if (!inspected.ok) return inspected;
    return { ok: true, duplicate: false, operation, reliability, reason: 'Существующая синтетическая приёмка прочитана и проверена.' };
  } catch { return failure('OPERATION_INVALID', 'Подтверждение операции невозможно безопасно выполнить.'); }
}

/** Read/reconcile only. Never creates an accepted handoff or repeats execution. */
export function reconcileOperation(state, operationId, { at: reconciledAt = DEFAULT_AT } = {}) {
  try {
    const validity = validateReliability(state);
    if (!validity.ok) return failure('RELIABILITY_INVALID', validity.errors.join(' '));
    const reliability = currentState(state), matches = reliability.operations.filter(item => item.operation_id === operationId);
    if (matches.length !== 1) return failure('OPERATION_AMBIGUOUS', 'Операция отсутствует или неоднозначна.');
    const operation = matches[0], found = checkTask(state, operation.task_id);
    if (!found.ok) return found;
    const currentBinding = operationBinding(found.task, state);
    if (found.task.revision !== operation.revision || currentBinding.canonical_payload !== operation.canonical_payload
      || found.task.target_agent !== operation.target_id) return failure('STALE_OPERATION', 'Результат относится к прежней ревизии или другому исполнителю.');
    if (['confirmed', 'reconciled'].includes(operation.state)) return { ok: true, duplicate: true, operation, reliability, reason: 'Та же запись приёмки уже проверена.' };
    if (operation.state !== 'unknown') return failure('OUTCOME_NOT_UNKNOWN', 'Сверка восстановления применяется после неизвестного исхода.');
    if (!at(reconciledAt) || Date.parse(reconciledAt) < Date.parse(operation.unknown_at)) return failure('RECONCILIATION_TIME', 'Некорректное время сверки.');
    const accepted = rows(state.handoffs).filter(item => item?.kind === 'accepted'
      && item.task_id === operation.task_id && item.revision === operation.revision);
    if (accepted.length !== 1) return failure('ACCEPTANCE_UNCONFIRMED', 'Единственная принятая передача не найдена. Исход остаётся неизвестным.', { operation, reliability });
    operation.state = 'reconciled'; operation.reconciled_at = reconciledAt; operation.accepted_attempt_id = accepted[0].attempt_id;
    const inspected = inspectOperation(state, operation);
    if (!inspected.ok) return inspected;
    return { ok: true, duplicate: false, operation, reliability, reason: 'Исход сверен по существующей синтетической приёмке; повторное исполнение не выполнялось.' };
  } catch { return failure('OPERATION_INVALID', 'Сверку операции невозможно безопасно выполнить.'); }
}

function fixture() {
  const task = createTask({ task_id: 'REL-TASK', title: 'Синтетический маршрут с потерей ответа', source_agent: 'architect',
    target_agent: 'developer', scope: 'Изучить встроенный образец и подготовить локальный результат.',
    status: 'inbox', knowledge: 'confirmed', created_at: DEFAULT_AT, updated_at: DEFAULT_AT,
    acceptance_criteria: [{ criterion_id: 'REL-CRITERION', text: 'Результат связан с проверяемым образцом.', met: false, evidence_ids: [] }] });
  return { schema_version: 1, mode: 'design-only', public_demo: true, tasks: [task],
    events: [{ event_id: 'REL-REQUEST', task_id: task.task_id, at: DEFAULT_AT, type: 'init', actor: 'synthetic',
      revision: 1, summary: 'Вымышленное поручение для проверки восстановления.', changes: [] }],
    handoffs: [], decisions: [], claims: [], test_runs: [], reliability: createReliabilityState() };
}

function applyTransition(state, status, sequence) {
  const prepared = prepareStatusTransition(state, 'REL-TASK', status, { sourceId: `REL-EVENT-${sequence}`,
    receiptId: `REL-RECEIPT-${sequence}`, at: DEFAULT_AT });
  if (!prepared.ok) throw new Error(prepared.reason);
  state.tasks[0] = prepared.task; state.events.push(prepared.event); state.reliability = prepared.reliability;
  return prepared;
}

/** One complete independent fixture; returned workspace is never a replacement for the user's registry. */
export function runAcceptanceScenario() {
  const state = fixture(), steps = [];
  const step = (name, status, detail) => steps.push({ step: name, status, detail });
  try {
    step('request', 'PASS', 'Создано отдельное синтетическое поручение; рабочий реестр не изменяется.');
    applyTransition(state, 'assigned', 1);
    step('assignment', 'PASS', 'Назначение связано с источником, задачей, ревизией и исполнителем.');
    const prepared = prepareOperation(state, 'REL-TASK', { operationId: 'REL-OPERATION', sourceId: 'REL-EVENT-1', at: DEFAULT_AT });
    if (!prepared.ok) throw new Error(prepared.reason);
    state.reliability = prepared.reliability;
    const accepted = attemptHandoff(state.tasks[0], taskContext(state, state.tasks[0]));
    if (!accepted.ok || accepted.kind !== 'accepted') throw new Error('Симулятор не принял передачу.');
    accepted.attempt.created_at = DEFAULT_AT; state.handoffs.push(accepted.attempt);
    const unknown = markOperationUnknown(state, 'REL-OPERATION', { at: DEFAULT_AT, reason: 'В испытании потерян ответ после приёмки.' });
    if (!unknown.ok) throw new Error(unknown.reason);
    state.reliability = unknown.reliability;
    step('lost_reply', 'HOLD', 'Приёмка записана, ответ потерян; неизвестный исход сохранён.');
    const restarted = clone(state);
    const retry = prepareOperation(restarted, 'REL-TASK', { operationId: 'REL-RETRY', sourceId: 'REL-EVENT-1', at: DEFAULT_AT });
    if (retry.ok || retry.code !== 'OUTCOME_UNKNOWN') throw new Error('Неизвестный исход разрешил повтор.');
    step('restart', 'PASS', 'После сериализации состояния повтор остановлен до сверки.');
    const reconciled = reconcileOperation(restarted, 'REL-OPERATION', { at: DEFAULT_AT });
    if (!reconciled.ok) throw new Error(reconciled.reason);
    state.reliability = reconciled.reliability;
    step('reconciliation', 'PASS', 'Прочитана единственная существующая приёмка; второй передачи нет.');
    applyTransition(state, 'in_progress', 2);
    const task = state.tasks[0];
    task.result = 'Подготовлен вымышленный локальный результат с подтверждением критерия.';
    task.evidence = [{ evidence_id: 'REL-EVIDENCE', summary: 'Синтетический образец содержит требуемый результат.',
      reference: 'fixture://reliability-result', revision: 1, kind: 'synthetic', knowledge: 'confirmed' }];
    task.acceptance_criteria[0].met = true; task.acceptance_criteria[0].evidence_ids = ['REL-EVIDENCE'];
    applyTransition(state, 'review', 3);
    task.review = { reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 1, evidence_ids: ['REL-EVIDENCE'],
      note: 'Отдельная синтетическая роль сверила образец результата и критерий.', provenance: 'synthetic' };
    // applyTransition replaced the task object; update its current copy.
    state.tasks[0].review = task.review;
    applyTransition(state, 'completed', 4);
    const validity = validateReliability(state);
    if (!validity.ok) throw new Error(validity.errors.join(' '));
    if (state.handoffs.filter(item => item.kind === 'accepted').length !== 1) throw new Error('Количество приёмок изменилось.');
    step('completion', 'PASS', 'Содержательный результат и отдельная синтетическая приёмка проверены для текущей ревизии.');
    return { ok: true, synthetic: true, boundary: 'simulation-only', workspace: state, steps };
  } catch (error) {
    step('failure', 'FAIL', String(error.message || error));
    return { ok: false, synthetic: true, boundary: 'simulation-only', workspace: state, steps };
  }
}

/** Behavioral cases, not a count of UI elements or a production readiness claim. */
export function runReliabilitySuite() {
  const cases = [];
  const add = (caseId, name, category, expected, evaluate) => {
    let actual, detail = '';
    try { actual = String(evaluate()); } catch (error) { actual = 'ERROR'; detail = String(error.message || error).slice(0, 1000); }
    cases.push({ id: caseId, name, category, expected, actual, pass: actual === expected, detail });
  };
  const scenario = runAcceptanceScenario();
  add('REL-01', 'Полный маршрут после потери ответа и перезапуска', 'positive', 'PASS', () => scenario.ok ? 'PASS' : 'FAIL');
  add('REL-02', 'Одна принятая передача после восстановления', 'positive', '1', () => scenario.workspace.handoffs.filter(item => item.kind === 'accepted').length);
  add('REL-03', 'Подтверждение чужой задачи отклоняется', 'negative', 'EXPECTED_BINDING', () => {
    const receipt = scenario.workspace.reliability.receipts.at(-1);
    return verifyTransitionReceipt(scenario.workspace, receipt, { taskId: 'OTHER-TASK' }).code;
  });
  add('REL-04', 'Старая ревизия не подтверждает новый результат', 'negative', 'STALE_RECEIPT', () => {
    const state = clone(scenario.workspace), receipt = state.reliability.receipts.at(-1);
    state.tasks[0].revision += 1; state.tasks[0].status = 'review';
    return verifyTransitionReceipt(state, receipt).code;
  });
  add('REL-05', 'Неоднозначный источник отклоняется', 'negative', 'SOURCE_AMBIGUOUS', () => {
    const state = clone(scenario.workspace), receipt = state.reliability.receipts.at(-1);
    state.events.push(clone(state.events.find(event => event.event_id === receipt.source_id)));
    return verifyTransitionReceipt(state, receipt).code;
  });
  add('REL-06', 'Изменённый исполнитель не наследует подтверждение', 'negative', 'EXPECTED_BINDING', () => {
    const receipt = scenario.workspace.reliability.receipts.at(-1);
    return verifyTransitionReceipt(scenario.workspace, receipt, { targetId: 'other_executor' }).code;
  });
  add('REL-07', 'Неизвестный исход без приёмки остаётся неизвестным', 'negative', 'ACCEPTANCE_UNCONFIRMED', () => {
    const state = fixture();
    state.reliability = prepareOperation(state, 'REL-TASK', { operationId: 'REL-OP', sourceId: 'REL-REQUEST', at: DEFAULT_AT }).reliability;
    state.reliability = markOperationUnknown(state, 'REL-OP', { at: DEFAULT_AT, reason: 'Нет ответа.' }).reliability;
    return reconcileOperation(state, 'REL-OP', { at: DEFAULT_AT }).code;
  });
  add('REL-08', 'Ложное завершение без результата отклоняется', 'negative', 'TRANSITION_REJECTED', () => {
    const state = fixture(); state.tasks[0].status = 'review';
    return prepareStatusTransition(state, 'REL-TASK', 'completed', { sourceId: 'REL-SOURCE', receiptId: 'REL-PROOF', at: DEFAULT_AT }).code;
  });
  add('REL-09', 'Исторические подтверждения сохраняются при новой ревизии', 'positive', 'true', () => {
    const state = clone(scenario.workspace); state.tasks[0].revision += 1; state.tasks[0].status = 'assigned';
    return validateReliability(state).ok;
  });
  add('REL-10', 'Повторная сверка не создаёт вторую операцию', 'positive', '1', () => {
    const outcome = reconcileOperation(scenario.workspace, 'REL-OPERATION', { at: DEFAULT_AT });
    if (!outcome.ok || !outcome.duplicate) return 'FAIL';
    return outcome.reliability.operations.length;
  });
  return { total: cases.length, passed: cases.filter(item => item.pass).length,
    failed: cases.filter(item => !item.pass).length, cases,
    synthetic: true, boundary: 'simulation-only', scenario: scenario.steps };
}
