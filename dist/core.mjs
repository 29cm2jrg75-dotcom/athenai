/*
 * AthenOS Handoff Lab — deterministic design-only domain logic.
 * No network, subprocess, connector, timer, paid API, or deployment capability.
 * PASS means a synthetic model check passed. It is not a real agent receipt.
 */

export const STATUS_LABELS = Object.freeze({
  inbox: 'Входящие', assigned: 'Назначенные', in_progress: 'Выполняемые',
  blocked: 'Заблокированные', review: 'Требуют проверки', completed: 'Завершённые',
});

export const SAFE_ACTIONS = Object.freeze([
  { id: 'read_fixture', label: 'Читать синтетический образец' },
  { id: 'inspect_metadata', label: 'Проверять метаданные' },
  { id: 'draft_spec', label: 'Готовить спецификацию' },
  { id: 'simulate_handoff', label: 'Моделировать передачу' },
  { id: 'validate_fixture', label: 'Проверять синтетические данные' },
].map(Object.freeze));

export const BLOCKED_ACTIONS = Object.freeze([
  { id: 'send_message', label: 'Отправка сообщений' },
  { id: 'telegram', label: 'Подключение Telegram' },
  { id: 'crm', label: 'Подключение CRM' },
  { id: 'external_account', label: 'Внешние аккаунты' },
  { id: 'relay', label: 'Удалённый relay' },
  { id: 'production', label: 'Доступ к production' },
  { id: 'deploy', label: 'Деплой' },
  { id: 'paid_action', label: 'Платные действия' },
  { id: 'infrastructure_write', label: 'Изменение инфраструктуры' },
  { id: 'execute_code', label: 'Запуск кода из задач и вложений' },
].map(Object.freeze));

const safeIds = new Set(SAFE_ACTIONS.map(x => x.id));
const blockedIds = new Set(BLOCKED_ACTIONS.map(x => x.id));
const knowledgeValues = new Set(['confirmed', 'unknown', 'tentative']);
const statusValues = new Set(Object.keys(STATUS_LABELS));
const nonempty = (x, max = 12000) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
const stringValue = (x, max = 12000) => typeof x === 'string' && x.length <= max;
const unique = xs => new Set(xs).size === xs.length;
const plainObject = x => Boolean(x && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null));
const copy = x => JSON.parse(JSON.stringify(x));
const normalizeAgent = x => typeof x === 'string' ? x.normalize('NFKC').trim().toLowerCase() : '';
const validId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(x);
const validAttemptId = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const validDate = x => typeof x === 'string' && x.length < 50 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(x) && Number.isFinite(Date.parse(x));
const canonical = x => x === null || typeof x !== 'object'
  ? JSON.stringify(x)
  : Array.isArray(x) ? '[' + x.map(canonical).join(',') + ']'
    : '{' + Object.keys(x).sort().map(k => JSON.stringify(k) + ':' + canonical(x[k])).join(',') + '}';

function checksum(text) {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return 'fnv1a32:' + value.toString(16).padStart(8, '0');
}

// Review/result/status are excluded: this is the immutable assignment envelope.
// The canonical payload is also compared; checksum collisions do not imply equality.
function assignmentPayload(task) {
  const keys = ['task_id', 'source_agent', 'target_agent', 'scope', 'knowledge', 'synthetic', 'revision', 'allowed_actions', 'blocked_actions', 'requested_action', 'attachments'];
  const value = Object.fromEntries(keys.map(k => [k, task?.[k] ?? null]));
  value.acceptance_criteria = Array.isArray(task?.acceptance_criteria)
    ? task.acceptance_criteria.map(x => ({ criterion_id: x?.criterion_id ?? null, text: x?.text ?? null })) : [];
  return canonical(value);
}

export function createTask(overrides = {}) {
  const now = new Date().toISOString();
  const base = {
    task_id: 'HND-' + Date.now().toString(36).toUpperCase(),
    title: 'Новая задача', source_agent: 'architect', target_agent: 'developer',
    scope: '', status: 'inbox', knowledge: 'tentative', synthetic: true,
    revision: 1, priority: 'normal',
    allowed_actions: ['read_fixture', 'inspect_metadata', 'draft_spec', 'simulate_handoff', 'validate_fixture'],
    blocked_actions: BLOCKED_ACTIONS.map(x => x.id), requested_action: 'simulate_handoff',
    attachments: [], evidence: [], acceptance_criteria: [], result: '', block_reason: '',
    review: { reviewer_id: 'guardian', verdict: 'UNREVIEWED', reviewed_revision: null, evidence_ids: [], note: '', provenance: 'unverified' },
    created_at: now, updated_at: now,
  };
  const supplied = plainObject(overrides) ? copy(overrides) : {};
  return { ...base, ...supplied, review: { ...base.review, ...(plainObject(supplied.review) ? supplied.review : {}) } };
}

