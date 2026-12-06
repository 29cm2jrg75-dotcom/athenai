import { createTask, BLOCKED_ACTIONS } from './core.mjs';
import { createModel, createUsage } from './telemetry.mjs';

// Operational dates, prices and counters below are a fictional public scenario.
const SCENARIO_AT = '2030-01-15T12:00:00Z';
const TASK_CREATED_AT = '2030-01-15T08:00:00Z';
// Public-document provenance is kept distinct from the fictional scenario clock.
const DOCUMENT_CHECKED_AT = '2026-12-05T16:35:30+04:00';
const SNAPSHOT_AT = '2026-12-04T13:20:00.882122+04:00';
const COMMIT = '91cad1c8f82579df35cc81f33a08ed49f6217dbd';
const REPO = 'https://github.com/nvlab-pro/ai-command-center';

// Hashes identify the public source snapshot, not task attachments or a publisher.
export const sources = [
  {
    id: 'SRC-README', title: 'README · механизм передачи',
    url: `${REPO}/blob/${COMMIT}/README.md`, checked_at: DOCUMENT_CHECKED_AT,
    verification: 'Прочитан публичный документ; локальный снимок сверён с манифестом. Дата относится к проверке документации, а не к вымышленным операциям демо. Аттестация реализации не выполнялась.',
    summary: 'README описывает передачу задания и вложений от архитектора разработчику внутри проекта, собственные разрешения исполнителя и причину блокировки в истории. Это описание автора, не подтверждение безопасности реализации.',
    commit: COMMIT, sha256: 'af7802992b471ef33bd8c6807dc6054d960da41022a6a3b57fa4a3bf749f49ac',
    snapshot_at: SNAPSHOT_AT,
  },
  {
    id: 'SRC-INSTALL', title: 'INSTALL · совместимость и доступ',
    url: `${REPO}/blob/${COMMIT}/INSTALL.md`, checked_at: DOCUMENT_CHECKED_AT,
    verification: 'Прочитан публичный документ; локальный снимок сверён с манифестом. Дата проверки документации не является датой исполнения демонстрационного сценария.',
    summary: 'Установка описана для Apple Silicon и macOS 15+. Для доступа через интернет указаны собственный HTTPS-ретранслятор и регистрация. Совместимость какого-либо реального устройства и безопасность этой схемы отдельно не проверены.',
    commit: COMMIT, sha256: '0d82e4f13b45e7a679a9598563b2d597016cb3ee226f3d2bb0aca71dff3bdaf6',
    snapshot_at: SNAPSHOT_AT,
  },
  {
    id: 'SRC-RELAY', title: 'Relay README · закреплённый публичный снимок',
    url: `${REPO}/blob/${COMMIT}/Relay/README.md`, checked_at: DOCUMENT_CHECKED_AT,
    verification: 'Проверен локальный снимок публичного документа и его SHA-256 по манифесту. Свежая проверка текущей версии Relay README не подтверждается. Дата относится только к документальному источнику.',
    summary: 'В снимке Relay README описаны регистрация устройств и хранение регистраций и хешей токенов в SQLite. Само описание не подтверждает корректность TLS, авторизации, шифрования, хранения или восстановления данных.',
    commit: COMMIT, sha256: '47ea0a0586806b070ca90c8afd21e84a81f87a4e2f652ef3580c051f9b249a7b',
    snapshot_at: SNAPSHOT_AT,
  },
  {
    id: 'SRC-DEMO-RULES', title: 'Правила публичного синтетического демо', url: '',
    checked_at: SCENARIO_AT,
    verification: 'Правила учебного сценария, не внешнее поручение и не аттестация. Дата 2030-01-15 условна; личность издателя не заявляется.',
    summary: 'Все операционные задачи, тарифы, токены, сессии и суммы вымышлены. Бюджет 1000 USD предназначен только для демонстрации расчётов, не является балансом, разрешением на расходы или лимитом реального провайдера. Реальные вызовы API, сообщения, интеграции, relay и изменение инфраструктуры не выполняются.',
  },
];

const reviewPending = () => ({
  reviewer_id: 'guardian', verdict: 'UNREVIEWED', reviewed_revision: null,
  evidence_ids: [], note: 'Реальная независимая проверка Стражем не подтверждена.',
  provenance: 'unverified',
});

