/*
 * Public demo boundary, independent of presentation and browser storage.
 *
 * public_demo:true declares the complete operational dataset fictional; it is
 * not an authenticity certificate or a detector of personal data in free text.
 * Existing timer schema has no provenance field. Timers inherit this workspace
 * declaration and must use the virtual 2030 clock. No values are rewritten.
 * Public documentation dates in sources/claims are deliberately not restricted.
 */
import {validateWorkspace} from './planning.mjs';
import {validateReliability} from './reliability.mjs';
import {validateProgress} from './progress.mjs';

export const PUBLIC_STORAGE_KEY = 'athenos.handoff.public-demo.v2';
export const SCENARIO_NOW = '2030-01-15T12:00:00.000Z';
// Fictional example amount, not spending authorization or a provider limit.
export const PUBLIC_BUDGET = 1000;

const scenarioStart = Date.parse(SCENARIO_NOW);
const scenarioEnd = Date.parse('2030-12-31T23:59:59.000Z');
const maximumStep = (scenarioEnd - scenarioStart) / 1000;
const iso = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && Number.isFinite(Date.parse(value));
const virtualDate = value => iso(value) && new Date(value).getUTCFullYear() === 2030;
const nonempty = value => typeof value === 'string' && value.trim().length > 0;

/** Pure virtual clock: step is elapsed whole seconds, never wall-clock time. */
export function publicDemoTimestamp(step = 0) {
  if (!Number.isSafeInteger(step) || step < 0) {
    throw new RangeError('Шаг учебных часов должен быть неотрицательным целым числом секунд.');
  }
  const timestamp = scenarioStart + step * 1000;
  if (!Number.isSafeInteger(timestamp) || step > maximumStep) {
    throw new RangeError('Учебные часы должны оставаться в виртуальном 2030 году.');
  }
  return new Date(timestamp).toISOString();
}

/**
 * Earliest representable clock step at or after every operational timestamp.
 * Deadlines and public document dates are not elapsed scenario time. The saved
 * demo_clock_seconds is deliberately separate; callers take the maximum of it,
 * this floor, and a valid checkpoint. No clock or workspace field is changed.
 * Absent optional values are ignored; malformed/out-of-range dates are errors.
 */
export function publicClockFloor(state) {
  const rows = value => Array.isArray(value) ? value : [];
  const dates = [state?.exported_at,
    ...rows(state?.tasks).flatMap(task => [task.created_at, task.updated_at]),
    ...rows(state?.events).map(event => event.at),
    ...rows(state?.decisions).map(decision => decision.at),
    ...rows(state?.handoffs).map(handoff => handoff.created_at),
    ...rows(state?.test_runs).map(run => run.at),
    ...rows(state?.reliability?.receipts).map(row => row.observed_at),
    ...rows(state?.reliability?.operations).flatMap(row => [row.prepared_at,row.unknown_at,row.confirmed_at,row.reconciled_at]),
    ...rows(state?.progress?.passes).map(row => row.at),
    ...rows(state?.progress?.suiteRuns).map(row => row.at),
    ...rows(state?.api?.models).map(model => model.price_checked_at),
    ...rows(state?.api?.usage).flatMap(usage => [usage.at, usage.recorded_at]),
    ...rows(state?.api?.timers).flatMap(timer => [timer.started_at, timer.stopped_at]),
  ];
  let latest = scenarioStart;
  for (const value of dates) {
    if (value === undefined || value === null || value === '') continue;
    if (!virtualDate(value) || Date.parse(value) > scenarioEnd) {
      throw new RangeError('Операционная дата не представима целыми секундами виртуальных часов 2030.');
    }
    latest = Math.max(latest, Date.parse(value));
  }
  return Math.ceil((latest - scenarioStart) / 1000);
}

/**
 * Returns {ok, errors}. The ordinary planning/schema validation runs first.
 * Validating never imports, migrates, sanitizes, executes, or saves anything.
 * The UI must request fictional input; arbitrary private content is not detected.
 */
export function validatePublicWorkspace(state) {
  const base = validateWorkspace(state);
  if (!base.ok) return {ok:false, errors:[...base.errors]};
  const errors = [];
  errors.push(...validateReliability(state).errors,...validateProgress(state).errors);
  if (state.public_demo !== true) {
    errors.push('Для публичного учебного набора обязателен public_demo: true.');
  }
  if (Object.hasOwn(state, 'demo_clock_seconds') && (!Number.isSafeInteger(state.demo_clock_seconds) || state.demo_clock_seconds < 0 || state.demo_clock_seconds > maximumStep)) {
    errors.push('demo_clock_seconds должен быть целым шагом виртуальных часов от 0 до конца 2030 года.');
  }
  const date = (value, path, optional = false) => {
    if (optional && (value === undefined || value === null || value === '')) return;
    if (!virtualDate(value)) errors.push(`${path}: операционная дата должна принадлежать виртуальному 2030 году (ISO с часовым поясом).`);
    else if (Date.parse(value) > scenarioEnd) errors.push(`${path}: точность последней дробной секунды 2030 не представима виртуальными часами; используйте время не позже 2030-12-31T23:59:59.000Z.`);
  };

  for (const task of state.tasks) {
    if (task.synthetic !== true) errors.push(`${task.task_id}: допустима только synthetic-задача.`);
    date(task.created_at, `${task.task_id}.created_at`);
    date(task.updated_at, `${task.task_id}.updated_at`);
    date(task.due_at, `${task.task_id}.due_at`, true);
    for (const evidence of task.evidence) {
      if (evidence.kind !== 'synthetic') errors.push(`${task.task_id}/${evidence.evidence_id}: доказательства публичного примера должны иметь kind synthetic.`);
    }
  }
  if (state.api) {
    for (const model of state.api.models) {
      if (model.synthetic !== true) errors.push(`${model.model_id}: реальный профиль модели недопустим; требуется synthetic: true.`);
      date(model.price_checked_at, `${model.model_id}.price_checked_at`, true);
    }
    for (const usage of state.api.usage) {
      if (usage.kind !== 'synthetic') errors.push(`${usage.usage_id}: в публичном наборе разрешён только kind synthetic, без manual и estimate.`);
      if (!nonempty(usage.source)) errors.push(`${usage.usage_id}: у учебной записи расхода должен быть непустой source.`);
      date(usage.at, `${usage.usage_id}.at`);
      date(usage.recorded_at, `${usage.usage_id}.recorded_at`, true);
    }
    for (const timer of state.api.timers) {
      date(timer.started_at, `${timer.timer_id}.started_at`);
      date(timer.stopped_at, `${timer.timer_id}.stopped_at`, true);
      if (timer.stopped_at !== null && Date.parse(timer.stopped_at) < Date.parse(timer.started_at)) errors.push(`${timer.timer_id}: остановка учебного таймера не может предшествовать старту.`);
    }
  }
  for (const event of state.events) date(event.at, `${event.event_id}.at`);
  for (const decision of state.decisions) date(decision.at, `${decision.decision_id}.at`);
  for (const handoff of state.handoffs) date(handoff.created_at, `${handoff.attempt_id}.created_at`);
  for (const run of state.test_runs) date(run.at, `${run.run_id}.at`);
  if (Object.hasOwn(state, 'exported_at')) date(state.exported_at, 'exported_at');

  return {ok:errors.length === 0, errors:errors.slice(0, 50)};
}
