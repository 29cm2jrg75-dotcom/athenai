/* Public, synthetic exercises. This module never opens the workspace database. */
import {SCENARIOS, discoveryPath, evaluateDiscoveryMask} from './discovery-data.mjs';

export const DISCOVERY_STORAGE_PREFIX = 'athenos.discovery.synthetic.v1.';
export const DISCOVERY_IDS = Object.freeze(['lost-condition', 'missing-evidence', 'scope-permissions', 'changed-version', 'blocked-handoff']);
const languages = new Set(['ru', 'en']);
const strings = {
  ru: {
    checkTitle: 'Проверка выбранных условий', pass: 'Учебная проверка пройдена', needs_work: 'Нужна доработка',
    synthetic: 'Синтетический пример. Реальные агенты и внешние действия не запускались.',
    complete: 'Все три учебных условия выполнены.', progress: 'Выполнено условий',
    copied: 'Ссылка скопирована. Сообщение никому не отправлено.', contextCopied: 'Контекст скопирован. Его можно вставить в выбранную ИИ-модель.',
    embedCopied: 'Код встраивания скопирован. Размещение на другом сайте не выполнялось.',
    fallback: 'Текст подготовлен. Скопируйте его вручную.',
    linkPrepared: 'Ссылка подготовлена. Скопируйте её вручную.',
    embedPrepared: 'Код подготовлен. Скопируйте его вручную.',
    fallbackLabel: 'Текст для ручного копирования',
    saved: 'Выбор сохранён и перечитан в этом браузере. Рабочее пространство не изменено.',
    restored: 'Сохранённый учебный выбор восстановлен в этом браузере.',
    missing: 'Сохранённого выбора для этого сценария в браузере нет.',
    storageError: 'Не удалось подтвердить сохранение. Браузер мог запретить локальное хранилище.',
    restoreError: 'Сохранённые данные не прошли проверку. Текущий выбор не изменён.',
    download: 'Файл передан браузеру для скачивания. Сохранение на устройстве не проверено.',
    downloadError: 'Браузер не смог подготовить скачивание. Ниже доступен текст для ручного сохранения.',
    invalid: 'Некорректный учебный выбор. Используйте три переключателя сценария.',
    invalidUrl: 'Некорректное состояние в ссылке проигнорировано. Загружен исходный учебный пример.',
    checked: 'Результат рассчитан в этом браузере. Ссылка указывает на соответствующую страницу учебного варианта.',
    immutable: 'Это неизменяемый опубликованный вариант. Для других условий выберите «Сделать свою версию».',
    replayTitle: 'Сценарий за 12 секунд', play: 'Показать 12 секунд', stop: 'Остановить показ',
    video: 'Скачать демо WebM · 12 с', replayNote: 'Это показ учебной последовательности, а не время работы реальных агентов.',
    reduced: 'Включён режим без движения: все четыре этапа показаны сразу.',
    stopped: 'Показ остановлен.', replayDone: '12-секундный показ завершён.',
    source: 'Источник', executor: 'Исполнитель', guard: 'Проверяющий', result: 'Результат',
    yes: 'выполнено', no: 'не выполнено', seconds: 'секунд',
    recording: 'Создаётся 12-секундный WebM из синтетических данных. Камера и экран не записываются.',
    videoUnsupported: 'В этом браузере экспорт WebM недоступен. Интерактивный показ и текст этапов доступны.',
    videoFailed: 'Подготовить видео не удалось. Файл не был предложен для скачивания.',
    embedTitle: 'Учебная проверка передачи задачи в HaLab',
    contextTitle: 'Контекст для разбора в ИИ-модели', contextInstruction: 'Разбери этот синтетический пример передачи задачи. Проверь каждое условие, объясни результат и предложи улучшение. Реальные действия не выполняй. Если нет доступа к ссылке, используй данные ниже.',
    routeError: 'Безопасную публичную ссылку получить не удалось.',
  },
  en: {
    checkTitle: 'Check the selected conditions', pass: 'Synthetic check passed', needs_work: 'Needs work',
    synthetic: 'Synthetic example. No real agents or external actions were run.',
    complete: 'All three synthetic conditions are met.', progress: 'Conditions met',
    copied: 'Link copied. No message was sent to anyone.', contextCopied: 'Context copied. You can paste it into your chosen AI model.',
    embedCopied: 'Embed code copied. Nothing was placed on another website.',
    fallback: 'Text prepared. Copy it manually.',
    linkPrepared: 'Link prepared. Copy it manually.',
    embedPrepared: 'Embed code prepared. Copy it manually.',
    fallbackLabel: 'Text to copy manually',
    saved: 'Selection saved and read back in this browser. The workspace was not changed.',
    restored: 'The saved synthetic selection was restored in this browser.',
    missing: 'There is no saved selection for this scenario in this browser.',
    storageError: 'Saving could not be confirmed. This browser may block local storage.',
    restoreError: 'The saved data did not pass validation. The current selection was not changed.',
    download: 'The file was handed to your browser for download. Saving it on your device has not been verified.',
    downloadError: 'This browser could not prepare the download. The text below can be saved manually.',
    invalid: 'Invalid synthetic selection. Use the three scenario checkboxes.',
    invalidUrl: 'The invalid state in the link was ignored. The initial synthetic example was loaded.',
    checked: 'Calculated in this browser. The link points to the corresponding synthetic variant page.',
    immutable: 'This is an immutable published variant. Choose “Make your own version” to change the conditions.',
    replayTitle: 'A scenario in 12 seconds', play: 'Play 12 seconds', stop: 'Stop demo',
    video: 'Download 12-second WebM', replayNote: 'This shows a synthetic sequence, not the execution time of real agents.',
    reduced: 'Reduced motion is enabled: all four steps are shown at once.',
    stopped: 'Demo stopped.', replayDone: 'The 12-second demo is complete.',
    source: 'Source', executor: 'Executor', guard: 'Reviewer', result: 'Result',
    yes: 'met', no: 'not met', seconds: 'seconds',
    recording: 'Preparing a 12-second WebM from synthetic data. Your camera and screen are not recorded.',
    videoUnsupported: 'WebM export is unavailable in this browser. The interactive demo and text steps are available.',
    videoFailed: 'The video could not be prepared. No file was offered for download.',
    embedTitle: 'A HaLab synthetic task handoff exercise',
    contextTitle: 'Context for an AI model', contextInstruction: 'Analyse this synthetic task handoff. Check each condition, explain the result and suggest an improvement. Do not perform real actions. If the link cannot be opened, use the self-contained data below.',
    routeError: 'A safe public link could not be created.',
  },
};