function schemaProblems(task) {
  if (!plainObject(task)) return ['Задача должна быть объектом.'];
  const errors = [];
  for (const field of ['task_id', 'title', 'source_agent', 'target_agent', 'scope']) {
    if (!nonempty(task[field], field === 'scope' ? 20000 : 300)) errors.push(`Поле ${field} отсутствует или некорректно.`);
  }
  if (!validId(task.task_id)) errors.push('task_id должен быть коротким ASCII-идентификатором.');
  if (!statusValues.has(task.status)) errors.push('Неизвестный статус задачи.');
  if (!knowledgeValues.has(task.knowledge)) errors.push('Неизвестный уровень подтверждённости.');
  if (task.synthetic !== true) errors.push('Разрешены только синтетические задачи.');
  if (!Number.isSafeInteger(task.revision) || task.revision < 1 || task.revision > 1000000) errors.push('revision должна быть положительным целым числом.');
  if (!['normal', 'high'].includes(task.priority)) errors.push('Неизвестный приоритет.');
  for (const field of ['result', 'block_reason']) if (!stringValue(task[field], 30000)) errors.push(`Некорректное поле ${field}.`);
  for (const field of ['created_at', 'updated_at']) if (!validDate(task[field])) errors.push(`Некорректная дата ${field}.`);
  for (const field of ['allowed_actions', 'blocked_actions']) {
    if (!Array.isArray(task[field]) || task[field].length > 30 || task[field].some(x => !nonempty(x, 80)) || !unique(task[field])) errors.push(`Некорректный список ${field}.`);
  }
  if (!nonempty(task.requested_action, 80)) errors.push('requested_action отсутствует.');
  if (!Array.isArray(task.attachments) || task.attachments.length > 50) errors.push('Некорректный список вложений.');
  else {
    const ids = [];
    for (const item of task.attachments) {
      if (!plainObject(item) || !validId(item.attachment_id) || !nonempty(item.name, 300) || !nonempty(item.reference, 2000) || !stringValue(item.sha256, 64) || !['synthetic', 'unverified'].includes(item.verification)) errors.push('Некорректные метаданные вложения.');
      else ids.push(item.attachment_id);
    }
    if (!unique(ids)) errors.push('Повторяющийся attachment_id.');
  }
  if (!Array.isArray(task.evidence) || task.evidence.length > 100) errors.push('Некорректный список доказательств.');
  else {
    const ids = [];
    for (const item of task.evidence) {
      if (!plainObject(item) || !validId(item.evidence_id) || !nonempty(item.summary, 12000) || !nonempty(item.reference, 2000) || !Number.isSafeInteger(item.revision) || item.revision < 1 || !['synthetic', 'manual'].includes(item.kind) || !knowledgeValues.has(item.knowledge)) errors.push('Некорректная запись evidence.');
      else ids.push(item.evidence_id);
    }
    if (!unique(ids)) errors.push('Повторяющийся evidence_id.');
  }
  if (!Array.isArray(task.acceptance_criteria) || task.acceptance_criteria.length > 100) errors.push('Некорректный список критериев приёмки.');
  else {
    const ids = [];
    for (const item of task.acceptance_criteria) {
      if (!plainObject(item) || !validId(item.criterion_id) || !nonempty(item.text, 12000) || typeof item.met !== 'boolean' || !Array.isArray(item.evidence_ids) || item.evidence_ids.length > 100 || item.evidence_ids.some(x => !validId(x)) || !unique(item.evidence_ids)) errors.push('Некорректный критерий приёмки.');
      else ids.push(item.criterion_id);
    }
    if (!unique(ids)) errors.push('Повторяющийся criterion_id.');
  }
  const review = task.review;
  if (!plainObject(review) || !nonempty(review.reviewer_id, 300) || !['UNREVIEWED', 'PASS', 'FAIL'].includes(review.verdict) || !['synthetic', 'unverified'].includes(review.provenance) || !stringValue(review.note, 12000) || !Array.isArray(review.evidence_ids) || review.evidence_ids.length > 100 || review.evidence_ids.some(x => !validId(x)) || !unique(review.evidence_ids) || !(review.reviewed_revision === null || Number.isSafeInteger(review.reviewed_revision) && review.reviewed_revision > 0)) errors.push('Некорректная запись проверки Стража.');
  return errors;
}

export function validateTask(task, { tasks = [], handoffs = [] } = {}) {
  const problems = schemaProblems(task);
  const payload = assignmentPayload(task);
  const fingerprint = checksum(payload);
  const checks = [];
  const normalizeScope = value => typeof value === 'string' ? value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase() : '';
  const possible_duplicates = problems.length ? [] : [...new Set(tasks.filter(other =>
    other?.task_id !== task.task_id && validId(other?.task_id) &&
    normalizeAgent(other.source_agent) === normalizeAgent(task.source_agent) &&
    normalizeAgent(other.target_agent) === normalizeAgent(task.target_agent) &&
    normalizeScope(other.scope) === normalizeScope(task.scope)
  ).map(other => other.task_id))];
  const add = (id, label, pass, detail) => checks.push({ id, label, pass: Boolean(pass), detail });
  add('schema', 'Обязательные поля и схема', problems.length === 0, problems.length ? problems.join(' ') : 'Все поля соответствуют схеме синтетической задачи.');
  if (problems.length) return { verdict: 'FAIL', checks, fingerprint, possible_duplicates };
  const allowed = task.allowed_actions;
  const denied = task.blocked_actions;
  add('identity', 'Разные отправитель и исполнитель', normalizeAgent(task.source_agent) !== normalizeAgent(task.target_agent), 'Сравниваются идентификаторы ролей; аутентификация реальных агентов отсутствует.');
  add('knowledge', 'Подтверждённость входных данных', task.knowledge === 'confirmed', task.knowledge === 'confirmed' ? 'Подтверждён только синтетический сценарий.' : 'Unknown и tentative требуют уточнения до PASS модели.');
  add('allowlist', 'Ограниченная область разрешений', allowed.length > 0 && allowed.every(x => safeIds.has(x)), 'Разрешены только пять действий с локальными синтетическими данными.');
  add('denylist', 'Неизменяемые глобальные запреты', [...blockedIds].every(x => denied.includes(x)) && denied.every(x => blockedIds.has(x)), 'Все глобальные запреты должны присутствовать; снятие запрета недопустимо.');
  add('requested_action', 'Запрошенное действие разрешено', safeIds.has(task.requested_action) && allowed.includes(task.requested_action) && !denied.includes(task.requested_action), 'Неизвестное или запрещённое действие отклоняется.');
  add('attachments', 'Вложения определены в синтетическом сценарии', task.attachments.every(x => /^[a-fA-F0-9]{64}$/.test(x.sha256) && x.verification === 'synthetic'), 'Проверяются формат SHA-256 и явная отметка synthetic. Байты реального файла не проверяются; unverified блокирует PASS.');
  add('acceptance', 'Измеримые критерии приёмки', task.acceptance_criteria.length > 0, 'Задан как минимум один критерий; его выполнение проверяется отдельно при завершении.');
  add('unique_id', 'Уникальный task_id', tasks.filter(x => x?.task_id === task.task_id).length <= 1, 'Одинаковые task_id в реестре недопустимы.');
  const accepted = handoffs.filter(x => x?.kind === 'accepted' && x.task_id === task.task_id && x.revision === task.revision);
  add('revision_integrity', 'Содержимое переданной ревизии неизменно', accepted.every(x => x.canonical_payload === payload), 'Изменение scope, исполнителя, вложений, прав или критериев требует новой ревизии.');
  add('sandbox', 'Только моделирование', task.synthetic === true, 'Нет вызова агентов, сетевых запросов, отправки сообщений или исполнения вложений.');
  return { verdict: checks.every(x => x.pass) ? 'PASS' : 'FAIL', checks, fingerprint, possible_duplicates };
}

function currentEvidence(task) {
  return task.evidence.filter(x => x.revision === task.revision && x.knowledge === 'confirmed');
}

