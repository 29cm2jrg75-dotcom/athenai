/*
 * Read-only derived insights for Handoff Lab. No DOM, network, timers or writes.
 * Every time-sensitive helper requires an explicit ISO instant from its caller.
 *
 * criteriaSummary(task):
 *   {total, done, pending, percent: number|null,
 *    items:[{criterion_id,text,done,declared_met,missing_evidence_ids,reason}]}
 * deriveAttention(state,nowISO):
 *   {as_of,total,task_count,counts:{blocked,contract,overdue,review,unknown},
 *    items:[{id,task_id,kind,severity,title,detail,action_label}]}
 *   Counts are reasons, not elapsed work or execution metrics. No state changes.
 * filterUsage(api,{kind,model_id,task_id,period,nowISO}): a new array of records.
 *   period=all retains future records (including legitimate future estimates).
 *   7d/30d are rolling, inclusive instant ranges [now-N*24h,now].
 * budgetSummary(api,{kind,nowISO}): global model/task/date scope, with by_kind.
 *   Narrow filters are intentionally ignored. kind=all does not combine money.
 * cacheEconomics(api,options): input-only counterfactual using each row's own
 *   pricing_snapshot. Missing necessary rates => unknown monetary totals.
 *   Savings are potential, may be negative, and are not a provider bill.
 */
import { validateTask } from './core.mjs';
import { validateApi, priceUsage, summarizeApi } from './telemetry.mjs';

const KINDS = ['estimate', 'manual', 'synthetic'];
const DAY_MS = 86400000;
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const normalizeAgent = value => typeof value === 'string' ? value.normalize('NFKC').trim().toLowerCase() : '';
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

function instant(nowISO) {
  if (!iso(nowISO)) throw new TypeError('Нужно явно переданное время ISO с часовым поясом.');
  return Date.parse(nowISO);
}

function selectedKind(kind = 'all') {
  if (kind !== 'all' && !KINDS.includes(kind)) throw new TypeError('Неизвестный тип данных usage.');
  return kind;
}

function assertApi(api) {
  const validation = validateApi(api);
  if (!validation.ok) throw new Error('Некорректные данные API-панели: ' + validation.errors.join(' '));
}

export function criteriaSummary(task) {
  if (!plain(task) || !Array.isArray(task.acceptance_criteria) || !Array.isArray(task.evidence)) throw new TypeError('Нужны критерии и evidence карточки.');
  const current = new Set(task.evidence.filter(e => e?.revision === task.revision && e.knowledge === 'confirmed').map(e => e.evidence_id));
  const items = task.acceptance_criteria.map(criterion => {
    const evidenceIds = Array.isArray(criterion.evidence_ids) ? criterion.evidence_ids : [];
    const missing = evidenceIds.filter(id => !current.has(id));
    const done = criterion.met === true && evidenceIds.length > 0 && missing.length === 0;
    const reason = done ? 'Указано confirmed evidence текущей revision в модели.'
      : criterion.met !== true ? 'Критерий ещё не отмечен выполненным.'
        : evidenceIds.length === 0 ? 'Критерий не связан с evidence.'
          : 'Нет confirmed evidence текущей revision: ' + missing.join(', ') + '.';
    return { criterion_id: criterion.criterion_id, text: criterion.text, done, declared_met: criterion.met === true, missing_evidence_ids: missing, reason };
  });
  const done = items.filter(item => item.done).length;
  return { total: items.length, done, pending: items.length - done, percent: items.length ? done / items.length * 100 : null, items };
}

