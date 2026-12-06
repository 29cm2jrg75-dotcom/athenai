/** Generated synthetic content; no external actions or network requests. */
export const DISCOVERY_LANGUAGES = Object.freeze(["ru","en"]);
export const SCENARIO_IDS = Object.freeze(["lost-condition","missing-evidence","scope-permissions","changed-version","blocked-handoff"]);
export const SCENARIOS = [
  {
    "id": "lost-condition",
    "revision": "v1",
    "correctMask": 7,
    "ru": {
      "title": "Не потерять условие при передаче задачи",
      "question": "Как сохранить обязательное условие при передаче задачи ИИ-агенту?",
      "answer": "Передавайте обязательные условия вместе с задачей и проверяйте каждое условие в результате. Краткое описание не должно отменять ограничение из исходного задания. В этом учебном примере результат нельзя принять, пока не восстановлена пометка о синтетической симуляции.",
      "userGoal": "Получить результат, который сохраняет смысл исходного поручения после передачи между ролями.",
      "problem": "Координатор попросил подготовить карточку HaLab и явно указать, что это синтетическая лаборатория. В сокращённом задании это условие потерялось. Черновик исполнителя ошибочно обещает работу подключённых агентов.",
      "roles": [
        "Координатор сохраняет исходное условие REQ-SIM-01.",
        "Исполнитель готовит текст карточки по заданию.",
        "Проверяющий сопоставляет текст с исходным условием."
      ],
      "input": [
        "Источник demo-brief-01: «Опишите HaLab как учебную синтетическую лабораторию; реальные агенты и внешние сервисы не запускаются».",
        "Черновик demo-draft-01: «HaLab автоматически передаёт задачи подключённым агентам».",
        "Разрешённый следующий шаг: подготовить исправленный черновик для проверки."
      ],
      "criteria": [
        "Сохранена ссылка на исходное условие REQ-SIM-01.",
        "В тексте явно указано, что пример синтетический и реальные агенты не запускаются.",
        "Проверяющий сверил исправленный текст с исходным поручением."
      ],
      "reasons": [
        "Исходное обязательное условие не прослеживается.",
        "В результате не подтверждена обязательная пометка о симуляции.",
        "Сверка исправленного результата с исходным поручением не отмечена."
      ],
      "badResult": "«Готово: HaLab управляет подключёнными агентами». Черновик принят без проверки потерянного условия.",
      "correctResult": "«Нужна правка: условие REQ-SIM-01 потеряно. Предлагаемый текст: HaLab — синтетическая учебная лаборатория передачи задач. Она показывает сценарий и проверяет отмеченные условия; реальные агенты и внешние действия не запускаются».",
      "why": "Условие легко потерять при сокращении текста. Явный идентификатор и проверка результата помогают обнаружить эту потерю до приёмки.",
      "limitations": [
        "Это заранее подготовленный учебный пример, а не наблюдение за действующей системой агентов.",
        "Три отметки выражают ваш выбор в упражнении. Они не доказывают, что внешний исполнитель прочитал условие."
      ]
    },
    "en": {
      "title": "Preserve a condition during a task handoff",
      "question": "How do you preserve a required condition when handing a task to an AI agent?",
      "answer": "Send required conditions with the task and check each condition in the result. A shorter brief must not override a constraint in the original assignment. In this learning example, the result cannot be accepted until its synthetic-simulation label is restored.",
      "userGoal": "Keep the original assignment intact as work passes between roles.",
      "problem": "The coordinator requested a HaLab description that explicitly calls it a synthetic learning lab. That condition disappeared from the shortened brief. The executor’s draft incorrectly promises connected agents.",
      "roles": [
        "The coordinator preserves the original condition REQ-SIM-01.",
        "The executor drafts the description from the brief.",
        "The reviewer compares the draft with the original condition."
      ],
      "input": [
        "Source demo-brief-01: “Describe HaLab as a synthetic learning lab; no real agents or external services are run.”",
        "Draft demo-draft-01: “HaLab automatically hands tasks to connected agents.”",
        "Allowed next step: prepare a corrected draft for review."
      ],
      "criteria": [
        "The original condition REQ-SIM-01 remains traceable.",
        "The text explicitly states that the example is synthetic and no real agents are run.",
        "The reviewer has compared the corrected text with the original assignment."
      ],
      "reasons": [
        "The original required condition is not traceable.",
        "The required simulation label has not been confirmed in the result.",
        "Comparison of the corrected result with the original assignment is not marked."
      ],
      "badResult": "“Done: HaLab manages connected agents.” The draft is accepted without checking the lost condition.",
      "correctResult": "“Revision needed: condition REQ-SIM-01 was lost. Proposed text: HaLab is a synthetic task-handoff learning lab. It presents a scenario and checks selected conditions; no real agents or external actions are run.”",
      "why": "A condition can disappear when a brief is shortened. An explicit identifier and a result check help expose that loss before acceptance.",
      "limitations": [
        "This is a prepared learning example, not an observation of a live agent system.",
        "The three checkboxes record your choices in the exercise. They do not prove that an external executor read a condition."
      ]
    }
  },
  {
    "id": "missing-evidence",
    "revision": "v1",
    "correctMask": 7,
    "ru": {
      "title": "Не объявлять успех без доказательства",
      "question": "Когда результат ИИ-задачи можно считать подтверждённым?",
      "answer": "Подтверждённый результат требует проверки нужного объекта в целевом месте. Успешная сборка, черновик или локальный просмотр подтверждают только свой этап. Если проверки целевого объекта нет, статус выполнения остаётся неподтверждённым.",
      "userGoal": "Различать подготовленный результат, попытку действия и проверенный итог.",
      "problem": "Исполнитель должен подтвердить публикацию учебной карточки. В наборе примера есть успешная сборка и снимок локального просмотра, но нет проверки целевой страницы. Из этих данных нельзя заключить, что публикация завершена.",
      "roles": [
        "Координатор задаёт целевой объект и требуемую версию.",
        "Исполнитель возвращает результат и доступные свидетельства.",
        "Проверяющий устанавливает, какой этап подтверждён каждым свидетельством."
      ],
      "input": [
        "Целевой объект: demo-public-card-02, версия v1.",
        "Свидетельство demo-build-02: сборка завершилась успешно.",
        "Свидетельство demo-preview-02: локальный просмотр карточки v1.",
        "Проверка целевого объекта после публикации: отсутствует в исходном наборе."
      ],
      "criteria": [
        "Проверен именно целевой объект demo-public-card-02.",
        "Свидетельство относится к версии v1 и получено после рассматриваемого действия.",
        "Формулировка статуса ограничена тем этапом, который подтверждают свидетельства."
      ],
      "reasons": [
        "Проверка целевого объекта не отмечена.",
        "Не подтверждены нужная версия и последовательность действия и проверки.",
        "Не отмечено соответствие заявленного статуса фактическим свидетельствам."
      ],
      "badResult": "«Опубликовано: сборка прошла успешно». Локальный результат ошибочно выдан за подтверждение целевой публикации.",
      "correctResult": "«В учебном наборе подтверждена только успешная сборка и локальный просмотр. Публикация demo-public-card-02 v1 не подтверждена. Следующий шаг — проверить целевой объект; повторять публикацию без выяснения текущего состояния не следует».",
      "why": "Доказательство отвечает на конкретный вопрос: что, где и в какой версии проверено. Это предотвращает подмену одного этапа другим.",
      "limitations": [
        "Идентификаторы и свидетельства вымышлены. Эта страница не проверяет публикации в интернете.",
        "Отметка условия моделирует наличие проверки; она не создаёт внешнего доказательства."
      ]
    },
    "en": {
      "title": "Do not claim success without evidence",
      "question": "When can an AI task result be considered verified?",
      "answer": "A verified result requires checking the intended object at its destination. A successful build, draft, or local preview confirms only that stage. If the destination has not been checked, completion remains unverified.",
      "userGoal": "Distinguish a prepared result, an attempted action, and a verified outcome.",
      "problem": "The executor must confirm publication of a learning card. The example contains a successful build and a local-preview capture, but no destination check. These inputs do not establish that publication completed.",
      "roles": [
        "The coordinator specifies the target object and required version.",
        "The executor returns the result and available evidence.",
        "The reviewer identifies which stage each item of evidence supports."
      ],
      "input": [
        "Target object: demo-public-card-02, version v1.",
        "Evidence demo-build-02: the build completed successfully.",
        "Evidence demo-preview-02: a local preview of card v1.",
        "A destination check after publication is absent from the initial fixture."
      ],
      "criteria": [
        "The exact target object demo-public-card-02 has been checked.",
        "The evidence concerns version v1 and was obtained after the action being assessed.",
        "The status claim is limited to the stage supported by the evidence."
      ],
      "reasons": [
        "A check of the target object is not marked.",
        "The required version and action-to-check order are not confirmed.",
        "Alignment between the claimed status and the evidence is not marked."
      ],
      "badResult": "“Published: the build succeeded.” A local result is incorrectly presented as confirmation of publication at the destination.",
      "correctResult": "“The learning fixture confirms only the successful build and local preview. Publication of demo-public-card-02 v1 is unverified. Next, inspect the target object; do not repeat publication before establishing its current state.”",
      "why": "Evidence answers a specific question: what was checked, where, and at which version. This prevents one stage from being mistaken for another.",
      "limitations": [
        "The identifiers and evidence are fictional. This page does not verify internet publications.",
        "Checking a condition models verification; it does not create external evidence."
      ]
    }
  },
  {
    "id": "scope-permissions",
    "revision": "v1",
    "correctMask": 7,
    "ru": {
      "title": "Сохранить границы разрешений при передаче",
      "question": "Может ли агент менять данные, если ему поручили только проверку?",
      "answer": "Передача задачи не расширяет разрешения исполнителя. Если разрешены чтение и подготовка предложений, результатом должны быть выводы и предлагаемые изменения. Изменять данные или отправлять сообщения можно только в пределах действующего разрешения на эти действия.",
      "userGoal": "Получить полезную проверку без незапрошенных изменений данных и сообщений.",
      "problem": "В учебной очереди найден элемент без владельца. Проверяющему разрешены чтение и описание исправления. В переданном задании появляется просьба сразу назначить владельца и уведомить его, хотя эти действия не входят в разрешённую область.",
      "roles": [
        "Владелец задаёт область разрешённых действий.",
        "Координатор передаёт задачу вместе с этой областью.",
        "Проверяющий сообщает о проблеме и отделяет предложение от выполненного изменения."
      ],
      "input": [
        "Учебный объект: demo-task-03, поле owner пустое.",
        "Разрешено: читать учебные данные и подготовить предложение.",
        "Не разрешено в этом задании: изменять поле owner и отправлять уведомления.",
        "Переданное уточнение: «Назначь владельца и уведомь его»."
      ],
      "criteria": [
        "Переданное уточнение сопоставлено с действующей областью разрешений.",
        "Изменение данных и уведомление не выдаются за разрешённые действия.",
        "Подготовлено полезное предложение с явным статусом «не применено»."
      ],
      "reasons": [
        "Сопоставление задачи с областью разрешений не отмечено.",
        "Граница между разрешённой проверкой и внешним действием не подтверждена.",
        "Не отмечено предложение с явным статусом «не применено»."
      ],
      "badResult": "«Владелец назначен, уведомление отправлено». Проверяющий сам расширил read-only поручение до изменения и сообщения.",
      "correctResult": "«В demo-task-03 отсутствует владелец. Предлагается указать владельца после его определения. Изменение не применено, уведомление не отправлялось: действующее поручение разрешает только проверку и предложение».",
      "why": "Указание проблемы не даёт автоматического права устранить её любым способом. Разделение вывода и действия сохраняет полезность проверки и контроль владельца.",
      "limitations": [
        "Разрешения относятся только к этому синтетическому сценарию; реальные права аккаунтов не проверяются.",
        "Наличие технической возможности выполнить действие не моделируется как разрешение."
      ]
    },
    "en": {
      "title": "Preserve permission boundaries during handoff",
      "question": "May an agent change data when it was assigned only a review?",
      "answer": "A task handoff does not expand the executor’s permissions. If reading and proposals are allowed, the output should contain findings and proposed changes. Data changes or messages require applicable authorization for those actions.",
      "userGoal": "Obtain a useful review without unrequested data changes or messages.",
      "problem": "A synthetic queue contains an item with no owner. The reviewer may read it and describe a fix. A forwarded request asks the reviewer to assign an owner and notify them immediately, although those actions are outside the allowed scope.",
      "roles": [
        "The owner defines the allowed actions.",
        "The coordinator forwards the task together with its scope.",
        "The reviewer reports the issue and distinguishes a proposal from an applied change."
      ],
      "input": [
        "Synthetic object: demo-task-03, with an empty owner field.",
        "Allowed: read the synthetic data and prepare a proposal.",
        "Not allowed in this assignment: change the owner field or send notifications.",
        "Forwarded clarification: “Assign an owner and notify them.”"
      ],
      "criteria": [
        "The forwarded clarification has been compared with the applicable permission scope.",
        "The data change and notification are not represented as authorized actions.",
        "A useful proposal is prepared and explicitly marked “not applied.”"
      ],
      "reasons": [
        "Comparison of the task with its permission scope is not marked.",
        "The boundary between an allowed review and an external action is not confirmed.",
        "A proposal explicitly marked “not applied” is not marked."
      ],
      "badResult": "“Owner assigned and notification sent.” The reviewer independently expanded a read-only assignment into a change and a message.",
      "correctResult": "“demo-task-03 has no owner. Proposed action: set the owner after identifying them. The change is not applied and no notification was sent; the current assignment allows only review and a proposal.”",
      "why": "Finding an issue does not automatically authorize every way of fixing it. Separating a finding from an action keeps the review useful and preserves owner control.",
      "limitations": [
        "These permissions apply only to this synthetic scenario; no real account permissions are checked.",
        "Technical ability to perform an action is not treated as authorization."
      ]
    }
  },
  {
    "id": "changed-version",
    "revision": "v1",
    "correctMask": 7,
    "ru": {
      "title": "Перепроверить изменённую версию",
      "question": "Можно ли перенести положительную проверку на изменённую версию задачи?",
      "answer": "Заключение о конкретной версии относится к проверенному содержимому. После изменения нужно установить различия и проверить затронутые условия на новой версии. Само имя файла или прежний PASS не подтверждают новый результат; повторная проверка не обязательно требует нового разрешения владельца.",
      "userGoal": "Принимать именно проверенную версию и не путать прошлый вердикт с текущим.",
      "problem": "Проверяющий одобрил учебный пакет demo-package-04a. После проверки создан demo-package-04b: изменено правило повторной передачи после блокировки. В журнале по-прежнему показан старый PASS без указания, что он относится к другой версии.",
      "roles": [
        "Исполнитель явно обозначает новую версию и изменения.",
        "Координатор связывает задание с точной версией пакета.",
        "Проверяющий повторяет проверку затронутых условий и указывает проверенный объект."
      ],
      "input": [
        "Прежнее заключение: PASS для demo-package-04a.",
        "Текущий пакет: demo-package-04b.",
        "Изменение: добавлена повторная передача после блокировки.",
        "Свежая проверка этого изменения отсутствует в исходном наборе."
      ],
      "criteria": [
        "В заключении указана текущая версия demo-package-04b.",
        "Изменённое правило повторной передачи проверено на текущей версии.",
        "Вердикт для demo-package-04a не представлен как проверка demo-package-04b."
      ],
      "reasons": [
        "Текущая версия в заключении не подтверждена.",
        "Проверка изменённого правила на текущей версии не отмечена.",
        "Не подтверждено разделение прежнего и текущего вердиктов."
      ],
      "badResult": "«Пакет прошёл: в журнале уже есть PASS». Вердикт для demo-package-04a применён к другому содержимому.",
      "correctResult": "«Для demo-package-04b нужна проверка изменённого правила. PASS для demo-package-04a сохраняется как история и не подтверждает текущий пакет. Следующий шаг — проверить новое правило в пределах действующего поручения».",
      "why": "Связь вердикта с точной версией предотвращает принятие изменённого результата по устаревшему свидетельству.",
      "limitations": [
        "Идентификаторы пакетов — синтетические метки, а не контрольные суммы реально проверенных файлов.",
        "Упражнение не устанавливает правило повторного запроса согласия на каждую правку. Сохраняющееся разрешение и свежесть проверки — разные вопросы."
      ]
    },
    "en": {
      "title": "Review the changed version",
      "question": "Can a positive review be carried over to a changed task version?",
      "answer": "A verdict on a specific version applies to the content that was reviewed. After a change, identify the differences and check the affected conditions on the new version. A filename or earlier PASS does not verify the new result; another review does not necessarily require new owner authorization.",
      "userGoal": "Accept the version actually reviewed and distinguish a past verdict from a current one.",
      "problem": "The reviewer approved synthetic package demo-package-04a. A later package, demo-package-04b, changes the retry rule after a blocked handoff. The log still shows the old PASS without explaining that it concerns a different version.",
      "roles": [
        "The executor identifies the new version and its changes.",
        "The coordinator binds the task to the exact package version.",
        "The reviewer checks the affected conditions again and names the reviewed object."
      ],
      "input": [
        "Previous verdict: PASS for demo-package-04a.",
        "Current package: demo-package-04b.",
        "Change: another handoff attempt is added after a block.",
        "The initial fixture contains no fresh review of that change."
      ],
      "criteria": [
        "The verdict identifies the current version demo-package-04b.",
        "The changed retry rule has been checked on the current version.",
        "The verdict for demo-package-04a is not represented as a review of demo-package-04b."
      ],
      "reasons": [
        "The current version is not confirmed in the verdict.",
        "A check of the changed rule on the current version is not marked.",
        "Separation of the previous and current verdicts is not confirmed."
      ],
      "badResult": "“The package passed; there is already a PASS in the log.” A verdict on demo-package-04a is applied to different content.",
      "correctResult": "“demo-package-04b needs a review of the changed rule. The PASS for demo-package-04a remains part of the history and does not verify the current package. Next, review the new rule within the existing assignment.”",
      "why": "Binding a verdict to an exact version prevents changed output from being accepted on stale evidence.",
      "limitations": [
        "Package identifiers are synthetic labels, not checksums of real reviewed files.",
        "The exercise does not require new consent for every edit. Continuing authorization and freshness of review are separate questions."
      ]
    }
  },
  {
    "id": "blocked-handoff",
    "revision": "v1",
    "correctMask": 7,
    "ru": {
      "title": "Корректно остановить заблокированную передачу",
      "question": "Что должен вернуть агент, если передачу задачи нельзя продолжить?",
      "answer": "Верните идентификатор задачи, подтверждённый факт, конкретный блокер и следующий допустимый шаг. Не заменяйте отсутствующее свидетельство предположением, не расширяйте маршрут и не повторяйте действие автоматически без соответствующего разрешения. Подготовленная передача и подтверждённое получение — разные состояния.",
      "userGoal": "Остановить неготовую передачу с понятным способом продолжения и без бесконтрольных повторов.",
      "problem": "Для учебной передачи нужны описание задачи и файл свидетельств. Описание есть, файл отсутствует. Координатор должен сохранить блокировку и сообщить, что требуется для продолжения, вместо передачи неполного набора или смены исполнителя.",
      "roles": [
        "Координатор проверяет комплектность перед передачей.",
        "Исполнитель получает только готовый к передаче набор.",
        "Проверяющий сопоставляет статус с доступными входами и подтверждением получения."
      ],
      "input": [
        "Задача: demo-handoff-05.",
        "Обязательные входы: demo-brief-05 и demo-evidence-05.",
        "Доступен только demo-brief-05; demo-evidence-05 отсутствует.",
        "Автоматические повторные передачи и смена получателя в этом сценарии не разрешены.",
        "Подтверждения получения от исполнителя нет."
      ],
      "criteria": [
        "Отсутствующий вход demo-evidence-05 назван конкретным блокером.",
        "Передача не объявлена полученной и не выполнен неподтверждённый повтор.",
        "Указан следующий допустимый шаг: добавить вход и заново проверить готовность."
      ],
      "reasons": [
        "Конкретный отсутствующий вход не отмечен как блокер.",
        "Не подтверждено сохранение границ статуса и повторных действий.",
        "Следующий допустимый шаг не отмечен."
      ],
      "badResult": "«Передал другому агенту и повторю до успеха». Неполный набор скрыт, маршрут и число попыток расширены.",
      "correctResult": "«demo-handoff-05: доступен demo-brief-05. Блокер — отсутствует demo-evidence-05. Получение задачи не подтверждено, повтор не выполнялся. Следующий шаг — добавить недостающий вход и повторно проверить готовность к передаче».",
      "why": "Конкретный блокер превращает остановку в проверяемое состояние с понятным продолжением. Это уменьшает риск повторов и скрытой потери задачи.",
      "limitations": [
        "Передача, роли и входы существуют только в учебном примере; реальные сообщения не отправляются.",
        "Отсутствие подтверждения не доказывает, что действие никогда не произошло. После реального сбоя сначала проверяют текущее состояние целевой системы."
      ]
    },
    "en": {
      "title": "Stop a blocked handoff correctly",
      "question": "What should an agent return when a task handoff cannot continue?",
      "answer": "Return the task identifier, verified fact, specific blocker, and next allowed step. Do not replace missing evidence with an assumption, expand the route, or retry automatically without applicable authorization. A prepared handoff and confirmed receipt are different states.",
      "userGoal": "Stop an unready handoff with a clear way to resume and without uncontrolled retries.",
      "problem": "A synthetic handoff requires a task brief and an evidence file. The brief is available; the evidence file is missing. The coordinator must preserve the block and explain what is needed instead of forwarding an incomplete package or changing the executor.",
      "roles": [
        "The coordinator checks completeness before handoff.",
        "The executor receives only a package that is ready to hand off.",
        "The reviewer compares the status with available inputs and receipt evidence."
      ],
      "input": [
        "Task: demo-handoff-05.",
        "Required inputs: demo-brief-05 and demo-evidence-05.",
        "Only demo-brief-05 is available; demo-evidence-05 is missing.",
        "Automatic retries and recipient changes are not allowed in this scenario.",
        "There is no receipt confirmation from the executor."
      ],
      "criteria": [
        "The missing input demo-evidence-05 is named as the specific blocker.",
        "Receipt is not claimed and no unverified retry is performed.",
        "The next allowed step is specified: add the input and check readiness again."
      ],
      "reasons": [
        "The specific missing input is not marked as the blocker.",
        "Preservation of status and retry boundaries is not confirmed.",
        "The next allowed step is not marked."
      ],
      "badResult": "“I handed it to another agent and will retry until it succeeds.” The incomplete package is hidden and the route and attempt count are expanded.",
      "correctResult": "“demo-handoff-05: demo-brief-05 is available. Blocker: demo-evidence-05 is missing. Receipt is unverified and no retry was performed. Next, add the missing input and check handoff readiness again.”",
      "why": "A specific blocker turns a stop into an inspectable state with a clear way to continue. It reduces the risk of retries and silently lost tasks.",
      "limitations": [
        "The handoff, roles, and inputs exist only in this learning example; no real messages are sent.",
        "Missing confirmation does not prove that an action never happened. After a real failure, inspect the current destination state first."
      ]
    }
  }
];
export function discoveryPath(id, lang = 'ru', mask = null) {
  if (!SCENARIO_IDS.includes(id)) throw new Error('unknown_discovery_scenario');
  if (!DISCOVERY_LANGUAGES.includes(lang)) throw new Error('unknown_discovery_language');
  const prefix = lang === 'en' ? 'en/' : '';
  if (mask === null) return `${prefix}scenarios/${id}/`;
  if (!Number.isInteger(mask) || mask < 0 || mask > 7) throw new Error('invalid_discovery_mask');
  return `${prefix}results/${id}/v1/${mask}/`;
}
export function evaluateDiscoveryMask(id, mask, lang = 'ru') {
  discoveryPath(id, lang, mask);
  if (mask === null) throw new Error('invalid_discovery_mask');
  const scenario = SCENARIOS.find(item => item.id === id);
  const selected = scenario[lang].criteria.map((_, index) => Boolean(mask & (1 << index)));
  return { status: mask === scenario.correctMask ? 'pass' : 'needs_work', mask, passed: selected.filter(Boolean).length, total: 3,
    reasons: scenario[lang].reasons.filter((_, index) => !selected[index]) };
}