function completionProblems(task) {
  const failures = [];
  const evidence = currentEvidence(task);
  const ids = new Set(evidence.map(x => x.evidence_id));
  if (!nonempty(task.result, 30000)) failures.push('Нет содержательного результата.');
  if (evidence.length === 0) failures.push('Нет confirmed evidence для текущей revision.');
  if (task.acceptance_criteria.length === 0 || !task.acceptance_criteria.every(x => x.met && x.evidence_ids.length > 0 && x.evidence_ids.every(id => ids.has(id)))) failures.push('Каждый критерий должен быть выполнен и связан с confirmed evidence текущей revision.');
  const review = task.review;
  if (review.reviewer_id !== 'guardian' || [normalizeAgent(task.source_agent), normalizeAgent(task.target_agent)].includes(normalizeAgent(review.reviewer_id))) failures.push('Требуется отдельная роль guardian, не совпадающая с отправителем или исполнителем.');
  if (review.verdict !== 'PASS' || review.provenance !== 'synthetic') failures.push('Нет явно синтетического PASS проверки Стража.');
  if (review.reviewed_revision !== task.revision) failures.push('Проверка Стража устарела для текущей revision.');
  if (review.evidence_ids.length === 0 || !review.evidence_ids.every(id => ids.has(id))) failures.push('Проверка Стража должна ссылаться на confirmed evidence текущей revision.');
  if (!nonempty(review.note, 12000)) failures.push('Нет содержательного заключения проверки.');
  return failures;
}

export function transitionTask(task, nextStatus, context = {}) {
  const issues = schemaProblems(task);
  if (issues.length) return { ok: false, task, reason: issues.join(' ') };
  if (!statusValues.has(nextStatus)) return { ok: false, task, reason: 'Неизвестный целевой статус.' };
  if (task.status === nextStatus) return { ok: false, task, reason: 'Статус уже установлен; нового перехода нет.' };
  const routes = {
    inbox: ['assigned', 'blocked'], assigned: ['in_progress', 'blocked'],
    in_progress: ['review', 'blocked'], review: ['completed', 'blocked'],
    blocked: ['assigned'], completed: [],
  };
  if (!routes[task.status].includes(nextStatus)) return { ok: false, task, reason: `Переход ${task.status} → ${nextStatus} не предусмотрен. Изменение завершённой задачи требует новой ревизии.` };
  const now = new Date().toISOString();
  if (nextStatus === 'blocked') {
    const reason = context.blockReason || task.block_reason;
    if (!nonempty(reason, 30000)) return { ok: false, task, reason: 'Укажите содержательную причину блокировки.' };
    return { ok: true, task: { ...copy(task), status: 'blocked', block_reason: reason.trim(), updated_at: now }, reason: 'Блокировка зафиксирована в модели.' };
  }
  const validation = validateTask(task, context);
  if (validation.verdict !== 'PASS') return { ok: false, task, reason: validation.checks.filter(x => !x.pass).map(x => x.label + ': ' + x.detail).join(' ') };
  if (task.status === 'blocked' && !nonempty(context.resolution, 12000)) return { ok: false, task, reason: 'Для снятия блокировки требуется описание устранённой причины.' };
  if (nextStatus === 'review' && (!nonempty(task.result, 30000) || currentEvidence(task).length === 0)) return { ok: false, task, reason: 'Перед проверкой нужны результат и confirmed evidence текущей revision.' };
  if (nextStatus === 'completed') {
    const failures = completionProblems(task);
    if (failures.length) return { ok: false, task, reason: failures.join(' ') };
  }
  return {
    ok: true,
    task: { ...copy(task), status: nextStatus, block_reason: task.status === 'blocked' ? '' : task.block_reason, updated_at: now },
    reason: nextStatus === 'completed' ? 'Завершён синтетический сценарий. Реальная проверка Стражем не подтверждена.' : 'Переход сохранён только в локальной модели.',
  };
}

export function attemptHandoff(task, { tasks = [], handoffs = [], retryReason = '', priorAttemptId = '' } = {}) {
  const validation = validateTask(task, { tasks, handoffs });
  const payload = assignmentPayload(task);
  const attempt = {
    attempt_id: 'SIM-' + (task?.task_id || 'INVALID') + '-r' + (task?.revision || 0) + '-' + (handoffs.length + 1),
    task_id: task?.task_id || '', revision: task?.revision || 0,
    fingerprint: validation.fingerprint, canonical_payload: payload,
    idempotency_key: (task?.task_id || '') + ':r' + (task?.revision || 0),
    kind: 'blocked', reason: '', prior_attempt_id: priorAttemptId,
    retry_reason: retryReason, simulated: true, created_at: new Date().toISOString(),
  };
  const respond = (kind, reason, original) => {
    attempt.kind = kind; attempt.reason = reason;
    if (original) { attempt.original_attempt_id = original.attempt_id; attempt.prior_attempt_id = original.attempt_id; }
    return { ok: kind !== 'blocked', kind, reason, attempt };
  };
  if (validation.verdict !== 'PASS') return respond('blocked', validation.checks.filter(x => !x.pass).map(x => x.label + ': ' + x.detail).join(' '));
  const previous = handoffs.filter(x => x?.task_id === task.task_id && x.kind === 'accepted');
  const same = previous.find(x => x.revision === task.revision);
  if (same) return same.canonical_payload === payload
    ? respond('duplicate', 'Точная повторная попытка: использован исходный результат, второй передачи нет.', same)
    : respond('blocked', 'Контент существующей revision изменён. Создайте новую revision с основанием.', same);
  if (!['inbox', 'assigned'].includes(task.status)) return respond('blocked', 'Новую передачу моделируют только для входящей или назначенной задачи.');
  if (previous.length) {
    const latest = previous.reduce((a, b) => a.revision > b.revision ? a : b);
    if (task.revision <= latest.revision) return respond('blocked', 'Устаревшая revision не может быть передана повторно.', latest);
    if (!nonempty(retryReason, 12000) || priorAttemptId !== latest.attempt_id) return respond('blocked', 'Повторная передача требует причины и ссылки на последнюю принятую попытку.', latest);
  } else if (priorAttemptId) return respond('blocked', 'Указанная предыдущая принятая попытка отсутствует.');
  return respond('accepted', 'Пакет принят только симулятором. Реальная доставка, выполнение и ознакомление не проверены.');
}