export function deriveAttention(state, nowISO) {
  const now = instant(nowISO);
  if (!plain(state) || !Array.isArray(state.tasks) || !Array.isArray(state.claims)) throw new TypeError('Нужны реестр задач и реестр знаний.');
  const items = [];
  const ordering = { blocked: 0, overdue: 1, contract: 2, review: 3, unknown: 4 };
  const taskPriority = new Map(state.tasks.map(task => [task.task_id, task.priority === 'high' ? 0 : 1]));
  const dueOrder = new Map(state.tasks.map(task => [task.task_id, iso(task.due_at) ? Date.parse(task.due_at) : Infinity]));
  for (const task of state.tasks) {
    if (task.status === 'completed') continue;
    if (task.status === 'blocked') items.push({
      id: `${task.task_id}:blocked`, task_id: task.task_id, kind: 'blocked', severity: 'high',
      title: 'Разобрать блокировку', detail: task.block_reason || 'Причина блокировки не заполнена.', action_label: 'Открыть блокировку',
    });
    if (iso(task.due_at) && Date.parse(task.due_at) < now) items.push({
      id: `${task.task_id}:overdue`, task_id: task.task_id, kind: 'overdue', severity: 'high',
      title: 'Пересмотреть прошедший срок', detail: `Плановый срок ${task.due_at} прошёл; карточка остаётся в состоянии ${task.status}. Это не измерение длительности исполнения.`, action_label: 'Открыть план задачи',
    });
    const validation = validateTask(task, { tasks: state.tasks, handoffs: state.handoffs || [] });
    const failed = validation.checks.filter(check => !check.pass);
    const gaps = failed.map(check => check.label + ': ' + check.detail);
    if (task.status === 'review') {
      if (!nonempty(task.result)) gaps.push('Для приёмки не заполнен содержательный результат.');
      if (!Array.isArray(task.evidence) || !task.evidence.some(e => e.revision === task.revision && e.knowledge === 'confirmed')) gaps.push('Для приёмки нет confirmed evidence текущей revision.');
      if (Array.isArray(task.acceptance_criteria) && Array.isArray(task.evidence)) {
        const progress = criteriaSummary(task);
        if (progress.pending > 0) gaps.push(`Критерии с evidence текущей revision: ${progress.done} из ${progress.total}.`);
      }
    }
    if (gaps.length) items.push({
      id: `${task.task_id}:contract`, task_id: task.task_id, kind: 'contract',
      severity: failed.some(check => ['allowlist', 'denylist', 'requested_action', 'revision_integrity'].includes(check.id)) ? 'high' : 'medium',
      title: 'Уточнить контракт и доказательства', detail: gaps.join(' '), action_label: 'Проверить карточку',
    });
    if (task.status === 'review') {
      const currentEvidence = new Set((task.evidence || []).filter(e => e.revision === task.revision && e.knowledge === 'confirmed').map(e => e.evidence_id));
      const review = task.review || {};
      const separate = review.reviewer_id === 'guardian' && ![normalizeAgent(task.source_agent), normalizeAgent(task.target_agent)].includes(normalizeAgent(review.reviewer_id));
      const validReview = separate && review.verdict === 'PASS' && review.provenance === 'synthetic' && review.reviewed_revision === task.revision && nonempty(review.note) && Array.isArray(review.evidence_ids) && review.evidence_ids.length > 0 && review.evidence_ids.every(id => currentEvidence.has(id));
      items.push({
        id: `${task.task_id}:review`, task_id: task.task_id, kind: 'review', severity: 'medium',
        title: validReview ? 'Завершить проверку приёмки модели' : 'Оформить проверку Стража',
        detail: validReview ? 'Синтетический verdict относится к текущей revision; переход в completed ещё не выполнен. Реальная проверка Стражем этим не подтверждается.' : 'Нужны отдельная роль guardian, verdict, основание и evidence текущей revision. Отправка запроса и ознакомление реального Стража не подтверждены.',
        action_label: 'Открыть приёмку',
      });
    }
  }
  for (const claim of state.claims) {
    if (claim.knowledge !== 'unknown' || claim.blocking !== true) continue;
    items.push({
      id: `claim:${claim.claim_id}`, task_id: claim.task_id || '', kind: 'unknown', severity: 'medium',
      title: claim.title, detail: [claim.implication, claim.next_step].filter(nonempty).join(' '), action_label: 'Открыть реестр знаний',
    });
  }
  items.sort((a, b) => (a.severity === 'high' ? 0 : 1) - (b.severity === 'high' ? 0 : 1)
    || ordering[a.kind] - ordering[b.kind]
    || (taskPriority.get(a.task_id) ?? 1) - (taskPriority.get(b.task_id) ?? 1)
    || (a.kind === 'overdue' ? (dueOrder.get(a.task_id) ?? Infinity) - (dueOrder.get(b.task_id) ?? Infinity) : 0)
    || a.id.localeCompare(b.id));
  const counts = Object.fromEntries(['blocked', 'contract', 'overdue', 'review', 'unknown'].map(kind => [kind, items.filter(item => item.kind === kind).length]));
  return { as_of: nowISO, total: items.length, task_count: new Set(items.map(item => item.task_id).filter(Boolean)).size, counts, items };
}

