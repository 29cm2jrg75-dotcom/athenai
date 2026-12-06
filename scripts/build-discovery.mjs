#!/usr/bin/env node
/** Generates readable synthetic exercises and immutable, bounded result variants. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePublicBase, escapeHtml, jsonForHtml } from './build-public-pages.mjs';
import { relativePublicHref } from './public-pages.mjs';
import { writePublicFiles } from './public-site-files.mjs';
import { SCENARIOS, SCENARIO_IDS, DISCOVERY_LANGUAGES, discoveryPath, evaluateDiscoveryMask } from './discovery-data.mjs';

const COPY = {
  ru: {
    catalogTitle: 'Сценарии передачи задач ИИ · HaLab', catalogHeading: 'Пять ошибок передачи задач — и как их обнаружить',
    catalogAnswer: 'HaLab — синтетическая учебная лаборатория. Выберите сценарий, отметьте три проверяемых условия и получите воспроизводимый учебный результат. Все страницы и варианты доступны по постоянным адресам; реальные агенты, сообщения и внешние действия не запускаются.',
    catalog: 'Сценарии', lab: 'Лаборатория', about: 'О HaLab', demos: 'Видео за 12 секунд', skip: 'Перейти к содержимому', nav: 'Навигация', language: 'Язык страницы',
    synthetic: 'Синтетическое учебное упражнение · реальные агенты не запускаются', simulationShort: 'Учебная симуляция',
    goal: 'Цель пользователя', problem: 'Задача и проблема', roles: 'Роли в примере', input: 'Исходные данные', why: 'Почему это важно',
    bad: 'Ошибочный результат', good: 'Корректный ответ', limits: 'Ограничения', exercise: 'Проверьте три условия',
    exerciseHint: 'Отметки задают условия исправленного учебного варианта. Они не подтверждают работу агента или действие во внешней системе.',
    check: 'Проверить условия', share: 'Поделиться результатом', context: 'Скопировать контекст', remix: 'Сделать свою версию',
    json: 'Скачать JSON', markdown: 'Скачать Markdown', save: 'Сохранить в этом браузере', restore: 'Восстановить в этом браузере', moreActions: 'Сохранить, встроить или показать',
    embed: 'Скопировать код встраивания', play: 'Показать сценарий · 12 с', stop: 'Остановить показ', video: 'Скачать демо WebM · 12 с',
    statusTitle: 'Проверка выбранных условий', pass: 'Учебный PASS', needs_work: 'Учебный NEEDS_WORK',
    passed: 'Отмечено условий', reasons: 'Что осталось отметить', passReason: 'Все три условия отмечены. Это результат правил упражнения, а не внешняя аттестация.',
    snapshot: 'Постоянный снимок учебного варианта', snapshotHint: 'Этот адрес фиксирует только три выбора в версии v1. Чтобы изменить их, выберите «Сделать свою версию» и откройте отдельное упражнение. Исходный снимок не изменяется. Произвольный текст в адрес не передаётся.',
    snapshotExerciseHint: 'Ниже зафиксированы три выбора этого учебного снимка. Они не подтверждают работу агента или действие во внешней системе.',
    snapshotLabel: 'Вариант', origin: 'Исходный сценарий', versions: 'Все восемь учебных вариантов',
    nojs: 'Без JavaScript можно прочитать весь сценарий и открыть любой из восьми готовых вариантов ниже. Кнопки локальных действий требуют JavaScript.',
    knowledge: 'Контекст для человека и ИИ', knowledgeHint: 'Это открытый учебный материал с ограничениями и критериями. Экспорт облегчает перенос контекста и не подключает агентов автоматически.',
    open: 'Открыть сценарий', baseline: 'Пример: условия не отмечены', complete: 'Пример: отмечены все условия',
    full: 'Открыть полный сценарий', footer: 'HaLab · учебная проверка передачи задач. Никаких реальных отправок, запусков агентов или внешней проверки.',
    feed: 'Подписаться на RSS сценариев', feedTitle: 'HaLab — синтетические сценарии передачи задач',
    reproduction: 'Воспроизводимость', reproductionText: 'В каждом сценарии ровно три булевых условия. Биты 1, 2 и 4 соответствуют условиям сверху вниз. Маска 7 даёт pass; маски 0–6 дают needs_work с перечнем неотмеченных условий. Версия правил: v1.',
  },
  en: {
    catalogTitle: 'AI task-handoff scenarios · HaLab', catalogHeading: 'Five task-handoff failures — and how to detect them',
    catalogAnswer: 'HaLab is a synthetic learning lab. Choose a scenario, select three checkable conditions, and obtain a reproducible learning result. Every page and variant has a stable address; no real agents, messages, or external actions are run.',
    catalog: 'Scenarios', lab: 'Lab', about: 'About HaLab', demos: '12-second video', skip: 'Skip to content', nav: 'Navigation', language: 'Page language',
    synthetic: 'Synthetic learning exercise · no real agents are run', simulationShort: 'Learning simulation',
    goal: 'User goal', problem: 'Task and problem', roles: 'Roles in this example', input: 'Inputs', why: 'Why it matters',
    bad: 'Incorrect result', good: 'Correct response', limits: 'Limitations', exercise: 'Check three conditions',
    exerciseHint: 'Your selections define the conditions of a corrected learning variant. They do not confirm agent activity or an action in an external system.',
    check: 'Check conditions', share: 'Share result', context: 'Copy context', remix: 'Make your own version',
    json: 'Download JSON', markdown: 'Download Markdown', save: 'Save on this browser', restore: 'Restore on this browser', moreActions: 'Save, embed or play',
    embed: 'Copy embed code', play: 'Play a 12-second demo', stop: 'Stop demo', video: 'Download 12-second WebM',
    statusTitle: 'Check of selected conditions', pass: 'Learning PASS', needs_work: 'Learning NEEDS_WORK',
    passed: 'Conditions selected', reasons: 'Conditions still to select', passReason: 'All three conditions are selected. This is the exercise rule outcome, not external certification.',
    snapshot: 'Stable snapshot of a learning variant', snapshotHint: 'This address fixes only three choices in revision v1. To change them, choose “Make your own version” and open a separate exercise. The original snapshot stays unchanged. No free-form text is sent in the URL.',
    snapshotExerciseHint: 'The three choices below are fixed for this learning snapshot. They do not confirm agent activity or an action in an external system.',
    snapshotLabel: 'Variant', origin: 'Original scenario', versions: 'All eight learning variants',
    nojs: 'Without JavaScript, you can read the entire scenario and open any of the eight prepared variants below. Local-action buttons require JavaScript.',
    knowledge: 'Context for people and AI', knowledgeHint: 'This is public learning material with criteria and limitations. Export makes context portable; it does not connect agents automatically.',
    open: 'Open scenario', baseline: 'Example: no conditions selected', complete: 'Example: all conditions selected',
    full: 'Open the full scenario', footer: 'HaLab · task-handoff learning checks. No real messages, agent runs, or external verification.',
    feed: 'Subscribe to the scenario RSS feed', feedTitle: 'HaLab — synthetic task-handoff scenarios',
    reproduction: 'Reproducibility', reproductionText: 'Every scenario has exactly three Boolean conditions. Bits 1, 2, and 4 map to the conditions from top to bottom. Mask 7 returns pass; masks 0–6 return needs_work and list the unselected conditions. Rule revision: v1.',
  },
};

const TEXT_FIELDS = ['title', 'question', 'answer', 'problem', 'why', 'badResult', 'correctResult', 'userGoal'];
const ARRAY_FIELDS = ['roles', 'criteria', 'reasons', 'input', 'limitations'];
const h = escapeHtml;
const list = (items, className = '') => `<ul${className ? ` class="${className}"` : ''}>${items.map(item => `<li>${h(item)}</li>`).join('')}</ul>`;
const section = (id, heading, body) => `<section id="${id}"><h2>${h(heading)}</h2>${body}</section>`;
const p = text => `<p>${h(text)}</p>`;
const relativeCatalog = lang => lang === 'en' ? 'en/scenarios/' : 'scenarios/';
const relativeEmbed = (id, lang) => `${lang === 'en' ? 'en/' : ''}embed/${id}/`;
const languageOf = lang => { if (!DISCOVERY_LANGUAGES.includes(lang)) throw new Error('unknown_discovery_language'); return lang; };
const localHref = (pagePath, target) => {
  const queryAt = target.indexOf('?');
  const targetPath = queryAt < 0 ? target : target.slice(0, queryAt);
  const query = queryAt < 0 ? '' : target.slice(queryAt);
  return h(relativePublicHref(pagePath + 'index.html', targetPath) + query);
};

export function validateDiscoveryContent(scenarios = SCENARIOS) {
  if (!Array.isArray(scenarios) || scenarios.length !== SCENARIO_IDS.length || scenarios.map(item => item?.id).join('|') !== SCENARIO_IDS.join('|')) throw new Error('discovery_scenario_ids');
  for (const scenario of scenarios) {
    if (scenario.revision !== 'v1' || scenario.correctMask !== 7) throw new Error('discovery_revision');
    for (const lang of DISCOVERY_LANGUAGES) {
      const content = scenario[lang];
      if (!content || typeof content !== 'object' || Array.isArray(content)) throw new Error('discovery_language:' + lang);
      for (const field of TEXT_FIELDS) if (typeof content[field] !== 'string' || !content[field].trim() || content[field].length > 6000) throw new Error('discovery_text:' + field);
      for (const field of ARRAY_FIELDS) {
        const values = content[field];
        if (!Array.isArray(values) || !values.length || values.length > 8 || values.some(value => typeof value !== 'string' || !value.trim() || value.length > 6000)) throw new Error('discovery_array:' + field);
        if (['criteria', 'reasons'].includes(field) && values.length !== 3) throw new Error('discovery_three_conditions');
      }
    }
  }
  return scenarios;
}

function evaluation(scenario, mask, lang) {
  if (!Number.isInteger(mask) || mask < 0 || mask > 7) throw new Error('invalid_discovery_mask');
  const selected = scenario[lang].criteria.map((_, index) => Boolean(mask & (1 << index)));
  return { status: mask === scenario.correctMask ? 'pass' : 'needs_work', mask, passed: selected.filter(Boolean).length, total: 3,
    reasons: scenario[lang].reasons.filter((_, index) => !selected[index]) };
}

function document({ lang, kind, path, title, description, body, base, scenario = null, mask = 0 }) {
  const s = COPY[languageOf(lang)], url = new URL(path, base).href;
  const canonicalPath = kind === 'embed' ? discoveryPath(scenario.id, lang) : path;
  const canonical = new URL(canonicalPath, base).href;
  const indexable = kind === 'catalog' || kind === 'scenario' || (kind === 'result' && [0, 7].includes(mask));
  const corresponding = other => kind === 'catalog' ? relativeCatalog(other) : kind === 'embed' ? relativeEmbed(scenario.id, other) : discoveryPath(scenario.id, other, kind === 'result' ? mask : null);
  const href = relative => localHref(path, relative), publicHref = relative => h(new URL(relative, base).href);
  const page = { '@type': 'WebPage', '@id': url + '#page', url, name: title, description, inLanguage: lang, dateModified: '2026-12-06',
    isPartOf: { '@type': 'WebSite', '@id': base.href + '#website', url: base.href, name: 'AthenOS · HaLab' },
    about: { '@type': 'Thing', name: s.simulationShort } };
  if (scenario) {
    page.mainEntity = { '@type': 'Question', name: scenario[lang].question, acceptedAnswer: { '@type': 'Answer', text: scenario[lang].answer } };
    if (kind === 'result' || kind === 'embed') page.isBasedOn = new URL(discoveryPath(scenario.id, lang), base).href;
  }
  const breadcrumbs = { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb', itemListElement: [
    { '@type': 'ListItem', position: 1, name: s.lab, item: base.href },
    { '@type': 'ListItem', position: 2, name: s.catalog, item: new URL(relativeCatalog(lang), base).href },
    ...(scenario ? [{ '@type': 'ListItem', position: 3, name: title, item: url }] : []),
  ] };
  return `<!doctype html>
<html lang="${lang}" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${h(description)}">
  <meta name="robots" content="${indexable ? 'index,follow' : 'noindex,follow'}">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#080b12">
  <meta http-equiv="x-dns-prefetch-control" content="off">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'self'">
  <meta name="athenos-public-url" content="${h(url)}">
  <meta name="discovery-base-url" content="${h(base.href)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="AthenOS · HaLab">
  <meta property="og:title" content="${h(title)}">
  <meta property="og:description" content="${h(description)}">
  <meta property="og:url" content="${h(canonical)}">
  <meta property="og:image" content="${publicHref('athenos-mark.png')}">
  <meta property="og:locale" content="${lang === 'ru' ? 'ru_RU' : 'en_US'}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${h(title)}">
  <meta name="twitter:description" content="${h(description)}">
  <meta name="twitter:image" content="${publicHref('athenos-mark.png')}">
  <title>${h(title)}</title>
  <link rel="canonical" href="${h(canonical)}">
${DISCOVERY_LANGUAGES.map(other => `  <link rel="alternate" hreflang="${other}" href="${publicHref(corresponding(other))}">`).join('\n')}
  <link rel="alternate" hreflang="x-default" href="${publicHref(corresponding('ru'))}">
  <link rel="alternate" type="application/rss+xml" title="${h(s.feedTitle)}" href="${href('discovery-feed.xml')}">
  <link rel="icon" href="${href('athenos-mark.png')}" type="image/png">
  <link rel="stylesheet" href="${href('discovery.css')}">
  <script type="application/ld+json" id="discovery-schema">${jsonForHtml({ '@context': 'https://schema.org', '@graph': [page, breadcrumbs] })}</script>
  <script type="module" src="${href('discovery.mjs')}"></script>
</head>
<body data-page="${kind}" data-lang="${lang}" data-base-url="${h(base.href)}"${scenario ? ` data-scenario-id="${scenario.id}" data-revision="v1" data-mask="${mask}"` : ''}>
  <a class="skip-link" href="#content">${h(s.skip)}</a>
  <header class="discovery-header"><a class="brand" href="${href('?lang=' + lang)}">ATHENOS <span>HaLab</span></a><nav aria-label="${h(s.nav)}"><a href="${href('?lang=' + lang)}">${h(s.lab)}</a><a href="${href(relativeCatalog(lang))}">${h(s.catalog)}</a><a href="${href((lang === 'en' ? 'en/' : '') + 'demos/')}">${h(s.demos)}</a><a href="${href((lang === 'en' ? 'en/' : '') + 'about/')}">${h(s.about)}</a></nav></header>
  <nav class="language-nav" aria-label="${h(s.language)}">${DISCOVERY_LANGUAGES.map(other => `<a href="${href(corresponding(other))}" lang="${other}" hreflang="${other}"${other === lang ? ' aria-current="page"' : ''}>${other === 'ru' ? 'Русский' : 'English'}</a>`).join('')}</nav>
  <main id="content" tabindex="-1">${body}</main>
  <footer class="discovery-footer"><p>${h(s.footer)}</p><p>${lang === 'ru' ? 'Материал подготовлен AthenOS · HaLab. Обновлено' : 'Prepared by AthenOS · HaLab. Updated'} <time datetime="2026-12-06">${lang === 'ru' ? '6 декабря 2026 года' : '6 December 2026'}</time>. <a href="${href('LICENSE.txt')}">${lang === 'ru' ? 'Условия использования: MIT' : 'Terms of use: MIT'}</a>.</p><p><a href="${href((lang === 'en' ? 'en/' : '') + 'spread/')}">${lang === 'ru' ? 'Материалы для распространения: тексты, видео, встраивание' : 'Sharing materials: texts, video and embeds'}</a></p><a href="${href('discovery-feed.xml')}">${h(s.feed)}</a></footer>
</body>
</html>
`;
}

function resultHtml(scenario, mask, lang) {
  const s = COPY[lang], result = evaluation(scenario, mask, lang);
  return `<div id="discovery-result" class="discovery-result ${result.status}" role="status" aria-live="polite" aria-atomic="true" data-verdict="${result.status}" data-status="${result.status}"><h3>${h(s.statusTitle)}</h3><p><strong>${h(s[result.status])}</strong> · ${h(s.passed)}: ${result.passed}/3</p>${result.reasons.length ? `<p>${h(s.reasons)}:</p>${list(result.reasons)}` : p(s.passReason)}</div>`;
}

function exercise(scenario, mask, lang, base, { compact = false, readOnly = false, pagePath } = {}) {
  const s = COPY[lang], t = scenario[lang], href = relative => localHref(pagePath, relative);
  const actions = [
    ['share', s.share], ['remix', s.remix], ['copy-context', s.context], ['export-json', s.json], ['export-md', s.markdown],
    ['save-local', s.save], ['restore-local', s.restore], ['copy-embed', s.embed],
    ['play-replay', s.play], ['stop-replay', s.stop], ['export-video', s.video],
  ];
  const primary = new Set(['share', 'remix', 'copy-context']);
  const buttons = entries => entries.map(([action, label]) => `<button type="button" data-action="${action}">${h(label)}</button>`).join('');
  const primaryButtons = buttons(actions.filter(([action]) => primary.has(action)));
  const secondaryButtons = compact ? '' : `<details class="discovery-more-actions"><summary>${h(s.moreActions)}</summary><div class="discovery-actions">${buttons(actions.filter(([action]) => !primary.has(action) && (!readOnly || action !== 'restore-local')))}</div></details>`;
  return section('exercise', s.exercise,
    `<p id="exercise-hint">${h(readOnly ? s.snapshotExerciseHint : s.exerciseHint)}</p><form id="discovery-check-form" aria-describedby="exercise-hint" data-revision="v1"><fieldset><legend>${h(s.exercise)}</legend>${t.criteria.map((criterion, index) => `<label class="criterion"><input type="checkbox" name="criterion" value="${index}"${readOnly ? ' disabled' : ''}${mask & (1 << index) ? ' checked' : ''}><span>${h(criterion)}</span></label>`).join('')}</fieldset><div class="discovery-actions">${readOnly ? '' : `<button type="submit" data-action="check">${h(s.check)}</button>`}${primaryButtons}</div>${secondaryButtons}</form>${resultHtml(scenario, mask, lang)}<noscript><p class="note">${h(s.nojs)}</p></noscript>`) +
    section('variants', s.versions, `<ul class="variant-links">${Array.from({ length: 8 }, (_, value) => {
      const result = evaluation(scenario, value, lang);
      return `<li><a href="${href(discoveryPath(scenario.id, lang, value))}" data-variant-mask="${value}"${readOnly && value === mask ? ' aria-current="true"' : ''}>${h(s.snapshotLabel)} ${value}: ${result.passed}/3 · ${h(s[result.status])}</a></li>`;
    }).join('')}</ul>`);
}

function knowledgeLinks(scenario, lang, base, pagePath) {
  const s = COPY[lang], stem = scenario ? scenario.id : 'halab-context';
  return section('knowledge', s.knowledge, p(s.knowledgeHint) + `<div class="download-row"><a href="${localHref(pagePath, `knowledge/${stem}.${lang}.json`)}" download>${h(s.json)}</a><a href="${localHref(pagePath, `knowledge/${stem}.${lang}.md`)}" download>${h(s.markdown)}</a></div>`);
}

export function renderScenarioPage(scenario, lang, base, { mask = null, embed = false } = {}) {
  languageOf(lang);
  const s = COPY[lang], t = scenario[lang], selectedMask = mask === null ? 0 : mask;
  evaluation(scenario, selectedMask, lang);
  const kind = embed ? 'embed' : mask === null ? 'scenario' : 'result';
  const path = embed ? relativeEmbed(scenario.id, lang) : discoveryPath(scenario.id, lang, mask);
  const href = target => localHref(path, target);
  const title = kind === 'result' ? `${t.title} · ${s.snapshotLabel} ${mask} · HaLab` : `${t.title} · HaLab`;
  const heading = kind === 'result' ? `${t.title} — ${s.snapshotLabel.toLowerCase()} ${mask}` : t.title;
  const body = `<p class="synthetic-label">${h(s.synthetic)}</p><h1>${h(heading)}</h1><p class="direct-question">${h(t.question)}</p><p class="lead direct-answer">${h(t.answer)}</p>` +
    (kind === 'result' ? `<aside class="note"><h2>${h(s.snapshot)}</h2><p>${h(s.snapshotHint)}</p><a href="${href(discoveryPath(scenario.id, lang))}">${h(s.origin)}</a></aside>` : '') +
    (embed ? `<p><a href="${href(discoveryPath(scenario.id, lang))}" target="_blank" rel="noopener noreferrer">${h(s.full)}</a></p>` :
      section('goal', s.goal, p(t.userGoal)) + section('problem', s.problem, p(t.problem)) + section('roles', s.roles, list(t.roles)) + section('inputs', s.input, list(t.input))) +
    exercise(scenario, selectedMask, lang, base, { compact: embed, readOnly: kind === 'result', pagePath: path }) +
    (embed ? '' : section('bad-result', s.bad, p(t.badResult)) + section('correct-result', s.good, p(t.correctResult)) + section('why', s.why, p(t.why)) +
      section('reproducibility', s.reproduction, p(s.reproductionText)) + section('limits', s.limits, list(t.limitations)) + knowledgeLinks(scenario, lang, base, path));
  return document({ lang, kind, path, title, description: t.answer, body, base, scenario, mask: selectedMask });
}

function renderCatalog(scenarios, lang, base) {
  const s = COPY[lang], href = relative => localHref(relativeCatalog(lang), relative);
  const body = `<p class="synthetic-label">${h(s.synthetic)}</p><h1>${h(s.catalogHeading)}</h1><p class="lead">${h(s.catalogAnswer)}</p><div class="scenario-grid">${scenarios.map(scenario => {
    const t = scenario[lang];
    return `<article class="scenario-card"><h2><a href="${href(discoveryPath(scenario.id, lang))}">${h(t.question)}</a></h2><p>${h(t.answer)}</p><a class="button" href="${href(discoveryPath(scenario.id, lang))}">${h(s.open)}</a><p class="example-links"><a href="${href(discoveryPath(scenario.id, lang, 0))}">${h(s.baseline)}</a> · <a href="${href(discoveryPath(scenario.id, lang, 7))}">${h(s.complete)}</a></p></article>`;
  }).join('')}</div>` + section('reproducibility', s.reproduction, p(s.reproductionText)) + knowledgeLinks(null, lang, base, relativeCatalog(lang));
  return document({ lang, kind: 'catalog', path: relativeCatalog(lang), title: s.catalogTitle, description: s.catalogAnswer, body, base });
}

function scenarioContext(scenario, lang, base) {
  return { schema_version: '1.0', synthetic: true, notice: COPY[lang].synthetic, id: scenario.id, revision: scenario.revision, language: lang,
    canonical_url: new URL(discoveryPath(scenario.id, lang), base).href, correct_mask: scenario.correctMask,
    rule: { conditions: 3, bit_values: [1, 2, 4], pass_mask: 7, other_masks: 'needs_work', verifies_external_actions: false }, ...scenario[lang] };
}

function scenarioMarkdown(scenario, lang, base) {
  const s = COPY[lang], t = scenario[lang];
  const block = (title, items) => `## ${title}\n\n${Array.isArray(items) ? items.map(item => '- ' + item).join('\n') : items}\n\n`;
  return `# ${t.title}\n\n${s.synthetic}\n\n${new URL(discoveryPath(scenario.id, lang), base).href}\n\n${t.question}\n\n${t.answer}\n\n` +
    block(s.goal, t.userGoal) + block(s.problem, t.problem) + block(s.roles, t.roles) + block(s.input, t.input) + block(s.exercise, t.criteria) +
    block(s.bad, t.badResult) + block(s.good, t.correctResult) + block(s.why, t.why) + block(s.reproduction, s.reproductionText) + block(s.limits, t.limitations);
}

function renderRuntimeData(scenarios) {
  return `/** Generated synthetic content; no external actions or network requests. */\nexport const DISCOVERY_LANGUAGES = Object.freeze(${JSON.stringify(DISCOVERY_LANGUAGES)});\nexport const SCENARIO_IDS = Object.freeze(${JSON.stringify(SCENARIO_IDS)});\nexport const SCENARIOS = ${JSON.stringify(scenarios, null, 2)};\nexport ${discoveryPath.toString()}\nexport ${evaluateDiscoveryMask.toString()}\n`;
}

function renderFeed(scenarios, base) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>HaLab · Synthetic handoff scenarios / Синтетические сценарии передачи задач</title><link>${h(new URL('scenarios/', base).href)}</link><description>Prepared RU/EN learning exercises. No real agents or external actions.</description><atom:link href="${h(new URL('discovery-feed.xml', base).href)}" rel="self" type="application/rss+xml"/>${scenarios.flatMap(scenario => DISCOVERY_LANGUAGES.map(lang => {
    const t = scenario[lang], url = new URL(discoveryPath(scenario.id, lang), base).href;
    return `<item><title>${h(t.title)}</title><link>${h(url)}</link><guid isPermaLink="true">${h(url)}</guid><description>${h(t.answer)}</description></item>`;
  })).join('')}</channel></rss>\n`;
}