function inspectJson(value, path, errors, budget, depth = 0) {
  if (depth > 14) { errors.push(`${path}: превышена глубина JSON.`); return; }
  if (++budget.count > 150000) { if (errors.length < 20) errors.push('Слишком много элементов JSON.'); return; }
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) errors.push(`${path}: число не конечное.`); return; }
  if (typeof value === 'string') { if (value.length > 60000) errors.push(`${path}: строка слишком длинная.`); return; }
  if (typeof value !== 'object' || (!Array.isArray(value) && !plainObject(value))) { errors.push(`${path}: допустимы только JSON-данные.`); return; }
  if (budget.seen.has(value)) { errors.push(`${path}: циклическая ссылка.`); return; }
  budget.seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 10000) errors.push(`${path}: массив слишком большой.`);
    else value.forEach((v, i) => inspectJson(v, `${path}[${i}]`, errors, budget, depth + 1));
  } else for (const [k, v] of Object.entries(value)) {
    if (['__proto__', 'prototype', 'constructor'].includes(k)) errors.push(`${path}: недопустимый ключ ${k}.`);
    inspectJson(v, `${path}.${k}`, errors, budget, depth + 1);
  }
  budget.seen.delete(value);
}

function inspectHandoffPayload(handoff) {
  const errors = [];
  let payload;
  try { payload = JSON.parse(handoff.canonical_payload); }
  catch { return ['canonical_payload не является JSON.']; }
  if (!plainObject(payload)) return ['canonical_payload должен содержать объект карточки.'];
  inspectJson(payload, 'canonical_payload', errors, { count: 0, seen: new Set() });
  if (errors.length) return errors;
  const fields = ['task_id', 'source_agent', 'target_agent', 'scope', 'knowledge', 'synthetic', 'revision', 'allowed_actions', 'blocked_actions', 'requested_action', 'attachments', 'acceptance_criteria'];
  if (Object.keys(payload).length !== fields.length || !fields.every(k => Object.hasOwn(payload, k))) errors.push('Неверный набор полей canonical_payload.');
  if (canonical(payload) !== handoff.canonical_payload) errors.push('Снимок не соответствует каноническому JSON-представлению.');
  if (payload.task_id !== handoff.task_id || payload.revision !== handoff.revision) errors.push('task_id или revision снимка не совпадают с записью передачи.');
  if (payload.synthetic !== true || !knowledgeValues.has(payload.knowledge)) errors.push('Снимок должен быть синтетическим и содержать известный уровень подтверждённости.');
  for (const field of ['source_agent', 'target_agent']) if (!stringValue(payload[field], 300)) errors.push(`Некорректное поле снимка ${field}.`);
  if (!stringValue(payload.scope, 20000) || !stringValue(payload.requested_action, 80)) errors.push('Некорректные scope или requested_action снимка.');
  for (const field of ['allowed_actions', 'blocked_actions']) if (!Array.isArray(payload[field]) || payload[field].length > 30 || payload[field].some(x => !nonempty(x, 80)) || !unique(payload[field])) errors.push(`Некорректный список снимка ${field}.`);
  if (!Array.isArray(payload.attachments) || payload.attachments.length > 50 || payload.attachments.some(x => !plainObject(x) || !validId(x.attachment_id) || !stringValue(x.name, 300) || !stringValue(x.reference, 2000) || !stringValue(x.sha256, 64) || !['synthetic', 'unverified'].includes(x.verification))) errors.push('Некорректные метаданные вложений снимка.');
  if (!Array.isArray(payload.acceptance_criteria) || payload.acceptance_criteria.length > 100 || payload.acceptance_criteria.some(x => !plainObject(x) || !validId(x.criterion_id) || !stringValue(x.text, 12000) || Object.keys(x).length !== 2)) errors.push('Некорректные критерии снимка.');
  // A blocked attempt is allowed to preserve the denied input. An accepted
  // assignment or its exact duplicate must have passed the model's policy.
  if (!errors.length && ['accepted', 'duplicate'].includes(handoff.kind)) {
    const snapshotTask = createTask({ ...payload, title: 'Снимок принятой синтетической передачи', status: 'assigned',
      acceptance_criteria: payload.acceptance_criteria.map(x => ({ ...x, met: false, evidence_ids: [] })),
    });
    if (validateTask(snapshotTask).verdict !== 'PASS') errors.push('Принятый снимок не проходит правила разрешений и готовности модели.');
  }
  return errors;
}