export function filterUsage(api, options = {}) {
  assertApi(api);
  const now = instant(options.nowISO);
  const kind = selectedKind(options.kind);
  const model_id = options.model_id ?? 'all';
  const task_id = options.task_id ?? 'all';
  const period = options.period ?? 'all';
  if (!['all', '7d', '30d'].includes(period)) throw new TypeError('Период должен быть all, 7d или 30d.');
  if (typeof model_id !== 'string' || typeof task_id !== 'string') throw new TypeError('Фильтры модели и задачи должны быть строками.');
  const lower = period === '7d' ? now - 7 * DAY_MS : period === '30d' ? now - 30 * DAY_MS : -Infinity;
  return api.usage.filter(entry => (kind === 'all' || entry.kind === kind)
    && (model_id === 'all' || entry.model_id === model_id)
    && (task_id === 'all' || entry.task_id === task_id)
    && (period === 'all' || Date.parse(entry.at) >= lower && Date.parse(entry.at) <= now));
}

function withoutGroups(summary) {
  const { by_model, by_agent, ...totals } = summary;
  return totals;
}

export function budgetSummary(api, options = {}) {
  assertApi(api);
  const now = instant(options.nowISO);
  const kind = selectedKind(options.kind);
  const by_kind = KINDS.map(category => ({
    kind: category, ...withoutGroups(summarizeApi(api, { kind: category })),
    future_count: api.usage.filter(entry => entry.kind === category && Date.parse(entry.at) > now).length,
  }));
  const totals = withoutGroups(summarizeApi(api, { kind }));
  const rows = kind === 'all' ? api.usage : api.usage.filter(entry => entry.kind === kind);
  return {
    ...totals,
    ...(kind === 'all' ? { cost_usd: null, known_cost_usd: null, remaining_budget_usd: null, priced: false } : {}),
    kind, budget_usd: api.budget_usd, scope: 'all_models_all_tasks_all_dates',
    future_count: rows.filter(entry => Date.parse(entry.at) > now).length,
    by_kind,
  };
}

function economicGroup(rows, kind, now) {
  let baseline = 0, actual = 0, priced = 0, input = 0, cached = 0;
  for (const entry of rows) {
    input += entry.input_tokens;
    cached += entry.cached_input_tokens;
    const price = priceUsage(entry);
    const snapshot = entry.pricing_snapshot;
    if (!price.priced || entry.input_tokens > 0 && snapshot.input_per_million === null) continue;
    const baselineRow = entry.input_tokens === 0 ? 0 : entry.input_tokens / 1000000 * snapshot.input_per_million;
    const actualRow = (price.uncached_input_tokens === 0 ? 0 : price.uncached_input_tokens / 1000000 * snapshot.input_per_million)
      + (entry.cached_input_tokens === 0 ? 0 : entry.cached_input_tokens / 1000000 * snapshot.cached_input_per_million);
    if (!Number.isFinite(baselineRow) || !Number.isFinite(actualRow) || !Number.isFinite(baseline + baselineRow) || !Number.isFinite(actual + actualRow)) continue;
    baseline += baselineRow; actual += actualRow; priced++;
  }
  const complete = rows.length > 0 && priced === rows.length;
  return {
    kind, entries: rows.length, input_tokens: input, cached_input_tokens: cached,
    cache_share: input > 0 ? cached / input : null,
    baseline_input_cost_usd: complete ? baseline : null,
    actual_input_cost_usd: complete ? actual : null,
    potential_savings_usd: complete ? baseline - actual : null,
    potential_savings_pct: complete && baseline > 0 ? (baseline - actual) / baseline * 100 : null,
    known_potential_savings_usd: baseline - actual,
    priced_entries: priced, unpriced_entries: rows.length - priced,
    future_count: rows.filter(entry => Date.parse(entry.at) > now).length,
  };
}

export function cacheEconomics(api, options = {}) {
  const rows = filterUsage(api, options);
  const now = instant(options.nowISO);
  const kind = selectedKind(options.kind);
  const by_kind = KINDS.map(category => economicGroup(rows.filter(entry => entry.kind === category), category, now));
  const summary = economicGroup(rows, kind, now);
  return {
    ...summary,
    ...(kind === 'all' ? { cache_share: null, baseline_input_cost_usd: null, actual_input_cost_usd: null, potential_savings_usd: null, potential_savings_pct: null, known_potential_savings_usd: null } : {}),
    by_kind,
  };
}
