/* Local design accounting only. No API connection, keys, requests, or execution. */
const LEVELS = new Set(['tentative', 'unknown', 'confirmed']);
const KINDS = new Set(['estimate', 'manual', 'synthetic']);
const RATE_FIELDS = ['input_per_million', 'cached_input_per_million', 'output_per_million'];
const COUNT_FIELDS = ['input_tokens', 'cached_input_tokens', 'output_tokens', 'calls'];
const TOTAL_FIELDS = ['input_tokens', 'cached_input_tokens', 'uncached_input_tokens', 'output_tokens', 'total_tokens', 'calls'];
const iso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/.test(value);
const str = (value, limit = 12000) => typeof value === 'string' && value.length <= limit;
const text = (value, limit = 12000) => str(value, limit) && value.trim().length > 0;
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null));
const count = value => Number.isSafeInteger(value) && value >= 0;
const rate = value => value === null || typeof value === 'number' && Number.isFinite(value) && value >= 0;
// Preserve invalid numeric values until validation can reject them; JSON cloning
// would silently turn Infinity/NaN tariffs into null and disguise invalid input.
const clone = value => structuredClone(value);
let sequence = 0;
const uid = prefix => prefix + '-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + (++sequence).toString(36));
const knownKeys = (value, keys) => plain(value) && Object.keys(value).every(key => keys.includes(key));

export function createApiState() {
  return { schema_version: 1, budget_usd: null, models: [], usage: [], timers: [] };
}

export function createModel(overrides = {}) {
  return {
    model_id: uid('MDL'), name: 'Новая модель', provider: 'Не указан', knowledge: 'unknown',
    input_per_million: null, cached_input_per_million: null, output_per_million: null,
    price_source: '', price_checked_at: null, synthetic: true,
    ...(plain(overrides) ? clone(overrides) : {}),
  };
}

export function createUsage(overrides = {}) {
  const supplied = plain(overrides) ? clone(overrides) : {};
  return {
    usage_id: uid('USE'), task_id: '', model_id: '', input_tokens: 0, cached_input_tokens: 0,
    output_tokens: 0, calls: 1, kind: 'estimate', knowledge: 'tentative', source: '',
    at: new Date().toISOString(), ...supplied,
    pricing_snapshot: {
      input_per_million: null, cached_input_per_million: null, output_per_million: null,
      currency: 'USD', source: '', knowledge: 'unknown',
      ...(plain(supplied.pricing_snapshot) ? supplied.pricing_snapshot : {}),
    },
  };
}

function numericUsage(entry) {
  if (!plain(entry) || COUNT_FIELDS.some(field => !count(entry[field]))) throw new TypeError('Токены и число вызовов должны быть неотрицательными безопасными целыми числами.');
  if (entry.cached_input_tokens > entry.input_tokens) throw new RangeError('Cached input не может превышать общий input.');
  const total = entry.input_tokens + entry.output_tokens;
  if (!count(total)) throw new RangeError('Суммарное число токенов превышает безопасный числовой диапазон.');
  if (total > 0 && entry.calls === 0) throw new RangeError('Запись с токенами должна содержать хотя бы один вызов.');
  return {
    input_tokens: entry.input_tokens, cached_input_tokens: entry.cached_input_tokens,
    uncached_input_tokens: entry.input_tokens - entry.cached_input_tokens,
    output_tokens: entry.output_tokens, total_tokens: total, calls: entry.calls,
  };
}

export function priceUsage(entry, model) {
  // The model parameter intentionally cannot override an historical snapshot.
  void model;
  const totals = numericUsage(entry);
  const snapshot = entry.pricing_snapshot;
  if (!plain(snapshot)) return { ...totals, cost_usd: null, priced: false };
  if (snapshot.currency !== 'USD') throw new TypeError('Поддерживается только USD; смешивание валют запрещено.');
  if (RATE_FIELDS.some(field => !rate(snapshot[field]))) throw new TypeError('Тариф должен быть неотрицательным числом за миллион токенов или null.');
  const components = [
    [totals.uncached_input_tokens, snapshot.input_per_million],
    [totals.cached_input_tokens, snapshot.cached_input_per_million],
    [totals.output_tokens, snapshot.output_per_million],
  ];
  if (components.some(([tokens, perMillion]) => tokens > 0 && perMillion === null)) return { ...totals, cost_usd: null, priced: false };
  const cost = components.reduce((sum, [tokens, perMillion]) => sum + (tokens === 0 ? 0 : (tokens / 1000000) * perMillion), 0);
  if (!Number.isFinite(cost)) throw new RangeError('Стоимость выходит за поддерживаемый числовой диапазон.');
  return { ...totals, cost_usd: cost, priced: true };
}