export function renderDiscoveryFiles({ publicUrl, scenarios = SCENARIOS } = {}) {
  validateDiscoveryContent(scenarios);
  const base = normalizePublicBase(publicUrl), files = {}, indexPaths = [];
  for (const lang of DISCOVERY_LANGUAGES) {
    const catalog = relativeCatalog(lang);
    files[catalog + 'index.html'] = renderCatalog(scenarios, lang, base); indexPaths.push(catalog);
    for (const scenario of scenarios) {
      const path = discoveryPath(scenario.id, lang);
      files[path + 'index.html'] = renderScenarioPage(scenario, lang, base); indexPaths.push(path);
      for (let mask = 0; mask <= 7; mask++) {
        const resultPath = discoveryPath(scenario.id, lang, mask);
        files[resultPath + 'index.html'] = renderScenarioPage(scenario, lang, base, { mask });
        if ([0, 7].includes(mask)) indexPaths.push(resultPath);
      }
      files[relativeEmbed(scenario.id, lang) + 'index.html'] = renderScenarioPage(scenario, lang, base, { embed: true });
      files[`knowledge/${scenario.id}.${lang}.json`] = JSON.stringify(scenarioContext(scenario, lang, base), null, 2) + '\n';
      files[`knowledge/${scenario.id}.${lang}.md`] = scenarioMarkdown(scenario, lang, base);
    }
    files[`knowledge/halab-context.${lang}.json`] = JSON.stringify({ schema_version: '1.0', synthetic: true, language: lang, notice: COPY[lang].catalogAnswer,
      canonical_url: new URL(catalog, base).href, scenarios: scenarios.map(scenario => scenarioContext(scenario, lang, base)) }, null, 2) + '\n';
    files[`knowledge/halab-context.${lang}.md`] = `# HaLab\n\n${COPY[lang].catalogAnswer}\n\n` + scenarios.map(scenario => scenarioMarkdown(scenario, lang, base)).join('\n---\n\n');
  }
  files['knowledge/index.json'] = JSON.stringify({ schema_version: '1.0', synthetic: true, title: 'HaLab public learning context',
    base_url: base.href, languages: DISCOVERY_LANGUAGES, scenarios: scenarios.map(scenario => ({ id: scenario.id, revision: scenario.revision,
      pages: Object.fromEntries(DISCOVERY_LANGUAGES.map(lang => [lang, new URL(discoveryPath(scenario.id, lang), base).href])) })) }, null, 2) + '\n';
  files['discovery-data.mjs'] = renderRuntimeData(scenarios);
  files['discovery-feed.xml'] = renderFeed(scenarios, base);
  const urls = indexPaths.map(path => new URL(path, base).href);
  files['discovery-sitemap.xml'] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(url => `  <url><loc>${h(url)}</loc></url>`).join('\n')}\n</urlset>\n`;
  const manifestFiles = [...Object.keys(files), 'discovery-manifest.mjs', 'discovery.mjs', 'discovery.css'].sort();
  files['discovery-manifest.mjs'] = `/** Generated manifest. Files and indexed URLs are relative to the deployment root. */\nexport const DISCOVERY_FILES = Object.freeze(${JSON.stringify(manifestFiles, null, 2)});\nexport const DISCOVERY_URLS = Object.freeze(${JSON.stringify(indexPaths, null, 2)});\nexport const DISCOVERY_INDEX_PATHS = DISCOVERY_URLS;\n`;
  return { files, urls, indexPaths, public_url: base.href, html_pages: Object.keys(files).filter(file => file.endsWith('.html')).length };
}

export async function buildDiscovery(argv, output = text => process.stdout.write(text + '\n')) {
  const args = { directory: fileURLToPath(new URL('../dist/', import.meta.url)), dryRun: false }, seen = new Set();
  for (let index = 0; index < argv.length; index++) {
    const option = argv[index];
    if (seen.has(option)) throw new Error('duplicate_option'); seen.add(option);
    if (option === '--dry-run') { args.dryRun = true; continue; }
    const key = { '--public-url': 'publicUrl', '--directory': 'directory' }[option];
    if (!key || !argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error('arguments');
    args[key] = argv[++index];
  }
  const plan = renderDiscoveryFiles(args);
  const result = await writePublicFiles(args.directory, plan.files, args);
  output(JSON.stringify({ ok: true, ...result, public_url: plan.public_url, html_pages: plan.html_pages, indexable_urls: plan.urls.length,
    variants_per_scenario: 8, languages: DISCOVERY_LANGUAGES, network_performed: false, published: false }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildDiscovery(process.argv.slice(2)).catch(error => {
  process.stderr.write(JSON.stringify({ ok: false, error: error.message, files_replaced: error.files_replaced || [], publication_attempted: false }) + '\n');
  process.exitCode = 1;
});