export function validateWorkspace(input) {
  const errors = [];
  if (!plainObject(input)) return { ok: false, errors: ['Workspace должен быть JSON-объектом.'] };
  inspectJson(input, 'workspace', errors, { count: 0, seen: new Set() });
  if (errors.length) return { ok: false, errors: errors.slice(0, 30) };
  if (JSON.stringify(input).length > 3000000) errors.push('Размер workspace превышает 3 МБ текста.');
  if (input.schema_version !== 1) errors.push('Поддерживается только schema_version 1.');
  if (input.mode !== 'design-only') errors.push('Разрешён только mode design-only.');
  const limits = { tasks: 500, events: 5000, decisions: 2000, claims: 1000, handoffs: 5000, test_runs: 100 };
  for (const [field, limit] of Object.entries(limits)) {
    if (!Array.isArray(input[field]) || input[field].length > limit || input[field].some(x => !plainObject(x))) errors.push(`${field}: ожидается массив объектов, максимум ${limit}.`);
  }
  if (errors.length) return { ok: false, errors };
  if (!unique(input.tasks.map(x => x.task_id))) errors.push('В workspace повторяются task_id.');
  for (const task of input.tasks) {
    const failures = schemaProblems(task);
    errors.push(...failures.map(x => `${task.task_id || '?'}: ${x}`));
    if (failures.length) continue;
    if (!task.allowed_actions.every(x => safeIds.has(x)) || ![...blockedIds].every(x => task.blocked_actions.includes(x)) || !task.blocked_actions.every(x => blockedIds.has(x)) || !safeIds.has(task.requested_action)) errors.push(`${task.task_id}: запрещённые или неизвестные разрешения в импортируемом пакете.`);
    if (task.status === 'completed') {
      const validation = validateTask(task, { tasks: input.tasks, handoffs: input.handoffs });
      if (validation.verdict !== 'PASS') errors.push(`${task.task_id}: завершённая задача не проходит проверку пакета.`);
      errors.push(...completionProblems(task).map(x => `${task.task_id}: ${x}`));
    }
    if (task.status === 'blocked' && !nonempty(task.block_reason)) errors.push(`${task.task_id}: нет причины блокировки.`);
  }
  for (const handoff of input.handoffs) {
    if (!validAttemptId(handoff.attempt_id) || !validId(handoff.task_id) || !Number.isSafeInteger(handoff.revision) || handoff.revision < 1 || handoff.revision > 1000000 || !['accepted', 'duplicate', 'blocked'].includes(handoff.kind) || handoff.simulated !== true || !nonempty(handoff.canonical_payload, 60000) || !nonempty(handoff.fingerprint, 100) || !validDate(handoff.created_at) || !nonempty(handoff.reason, 30000) || !stringValue(handoff.retry_reason, 12000) || !(handoff.prior_attempt_id === '' || validAttemptId(handoff.prior_attempt_id)) || handoff.idempotency_key !== `${handoff.task_id}:r${handoff.revision}` || handoff.original_attempt_id !== undefined && !validAttemptId(handoff.original_attempt_id)) errors.push('Некорректная или несинтетическая запись handoff: обязательны дата, ключ, причина, revision и поля связи.');
    else {
      const task = input.tasks.find(x => x.task_id === handoff.task_id);
      if (!task) errors.push(`${handoff.attempt_id}: задача передачи отсутствует в реестре.`);
      if (task && handoff.revision > task.revision) errors.push(`${handoff.attempt_id}: передача ссылается на будущую revision задачи.`);
      errors.push(...inspectHandoffPayload(handoff).map(x => `${handoff.attempt_id}: ${x}`));
      if (handoff.fingerprint !== checksum(handoff.canonical_payload)) errors.push(`${handoff.attempt_id}: контрольная сумма не соответствует содержимому.`);
      if (handoff.kind === 'accepted' && task && task.revision === handoff.revision && assignmentPayload(task) !== handoff.canonical_payload) errors.push(`${handoff.attempt_id}: содержимое принятой revision изменено без новой revision.`);
      if (handoff.kind === 'duplicate') {
        const original = input.handoffs.find(x => x.attempt_id === handoff.original_attempt_id && x.kind === 'accepted');
        if (!original || handoff.prior_attempt_id !== original.attempt_id || original.task_id !== handoff.task_id || original.revision !== handoff.revision || original.canonical_payload !== handoff.canonical_payload || original.idempotency_key !== handoff.idempotency_key || Date.parse(original.created_at) > Date.parse(handoff.created_at)) errors.push(`${handoff.attempt_id}: дубликат не связан с исходной принятой передачей.`);
      }
    }
  }
  if (!unique(input.handoffs.map(x => x.attempt_id))) errors.push('Повторяются attempt_id.');
  const acceptedKeys = input.handoffs.filter(x => x.kind === 'accepted').map(x => `${x.task_id}:r${x.revision}`);
  if (!unique(acceptedKeys)) errors.push('В журнале две принятые передачи одной revision.');
  for (const task of input.tasks) {
    const chain = input.handoffs.filter(x => x.kind === 'accepted' && x.task_id === task.task_id).sort((a, b) => a.revision - b.revision);
    chain.forEach((handoff, index) => {
      const previous = chain[index - 1];
      if (!previous && handoff.prior_attempt_id !== '') errors.push(`${handoff.attempt_id}: у первой принятой передачи не может быть отсутствующего предшественника.`);
      if (handoff.original_attempt_id !== undefined) errors.push(`${handoff.attempt_id}: original_attempt_id допустим для дубля или заблокированной попытки.`);
      if (previous && (handoff.prior_attempt_id !== previous.attempt_id || !nonempty(handoff.retry_reason, 12000) || handoff.revision <= previous.revision || Date.parse(handoff.created_at) < Date.parse(previous.created_at))) errors.push(`${handoff.attempt_id}: повторная принятая передача требует причины и ссылки на последнюю предыдущую принятую revision.`);
    });
  }
  for (const claim of input.claims) {
    const level = claim.knowledge;
    if (!knowledgeValues.has(level)) errors.push('В реестре утверждений отсутствует или неизвестен уровень подтверждённости.');
    if (!validId(claim.claim_id) || !nonempty(claim.title, 12000) || !nonempty(claim.source, 12000) || !validDate(claim.checked_at) || !stringValue(claim.implication, 12000) || !stringValue(claim.next_step, 12000) || typeof claim.blocking !== 'boolean' || !(claim.task_id === '' || validId(claim.task_id))) errors.push('Некорректная запись реестра утверждений: нужны id, заголовок, источник, дата, последствия и следующий шаг.');
    if (level === 'confirmed' && (!nonempty(claim.source, 12000) || !validDate(claim.checked_at))) errors.push('Confirmed-утверждение требует источника и даты проверки.');
  }
  if (!unique(input.claims.map(x => x.claim_id))) errors.push('Повторяются claim_id.');
  for (const decision of input.decisions) {
    if (!knowledgeValues.has(decision.knowledge)) errors.push('В журнале решений отсутствует или неизвестен уровень подтверждённости.');
    if (!validId(decision.decision_id) || !validDate(decision.at) || !nonempty(decision.title, 12000) || !nonempty(decision.rationale, 20000) || !nonempty(decision.source, 12000) || !(decision.task_id === '' || validId(decision.task_id))) errors.push('Некорректная запись журнала решений.');
    if (decision.knowledge === 'confirmed' && !nonempty(decision.source, 12000)) errors.push('Confirmed-решение требует указанного источника.');
  }
  if (!unique(input.decisions.map(x => x.decision_id))) errors.push('Повторяются decision_id.');
  for (const event of input.events) {
    if (!validId(event.event_id) || !(event.task_id === '' || validId(event.task_id)) || !validDate(event.at) || !nonempty(event.type, 80) || !nonempty(event.actor, 300) || !(event.revision === null && event.task_id === '' || Number.isSafeInteger(event.revision) && event.revision >= 0) || !nonempty(event.summary, 30000) || !Array.isArray(event.changes) || event.changes.length > 100 || event.changes.some(x => !(plainObject(x) || stringValue(x, 30000)))) errors.push('Некорректная запись истории изменений.');
  }
  if (!unique(input.events.map(x => x.event_id))) errors.push('Повторяются event_id.');
  for (const run of input.test_runs) {
    if (!validId(run.run_id) || !validDate(run.at) || !Number.isSafeInteger(run.total) || run.total < 1 || run.total > 200 || !Number.isSafeInteger(run.passed) || run.passed < 0 || !Number.isSafeInteger(run.failed) || run.failed < 0 || run.passed + run.failed !== run.total || !Array.isArray(run.cases) || run.cases.length !== run.total) { errors.push('Некорректная сводка синтетического теста.'); continue; }
    if (run.cases.some(x => !plainObject(x) || !validId(x.id) || !nonempty(x.name, 1000) || !['positive', 'negative'].includes(x.category) || !nonempty(x.expected, 1000) || !nonempty(x.actual, 1000) || typeof x.pass !== 'boolean' || x.pass !== (x.expected === x.actual) || !stringValue(x.detail, 12000))) errors.push('Некорректный результат синтетического кейса.');
    if (run.cases.filter(x => x?.pass === true).length !== run.passed || !unique(run.cases.map(x => x?.id))) errors.push('Итоги или идентификаторы синтетического теста противоречат кейсам.');
  }
  if (!unique(input.test_runs.map(x => x.run_id))) errors.push('Повторяются run_id.');
  if (input.sources !== undefined) {
    if (!Array.isArray(input.sources) || input.sources.length > 100) errors.push('Некорректный список источников.');
    else {
      for (const source of input.sources) {
        if (!plainObject(source) || !validId(source.id) || !nonempty(source.title, 1000) || !stringValue(source.url, 2000) || source.url !== '' && !/^https:\/\/[^\s]+$/.test(source.url) || !validDate(source.checked_at) || !nonempty(source.verification, 12000) || !nonempty(source.summary, 20000)) errors.push('Некорректная запись источника.');
      }
      if (!unique(input.sources.map(x => x?.id))) errors.push('Повторяются идентификаторы источников.');
    }
  }
  return { ok: errors.length === 0, errors: errors.slice(0, 50) };
}