function jsonCheck(value, errors, seen = new Set(), depth = 0) {
  if (depth > 10) { errors.push('Превышена глубина JSON телеметрии.'); return; }
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number') { if (!Number.isFinite(value)) errors.push('JSON содержит неконечное число.'); return; }
  if (typeof value === 'string') { if (value.length > 20000) errors.push('Строка телеметрии слишком длинная.'); return; }
  if (typeof value !== 'object' || (!plain(value) && !Array.isArray(value))) { errors.push('Телеметрия содержит данные, несовместимые с JSON.'); return; }
  if (seen.has(value)) { errors.push('Циклическая ссылка в телеметрии.'); return; }
  seen.add(value);
  if (Array.isArray(value)) {
    if (value.length > 10000) errors.push('Слишком много строк телеметрии.');
    else value.forEach(item => jsonCheck(item, errors, seen, depth + 1));
  } else {
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) errors.push('Недопустимый ключ JSON телеметрии.');
      jsonCheck(item, errors, seen, depth + 1);
    }
  }
  seen.delete(value);
}

export function validateApi(api, options = {}) {
  const errors = [];
  if (!plain(api)) return { ok: false, errors: ['API-панель должна быть JSON-объектом.'] };
  jsonCheck(api, errors);
  if (errors.length) return { ok: false, errors: errors.slice(0, 40) };
  if (!knownKeys(api, ['schema_version', 'budget_usd', 'models', 'usage', 'timers']) || api.schema_version !== 1) errors.push('Некорректная схема API-панели.');
  if (!rate(api.budget_usd)) errors.push('Бюджет USD должен быть неотрицательным числом или null.');
  for (const [field, limit] of [['models', 200], ['usage', 5000], ['timers', 5000]]) {
    if (!Array.isArray(api[field]) || api[field].length > limit || api[field].some(value => !plain(value))) errors.push(`${field}: ожидается массив объектов, максимум ${limit}.`);
  }
  const enforceTasks = Object.hasOwn(options, 'tasks');
  const tasks = options.tasks ?? [];
  if (!Array.isArray(tasks) || tasks.some(task => !plain(task) || !id(task.task_id))) errors.push('Некорректный список задач для проверки ссылок.');
  if (errors.length) return { ok: false, errors };
  const taskIds = new Set(tasks.map(task => task.task_id));
  const modelIds = new Set(api.models.map(model => model.model_id));
  if (modelIds.size !== api.models.length) errors.push('Повторяются model_id.');
  if (new Set(api.usage.map(entry => entry.usage_id)).size !== api.usage.length) errors.push('Повторяются usage_id.');
  if (new Set(api.timers.map(timer => timer.timer_id)).size !== api.timers.length) errors.push('Повторяются timer_id.');
  const modelKeys = ['model_id', 'name', 'provider', 'knowledge', ...RATE_FIELDS, 'price_source', 'price_checked_at', 'synthetic'];
  for (const model of api.models) {
    if (!knownKeys(model, modelKeys) || !id(model.model_id) || !text(model.name, 300) || !text(model.provider, 300) || !LEVELS.has(model.knowledge) || RATE_FIELDS.some(field => !rate(model[field])) || !str(model.price_source, 12000) || !(model.price_checked_at === null || iso(model.price_checked_at)) || typeof model.synthetic !== 'boolean') errors.push(`${model.model_id || '?'}: некорректный профиль модели.`);
    if (model.knowledge === 'confirmed' && (!text(model.price_source) || !iso(model.price_checked_at))) errors.push(`${model.model_id}: confirmed-тариф требует источника и даты проверки.`);
  }
  const usageKeys = ['usage_id', 'task_id', 'model_id', ...COUNT_FIELDS, 'kind', 'knowledge', 'source', 'at', 'pricing_snapshot', 'agent_id', 'recorded_at'];
  const snapshotKeys = [...RATE_FIELDS, 'currency', 'source', 'knowledge'];
  const aggregate = Object.fromEntries(TOTAL_FIELDS.map(field => [field, 0]));
  let knownCost = 0;
  for (const entry of api.usage) {
    if (!knownKeys(entry, usageKeys) || !id(entry.usage_id) || !id(entry.task_id) || !id(entry.model_id) || !KINDS.has(entry.kind) || !LEVELS.has(entry.knowledge) || !str(entry.source, 12000) || !iso(entry.at)) errors.push(`${entry.usage_id || '?'}: некорректная запись токенов.`);
    // Role IDs in the task contract are editable text, not authenticated ASCII IDs.
    // Preserve the exact historical declaration; do not normalize or merge roles.
    if (Object.hasOwn(entry, 'agent_id') && !(entry.agent_id === '' || text(entry.agent_id, 300))) errors.push(`${entry.usage_id || '?'}: agent_id должен быть непустым текстом до 300 символов либо пустой строкой для неизвестного исполнителя.`);
    if (Object.hasOwn(entry, 'recorded_at') && !iso(entry.recorded_at)) errors.push(`${entry.usage_id || '?'}: recorded_at должен содержать время ISO.`);
    if (!modelIds.has(entry.model_id)) errors.push(`${entry.usage_id}: model_id отсутствует в реестре моделей.`);
    if (enforceTasks && !taskIds.has(entry.task_id)) errors.push(`${entry.usage_id}: task_id отсутствует в реестре задач.`);
    if ((entry.knowledge === 'confirmed' || entry.kind === 'manual') && !text(entry.source)) errors.push(`${entry.usage_id}: ручная или confirmed-запись требует указанного происхождения.`);
    const snapshot = entry.pricing_snapshot;
    if (!knownKeys(snapshot, snapshotKeys) || RATE_FIELDS.some(field => !rate(snapshot?.[field])) || snapshot?.currency !== 'USD' || !str(snapshot?.source, 12000) || !LEVELS.has(snapshot?.knowledge)) errors.push(`${entry.usage_id}: нужен полный снимок тарифов в USD.`);
    if (snapshot?.knowledge === 'confirmed' && !text(snapshot.source)) errors.push(`${entry.usage_id}: confirmed-снимок тарифов требует источника.`);
    try {
      const amounts = priceUsage(entry);
      for (const field of TOTAL_FIELDS) {
        aggregate[field] += amounts[field];
        if (!count(aggregate[field])) throw new RangeError('Суммарные счётчики превышают безопасный числовой диапазон.');
      }
      if (amounts.priced) {
        knownCost += amounts.cost_usd;
        if (!Number.isFinite(knownCost)) throw new RangeError('Суммарная стоимость превышает числовой диапазон.');
      }
    } catch (error) { errors.push(`${entry.usage_id || '?'}: ${error.message}`); }
  }
  const timerKeys = ['timer_id', 'task_id', 'started_at', 'stopped_at', 'elapsed_ms'];
  let active = 0;
  let totalElapsed = 0;
  for (const timer of api.timers) {
    if (!knownKeys(timer, timerKeys) || !id(timer.timer_id) || !id(timer.task_id) || !iso(timer.started_at) || !(timer.stopped_at === null || iso(timer.stopped_at)) || !count(timer.elapsed_ms)) errors.push(`${timer.timer_id || '?'}: некорректная проектная сессия.`);
    if (enforceTasks && !taskIds.has(timer.task_id)) errors.push(`${timer.timer_id}: task_id сессии отсутствует в реестре задач.`);
    if (timer.stopped_at === null) {
      active++;
      if (timer.elapsed_ms !== 0) errors.push(`${timer.timer_id}: активная сессия не должна содержать уже начисленную длительность.`);
    } else if (iso(timer.started_at) && iso(timer.stopped_at) && timer.elapsed_ms !== Math.max(0, Date.parse(timer.stopped_at) - Date.parse(timer.started_at))) errors.push(`${timer.timer_id}: длительность не совпадает с отметками времени.`);
    if (count(timer.elapsed_ms)) totalElapsed += timer.elapsed_ms;
  }
  if (active > 1) errors.push('Допускается только одна активная проектная сессия.');
  if (!count(totalElapsed)) errors.push('Суммарная длительность превышает безопасный диапазон.');
  return { ok: errors.length === 0, errors: errors.slice(0, 50) };
}