export function parseDiscoveryMask(value) {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 0 && value <= 7 ? value : null;
  return typeof value === 'string' && /^[0-7]$/.test(value) ? Number(value) : null;
}

export function getDiscoveryScenario(id) {
  if (typeof id !== 'string' || !DISCOVERY_IDS.includes(id)) throw new TypeError('Unknown synthetic scenario');
  const scenario = SCENARIOS.find(row => row.id === id);
  if (!scenario) throw new TypeError('Unavailable synthetic scenario');
  return scenario;
}

export function validateDiscoveryOrigin(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.origin === 'null') throw new TypeError('Invalid public origin');
  return url.origin;
}

export function validateDiscoveryBase(value) {
  const url = new URL(value);
  validateDiscoveryOrigin(value);
  if (url.search || url.hash) throw new TypeError('Invalid deployment base');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

export function discoveryResultUrl(id, mask, lang, origin) {
  getDiscoveryScenario(id);
  const validMask = parseDiscoveryMask(mask);
  if (validMask === null || !languages.has(lang)) throw new TypeError('Invalid synthetic result');
  return new URL(discoveryPath(id, lang, validMask), validateDiscoveryBase(origin)).href;
}

export function discoveryRemixUrl(id, mask, lang, origin) {
  getDiscoveryScenario(id);
  const validMask = parseDiscoveryMask(mask);
  if (validMask === null || !languages.has(lang)) throw new TypeError('Invalid synthetic remix');
  const url = new URL(discoveryPath(id, lang), validateDiscoveryBase(origin));
  url.searchParams.set('state', String(validMask));
  return url.href;
}

export function discoveryEmbedCode(id, lang, origin) {
  getDiscoveryScenario(id);
  if (!languages.has(lang)) throw new TypeError('Invalid language');
  const url = new URL(`${lang === 'en' ? 'en/' : ''}embed/${id}/`, validateDiscoveryBase(origin));
  return `<iframe src="${url.href}" title="${strings[lang].embedTitle}" width="560" height="650" style="width:100%;max-width:560px;border:0" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>`;
}

export function createDiscoveryExport(id, mask, lang, origin) {
  const scenario = getDiscoveryScenario(id);
  const validMask = parseDiscoveryMask(mask);
  if (validMask === null || !languages.has(lang)) throw new TypeError('Invalid export');
  const result = evaluateDiscoveryMask(id, validMask, lang);
  const content = scenario[lang];
  return {
    schema: 'athenos.discovery.synthetic-result', schema_version: 1, synthetic: true,
    scenario_id: id, revision: scenario.revision, language: lang, mask: validMask,
    title: content.title, question: content.question, answer: content.answer, problem: content.problem,
    roles: [...content.roles], inputs: [...content.input],
    criteria: content.criteria.map((text, index) => ({index, text, met: Boolean(validMask & (1 << index))})),
    status: result.status, reasons: [...result.reasons],
    result_url: discoveryResultUrl(id, validMask, lang, origin),
    correct_response_example: content.correctResult, explanation: content.why,
    limitations: [...content.limitations],
    notice: strings[lang].synthetic,
  };
}

export function discoveryMarkdown(result, forModel = false) {
  const t = strings[result.language];
  const lines = [`# ${forModel ? t.contextTitle : result.title}`, '', t.synthetic, ''];
  if (forModel) lines.push(t.contextInstruction, '', `## ${result.title}`, '');
  lines.push(result.question, '', result.answer, '', result.problem, '', ...result.inputs.map(input => `- ${input}`), '', ...result.roles.map(role => `- ${role}`), '', ...result.criteria.map(row => `- [${row.met ? 'x' : ' '}] ${row.text}`), '', `**${t.result}: ${t[result.status]}**`, '');
  lines.push(...(result.reasons.length ? result.reasons.map(reason => `- ${reason}`) : [t.complete]), '', result.correct_response_example, '', result.explanation, '', ...result.limitations.map(item => `- ${item}`), '', result.result_url, '');
  return lines.join('\n');
}

function localPayload(id, mask) {
  getDiscoveryScenario(id);
  const validMask = parseDiscoveryMask(mask);
  if (validMask === null) throw new TypeError('Invalid local synthetic state');
  return {schema: 'athenos.discovery.selection', version: 1, synthetic: true, scenario_id: id, mask: validMask};
}

function validateLocalPayload(value, id) {
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new TypeError('Invalid saved state');
  const expected = localPayload(id, value.mask);
  if (Object.keys(value).length !== Object.keys(expected).length || Object.keys(expected).some(key => value[key] !== expected[key])) throw new TypeError('Invalid saved state');
  return expected;
}

export function saveDiscoverySelection(storage, id, mask) {
  const expected = localPayload(id, mask);
  const serialized = JSON.stringify(expected);
  const key = DISCOVERY_STORAGE_PREFIX + id;
  storage.setItem(key, serialized);
  const readback = storage.getItem(key);
  if (readback !== serialized) throw new Error('Local save readback mismatch');
  return validateLocalPayload(JSON.parse(readback), id);
}

export function loadDiscoverySelection(storage, id) {
  getDiscoveryScenario(id);
  const raw = storage.getItem(DISCOVERY_STORAGE_PREFIX + id);
  if (raw === null) return null;
  if (typeof raw !== 'string' || raw.length > 1024) throw new TypeError('Invalid saved state');
  return validateLocalPayload(JSON.parse(raw), id);
}

export function discoveryInitialMask({page, pathMask, search = ''}) {
  if (page === 'result') return {mask: parseDiscoveryMask(pathMask) ?? 0, invalid: parseDiscoveryMask(pathMask) === null};
  const params = new URLSearchParams(search);
  const states = params.getAll('state');
  if (!states.length) return {mask: parseDiscoveryMask(pathMask) ?? 0, invalid: false};
  const mask = states.length === 1 ? parseDiscoveryMask(states[0]) : null;
  return {mask: mask ?? 0, invalid: mask === null};
}

export function discoveryReplayFrames(id, mask, lang) {
  const scenario = getDiscoveryScenario(id), content = scenario[lang], t = strings[lang];
  const validMask = parseDiscoveryMask(mask);
  if (validMask === null || !languages.has(lang)) throw new TypeError('Invalid replay');
  const result = evaluateDiscoveryMask(id, validMask, lang);
  const condition = index => `${content.criteria[index]} — ${validMask & (1 << index) ? t.yes : t.no}`;
  return [
    {at: 0, title: t.source, text: content.problem},
    {at: 3, title: t.executor, text: `${condition(0)}. ${condition(1)}.`},
    {at: 6, title: t.guard, text: condition(2)},
    {at: 9, title: t.result, text: `${t[result.status]}. ${result.reasons.length ? result.reasons.join(' ') : t.complete}`},
  ];
}

function appendElement(doc, parent, tag, {text, className, id, ...attributes} = {}) {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  if (id) node.id = id;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  parent.append(node);
  return node;
}

export function renderDiscoveryResult(doc, output, id, mask, lang) {
  const result = evaluateDiscoveryMask(id, mask, lang), t = strings[lang];
  output.replaceChildren();
  output.dataset.status = result.status;
  output.dataset.verdict = result.status;
  output.classList?.remove('pass', 'needs_work');
  output.classList?.add(result.status);
  appendElement(doc, output, 'h3', {text: t.checkTitle});
  appendElement(doc, output, 'p', {className: 'discovery-verdict', text: t[result.status]});
  appendElement(doc, output, 'p', {text: `${t.progress}: ${result.passed}/${result.total}.`});
  if (result.reasons.length) {
    const list = appendElement(doc, output, 'ul');
    for (const reason of result.reasons) appendElement(doc, list, 'li', {text: reason});
  } else appendElement(doc, output, 'p', {text: t.complete});
  appendElement(doc, output, 'p', {className: 'discovery-note', text: t.synthetic});
  return result;
}

export function initDiscovery(doc = globalThis.document, win = globalThis.window) {
  const body = doc?.body;
  if (!body || !['scenario', 'result', 'embed'].includes(body.dataset.page)) return null;
  const id = body.dataset.scenarioId, lang = body.dataset.lang === 'en' ? 'en' : 'ru', t = strings[lang];
  let scenario;
  try { scenario = getDiscoveryScenario(id); } catch { return null; }
  const form = doc.getElementById('discovery-check-form'), output = doc.getElementById('discovery-result');
  if (!form || !output) return null;
  const checkboxes = [...form.querySelectorAll('input[name="criterion"]')];
  if (checkboxes.length !== 3 || new Set(checkboxes.map(node => node.value)).size !== 3 || checkboxes.some(node => !/^[0-2]$/.test(node.value))) return null;
  const host = form.parentElement || form;
  const status = doc.getElementById('discovery-status') || appendElement(doc, host, 'p', {id: 'discovery-status', className: 'discovery-status', role: 'status', 'aria-live': 'polite'});
  const message = text => { status.textContent = text; };
  const published = body.dataset.page === 'result';
  const initial = discoveryInitialMask({page: body.dataset.page, pathMask: body.dataset.mask, search: win.location.search});
  const getMask = () => published ? initial.mask : checkboxes.reduce((value, node) => value | (node.checked ? 1 << Number(node.value) : 0), 0);
  const setMask = mask => {
    const validMask = parseDiscoveryMask(mask);
    if (validMask === null || (published && validMask !== initial.mask)) throw new TypeError('Published snapshots are immutable');
    for (const node of checkboxes) node.checked = Boolean(validMask & (1 << Number(node.value)));
  };
  const render = () => renderDiscoveryResult(doc, output, id, getMask(), lang);
  if (published) for (const node of checkboxes) node.disabled = true;
  setMask(initial.mask); render();
  if (initial.invalid) message(t.invalidUrl);

  // The address bar is authoritative; a stale/off-site canonical cannot redirect sharing.
  const origin = () => {
    const current = new URL(win.location.href);
    const configured = new URL(validateDiscoveryBase(body.dataset.baseUrl || current.origin + '/'));
    // Previews may use another host. Keep the configured path but always the live origin.
    const base = new URL(configured.pathname, validateDiscoveryOrigin(current.href));
    if (!current.pathname.startsWith(base.pathname)) throw new TypeError('Deployment base does not match this page');
    return base.href;
  };
  const exportResult = () => createDiscoveryExport(id, getMask(), lang, origin());
  const fallback = (text, notification = t.fallback) => {
    let panel = doc.getElementById('discovery-copy-fallback');
    if (!panel) {
      panel = appendElement(doc, host, 'div', {id: 'discovery-copy-fallback', className: 'discovery-copy-fallback'});
      appendElement(doc, panel, 'label', {text: t.fallbackLabel, for: 'discovery-copy-text'});
      appendElement(doc, panel, 'textarea', {id: 'discovery-copy-text', rows: '6', readonly: ''});
    }
    const field = doc.getElementById('discovery-copy-text');
    field.value = text;
    panel.hidden = false;
    field.focus(); field.select();
    message(notification);
  };
  const copy = async (text, success, prepared = t.fallback) => {
    try {
      if (!win.navigator?.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await win.navigator.clipboard.writeText(text);
      // Do not open a new permission prompt just to verify a convenience action.
      // A fulfilled write alone does not establish a readable clipboard value.
      if (!win.navigator.clipboard.readText || !win.navigator.permissions?.query) throw new Error('Clipboard readback unavailable');
      const permission = await win.navigator.permissions.query({name: 'clipboard-read'});
      if (permission.state !== 'granted') throw new Error('Clipboard readback not already permitted');
      const readback = await win.navigator.clipboard.readText();
      if (readback !== text) throw new Error('Clipboard readback mismatch');
      const panel = doc.getElementById('discovery-copy-fallback');
      if (panel) panel.hidden = true;
      message(success);
    } catch { fallback(text, prepared); }
  };
  const download = (data, name, mime) => {
    let objectUrl;
    try {
      const blob = data instanceof win.Blob ? data : new win.Blob([data], {type: mime});
      objectUrl = win.URL.createObjectURL(blob);
      const link = appendElement(doc, host, 'a', {download: name, href: objectUrl});
      link.hidden = true; link.click(); link.remove();
      win.setTimeout(() => win.URL.revokeObjectURL(objectUrl), 1000);
      message(t.download);
      return true;
    } catch {
      if (objectUrl) win.URL.revokeObjectURL(objectUrl);
      if (typeof data === 'string') fallback(data);
      message(t.downloadError);
      return false;
    }
  };

  let replayTimer = null, recordingCancel = null;
  const stop = (announce = true) => {
    if (replayTimer !== null) { win.clearInterval(replayTimer); replayTimer = null; }
    if (recordingCancel) { recordingCancel(); recordingCancel = null; }
    const stage = doc.getElementById('discovery-replay');
    if (stage) stage.removeAttribute('data-playing');
    if (announce) message(t.stopped);
  };
  const replaySurface = () => {
    let panel = doc.getElementById('discovery-replay');
    if (!panel) panel = appendElement(doc, host, 'section', {id: 'discovery-replay', className: 'discovery-replay', 'aria-label': t.replayTitle});
    panel.replaceChildren();
    appendElement(doc, panel, 'h2', {text: t.replayTitle});
    appendElement(doc, panel, 'p', {className: 'discovery-note', text: t.replayNote});
    const list = appendElement(doc, panel, 'ol', {className: 'discovery-replay-steps'});
    const frames = discoveryReplayFrames(id, getMask(), lang);
    const items = frames.map(frame => {
      const item = appendElement(doc, list, 'li');
      appendElement(doc, item, 'strong', {text: `${frame.at}–${frame.at + 3} ${t.seconds}: ${frame.title}`});
      appendElement(doc, item, 'span', {text: frame.text});
      return item;
    });
    const progress = appendElement(doc, panel, 'progress', {max: '12', value: '0', 'aria-label': t.replayTitle});
    const live = appendElement(doc, panel, 'p', {className: 'discovery-replay-status', role: 'status', 'aria-live': 'polite'});
    return {panel, frames, items, progress, live};
  };
  const play = () => {
    stop(false);
    const {panel, frames, items, progress, live} = replaySurface();
    if (win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      progress.value = 12; live.textContent = t.reduced; message(t.reduced); return;
    }
    panel.dataset.playing = 'true';
    const started = win.performance.now(); let last = -1;
    const tick = () => {
      const seconds = Math.min(12, (win.performance.now() - started) / 1000);
      const index = Math.min(3, Math.floor(seconds / 3));
      progress.value = seconds;
      if (index !== last) {
        items.forEach((item, position) => {
          if (position === index) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
        });
        live.textContent = `${frames[index].title}: ${frames[index].text}`; last = index;
      }
      if (seconds >= 12) { stop(false); live.textContent = t.replayDone; message(t.replayDone); }
    };
    tick(); replayTimer = win.setInterval(tick, 100);
  };

  const exportVideo = () => {
    stop(false);
    const canvas = doc.createElement('canvas'); canvas.width = 960; canvas.height = 540;
    const Recorder = win.MediaRecorder;
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type => Recorder?.isTypeSupported?.(type));
    if (!mime || typeof canvas.captureStream !== 'function') { message(t.videoUnsupported); return; }
    const context = canvas.getContext('2d');
    if (!context) { message(t.videoUnsupported); return; }
    const frames = discoveryReplayFrames(id, getMask(), lang);
    let stream, recorder, timer, cancelled = false;
    const chunks = [];
    const clean = () => { if (timer !== undefined) win.clearInterval(timer); stream?.getTracks().forEach(track => track.stop()); recordingCancel = null; };
    try {
      stream = canvas.captureStream(15); recorder = new Recorder(stream, {mimeType: mime});
      const lines = (text, x, y, maxWidth, lineHeight, maxLines) => {
        const words = text.split(/\s+/); let line = '', count = 0;
        for (const word of words) {
          if (context.measureText(`${line} ${word}`).width > maxWidth && line) {
            context.fillText(line, x, y); y += lineHeight; count++; line = word;
            if (count >= maxLines - 1) break;
          } else line = line ? `${line} ${word}` : word;
        }
        if (count < maxLines) context.fillText(line, x, y);
      };
      const started = win.performance.now();
      const paint = () => {
        const seconds = Math.min(12, (win.performance.now() - started) / 1000), index = Math.min(3, Math.floor(seconds / 3));
        context.fillStyle = '#080f1c'; context.fillRect(0, 0, 960, 540);
        context.fillStyle = '#70e0df'; context.font = '600 22px system-ui'; context.fillText('HaLab · SYNTHETIC · 12s', 48, 48);
        context.fillStyle = '#f3f6fc'; context.font = '600 30px system-ui'; lines(scenario[lang].title, 48, 104, 864, 38, 2);
        context.fillStyle = '#83e7e5'; context.font = '600 26px system-ui'; context.fillText(`${index + 1}/4 · ${frames[index].title}`, 48, 212);
        context.fillStyle = '#d1dfed'; context.font = '24px system-ui'; lines(frames[index].text, 48, 262, 864, 34, 5);
        context.fillStyle = '#304559'; context.fillRect(48, 476, 864, 8);
        context.fillStyle = '#70e0df'; context.fillRect(48, 476, 864 * seconds / 12, 8);
        context.fillStyle = '#b5c8dc'; context.font = '17px system-ui'; context.fillText(t.synthetic, 48, 518, 864);
        if (seconds >= 12 && recorder.state === 'recording') recorder.stop();
      };
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { cancelled = true; clean(); message(t.videoFailed); };
      recorder.onstop = () => {
        clean();
        if (cancelled) return;
        const blob = new win.Blob(chunks, {type: mime});
        if (!blob.size) { message(t.videoFailed); return; }
        download(blob, `halab-${id}-12s.webm`, mime);
      };
      recordingCancel = () => { cancelled = true; if (recorder.state === 'recording') recorder.stop(); clean(); };
      paint(); recorder.start(250); timer = win.setInterval(paint, 1000 / 15); message(t.recording);
    } catch { cancelled = true; clean(); message(t.videoFailed); }
  };

  form.addEventListener('submit', event => { event.preventDefault(); if (published) setMask(initial.mask); render(); message(published ? t.immutable : t.checked); });
  form.addEventListener('change', event => {
    if (event.target?.name !== 'criterion') return;
    if (published) { setMask(initial.mask); message(t.immutable); }
    render();
  });
  const onClick = async event => {
    const button = event.target?.closest?.('[data-action]');
    if (!button || !doc.contains(button)) return;
    const action = button.dataset.action;
    if (action === 'check' && button.type === 'submit') return;
    if (!['check', 'share', 'copy-context', 'remix', 'export-json', 'export-md', 'save-local', 'restore-local', 'copy-embed', 'play-replay', 'stop-replay', 'export-video'].includes(action)) return;
    event.preventDefault();
    if (published && ['check', 'restore-local'].includes(action)) { setMask(initial.mask); render(); message(t.immutable); return; }
    try {
      if (action === 'check') { render(); message(t.checked); }
      else if (action === 'share') await copy(discoveryResultUrl(id, getMask(), lang, origin()), t.copied, t.linkPrepared);
      else if (action === 'copy-context') await copy(discoveryMarkdown(exportResult(), true), t.contextCopied);
      else if (action === 'copy-embed') await copy(discoveryEmbedCode(id, lang, origin()), t.embedCopied, t.embedPrepared);
      else if (action === 'remix') win.location.assign(discoveryRemixUrl(id, getMask(), lang, origin()));
      else if (action === 'export-json') download(JSON.stringify(exportResult(), null, 2) + '\n', `halab-${id}-${getMask()}.json`, 'application/json');
      else if (action === 'export-md') download(discoveryMarkdown(exportResult()), `halab-${id}-${getMask()}.md`, 'text/markdown;charset=utf-8');
      else if (action === 'save-local') {
        try { saveDiscoverySelection(win.localStorage, id, getMask()); message(t.saved); } catch { message(t.storageError); }
      } else if (action === 'restore-local') {
        try {
          const saved = loadDiscoverySelection(win.localStorage, id);
          if (saved) { setMask(saved.mask); render(); message(t.restored); } else message(t.missing);
        } catch { message(t.restoreError); }
      } else if (action === 'play-replay') play();
      else if (action === 'stop-replay') stop();
      else if (action === 'export-video') exportVideo();
    } catch { message(t.routeError); }
  };
  doc.addEventListener('click', onClick);
  win.addEventListener('pagehide', () => stop(false), {once: true});
  return {getMask, setMask, render, play, stop, exportVideo};
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') initDiscovery(document, window);