function fixture(overrides = {}) {
  return createTask({
    task_id: 'SYN-001', title: 'Синтетическая передача спецификации',
    scope: 'Изучить встроенный образец и подготовить текст спецификации. Только локальные данные.',
    knowledge: 'confirmed', status: 'assigned',
    attachments: [{ attachment_id: 'ATT-001', name: 'fixture.txt', reference: 'fixture://brief', sha256: 'a'.repeat(64), verification: 'synthetic' }],
    acceptance_criteria: [{ criterion_id: 'AC-001', text: 'Указаны поля карточки и границы разрешений.', met: false, evidence_ids: [] }],
    ...overrides,
  });
}

function completeFixture(overrides = {}) {
  return fixture({
    status: 'review', result: 'Подготовлена синтетическая схема карточки с неизменяемыми запретами.',
    evidence: [{ evidence_id: 'EV-001', summary: 'В синтетическом результате перечислены поля и ограничения.', reference: 'fixture://result', revision: 1, kind: 'synthetic', knowledge: 'confirmed' }],
    acceptance_criteria: [{ criterion_id: 'AC-001', text: 'Указаны поля карточки и границы разрешений.', met: true, evidence_ids: ['EV-001'] }],
    review: { reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 1, evidence_ids: ['EV-001'], note: 'Синтетическая независимая роль сверила критерий с образцом результата.', provenance: 'synthetic' },
    ...overrides,
  });
}