function aggregateUsage(entries) {
  const result = {
    input_tokens: 0, cached_input_tokens: 0, uncached_input_tokens: 0,
    output_tokens: 0, total_tokens: 0, calls: 0, cost_usd: null, priced: false,
    known_cost_usd: 0, unpriced_entries: 0, entries: entries.length,
  };
  for (const entry of entries) {
    const value = priceUsage(entry);
    for (const field of TOTAL_FIELDS) result[field] += value[field];
    if (value.priced) result.known_cost_usd += value.cost_usd;
    else result.unpriced_entries++;
  }
  result.priced = entries.length > 0 && result.unpriced_entries === 0;
  result.cost_usd = result.priced ? result.known_cost_usd : null;
  return result;
}

export function summarizeApi(api, options = {}) {
  const validation = validateApi(api, options);
  if (!validation.ok) throw new Error('Некорректные данные API-панели: ' + validation.errors.join(' '));
  const kind = options.kind ?? 'all';
  if (kind !== 'all' && !KINDS.has(kind)) throw new TypeError('Неизвестный тип выборки токенов.');
  const tasks = options.tasks ?? [];
  const entries = kind === 'all' ? api.usage : api.usage.filter(entry => entry.kind === kind);
  const totals = aggregateUsage(entries);
  const byModel = new Map();
  const byAgent = new Map();
  for (const entry of entries) {
    if (!byModel.has(entry.model_id)) byModel.set(entry.model_id, []);
    byModel.get(entry.model_id).push(entry);
    // New entries retain the assignment observed when recording the row. An
    // explicit empty snapshot remains unknown; only legacy rows use task state.
    const agentId = Object.hasOwn(entry, 'agent_id')
      ? entry.agent_id || 'unassigned'
      : tasks.find(task => task.task_id === entry.task_id)?.target_agent || 'unassigned';
    if (!byAgent.has(agentId)) byAgent.set(agentId, []);
    byAgent.get(agentId).push(entry);
  }
  return {
    ...totals,
    by_model: [...byModel.entries()].map(([model_id, group]) => ({ model_id, ...aggregateUsage(group) })),
    by_agent: [...byAgent.entries()].map(([agent_id, group]) => ({ agent_id, ...aggregateUsage(group) })),
    remaining_budget_usd: api.budget_usd === null || totals.cost_usd === null ? null : api.budget_usd - totals.cost_usd,
  };
}

