import { inspectMissionTask, evaluateDecision, createBaseline, compareBaseline, createCapsule, inspectCapsule, MISSION_LIMITS } from './mission.mjs';
import { inspectGuardianTask } from './guardian.mjs';
import { translateText as t, localizeTree, agentLabel, formatTaskHeader } from './i18n.mjs';

const BASELINE_KEY = 'athenos.handoff.baselines.v1';
const SCENARIOS = [
  ['unchanged', 'Без изменений'],
  ['remove_evidence', 'Убрать доказательства'],
  ['self_review', 'Самопроверка исполнителя'],
  ['prohibited_action', 'Запросить запрещённое действие'],
  ['advance_revision', 'Повысить ревизию без новой проверки'],
];

/** Local UI. No fetch, provider key, task mutation or implicit import. */
export function createMissionControl({ getState, esc, icon, renderMain, openTask, openGuardian, notify }) {
  let focusId = '', feature = 'decision', scenario = 'unchanged', activeRole = 'source';
  let capsuleResult = null, capsuleBusy = false, epoch = 0;
  const dialog = document.createElement('dialog');
  dialog.id = 'mission-dialog'; dialog.className = 'task-dialog mission-dialog';
  dialog.setAttribute('aria-labelledby', 'mission-title');
  document.body.appendChild(dialog);
  dialog.addEventListener('close', () => { epoch += 1; capsuleBusy = false; });
  const text = value => esc(t(value));
  const mark = value => `<span class="badge ${value === 'PASS' ? 'pass' : value === 'FAIL' ? 'fail' : 'unknown'}"${value === 'SYNTHETIC' ? '' : ' translate="no"'}>${value === 'SYNTHETIC' ? text(value) : esc(value)}</span>`;
  const task = () => { const tasks = getState().tasks; return tasks.find(item => item.task_id === focusId) || tasks.find(item => item.status === 'review') || tasks[0]; };
  const note = value => `<p class="mission-note">${text(value)}</p>`;
  const button = (action, label, glyph = 'chevron', kind = 'secondary') => `<button class="button ${kind}" data-action="${action}">${icon(glyph)}${text(label)}</button>`;
  const errorLabels = { integrity_mismatch: 'Контрольная сумма не совпала: содержимое изменено.', checks_mismatch: 'Сохранённые результаты не совпали с пересчётом.' };
  const failure = result => `<div class="callout warning" role="alert">${icon('alert')}<div><strong>${text('Проверка не завершена')}</strong>${(result?.errors || [{ code: 'UNAVAILABLE', path: '' }]).map(error => `<p>${errorLabels[error.code] ? text(errorLabels[error.code]) : ''}<br><code>${esc(error.code)} ${esc(error.path)}</code></p>`).join('')}</div></div>`;

  function readBaseline() {
    const current = task(); if (!current) return null;
    try {
      const raw = localStorage.getItem(BASELINE_KEY);
      if (!raw) return null;
      if (raw.length > 500000) return { invalid: true };
      const entries = JSON.parse(raw);
      if (!Array.isArray(entries) || entries.length > 10) return { invalid: true };
      return entries.find(entry => entry?.task?.task_id === current.task_id) || null;
    } catch { return { invalid: true }; }
  }

  function inspectionCard(inspection, heading) {
    if (!inspection) return '';
    return `<section class="mission-result"><h3>${text(heading)}</h3><code class="mission-result-id" data-no-i18n>${esc(inspection.task_id)} · r${esc(inspection.revision)}</code><div class="mission-verdict-row"><span>${text('Контракт')}</span>${mark(inspection.packet_verdict)}</div><div class="mission-verdict-row"><span>${text('Условия завершения')}</span>${inspection.completion_applicable ? mark(inspection.completion_verdict) : `<span class="muted">${text('Рано оценивать')}</span>`}</div><div class="mission-verdict-row"><span>${text('Контекст проверки')}</span>${mark(inspection.context_valid ? 'PASS' : 'FAIL')}</div><div class="mission-verdict-row"><span>${text('Независимость реального Стража')}</span>${mark('UNKNOWN')}</div></section>`;
  }

  function checksFor(current) {
    const report = inspectGuardianTask(current, { tasks: getState().tasks, handoffs: getState().handoffs });
    return report.checks.map(check => `<div class="mission-check"><span class="${check.pass ? 'green' : 'amber'}">${icon(check.pass ? 'check' : 'lock')}</span><div><strong>${text(check.label)}</strong><p>${text(check.detail)}</p></div>${mark(check.pass ? 'PASS' : 'FAIL')}</div>`).join('');
  }

  function changesTable(changes = []) {
    if (!changes.length) return note('Без изменений');
    const value = input => { const raw = typeof input === 'string' ? input : JSON.stringify(input); return esc((raw ?? '—').slice(0, 1200)); };
    return `<div class="table-wrap mission-diff"><table><thead><tr><th>${text('Поле')}</th><th>${text('До')}</th><th>${text('После')}</th></tr></thead><tbody>${changes.slice(0, 100).map(change => `<tr><td><code>${esc(change.path)}</code></td><td data-no-i18n>${value(change.before)}</td><td data-no-i18n>${value(change.after)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  function roleContent(current) {
    const labels = { source: 'Источник', executor: 'Исполнитель', guardian: 'Страж' };
    const roleId = activeRole === 'source' ? current.source_agent : activeRole === 'executor' ? current.target_agent : current.review?.reviewer_id || 'guardian';
    const responsibilities = {
      source: 'Определяет область задачи, допустимые действия и критерии приёмки. Не подтверждает исполнение собственной передачей.',
      executor: 'Работает только в пределах разрешений. Передаёт результат и доказательства; не принимает собственную работу.',
      guardian: 'Проверяет текущую ревизию, доказательства и разделение ролей. В демо это вычисляемые правила, а не аутентифицированный независимый агент.',
    };
    const related = getState().tasks.filter(item => activeRole === 'source' ? item.source_agent === roleId : activeRole === 'executor' ? item.target_agent === roleId : item.review?.reviewer_id === roleId);
    return `<div class="mission-role-head"><span class="mission-role-emblem">${icon(activeRole === 'guardian' ? 'shield' : 'activity')}</span><div><h3>${text(labels[activeRole])}</h3><code data-no-i18n>${esc(roleId)}</code></div>${mark('SYNTHETIC')}</div><p class="mission-lead">${text(responsibilities[activeRole])}</p><div class="mission-permissions"><div><h3>${text('Разрешённые действия')}</h3>${current.allowed_actions.map(action => `<code>${esc(action)}</code>`).join('')}</div><div><h3>${text('Обязательные запреты')}</h3>${current.blocked_actions.map(action => `<code>${esc(action)}</code>`).join('')}</div></div><h3 class="mt">${text('Связанные карточки')}</h3><div class="mission-related">${related.map(item => `<button data-action="mission-task" data-id="${esc(item.task_id)}"><code>${esc(item.task_id)}</code><span data-no-i18n>${esc(item.title)}</span>${icon('chevron')}</button>`).join('') || note('Связанных карточек пока нет.')}</div>${note('Названия ролей и их активность — синтетические данные. Личность и полномочия реального исполнителя не подтверждены.')}`;
  }

  function decisionContent(current) {
    const result = evaluateDecision(current, getState(), scenario);
    if (!result.ok) return failure(result);
    return `<p class="mission-lead">${text('Сравните последствия на копии карточки. Реестр, доказательства и разрешения не изменяются.')}</p><label class="field mission-field"><span>${text('Сценарий проверки')}</span><select id="mission-scenario">${SCENARIOS.map(([id, label]) => `<option value="${id}" ${scenario === id ? 'selected' : ''}>${text(label)}</option>`).join('')}</select></label><div class="mission-results">${inspectionCard(result.before, 'Текущая карточка')}${inspectionCard(result.after, 'Карточка в сценарии')}</div><h3 class="mt">${text('Изменения в копии')}</h3>${changesTable(result.changes)}<div class="mission-blocker-codes"><span>${text('Причины блокировки в сценарии')}</span>${result.after.blockers.map(item => `<code>${esc(item.id)}</code>`).join('') || `<strong>${text('Не обнаружены текущими правилами')}</strong>`}</div>${note('PASS относится к правилам модели. Сценарий не исполняет задачу и не создаёт недостающие доказательства.')}`;
  }

  function driftContent(current) {
    const baseline = readBaseline();
    const result = baseline ? compareBaseline(baseline, current, getState()) : null;
    return `<p class="mission-lead">${text('Сохраните базовую версию, затем сравните с ней карточку после редактирования.')}</p><div class="button-row">${button('mission-baseline-save', baseline ? 'Заменить базовую версию текущей' : 'Сохранить базовую версию', 'download', 'primary')}${button('mission-refresh', 'Сравнить снова', 'activity')}${button('mission-edit', 'Открыть карточку', 'edit')}</div>${!baseline ? `<div class="mission-empty">${icon('branch')}<h3>${text('Базовая версия ещё не выбрана')}</h3>${note('Снимок сохраняется в этом браузере отдельно от реестра. Доступно до десяти базовых версий.')}</div>` : !result.ok ? failure(result) : `<div class="mission-drift-status ${result.requires_recheck ? 'needs-review' : ''}"><span>${icon(result.requires_recheck ? 'alert' : 'check')}</span><div><h3>${text(result.requires_recheck ? 'Нужна новая проверка' : result.verdict === 'UNCHANGED' ? 'Поля совпадают с базовой версией' : 'Обнаружены изменения')}</h3><p>${text('Изменённые поля')}: <b>${result.changed_fields.length}</b> · <span>${text('Базовая ревизия')}</span>: <b data-no-i18n>${esc(baseline.task?.revision ?? '—')}</b></p></div></div>${changesTable(result.changes)}${result.stale?.reasons?.length ? `<div class="mission-blocker-codes"><span>${text('Причины повторной проверки')}</span>${result.stale.reasons.map(reason => `<code>${esc(reason)}</code>`).join('')}</div>` : ''}${inspectionCard(result.current, 'Текущие проверки')}`}${note('Базовый снимок можно изменить вне приложения. Совпадение полей не доказывает авторство или реальную приёмку.')}`;
  }

  function capsuleContent() {
    return `<p class="mission-lead">${text('Соберите карточку, контекст передачи и результаты правил в переносимый JSON. При загрузке правила вычисляются заново.')}</p><div class="button-row">${button('mission-capsule-download', capsuleBusy ? 'Подготовка…' : 'Скачать капсулу', 'download', 'primary')}${button('mission-capsule-upload', 'Загрузить и проверить', 'upload')}</div><input id="mission-capsule-input" type="file" accept="application/json,.json" hidden><div class="mission-capsule-note">${icon('lock')}<p>${text('Файл проверяется локально и не добавляется в реестр. Используйте только синтетические данные.')}</p></div><div role="status" aria-live="polite">${capsuleBusy ? note('Пересчитываем проверки и контрольную сумму…') : !capsuleResult ? `<div class="mission-empty">${icon('file')}<h3>${text('Воспроизводимый результат вместо доверия к метке')}</h3>${note('Целостность SHA-256 и совпадение проверок не подтверждают автора файла или независимость Стража.')}</div>` : !capsuleResult.ok ? failure(capsuleResult) : `<div class="mission-drift-status"><span>${icon('check')}</span><div><h3>${text('Целостность и пересчёт подтверждены')}</h3><p>${text('Результат правил совпал с капсулой. Подлинность автора остаётся UNKNOWN.')}</p></div></div>${inspectionCard(capsuleResult.inspection, 'Повторно вычисленный результат')}`}</div>${note('Пересчёт тем же движком — повторяемость проверки, а не независимый аудит. Внешние API и агентские действия не запускаются.')}`;
  }

  function renderDialog() {
    const current = task(); if (!current) return;
    const headings = { role: 'Паспорт роли', decision: 'Лаборатория решений', drift: 'Контроль изменений', capsule: 'Капсула проверки', passport: 'Паспорт передачи' };
    let body = feature === 'role' ? roleContent(current) : feature === 'decision' ? decisionContent(current) : feature === 'drift' ? driftContent(current) : feature === 'capsule' ? capsuleContent() : `${inspectionCard(inspectMissionTask(current, getState()).inspection, 'Текущая карточка')}<div class="mission-check-list">${checksFor(current)}</div>`;
    dialog.innerHTML = `<div class="dialog-top"><div><div class="eyebrow" data-no-i18n>${esc(formatTaskHeader(current.task_id, current.revision))}</div><h2 id="mission-title">${text(headings[feature])}</h2><p data-no-i18n>${esc(current.source_agent)} → ${esc(current.target_agent)}</p></div><button class="icon-button" data-action="mission-close" aria-label="${text('Закрыть')}">${icon('close')}</button></div><div class="mission-dialog-body">${body}</div><div class="dialog-actions">${button('mission-passport', 'Паспорт передачи', 'file')}${button('mission-guardian', 'Разбор Стража', 'shield')}${button('mission-close', 'Закрыть', 'close')}</div>`;
    localizeTree(dialog);
  }

  function open(next, role) {
    if (!task()) return;
    epoch += 1; capsuleBusy = false;
    if (next === 'capsule') capsuleResult = null;
    feature = next; if (role) activeRole = role;
    renderDialog(); if (!dialog.open) dialog.showModal();
  }

  function launchpad() {
    const current = task(); if (!current) return '';
    return `<section class="mission-launchpad" aria-label="${text('Инструменты проверки передачи')}"><div class="mission-section-head"><div><span class="section-overline">${text('ОТ ВОПРОСА К ДОКАЗАТЕЛЬСТВУ')}</span><h2>${text('Три способа проверить решение')}</h2></div><span class="mission-context" data-no-i18n>${esc(current.task_id)} · r${current.revision}</span></div><div class="mission-tools">${[['decision', '01', 'branch', 'Лаборатория решений', 'Что изменится, если убрать доказательства или нарушить границы?', 'Сравнить сценарии'], ['drift', '02', 'activity', 'Контроль изменений', 'Какие правки требуют новой проверки текущей карточки?', 'Сравнить версии'], ['capsule', '03', 'file', 'Капсула проверки', 'Можно ли воспроизвести результат из переносимого пакета?', 'Проверить капсулу']].map(([id, number, glyph, title, description, cta]) => `<button class="mission-tool mission-tool-${id}" data-action="mission-open" data-feature="${id}"><div class="mission-tool-top"><span class="mission-tool-icon">${icon(glyph)}</span><code>${number}</code></div><h3>${text(title)}</h3><p>${text(description)}</p><span class="mission-tool-cta">${text(cta)}${icon('chevron')}</span></button>`).join('')}</div></section>`;
  }

  async function saveBaseline() {
    const currentId = task()?.task_id, requestEpoch = epoch;
    const active = () => requestEpoch === epoch && dialog.open && feature === 'drift' && task()?.task_id === currentId;
    try {
      if (typeof globalThis.navigator?.locks?.request !== 'function') throw new Error('BASELINE_LOCK_UNAVAILABLE');
      const saved = await navigator.locks.request(BASELINE_KEY, { mode: 'exclusive', ifAvailable: true }, lock => {
        if (!lock) throw new Error('BASELINE_LOCK_BUSY');
        if (!active()) return false;
        const current = task(), result = createBaseline(current);
        if (!result.ok) throw new Error('BASELINE_INVALID');
        const raw = localStorage.getItem(BASELINE_KEY);
        if ((raw?.length || 0) > 500000) throw new Error('BASELINE_STORAGE_LIMIT');
        let entries = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(entries) || entries.length > 10) throw new Error('BASELINE_STORAGE_INVALID');
        const exists = entries.some(entry => entry?.task?.task_id === current.task_id);
        if (!exists && entries.length >= 10) throw new Error('BASELINE_STORAGE_LIMIT');
        entries = entries.filter(entry => entry?.task?.task_id !== current.task_id);
        entries.push(result.baseline);
        const next = JSON.stringify(entries); if (next.length > 500000) throw new Error('BASELINE_STORAGE_LIMIT');
        if (!active()) return false;
        localStorage.setItem(BASELINE_KEY, next);
        if (localStorage.getItem(BASELINE_KEY) !== next) throw new Error('BASELINE_READBACK_MISMATCH');
        return true;
      });
      if (saved && active()) { notify(t('Базовая версия сохранена и перечитана.')); renderDialog(); }
    } catch { if (active()) notify(t('Базовую версию не удалось сохранить. Проверьте доступность локального хранения.'), true); }
  }

  async function exportCapsule() {
    if (capsuleBusy) return;
    const current = task(), requestEpoch = ++epoch;
    const active = () => requestEpoch === epoch && dialog.open && feature === 'capsule' && task()?.task_id === current.task_id;
    capsuleBusy = true; renderDialog();
    try {
      const result = await createCapsule(current, getState());
      if (!active()) return;
      const verified = result.ok ? await inspectCapsule(result.capsule) : result;
      if (!active()) return;
      capsuleResult = verified;
      if (capsuleResult.ok) {
        const url = URL.createObjectURL(new Blob([result.json], { type: 'application/json' }));
        const a = document.createElement('a'); a.href = url; a.download = 'AthenOS_Verification_Capsule.json'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        notify(t('Капсула подготовлена; браузеру передан запрос на скачивание.'));
      }
    } catch { if (active()) capsuleResult = { ok: false, errors: [{ code: 'CAPSULE_UNAVAILABLE', path: '' }] }; }
    finally { if (active()) { capsuleBusy = false; renderDialog(); } }
  }

  async function importCapsule(file) {
    if (!file || capsuleBusy) return;
    const currentId = task()?.task_id, requestEpoch = ++epoch;
    const active = () => requestEpoch === epoch && dialog.open && feature === 'capsule' && task()?.task_id === currentId;
    capsuleBusy = true; renderDialog();
    try {
      const limit = MISSION_LIMITS.document_bytes;
      if (!/\.json$/i.test(file.name) || file.size > limit || file.size === 0) capsuleResult = { ok: false, errors: [{ code: 'CAPSULE_FILE_LIMIT_OR_TYPE', path: '' }] };
      else { const raw = await file.text(); if (!active()) return; const verified = await inspectCapsule(raw); if (!active()) return; capsuleResult = verified; }
    } catch { if (active()) capsuleResult = { ok: false, errors: [{ code: 'CAPSULE_READ_FAILED', path: '' }] }; }
    finally { if (active()) { capsuleBusy = false; renderDialog(); } }
  }

  function handleAction(action, id, element) {
    if (!action?.startsWith('mission-')) return false;
    if (action === 'mission-open') open(element.dataset.feature);
    else if (action === 'mission-role') open('role', element.dataset.role);
    else if (action === 'mission-passport') open('passport');
    else if (action === 'mission-close') dialog.close();
    else if (action === 'mission-refresh') renderDialog();
    else if (action === 'mission-baseline-save') void saveBaseline();
    else if (action === 'mission-capsule-download') void exportCapsule();
    else if (action === 'mission-capsule-upload') dialog.querySelector('#mission-capsule-input')?.click();
    else if (action === 'mission-guardian') { dialog.close(); if (task()) openGuardian(task().task_id); }
    else if (action === 'mission-task' || action === 'mission-edit') { dialog.close(); openTask(id || task()?.task_id); }
    return true;
  }
  document.addEventListener('change', event => {
    if (event.target.id === 'mission-task-select') { epoch += 1; capsuleResult = null; capsuleBusy = false; focusId = event.target.value; renderMain(); }
    if (event.target.id === 'mission-scenario') { scenario = event.target.value; renderDialog(); dialog.querySelector('#mission-scenario')?.focus(); }
    if (event.target.id === 'mission-capsule-input') void importCapsule(event.target.files?.[0]);
  });
  return Object.freeze({ task, launchpad, handleAction, open, refreshLanguage: () => { if (dialog.open) renderDialog(); } });
}
