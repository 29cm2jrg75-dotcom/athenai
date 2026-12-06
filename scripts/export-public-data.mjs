#!/usr/bin/env node
/** Built-in synthetic examples only. This exporter never connects to Airtable. */
import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInitialState, sources } from '../dist/seed.mjs';
import { attemptHandoff, runSyntheticSuite } from '../dist/core.mjs';
import { runGuardianSuite } from '../dist/guardian.mjs';
import { SCENARIO_NOW, validatePublicWorkspace } from '../dist/public-demo.mjs';
import { PUBLIC_LANGUAGES } from './public-pages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PUBLIC_DATA_FORMAT = 'athenos-public-dataset/v1';
export const PUBLIC_PROJECT_ID = 'HALAB-DEMO';
const project = PUBLIC_PROJECT_ID;
const text = (name, description = '') => ({ name, type: 'text', description });
const long = (name, description = '') => ({ name, type: 'long_text', description });
const number = name => ({ name, type: 'integer' });
const flag = name => ({ name, type: 'boolean' });
const list = (name, description = '') => ({ name, type: 'json_text', description });
const link = (field, table, nullable = false) => ({ field, table, nullable });
const baseColumns = [text('project_id'), flag('synthetic')];

export const PUBLIC_TABLES = Object.freeze([
  { name: 'projects', key: 'project_id', columns: [text('project_id'), text('title'), text('purpose'), text('mode'), flag('synthetic'), list('languages'), text('scenario_time'), text('operational_metrics'), text('deployment_status'), text('indexing_status'), text('github_status'), text('airtable_status'), text('external_guardian_status'), list('publication_evidence')] },
  { name: 'tasks', key: 'task_id', relations: [link('project_id', 'projects')], columns: [text('task_id'), ...baseColumns, text('title'), text('source_agent'), text('target_agent'), long('scope'), text('status'), text('knowledge'), number('revision'), text('priority'), text('requested_action'), list('allowed_actions'), list('blocked_actions'), list('attachment_ids'), list('evidence_ids'), list('criterion_ids'), long('result'), long('block_reason'), text('created_at'), text('updated_at')] },
  { name: 'handoffs', key: 'attempt_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('attempt_id'), ...baseColumns, text('task_id'), number('revision'), text('idempotency_key'), text('kind'), long('reason'), text('prior_attempt_id'), text('retry_reason'), long('canonical_payload'), text('created_at')] },
  { name: 'handoff_examples', key: 'example_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('example_id'), ...baseColumns, text('task_id'), text('case_name'), text('expected'), text('actual'), flag('matches_expected'), flag('part_of_workspace_history'), long('attempt_json'), text('scenario_time')] },
  { name: 'attachments', key: 'attachment_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('attachment_id'), ...baseColumns, text('task_id'), text('name'), text('reference'), text('sha256'), text('verification'), text('real_file_integrity')] },
  { name: 'evidence', key: 'evidence_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('evidence_id'), ...baseColumns, text('task_id'), long('summary'), text('reference'), number('revision'), text('kind'), text('knowledge')] },
  { name: 'acceptance_criteria', key: 'criterion_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('criterion_id'), ...baseColumns, text('task_id'), long('text'), flag('met'), list('evidence_ids')] },
  { name: 'reviews', key: 'review_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('review_id'), ...baseColumns, text('task_id'), text('reviewer_id'), text('verdict'), { name: 'reviewed_revision', type: 'integer_or_null' }, list('evidence_ids'), long('note'), text('provenance'), text('real_identity'), text('real_independence')] },
  { name: 'knowledge', key: 'claim_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks', true)], columns: [text('claim_id'), ...baseColumns, text('task_id'), long('title'), text('knowledge'), long('source_statement'), long('implication'), long('next_step'), flag('blocking'), text('checked_at'), text('date_scope')] },
  { name: 'sources', key: 'source_id', relations: [link('project_id', 'projects')], columns: [text('source_id'), text('project_id'), text('record_kind'), text('title'), text('url'), long('verification'), long('summary'), text('checked_at'), text('snapshot_at'), text('public_source_commit'), text('sha256'), text('current_freshness')] },
  { name: 'decisions', key: 'decision_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks', true)], columns: [text('decision_id'), ...baseColumns, text('task_id'), text('at'), text('title'), long('rationale'), text('knowledge'), long('source')] },
  { name: 'blocks', key: 'block_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('block_id'), ...baseColumns, text('task_id'), number('revision'), long('reason'), text('record_scope'), text('resolution_status')] },
  { name: 'events', key: 'event_id', relations: [link('project_id', 'projects'), link('task_id', 'tasks')], columns: [text('event_id'), ...baseColumns, text('task_id'), text('at'), text('type'), text('actor'), number('revision'), long('summary'), list('changes')] },
  { name: 'test_cases', key: 'test_id', relations: [link('project_id', 'projects')], columns: [text('test_id'), ...baseColumns, text('suite'), text('name'), text('category'), text('expected'), text('actual'), flag('pass'), long('detail'), text('verification_scope'), text('external_guardian_status')] },
  { name: 'releases', key: 'release_id', relations: [link('project_id', 'projects')], columns: [text('release_id'), text('project_id'), text('record_kind'), text('name'), text('knowledge'), text('deployment_status'), text('indexing_status'), text('github_status'), text('airtable_status'), text('external_guardian_status'), text('site_url'), text('github_url'), text('airtable_share_url'), list('evidence_refs')] },
].map(item => Object.freeze({ ...item, columns: Object.freeze(item.columns), relations: Object.freeze(item.relations || []) })));

export const PUBLIC_DATA_FILES = Object.freeze([
  'AthenOS_Public_Dataset.json', 'airtable-schema.json', 'manifest.json', 'README.md',
  ...PUBLIC_TABLES.map(table => table.name + '.csv'),
]);

/** RFC 4180 quoting plus a visible, persistent prefix for dangerous cell starts.
 * JSON is the lossless format. CSV's text: prefix intentionally changes such cells.
 */
export function csvCell(value) {
  let cell = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const normalized = cell.normalize('NFKC');
  if (/^[\s\p{Cc}\p{Cf}'"]*[=+\-@]/u.test(normalized) || /^[\p{Cc}\p{Cf}]/u.test(normalized)) cell = 'text:' + cell;
  cell = cell.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  return '"' + cell.replaceAll('"', '""') + '"';
}

export function tableCsv(table, records) {
  const fields = table.columns.map(column => column.name);
  return [fields.map(csvCell).join(','), ...records.map(row => fields.map(field => csvCell(row[field])).join(','))].join('\r\n') + '\r\n';
}

function illustrativeHandoffs(workspace) {
  const task = workspace.tasks.find(row => row.task_id === 'HND-002');
  const first = attemptHandoff(task).attempt;
  const cases = [
    ['EXAMPLE-FIRST', 'Первая учебная передача', 'accepted', first],
    ['EXAMPLE-DUPLICATE', 'Точный повтор', 'duplicate', attemptHandoff(task, { handoffs: [first] }).attempt],
    ['EXAMPLE-CHANGED', 'Изменение без новой ревизии', 'blocked', attemptHandoff({ ...task, scope: task.scope + ' Учебное изменение.' }, { handoffs: [first] }).attempt],
    ['EXAMPLE-RETRY', 'Новая ревизия с основанием', 'accepted', attemptHandoff({ ...task, revision: task.revision + 1 }, { handoffs: [first], retryReason: 'Учебное уточнение контракта.', priorAttemptId: first.attempt_id }).attempt],
  ];
  return cases.map(([example_id, case_name, expected, attempt]) => ({
    example_id, project_id: project, synthetic: true, task_id: task.task_id, case_name, expected,
    actual: attempt.kind, matches_expected: attempt.kind === expected, part_of_workspace_history: false,
    attempt_json: JSON.stringify({ ...attempt, created_at: SCENARIO_NOW }), scenario_time: SCENARIO_NOW,
  }));
}

export function buildPublicDataset() {
  const workspace = createInitialState();
  const inspected = validatePublicWorkspace(workspace);
  if (!inspected.ok) throw new Error('Built-in public seed is invalid: ' + inspected.errors.join('; '));
  const tables = Object.fromEntries(PUBLIC_TABLES.map(table => [table.name, []]));
  const row = value => ({ project_id: project, synthetic: true, ...value });
  tables.projects = [{ project_id: project, title: 'AthenOS · HaLab — Public Demo', purpose: 'Учебное проектирование и проверка передачи задач между агентами', mode: 'design-only', synthetic: true, languages: PUBLIC_LANGUAGES.map(item => item.id), scenario_time: SCENARIO_NOW, operational_metrics: 'fictional_only', deployment_status: 'unknown', indexing_status: 'unknown', github_status: 'unknown', airtable_status: 'unknown', external_guardian_status: 'unknown', publication_evidence: [] }];
  tables.tasks = workspace.tasks.map(task => row({ task_id: task.task_id, title: task.title, source_agent: task.source_agent, target_agent: task.target_agent, scope: task.scope, status: task.status, knowledge: task.knowledge, revision: task.revision, priority: task.priority, requested_action: task.requested_action, allowed_actions: task.allowed_actions, blocked_actions: task.blocked_actions, attachment_ids: task.attachments.map(item => item.attachment_id), evidence_ids: task.evidence.map(item => item.evidence_id), criterion_ids: task.acceptance_criteria.map(item => item.criterion_id), result: task.result, block_reason: task.block_reason, created_at: task.created_at, updated_at: task.updated_at }));
  tables.handoffs = workspace.handoffs.map(item => row({ attempt_id: item.attempt_id, task_id: item.task_id, revision: item.revision, idempotency_key: item.idempotency_key, kind: item.kind, reason: item.reason, prior_attempt_id: item.prior_attempt_id || '', retry_reason: item.retry_reason || '', canonical_payload: item.canonical_payload, created_at: item.created_at }));
  tables.handoff_examples = illustrativeHandoffs(workspace);
  for (const task of workspace.tasks) {
    tables.attachments.push(...task.attachments.map(item => row({ ...item, task_id: task.task_id, real_file_integrity: 'unknown' })));
    tables.evidence.push(...task.evidence.map(item => row({ ...item, task_id: task.task_id })));
    tables.acceptance_criteria.push(...task.acceptance_criteria.map(item => row({ ...item, task_id: task.task_id })));
    tables.reviews.push(row({ review_id: 'REVIEW-' + task.task_id, task_id: task.task_id, ...task.review, real_identity: 'unknown', real_independence: 'unknown' }));
    if (task.block_reason) tables.blocks.push(row({ block_id: 'BLOCK-' + task.task_id + '-R' + task.revision, task_id: task.task_id, revision: task.revision, reason: task.block_reason, record_scope: 'current_synthetic_task', resolution_status: 'unresolved_in_example' }));
  }
  tables.knowledge = workspace.claims.map(item => row({ claim_id: item.claim_id, task_id: item.task_id, title: item.title, knowledge: item.knowledge, source_statement: item.source, implication: item.implication, next_step: item.next_step, blocking: item.blocking, checked_at: item.checked_at, date_scope: 'fictional_scenario' }));
  tables.sources = sources.map(item => ({ source_id: item.id, project_id: project, record_kind: item.id === 'SRC-DEMO-RULES' ? 'synthetic_scenario_rules' : 'public_document_snapshot', title: item.title, url: item.url, verification: item.verification, summary: item.summary, checked_at: item.checked_at, snapshot_at: item.snapshot_at || '', public_source_commit: item.commit || '', sha256: item.sha256 || '', current_freshness: 'unknown' }));
  tables.decisions = workspace.decisions.map(item => row(item));
  tables.events = workspace.events.map(item => row(item));
  for (const [suite, report] of [['core', runSyntheticSuite()], ['guardian_model', runGuardianSuite()]]) {
    tables.test_cases.push(...report.cases.map(item => row({ test_id: item.id, suite, name: item.name, category: item.category, expected: item.expected, actual: item.actual, pass: item.pass, detail: item.detail, verification_scope: 'deterministic_synthetic_model_only', external_guardian_status: 'unknown' })));
  }
  tables.releases = [{ release_id: 'PUBLICATION-EVIDENCE-TEMPLATE', project_id: project, record_kind: 'unfilled_publication_evidence', name: 'Подтверждения внешней публикации', knowledge: 'unknown', deployment_status: 'unknown', indexing_status: 'unknown', github_status: 'unknown', airtable_status: 'unknown', external_guardian_status: 'unknown', site_url: '', github_url: '', airtable_share_url: '', evidence_refs: [] }];
  const bundle = { format_version: PUBLIC_DATA_FORMAT, public_demo: true, scope: 'built-in synthetic examples; public documentation provenance is separate', scenario_time: SCENARIO_NOW, remote_status: 'unknown; exporter performs no external checks or publications', tables, workspace };
  validatePublicDataset(bundle);
  return bundle;
}

export function validatePublicDataset(bundle) {
  if (bundle.format_version !== PUBLIC_DATA_FORMAT || bundle.public_demo !== true) throw new Error('Public dataset identity mismatch');
  if (Object.keys(bundle.tables).sort().join('|') !== PUBLIC_TABLES.map(table => table.name).sort().join('|')) throw new Error('Unexpected public table');
  const keys = new Map();
  for (const table of PUBLIC_TABLES) {
    const records = bundle.tables[table.name], ids = new Set(), allowed = table.columns.map(column => column.name).sort().join('|');
    if (!Array.isArray(records)) throw new Error('Invalid public table: ' + table.name);
    for (const record of records) {
      if (Object.keys(record).sort().join('|') !== allowed) throw new Error('Unexpected fields in ' + table.name);
      const id = record[table.key];
      if (typeof id !== 'string' || !/^[A-Z][A-Z0-9_-]*$/.test(id) || ids.has(id)) throw new Error('Invalid or duplicate public key in ' + table.name);
      ids.add(id);
      if ('synthetic' in record && record.synthetic !== true) throw new Error('Non-synthetic operational record');
      if ('knowledge' in record && !['confirmed', 'unknown', 'tentative'].includes(record.knowledge)) throw new Error('Unknown knowledge status');
      for (const column of table.columns) {
        const value = record[column.name];
        if (['text', 'long_text'].includes(column.type) && typeof value !== 'string') throw new Error('Invalid text column: ' + column.name);
        if (column.type === 'boolean' && typeof value !== 'boolean') throw new Error('Invalid boolean column: ' + column.name);
        if (column.type === 'integer' && !Number.isSafeInteger(value)) throw new Error('Invalid integer column: ' + column.name);
        if (column.type === 'integer_or_null' && value !== null && !Number.isSafeInteger(value)) throw new Error('Invalid nullable integer column: ' + column.name);
        if (column.type === 'json_text' && !Array.isArray(value)) throw new Error('Invalid list column: ' + column.name);
      }
    }
    keys.set(table.name, ids);
  }
  for (const table of PUBLIC_TABLES) for (const relation of table.relations) for (const record of bundle.tables[table.name]) {
    const value = record[relation.field];
    if (!(relation.nullable && value === '') && !keys.get(relation.table).has(value)) throw new Error('Broken public relation: ' + table.name + '.' + relation.field);
  }
  for (const tableName of ['projects', 'releases']) for (const record of bundle.tables[tableName]) for (const field of ['deployment_status', 'indexing_status', 'github_status', 'airtable_status', 'external_guardian_status']) {
    if (record[field] !== 'unknown') throw new Error('Remote status requires separate current evidence');
  }
  if (!validatePublicWorkspace(bundle.workspace).ok) throw new Error('Invalid lossless workspace');
  return true;
}

const json = value => JSON.stringify(value, null, 2) + '\n';
const digest = value => createHash('sha256').update(value).digest('hex');

export function publicDataFiles(bundle = buildPublicDataset()) {
  validatePublicDataset(bundle);
  const files = { 'AthenOS_Public_Dataset.json': json(bundle) };
  files['airtable-schema.json'] = json({ format_version: PUBLIC_DATA_FORMAT, title: 'AthenOS · HaLab — Public Demo', remote_base_id: null, remote_share_url: null, initial_import_types: 'all fields as text; convert selected fields only after read-back', no_automations: true, no_external_forms: true, import_order: PUBLIC_TABLES.map(table => table.name), tables: PUBLIC_TABLES.map(table => ({ name: table.name, csv: table.name + '.csv', primary_key: table.key, columns: table.columns, relations: table.relations })), views: [{ table: 'tasks', name: 'Все задачи', filter: null }, ...['inbox','assigned','in_progress','blocked','completed','review'].map(status => ({ table: 'tasks', name: status, filter: { field: 'status', equals: status } })), ...['confirmed','unknown','tentative'].map(status => ({ table: 'knowledge', name: status, filter: { field: 'knowledge', equals: status } }))], publication: { public_share_status: 'unknown', viewer_copy_status: 'unknown', evidence: [] } });
  for (const table of PUBLIC_TABLES) files[table.name + '.csv'] = tableCsv(table, bundle.tables[table.name]);
  files['README.md'] = `# AthenOS · HaLab — Public Demo\n\nНабор для отдельной учебной базы Airtable или другого табличного приложения. Создание файлов не создаёт базу и не публикует данные. Публичная ссылка и возможность копирования базы остаются неподтверждёнными до проверки в Airtable.\n\n## Содержимое\n\n- AthenOS_Public_Dataset.json — исходные значения и полный встроенный workspace без потерь.\n- airtable-schema.json — поля, первичные ключи, связи, порядок импорта и представления. Это описание схемы, не идентификаторы существующей базы.\n- По одному CSV на таблицу; handoffs.csv содержит только заголовки, поскольку исходный workspace не содержит передач. Если импортёр не создаёт таблицу без строк, создайте её поля по схеме; не добавляйте вымышленную запись ради импорта.\n- handoff_examples.csv — четыре отдельные учебные ситуации, которые не добавлены в историю workspace.\n- manifest.json — состав, размеры, SHA-256 и количество строк для проверки переноса.\n\nВсе операционные задачи, агенты, сроки, бюджеты и usage вымышлены. Таблица sources отдельно хранит сведения о публичных документах; их старые даты чтения не выдают себя за свежую проверку. Результаты test_cases вычислены локальной детерминированной моделью, а не внешним Стражем.\n\n## Безопасный импорт\n\nСоздайте отдельную базу с названием AthenOS · HaLab — Public Demo. Не импортируйте набор в рабочую CRM/HR-базу. Начните со всех полей типа текст, отключив автоматический выбор типов, если он доступен. Используйте первый столбец каждой таблицы как её стабильный первичный ключ. Импортируйте таблицы по import_order, затем сверяйте количество строк и значения с JSON/manifest. Не удаляйте существующие записи и не включайте merge без отдельной сверки ключей.\n\nСвязи сначала остаются текстовыми ID. Перед преобразованием в связанные записи проверьте, что каждый непустой ID существует: Airtable может создать новые записи для неизвестных значений. Массивы записаны JSON-текстом; они не становятся ссылками или формулами автоматически. Формы контактов, уведомления, API-синхронизация и автоматизации в комплект не входят.\n\n## CSV и формулы\n\nВсе ячейки заключены в двойные кавычки; внутренние кавычки удвоены. Если начало значения после нормализации или пропуска управляющих символов похоже на формулу, добавляется видимый префикс text:. Он намеренно меняет CSV-представление; точное значение остаётся в JSON. Непечатаемые управляющие символы записываются как буквальные \\uXXXX. Не удаляйте защитный префикс в таблице с недоверенными значениями.\n\nЭто не универсальная гарантия для всех табличных редакторов и повторных сохранений. Поведение Excel, Numbers и LibreOffice в текущем окружении отдельно не проверено. Для программного переноса используйте JSON, для CSV — явный текстовый импорт.\n\n## Публикация и проверка\n\nСтатусы deployment/indexing/GitHub/Airtable/внешнего Стража оставлены unknown: этот локальный генератор их не проверяет. Это не утверждение, что публичного сайта нет. Заполняйте отдельные записи доказательств после проверки точного объекта, аудитории, URL и содержимого. Не подменяйте unknown предположением.\n\nПубличная база должна содержать только этот изолированный набор. После разрешённого включения Share to web проверьте выданный Airtable URL без доступа владельца и возможность создания копии; наличие кнопки не подтверждает результат.\n\nПодробный порядок распространения и официальные источники: docs/PUBLIC_DISTRIBUTION.md в архиве исходников.\n`;
  files['manifest.json'] = json({ format_version: PUBLIC_DATA_FORMAT, dataset: 'AthenOS · HaLab — Public Demo', synthetic_operational_data: true, scenario_time: SCENARIO_NOW, manifest_includes_itself: false, network_performed: false, github_publication_performed: false, airtable_publication_performed: false, deployment_performed: false, remote_status: 'unknown', tables: PUBLIC_TABLES.map(table => ({ name: table.name, file: table.name + '.csv', primary_key: table.key, records: bundle.tables[table.name].length })), files: Object.entries(files).sort(([a],[b]) => a.localeCompare(b)).map(([name,value]) => ({ name, bytes: Buffer.byteLength(value), sha256: digest(value) })) });
  if (Object.keys(files).sort().join('|') !== [...PUBLIC_DATA_FILES].sort().join('|')) throw new Error('Public data allowlist mismatch');
  return files;
}

export async function exportPublicData({ output = resolve(root, 'public-data') } = {}) {
  output = resolve(output);
  const files = publicDataFiles();
  await mkdir(output, { recursive: true });
  const info = await lstat(output);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Public-data output must be a regular directory');
  const unexpected = (await readdir(output)).filter(name => !PUBLIC_DATA_FILES.includes(name));
  if (unexpected.length) throw new Error('Public-data output contains unrelated files');
  const staged = [];
  try {
    for (const [name, content] of Object.entries(files)) {
      const path = resolve(output, name);
      try { const existing = await lstat(path); if (!existing.isFile() || existing.isSymbolicLink()) throw new Error('Unsafe public-data output file'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const temporary = path + '.' + process.pid + '.tmp';
      const handle = await open(temporary, 'wx', 0o644);
      staged.push(temporary);
      try { await handle.writeFile(content, 'utf8'); await handle.sync(); } finally { await handle.close(); }
      await rename(temporary, path);
      staged.pop();
      if (await readFile(path, 'utf8') !== content) throw new Error('Public-data read-back failed: ' + name);
    }
  } finally { for (const path of staged) try { await unlink(path); } catch { /* Do not remove unrelated files. */ } }
  return { output, files: Object.keys(files).length, readback_confirmed: true, manifest_sha256: digest(files['manifest.json']), remote_publication: 'unknown', network_performed: false };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== '--output' || !args[1])) throw new Error('Use optional --output DIRECTORY. No input files or remote accounts are read.');
  console.log(JSON.stringify(await exportPublicData(args.length ? { output: args[1] } : {}), null, 2));
}