export function startDesignTimer(api, task_id, nowISO) {
  const validation = validateApi(api);
  if (!validation.ok) return { ok: false, api, reason: validation.errors.join(' ') };
  if (!id(task_id) || !iso(nowISO)) return { ok: false, api, reason: 'Нужны корректный task_id и время ISO.' };
  if (api.timers.some(timer => timer.stopped_at === null)) return { ok: false, api, reason: 'Проектная сессия уже идёт. Сначала остановите её.' };
  if (api.timers.length >= 5000) return { ok: false, api, reason: 'Достигнут предел проектных сессий; сохраните архив данных.' };
  const next = clone(api);
  next.timers.push({ timer_id: uid('TMR'), task_id, started_at: nowISO, stopped_at: null, elapsed_ms: 0 });
  return { ok: true, api: next, reason: 'Локальная проектная сессия начата. Это не время исполнения агента или API.' };
}

export function stopDesignTimer(api, nowISO) {
  const validation = validateApi(api);
  if (!validation.ok) return { ok: false, api, reason: validation.errors.join(' ') };
  if (!iso(nowISO)) return { ok: false, api, reason: 'Нужно корректное время ISO.' };
  const index = api.timers.findIndex(timer => timer.stopped_at === null);
  if (index < 0) return { ok: false, api, reason: 'Активной проектной сессии нет.' };
  const next = clone(api);
  const timer = next.timers[index];
  timer.stopped_at = nowISO;
  timer.elapsed_ms = Math.max(0, Date.parse(nowISO) - Date.parse(timer.started_at));
  return { ok: true, api: next, reason: 'Длительность локальной проектной сессии зафиксирована.' };
}

export function elapsedDesignMs(api, nowISO) {
  const validation = validateApi(api);
  if (!validation.ok) throw new Error('Некорректные данные проектных сессий: ' + validation.errors.join(' '));
  if (!iso(nowISO)) throw new TypeError('Нужно корректное время ISO.');
  const elapsed = api.timers.reduce((sum, timer) => sum + (timer.stopped_at === null ? Math.max(0, Date.parse(nowISO) - Date.parse(timer.started_at)) : timer.elapsed_ms), 0);
  if (!count(elapsed)) throw new RangeError('Суммарная длительность превышает безопасный диапазон.');
  return elapsed;
}