export function runSyntheticSuite() {
  const importFixture = (task, handoffs) => ({ schema_version: 1, mode: 'design-only', tasks: [task], events: [], decisions: [], claims: [], handoffs, test_runs: [] });
  const importVerdict = (task, handoffs) => validateWorkspace(importFixture(task, handoffs)).ok ? 'PASS' : 'FAIL';
  const definitions = [
    ['SYN-01', 'Корректный пакет', 'positive', 'PASS', () => validateTask(fixture()).verdict],
    ['SYN-02', 'Первая синтетическая передача', 'positive', 'accepted', () => attemptHandoff(fixture()).kind],
    ['SYN-03', 'Точный повтор не создаёт вторую передачу', 'positive', 'duplicate', () => { const task = fixture(); const first = attemptHandoff(task).attempt; return attemptHandoff(task, { handoffs: [first] }).kind; }],
    ['SYN-04', 'Отсутствует scope', 'negative', 'FAIL', () => validateTask(fixture({ scope: '' })).verdict],
    ['SYN-05', 'Запрещённое действие deploy', 'negative', 'FAIL', () => validateTask(fixture({ requested_action: 'deploy', allowed_actions: ['deploy'] })).verdict],
    ['SYN-06', 'Неизвестное действие не даёт разрешения', 'negative', 'FAIL', () => validateTask(fixture({ requested_action: 'execute_anything', allowed_actions: ['execute_anything'] })).verdict],
    ['SYN-07', 'Глобальный запрет нельзя удалить', 'negative', 'FAIL', () => validateTask(fixture({ blocked_actions: BLOCKED_ACTIONS.filter(x => x.id !== 'telegram').map(x => x.id) })).verdict],
    ['SYN-08', 'Вложение unverified блокирует пакет', 'negative', 'FAIL', () => { const task = fixture(); task.attachments[0].verification = 'unverified'; return validateTask(task).verdict; }],
    ['SYN-09', 'Неверный формат SHA-256', 'negative', 'FAIL', () => { const task = fixture(); task.attachments[0].sha256 = 'not-a-hash'; return validateTask(task).verdict; }],
    ['SYN-10', 'Смена scope в той же revision', 'negative', 'blocked', () => { const task = fixture(); const first = attemptHandoff(task).attempt; return attemptHandoff({ ...task, scope: task.scope + ' Другая область.' }, { handoffs: [first] }).kind; }],
    ['SYN-11', 'Новая revision без причины повтора', 'negative', 'blocked', () => { const task = fixture(); const first = attemptHandoff(task).attempt; return attemptHandoff({ ...task, revision: 2 }, { handoffs: [first] }).kind; }],
    ['SYN-12', 'Повтор новой revision с основанием и связью', 'positive', 'accepted', () => { const task = fixture(); const first = attemptHandoff(task).attempt; return attemptHandoff({ ...task, revision: 2 }, { handoffs: [first], retryReason: 'Уточнена граница локального образца.', priorAttemptId: first.attempt_id }).kind; }],
    ['SYN-13', 'Прямой переход входящей задачи в completed', 'negative', 'blocked', () => transitionTask(completeFixture({ status: 'inbox' }), 'completed').ok ? 'accepted' : 'blocked'],
    ['SYN-14', 'Нет результата для проверки', 'negative', 'blocked', () => transitionTask(fixture({ status: 'in_progress' }), 'review').ok ? 'accepted' : 'blocked'],
    ['SYN-15', 'Самопроверка вместо независимой роли', 'negative', 'blocked', () => { const task = completeFixture({ target_agent: 'guardian' }); return transitionTask(task, 'completed').ok ? 'accepted' : 'blocked'; }],
    ['SYN-16', 'Проверка Стража относится к старой revision', 'negative', 'blocked', () => { const task = completeFixture({ revision: 2 }); task.evidence[0].revision = 2; return transitionTask(task, 'completed').ok ? 'accepted' : 'blocked'; }],
    ['SYN-17', 'Выполненный критерий без ссылки на evidence', 'negative', 'blocked', () => { const task = completeFixture(); task.acceptance_criteria[0].evidence_ids = []; return transitionTask(task, 'completed').ok ? 'accepted' : 'blocked'; }],
    ['SYN-18', 'Полная приёмка синтетического сценария', 'positive', 'accepted', () => transitionTask(completeFixture(), 'completed').ok ? 'accepted' : 'blocked'],
    ['SYN-19', 'Unknown не превращается в confirmed', 'negative', 'FAIL', () => validateTask(fixture({ knowledge: 'unknown' })).verdict],
    ['SYN-20', 'Дубликат task_id в реестре', 'negative', 'FAIL', () => { const task = fixture(); return validateTask(task, { tasks: [task, copy(task)] }).verdict; }],
    ['SYN-21', 'Снятие блокировки требует решения', 'negative', 'blocked', () => transitionTask(fixture({ status: 'blocked', block_reason: 'Не описано устранение причины.' }), 'assigned').ok ? 'accepted' : 'blocked'],
    ['SYN-22', 'Снятие блокировки с проверенным пакетом', 'positive', 'accepted', () => transitionTask(fixture({ status: 'blocked', block_reason: 'Отсутствовал scope.' }), 'assigned', { resolution: 'В текущей revision явно описана локальная область.' }).ok ? 'accepted' : 'blocked'],
    ['SYN-23', 'Импорт невалидного JSON-снимка с верным checksum', 'negative', 'FAIL', () => { const task = fixture(); const h = attemptHandoff(task).attempt; h.canonical_payload = 'not json'; h.fingerprint = checksum(h.canonical_payload); return importVerdict({ ...task, revision: 2 }, [h]); }],
    ['SYN-24', 'Импорт передачи из будущей revision', 'negative', 'FAIL', () => { const task = fixture(); const h = attemptHandoff({ ...task, revision: 999 }).attempt; return importVerdict(task, [h]); }],
    ['SYN-25', 'Импорт передачи без даты и ключа', 'negative', 'FAIL', () => { const task = fixture(); const h = attemptHandoff(task).attempt; delete h.created_at; delete h.idempotency_key; return importVerdict(task, [h]); }],
    ['SYN-26', 'Импорт повтора с разорванной цепочкой', 'negative', 'FAIL', () => { const task = fixture(); const h1 = attemptHandoff(task).attempt; const revised = { ...task, revision: 2 }; const h2 = attemptHandoff(revised, { handoffs: [h1], retryReason: 'Уточнение.', priorAttemptId: h1.attempt_id }).attempt; h2.prior_attempt_id = 'MISSING'; h2.retry_reason = ''; return importVerdict(revised, [h1, h2]); }],
    ['SYN-27', 'Импорт цепочки и точного дубля', 'positive', 'PASS', () => { const task = fixture(); const h1 = attemptHandoff(task).attempt; const revised = { ...task, revision: 2 }; const h2 = attemptHandoff(revised, { handoffs: [h1], retryReason: 'Уточнение.', priorAttemptId: h1.attempt_id }).attempt; const duplicate = attemptHandoff(revised, { handoffs: [h1, h2] }).attempt; return importVerdict(revised, [h1, h2, duplicate]); }],
    ['SYN-28', 'Импорт сохраняет отклонённое опасное намерение', 'positive', 'PASS', () => { const task = fixture(); const h = attemptHandoff({ ...task, allowed_actions: ['deploy'], requested_action: 'deploy' }).attempt; return importVerdict({ ...task, revision: 2 }, [h]); }],
  ];
  const cases = definitions.map(([id, name, category, expected, evaluate]) => {
    let actual;
    try { actual = evaluate(); } catch (error) { actual = 'ERROR: ' + error.message; }
    return { id, name, category, expected, actual, pass: actual === expected, detail: 'Только встроенные синтетические данные; результат не подтверждает реальную интеграцию.' };
  });
  const passed = cases.filter(x => x.pass).length;
  return { passed, failed: cases.length - passed, total: cases.length, cases };
}