const criterion = (id, text, met = false, evidenceIds = []) => ({
  criterion_id: id, text, met, evidence_ids: evidenceIds,
});

const fixtureEvidence = (id, summary, revision = 1) => ({
  evidence_id: id, summary: `Синтетический пример: ${summary}`,
  reference: `fixture:${id.toLowerCase()}`, revision,
  kind: 'synthetic', knowledge: 'confirmed',
});

const taskDefaults = () => ({
  source_agent: 'architect', target_agent: 'developer', knowledge: 'tentative',
  synthetic: true, revision: 1, priority: 'normal',
  allowed_actions: ['read_fixture', 'inspect_metadata', 'draft_spec', 'simulate_handoff', 'validate_fixture'],
  blocked_actions: BLOCKED_ACTIONS.map(action => action.id),
  requested_action: 'simulate_handoff', attachments: [], evidence: [],
  acceptance_criteria: [], result: '', block_reason: '', review: reviewPending(),
  created_at: TASK_CREATED_AT, updated_at: SCENARIO_AT,
});

function createDemoApi(tasks) {
  const priceSource = 'Вымышленная тарифная карточка публичного демо. Все ставки условны; 2030-01-15 — дата сценария, не проверка цен реального провайдера.';
  const models = [
    createModel({
      model_id: 'DEMO-LOGIC', name: 'DEMO Logic · синтетическая модель',
      provider: 'Вымышленный провайдер DEMO; не подключён', knowledge: 'tentative', synthetic: true,
      input_per_million: 10, cached_input_per_million: 2, output_per_million: 20,
      price_source: priceSource, price_checked_at: SCENARIO_AT,
    }),
    createModel({
      model_id: 'DEMO-WRITER', name: 'DEMO Writer · синтетическая модель',
      provider: 'Вымышленный провайдер DEMO; не подключён', knowledge: 'tentative', synthetic: true,
      input_per_million: 4, cached_input_per_million: 1, output_per_million: 8,
      price_source: priceSource, price_checked_at: SCENARIO_AT,
    }),
  ];
  const definitions = [
    ['DEMO-USAGE-001', 'HND-001', 'DEMO-LOGIC', 12000000, 8000000, 2000000, 16, '08:25:00'],
    ['DEMO-USAGE-002', 'HND-002', 'DEMO-LOGIC', 8000000, 6000000, 1000000, 12, '08:45:00'],
    ['DEMO-USAGE-003', 'HND-004', 'DEMO-LOGIC', 15000000, 10000000, 2500000, 18, '09:35:00'],
    ['DEMO-USAGE-004', 'HND-007', 'DEMO-WRITER', 5000000, 3000000, 1500000, 10, '10:05:00'],
    ['DEMO-USAGE-005', 'HND-008', 'DEMO-WRITER', 9000000, 6000000, 3000000, 20, '11:00:00'],
    ['DEMO-USAGE-006', 'HND-005', 'DEMO-LOGIC', 6000000, 4000000, 800000, 8, '11:15:00'],
    ['DEMO-USAGE-007', 'HND-003', 'DEMO-WRITER', 2500000, 1500000, 400000, 4, '11:30:00'],
    ['DEMO-USAGE-008', 'HND-006', 'DEMO-LOGIC', 4000000, 2500000, 600000, 5, '11:45:00'],
  ];
  const usage = definitions.map(([usage_id, task_id, model_id, input_tokens, cached_input_tokens, output_tokens, calls, time]) => {
    const model = models.find(item => item.model_id === model_id);
    const task = tasks.find(item => item.task_id === task_id);
    return createUsage({
      usage_id, task_id, model_id, agent_id: task.target_agent,
      input_tokens, cached_input_tokens, output_tokens, calls, kind: 'synthetic', knowledge: 'tentative',
      source: 'Синтетическая запись публичного сценария: все токены, число вызовов и суммы вымышлены. real_billed=false; реальные API-вызовы и списания отсутствуют. Это не доказательство выполнения задачи.',
      at: `2030-01-15T${time}Z`, recorded_at: SCENARIO_AT,
      pricing_snapshot: {
        input_per_million: model.input_per_million,
        cached_input_per_million: model.cached_input_per_million,
        output_per_million: model.output_per_million,
        currency: 'USD', source: priceSource, knowledge: 'tentative',
      },
    });
  });
  const timers = [
    ['DEMO-TIMER-001', 'HND-001', '08:00:00', '08:25:00'],
    ['DEMO-TIMER-002', 'HND-002', '08:30:00', '08:45:00'],
    ['DEMO-TIMER-003', 'HND-004', '09:00:00', '09:35:00'],
    ['DEMO-TIMER-004', 'HND-007', '09:45:00', '10:05:00'],
    ['DEMO-TIMER-005', 'HND-008', '10:15:00', '11:00:00'],
  ].map(([timer_id, task_id, start, stop]) => {
    const started_at = `2030-01-15T${start}Z`;
    const stopped_at = `2030-01-15T${stop}Z`;
    return { timer_id, task_id, started_at, stopped_at, elapsed_ms: Date.parse(stopped_at) - Date.parse(started_at) };
  });
  // Timers inherit their synthetic meaning from public_demo:true; no extra timer keys.
  return { schema_version: 1, budget_usd: 1000, models, usage, timers };
}

export function createInitialState() {
  const task = overrides => createTask({ ...taskDefaults(), ...overrides });
  const tasks = [
    task({
      task_id: 'HND-001', title: 'Контракт передачи задачи', status: 'review', priority: 'high',
      scope: 'Спроектировать карточку передачи для Hermes Core и AthenOS Preview. Описать стороны, границы действий, вложения, доказательства и критерии приёмки. Только синтетическая модель; реальный исполнитель не вызывается.',
      attachments: [{
        attachment_id: 'ATT-001', name: 'synthetic-contract.json',
        reference: 'fixture:contract-v1', sha256: 'a'.repeat(64), verification: 'synthetic',
      }],
      evidence: [fixtureEvidence('EVD-001', 'состав полей карточки задан в учебном образце; это не результат работы реального агента.')],
      acceptance_criteria: [
        criterion('AC-001', 'Указаны task_id, source_agent, target_agent и границы scope.', true, ['EVD-001']),
        criterion('AC-002', 'Все разрешения ограничены экспериментальным контуром.', true, ['EVD-001']),
        criterion('AC-003', 'Независимый синтетический проверяющий проверил текущую ревизию.', false),
      ],
      result: 'Демонстрационный контракт готов к обсуждению. Перенос в Hermes Core не выполнен. Учебный образец позволяет проверить полноту карточки; реальное ознакомление и приёмка Стражем не проверены.',
    }),
    task({
      task_id: 'HND-002', title: 'Матрица разрешений исполнителя', status: 'assigned', priority: 'high', knowledge: 'confirmed',
      scope: 'Спроектировать пересечение запрошенных действий со списком разрешённых действий эксперимента. Запретить расширение прав через текст задания или вложения. Не проверять реальные внешние аккаунты.',
      allowed_actions: ['read_fixture', 'inspect_metadata', 'validate_fixture'],
      requested_action: 'validate_fixture',
      acceptance_criteria: [
        criterion('AC-004', 'Неизвестное или запрещённое действие даёт FAIL.'),
        criterion('AC-005', 'Нельзя убрать обязательные запреты редактированием карточки.'),
      ],
    }),
    task({
      task_id: 'HND-003', title: 'Целостность и происхождение вложений', status: 'blocked', priority: 'high',
      scope: 'Описать проверку доступности и целостности предоставленного учебного образца. Не читать файлы по произвольным путям и не загружать URL автоматически.',
      attachments: [{ attachment_id: 'ATT-002', name: 'unverified-fixture.json', reference: 'fixture:missing-content', sha256: '', verification: 'unverified' }],
      block_reason: 'Синтетический отрицательный сценарий: содержимое вложения и его контрольная сумма не подтверждены. Требуется доступный учебный образец и отдельное доказательство проверки.',
      acceptance_criteria: [criterion('AC-006', 'Недоступное либо непроверенное вложение блокирует передачу.')],
    }),
    task({
      task_id: 'HND-004', title: 'Идемпотентность и контроль дублей', status: 'in_progress',
      scope: 'Смоделировать повтор одной передачи с тем же task_id и той же ревизией. Сохранить одну принятую передачу. Изменённое содержимое той же ревизии должно вызвать конфликт. Никаких сообщений агентам.',
      acceptance_criteria: [
        criterion('AC-007', 'Одинаковый повтор не создаёт вторую принятую передачу.'),
        criterion('AC-008', 'Изменение контрольного отпечатка при прежней ревизии даёт FAIL.'),
      ],
    }),
    task({
      task_id: 'HND-005', title: 'Совместимость учебной среды и исходных требований', status: 'inbox', knowledge: 'unknown',
      target_agent: 'compatibility_reviewer',
      scope: 'Подготовить план проверки гипотетического стенда DEMO-DEVICE по публичным требованиям INSTALL. Характеристики стенда вымышлены и не заданы; реальные компьютеры не исследуются. Никакой установки или изменения настроек.',
      acceptance_criteria: [
        criterion('AC-009', 'Перечислены характеристики и доказательства, необходимые для проверки гипотетического стенда.'),
        criterion('AC-010', 'Вывод о совместимости отделён от неизвестных данных и связан с публичной документацией.'),
      ],
    }),
    task({
      task_id: 'HND-006', title: 'Повторная передача после изменения границ задачи', status: 'blocked',
      scope: 'Спроектировать контролируемый повтор: новая ревизия, ссылка на предыдущую принятую передачу, явная причина и повторная проверка. Не повторять операцию при неизвестном исходе.',
      block_reason: 'В учебном сценарии отсутствуют ссылка на предыдущую передачу и обоснование повтора. Исход предшествующей операции не подтверждён; автоматический повтор запрещён.',
      acceptance_criteria: [
        criterion('AC-011', 'Повтор содержит priorAttemptId и причину.'),
        criterion('AC-012', 'Предыдущая запись сохранена; новая связана с ней в трассировке.'),
      ],
    }),
    task({
      task_id: 'HND-007', title: 'Пример полной синтетической приёмки', status: 'completed', knowledge: 'confirmed',
      scope: 'Учебный пример структуры завершённой задачи. Результат, доказательства и Страж здесь вымышлены. Эта карточка не доказывает выполнение работы реальными агентами.',
      evidence: [fixtureEvidence('EVD-007', 'учебный результат связан с текущей ревизией и критериями; реальная независимая аттестация не проводилась.')],
      acceptance_criteria: [
        criterion('AC-013', 'Учебный результат заполнен и имеет доказательства текущей ревизии.', true, ['EVD-007']),
        criterion('AC-014', 'Вымышленный проверяющий отличается от обеих сторон передачи.', true, ['EVD-007']),
      ],
      result: 'Только синтетический пример: заполненный образец карточки с моделируемой приёмкой. Фактическое выполнение и проверка реальным Стражем не подтверждены.',
      review: {
        reviewer_id: 'guardian', verdict: 'PASS', reviewed_revision: 1,
        evidence_ids: ['EVD-007'],
        note: 'Вымышленный вердикт для демонстрации схемы. Не является ответом или подписью реального Стража.',
        provenance: 'synthetic',
      },
    }),
    task({
      task_id: 'HND-008', title: 'Техническая спецификация эксперимента', status: 'inbox',
      target_agent: 'spec_author',
      scope: 'Собрать карточки, ограничения, источники, unknown, tentative, решения и критерии PASS/FAIL в черновик технической спецификации. Интеграции и инфраструктура остаются вне этапа.',
      allowed_actions: ['read_fixture', 'inspect_metadata', 'draft_spec'], requested_action: 'draft_spec',
      acceptance_criteria: [
        criterion('AC-015', 'Экспорт содержит schema_version, границы этапа и все записи.'),
        criterion('AC-016', 'Подтверждённые сведения (confirmed), неизвестные данные (unknown) и предположения (tentative) различимы в спецификации.'),
      ],
    }),
  ];

  const claims = [
    {
      claim_id: 'FACT-001', title: 'README описывает передачу с вложениями и собственными разрешениями исполнителя.',
      knowledge: 'confirmed', source: 'SRC-README · README / Working with agents', checked_at: SCENARIO_AT,
      implication: 'Подтверждено содержание документации. Реализация и безопасность механизма этим не аттестованы.',
      next_step: 'Использовать как исходное требование при проектировании контракта.', blocking: false, task_id: 'HND-001',
    },
    {
      claim_id: 'FACT-002', title: 'INSTALL указывает Apple Silicon, macOS 15+ и HTTPS-ретранслятор для интернет-доступа.',
      knowledge: 'confirmed', source: 'SRC-INSTALL · INSTALL / Mac; Phone access', checked_at: SCENARIO_AT,
      implication: 'Это публично описанные требования и схема, а не подтверждение совместимости какого-либо реального устройства или разрешение запускать relay.',
      next_step: 'Проверять совместимость устройства отдельно; relay не подключать.', blocking: false, task_id: 'HND-005',
    },
    {
      claim_id: 'FACT-003', title: 'В снимке Relay README описаны регистрации устройств и хеши токенов в SQLite.',
      knowledge: 'confirmed', source: `SRC-RELAY · снимок ${COMMIT}`, checked_at: SCENARIO_AT,
      implication: 'Подтверждено содержание закреплённого публичного снимка по ревизии кода. Актуальность текущего файла и безопасность хранения отдельно не подтверждены. Дата этой записи условна и относится к демо-сценарию.',
      next_step: 'При будущем исследовании проверить актуальную ревизию кода и отдельно проанализировать авторизацию и хранение.', blocking: false, task_id: '',
    },
    {
      claim_id: 'FACT-004', title: 'Публичное демо использует только вымышленные операционные данные и проверки без изменений реальных систем.',
      knowledge: 'confirmed', source: 'SRC-DEMO-RULES · правила синтетического публичного сценария', checked_at: SCENARIO_AT,
      implication: 'Все задачи, счётчики, тарифы, сессии и суммы являются синтетическими. Учебный бюджет 1000 USD не является разрешением на расходы, балансом или лимитом реального провайдера. API, сообщения, relay, интеграции и инфраструктурные действия отсутствуют.',
      next_step: 'Сохранять эту границу во всех карточках и экспортах.', blocking: false, task_id: '',
    },
    {
      claim_id: 'UNK-001', title: 'Совместимость условного стенда DEMO-DEVICE с исходными требованиями не проверена.',
      knowledge: 'unknown', source: 'Вымышленный сценарий совместимости; реальные устройства не исследовались.', checked_at: SCENARIO_AT,
      implication: 'Учебный стенд не представляет реальное устройство. Пример не подтверждает возможность установки приложения на какой-либо компьютер.',
      next_step: 'Составить перечень доказательств для отдельной проверки архитектуры процессора и ОС без выполнения установки.', blocking: true, task_id: 'HND-005',
    },
    {
      claim_id: 'UNK-002', title: 'Фактическое соблюдение разрешений в Hermes Core и ai-command-center не аттестовано.',
      knowledge: 'unknown', source: 'Описание в README не заменяет проверку кода и поведения.', checked_at: SCENARIO_AT,
      implication: 'PASS модели не подтверждает изоляцию реального исполнителя.',
      next_step: 'Подготовить отдельный план проверки запрета действий по умолчанию и обхода границ задачи на изолированных учебных образцах.', blocking: true, task_id: 'HND-002',
    },
    {
      claim_id: 'UNK-003', title: 'Личность и независимая реальная проверка Стража не подтверждены.',
      knowledge: 'unknown', source: 'Нет отдельного аутентифицированного ответа Стража по текущим ревизиям.', checked_at: SCENARIO_AT,
      implication: 'Имя guardian и синтетический PASS не означают ознакомление, согласие или подпись реального агента.',
      next_step: 'Определить способ подтверждения источника вердикта и его привязки к ревизии до будущей интеграции.', blocking: true, task_id: 'HND-001',
    },
    {
      claim_id: 'UNK-004', title: 'Безопасность HTTPS-ретранслятора, регистрации устройств и SQLite отдельно не проверена.',
      knowledge: 'unknown', source: 'SRC-INSTALL; SRC-RELAY описывают схему, но не предоставляют независимую аттестацию.', checked_at: SCENARIO_AT,
      implication: 'Нельзя считать безопасными TLS, авторизацию, токены, резервное копирование и восстановление или границы доступа лишь по README.',
      next_step: 'Отдельное исследование совместимости и безопасности; на текущем этапе relay не запускать.', blocking: true, task_id: '',
    },
    {
      claim_id: 'UNK-005', title: 'Синхронизация реестра с Hermes Core и AthenOS Preview не реализована и не проверена.',
      knowledge: 'unknown', source: 'Реестр передачи хранится в браузере; отдельный серверный кабинет не синхронизирует его.', checked_at: SCENARIO_AT,
      implication: 'Нет подтверждения серверной долговечности, межустройственной синхронизации или доставки записи в другие системы.',
      next_step: 'Использовать экспорт как черновик спецификации; способ хранения и синхронизации проектировать отдельно.', blocking: true, task_id: 'HND-008',
    },
    {
      claim_id: 'TNT-001', title: 'task_id + revision предлагается использовать как ключ намеренной передачи.',
      knowledge: 'tentative', source: 'Проектное решение Handoff Lab; не спецификация исходного репозитория.', checked_at: SCENARIO_AT,
      implication: 'Дубликат сохраняет одну принятую передачу; изменение содержимого без новой ревизии блокируется.',
      next_step: 'Проверить синтетические повторы и конфликты; согласовать контракт перед реализацией.', blocking: false, task_id: 'HND-004',
    },
    {
      claim_id: 'TNT-002', title: 'При изменении существенных полей предлагается аннулировать прежнюю приёмку.',
      knowledge: 'tentative', source: 'Проектное правило синтетического демо; внедрение в реальную систему требует отдельного решения.', checked_at: SCENARIO_AT,
      implication: 'Проверка должна относиться к актуальной ревизии; прежний положительный результат не наследуется автоматически.',
      next_step: 'Проверить сценарий редактирования после PASS и обновить техническую спецификацию.', blocking: false, task_id: 'HND-001',
    },
    {
      claim_id: 'TNT-003', title: 'Продолжение эксперимента предлагается согласовывать по отдельным контрольным условиям.',
      knowledge: 'tentative', source: 'Проектное предложение для Hermes Core / AthenOS Preview.', checked_at: SCENARIO_AT,
      implication: 'Полнота карточки, синтетические тесты и независимая реальная приёмка являются разными результатами.',
      next_step: 'Согласовать перечень доказательств следующего этапа; не включать интеграции автоматически.', blocking: false, task_id: 'HND-008',
    },
  ];

  return {
    schema_version: 1, mode: 'design-only', public_demo: true, tasks,
    api: createDemoApi(tasks),
    events: tasks.map((item, index) => ({
      event_id: `SEED-${String(index + 1).padStart(3, '0')}`,
      task_id: item.task_id, at: SCENARIO_AT,
      type: item.status === 'blocked' ? 'block' : item.status === 'completed' ? 'status' : 'init',
      actor: 'synthetic', revision: 1,
      summary: item.status === 'completed'
        ? 'Предзаполнен вымышленный пример завершённой задачи; это не запись выполненной работы или реальной приёмки.'
        : item.status === 'blocked'
          ? `Предзаполнен отрицательный сценарий: ${item.block_reason}`
          : 'Предзаполнена демонстрационная карточка. Реальная передача и выполнение не производились.',
      changes: [],
    })),
    decisions: [
      {
        decision_id: 'DEC-001', at: SCENARIO_AT,
        title: 'Работать внутри контура проектирования',
        rationale: 'В публичном демо редактируются только локальные синтетические записи и проверяются учебные сценарии. Внешнее исполнение отсутствует по конструкции демо; вымышленные суммы не дают разрешения на расходы.',
        knowledge: 'confirmed', source: 'SRC-DEMO-RULES · публичный синтетический сценарий', task_id: '',
      },
      {
        decision_id: 'DEC-002', at: SCENARIO_AT,
        title: 'Разделить проверку карточки и независимую приёмку',
        rationale: 'Автоматический валидатор и набор тестов не подтверждают, что реальный Страж прочитал конкретную ревизию.',
        knowledge: 'tentative', source: 'Проектное решение Handoff Lab', task_id: 'HND-001',
      },
      {
        decision_id: 'DEC-003', at: SCENARIO_AT,
        title: 'Сохранять причину повтора и родительскую передачу',
        rationale: 'Новая ревизия и явное основание позволяют отличать намеренный повтор от дубля и сохранить трассировку.',
        knowledge: 'tentative', source: 'Проектное решение Handoff Lab', task_id: 'HND-006',
      },
    ],
    claims, handoffs: [], test_runs: [],
  };
}