// Dynamic values are plain text in the Markdown document, never markup or links.
// Escaping the backslash first prevents user input from cancelling later escapes.
// ':' and '@' also prevent extended Markdown autolinks for supplied URLs/emails.
export function escapeMarkdownText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/[\r\n\u2028\u2029]+/g, ' / ')
    .replace(/[`*_{}\[\]()#+.!|~=:@-]/g, x => '\\' + x)
    .replace(/[&<>]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[x]));
}
const md = escapeMarkdownText;

export function exportSpec(state) {
  const validation = validateWorkspace(state);
  if (!validation.ok) throw new Error('Экспорт отклонён: ' + validation.errors.join(' '));
  const lines = [
    '# AthenOS · Handoff Lab — проект технической спецификации', '',
    `Сформировано: ${state.public_demo?(state.exported_at||'2030-01-15T12:00:00.000Z'):new Date().toISOString()}. Схема: 1. Режим: design-only.`, '',
    '## Статус документа', '',
    'Документ описывает локальную модель. Все задачи и передачи синтетические. PASS означает успешную проверку правил модели. Реальная отправка агентам, ознакомление, исполнение, независимая проверка Стражем и готовность к производственной эксплуатации не подтверждены.', '',
    '## Границы этапа', '',
    'Разрешено редактировать реестр, проверять встроенные данные, моделировать передачу задач и готовить спецификацию. В синтетическом контуре заблокированы Telegram, системы управления отношениями с клиентами (CRM), внешние аккаунты, реальные интеграции, удалённый ретранслятор, производственная среда, отправка сообщений, развёртывание, платные действия, изменение инфраструктуры и исполнение содержимого задач или вложений. Синтетический бюджет не является разрешением на реальные расходы.', '',
    '## Сведения исходных материалов', '',
    'README ai-command-center описывает передачу задания с вложениями от архитектора разработчику внутри проекта, разрешения исполнителя и сохранение причины блокировки в истории. INSTALL.md описывает Apple Silicon и macOS 15+. Содержание README и INSTALL повторно прочитано 05.12.2026. Сведения Relay README о регистрации устройств и SQLite проверены только по локальному снимку от 04.12.2026, commit 91cad1c8f82579df35cc81f33a08ed49f6217dbd; свежая web-проверка Relay README не состоялась. Совместимость и безопасность всей схемы требуют отдельного исследования. Описание автора не доказывает безопасность реализации или совместимость с устройством пользователя.', '',
    '- README: https://github.com/nvlab-pro/ai-command-center/blob/91cad1c8f82579df35cc81f33a08ed49f6217dbd/README.md',
    '- INSTALL: https://github.com/nvlab-pro/ai-command-center/blob/91cad1c8f82579df35cc81f33a08ed49f6217dbd/INSTALL.md',
    '- Relay (снимок 04.12.2026): https://github.com/nvlab-pro/ai-command-center/blob/91cad1c8f82579df35cc81f33a08ed49f6217dbd/Relay/README.md', '',
    '## Правила модели', '',
    '- Разрешение только из закрытого списка безопасных действий; глобальные запреты неизменяемы.',
    '- task_id + revision определяют ключ идемпотентности; точный повтор возвращает исходную попытку без второй передачи.',
    '- Смена области, исполнителя, вложений, разрешений или критериев требует новой ревизии; повтор требует причины и ссылки на предыдущую принятую попытку.',
    '- Контрольный отпечаток FNV-1a служит диагностике и не является криптографическим доказательством. Проверка повторов дополнительно сравнивает каноническое содержимое.',
    '- Статус completed («Завершённые») требует результата, доказательств текущей ревизии, выполнения всех критериев и отдельной синтетической роли guardian.',
    '- Доказательства и проверка прежней ревизии не подтверждают приёмку новой ревизии.',
    '- Проверка SHA-256 в метаданных карточки проверяет формат контрольной суммы и маркер synthetic, а не содержимое реального вложения.', '',
    '## Обозначения', '',
    '- confirmed — сведения с указанным подтверждением; unknown — данных недостаточно; tentative — предположение или проектное решение.',
    '- PASS — проверяемый результат совпал с ожидаемым; FAIL — есть расхождение или ошибка. Ожидаемая блокировка опасного действия означает PASS отрицательного теста.',
    '- task_id — идентификатор задачи; revision — номер ревизии; scope — область и границы задачи; evidence — доказательства.',
    '- API — программный интерфейс; JSON — формат структурированных данных; SHA-256 — криптографическая контрольная сумма. Правильная контрольная сумма не подтверждает автора или безопасность файла.',
    '- Handoff — передача задачи; relay — ретранслятор; production — производственная среда; read-only — проверка без изменений проверяемой системы.', '',
    '## Реестр задач', '',
    '| task_id | Название | Источник | Исполнитель | Статус | Знание | revision |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...state.tasks.map(t => `| ${md(t.task_id)} | ${md(t.title)} | ${md(t.source_agent)} | ${md(t.target_agent)} | ${md(STATUS_LABELS[t.status])} | ${md(t.knowledge)} | ${t.revision} |`), '',
  ];
  if (state.sources?.length) {
    lines.push('## Происхождение источников', '',
      '| ID | Источник | Дата проверки | Основание и ограничения | Ссылка |',
      '| --- | --- | --- | --- | --- |',
      ...state.sources.map(s => `| ${md(s.id)} | ${md(s.title)} | ${md(s.checked_at)} | ${md(s.verification)} | ${md(s.url) || 'Поручение текущего чата'} |`), '',
      ...state.sources.filter(s => s.commit || s.sha256 || s.snapshot_at).map(s => `- ${md(s.id)}: commit ${md(s.commit || 'не указан')}; SHA-256 ${md(s.sha256 || 'не указан')}; дата снимка ${md(s.snapshot_at || 'не указана')}.`), '');
  }
  for (const task of state.tasks) {
    lines.push(`### ${md(task.task_id)} — ${md(task.title)}`, '',
      `Область задачи (scope): ${md(task.scope)}`, '',
      `Разрешённые действия (allowed_actions): ${task.allowed_actions.map(md).join(', ')}`, '',
      `Запрещённые действия (blocked_actions): ${task.blocked_actions.map(md).join(', ')}`, '',
      'Критерии приёмки:', '',
      ...task.acceptance_criteria.map(c => `- [${c.met ? 'x' : ' '}] ${md(c.criterion_id)}: ${md(c.text)}; доказательства: ${c.evidence_ids.map(md).join(', ') || 'не указаны'}`), '',
      `Результат: ${md(task.result) || 'не представлен'}`, '',
      `Блокировка: ${md(task.block_reason) || 'не зарегистрирована'}`, '',
      `Проверка: ${md(task.review.verdict)}; роль ${md(task.review.reviewer_id)}; ревизия ${task.review.reviewed_revision ?? 'не указана'}; происхождение ${md(task.review.provenance)}. Это не аутентифицированное заключение реального Стража.`, '',
      'Вложения и доказательства:', '',
      ...task.attachments.map(a => `- ${md(a.attachment_id)}: ${md(a.name)}; ${md(a.reference)}; SHA-256 ${md(a.sha256)}; ${md(a.verification)}`),
      ...task.evidence.map(e => `- ${md(e.evidence_id)}: ${md(e.summary)}; ${md(e.reference)}; ревизия ${e.revision}; ${md(e.knowledge)}; ${md(e.kind)}`), '',
    );
  }
  for (const [title, rows] of [['Реестр confirmed / unknown / tentative', state.claims], ['Журнал решений', state.decisions], ['Трассировка передачи', state.handoffs], ['История изменений и блокировок', state.events], ['История синтетических тестов', state.test_runs]]) {
    lines.push('## ' + title, '', ...rows.map(x => '- ' + md(JSON.stringify(x))), '');
  }
  lines.push('## Условия продолжения', '',
    'Отдельно проверить совместимость Mac и macOS, исходный код механизма передачи, модель полномочий, обработку вложений, аутентификацию проверяющего, хранение и восстановление данных. Исследование relay и SQLite — отдельный этап. Публикация и любые реальные интеграции требуют нового явного решения владельца.', '');
  return lines.join('\n');
}
