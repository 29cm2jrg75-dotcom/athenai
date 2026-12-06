#!/usr/bin/env node
/** Static, multilingual public documents. No remote translation, network or deployment. */
import { readFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_LANGUAGES, PUBLIC_PAGES, publicPage, relativePublicHref } from './public-pages.mjs';
import { validatePublicShareUrl } from '../dist/share.mjs';
import { writePublicFiles } from './public-site-files.mjs';

export const escapeHtml = text => String(text).replace(/[&"<>']/g, character => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;', "'": '&#39;' })[character]);
export const jsonForHtml = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function normalizePublicBase(publicUrl) {
  const checked = validatePublicShareUrl(publicUrl);
  if (!checked.ok) throw new Error('public_url:' + checked.reason);
  const base = new URL(checked.url);
  if (/\/index\.html?$/i.test(base.pathname)) base.pathname = base.pathname.replace(/index\.html?$/i, '');
  else if (/\.html?$/i.test(base.pathname)) throw new Error('site_directory_required');
  else if (!base.pathname.endsWith('/')) base.pathname += '/';
  return base;
}

const keys = {
  shared: 'subtitle skip nav lab about guide language contents openLab download devGuide license downloadsLanguageNote footer offlineTitle offlineReturnTitle offlineReturnHint'.split(' '),
  about: 'title description eyebrow heading intro roleHeading roles problemsHeading problems audienceHeading audience toolsHeading tools knowledgeHeading knowledge boundaryHeading boundary storageHeading storage analytics reuseHeading reuse compatibility guideLink'.split(' '),
  guide: 'title description eyebrow heading intro stepsHeading steps exampleHeading example verdictHeading verdict integrity resultHeading result limits aboutLink'.split(' '),
};

export function validatePublicContent(catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog) || Object.keys(catalog).sort().join() !== 'about,guide,shared') throw new Error('content_sections');
  for (const [section, expected] of Object.entries(keys)) {
    const record = catalog[section];
    if (!record || typeof record !== 'object' || Array.isArray(record) || Object.keys(record).sort().join() !== [...expected].sort().join()) throw new Error('content_keys:' + section);
    for (const [key, value] of Object.entries(record)) {
      if (['roles', 'problems', 'steps'].includes(key)) {
        const [length, width] = { roles: [3, 3], problems: [4, 2], steps: [6, 2] }[key];
        if (!Array.isArray(value) || value.length !== length || value.some(row => !Array.isArray(row) || row.length !== width || row.some(text => typeof text !== 'string' || !text.trim() || text.length > 6000))) throw new Error('content_rows:' + key);
      } else if (typeof value !== 'string' || !value.trim() || value.length > 6000) throw new Error('content_text:' + key);
    }
  }
  return catalog;
}

export async function loadPublicContent(directory = fileURLToPath(new URL('../i18n/public-content/', import.meta.url))) {
  const root = resolve(directory), info = await lstat(root);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('content_directory');
  const entries = await Promise.all(PUBLIC_LANGUAGES.map(async language => {
    const path = resolve(root, language.id + '.json'), info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 64000) throw new Error('content_file');
    return [language.id, validatePublicContent(JSON.parse(await readFile(path, 'utf8')))];
  }));
  return Object.fromEntries(entries);
}

export function publicSeoBlock(page, catalog, base) {
  const language = PUBLIC_LANGUAGES.find(item => item.id === page.language), text = catalog[page.kind];
  const url = new URL(page.path, base).href;
  const alternates = PUBLIC_LANGUAGES.map(item => `  <link rel="alternate" hreflang="${item.lang}" href="${escapeHtml(new URL(publicPage(item.id, page.kind).path, base).href)}">`).join('\n');
  const schema = { '@context': 'https://schema.org', '@graph': [
    { '@type': page.kind === 'about' ? 'AboutPage' : 'WebPage', '@id': url + '#page', url, name: text.heading, description: text.description, inLanguage: language.lang,
      isPartOf: { '@type': 'WebSite', '@id': base.href + '#website', url: base.href, name: 'AthenOS · HaLab' }, breadcrumb: { '@id': url + '#breadcrumb' } },
    { '@type': 'BreadcrumbList', '@id': url + '#breadcrumb', itemListElement: [
      { '@type': 'ListItem', position: 1, name: catalog.shared.lab, item: base.href },
      { '@type': 'ListItem', position: 2, name: catalog.shared[page.kind], item: url },
    ] },
  ] };
  return `<!-- athenos-public-seo:start -->\n${alternates}\n  <link rel="alternate" hreflang="x-default" href="${escapeHtml(new URL(publicPage('ru', page.kind).path, base).href)}">\n  <script type="application/ld+json" id="athenos-public-schema">${jsonForHtml(schema)}</script>\n<!-- athenos-public-seo:end -->`;
}

export function replacePublicSeoBlock(html, page, catalog, base) {
  const start = '<!-- athenos-public-seo:start -->', end = '<!-- athenos-public-seo:end -->';
  const a = html.indexOf(start), b = html.indexOf(end);
  if (a < 0 || b < a || html.indexOf(start, a + 1) >= 0 || html.indexOf(end, b + 1) >= 0 || b > html.indexOf('</head>')) throw new Error('public_seo_markers');
  return html.slice(0, a) + publicSeoBlock(page, catalog, base) + html.slice(b + end.length);
}

export function renderPublicPage(page, catalog, base) {
  validatePublicContent(catalog);
  const language = PUBLIC_LANGUAGES.find(item => item.id === page.language), s = catalog.shared, t = catalog[page.kind];
  const h = escapeHtml, href = target => h(relativePublicHref(page.file, target));
  const app = href('') + '?lang=' + page.language;
  const relatedKind = page.kind === 'about' ? 'guide' : 'about', related = href(publicPage(page.language, relatedKind).path);
  const paragraphs = (...texts) => texts.map(text => `<p>${h(text)}</p>`).join('\n');
  const section = (id, heading, body) => `<section id="${id}"><h2>${h(heading)}</h2>${body}</section>`;
  let body;
  if (page.kind === 'about') body =
    section('roles', t.roleHeading, `<div class="role-flow">${t.roles.map(([name, title, detail]) => `<div><span>${h(name)}</span><strong>${h(title)}</strong><small>${h(detail)}</small></div>`).join('')}</div>`) +
    section('problems', t.problemsHeading, `<ul class="feature-list">${t.problems.map(([title, detail]) => `<li><strong>${h(title)}</strong>${h(detail)}</li>`).join('')}</ul>`) +
    section('audience', t.audienceHeading, paragraphs(t.audience)) + section('tools', t.toolsHeading, paragraphs(t.tools)) +
    section('knowledge', t.knowledgeHeading, paragraphs(t.knowledge)) +
    `<aside class="note" id="boundaries"><h2>${h(t.boundaryHeading)}</h2><p>${h(t.boundary)}</p></aside>` +
    section('storage', t.storageHeading, paragraphs(t.storage, t.analytics)) +
    section('reuse', t.reuseHeading, paragraphs(t.reuse) + `<div class="download-row"><a class="button secondary" href="${href('AthenOS_Source.zip')}" download="AthenOS_Source.zip">${h(s.download)}</a><a href="${href('DEVELOPMENT.md')}" download="DEVELOPMENT.md">${h(s.devGuide)}</a><a href="${href('LICENSE.txt')}" download="LICENSE.txt">${h(s.license)}</a></div><p class="document-note">${h(s.downloadsLanguageNote)}</p>` + paragraphs(t.compatibility));
  else body = section('steps', t.stepsHeading, `<ol class="steps">${t.steps.map(([title, detail]) => `<li><strong>${h(title)}</strong>${h(detail)}</li>`).join('')}</ol>`) +
    section('example', t.exampleHeading, paragraphs(t.example)) + section('verdict', t.verdictHeading, paragraphs(t.verdict, t.integrity)) +
    section('result', t.resultHeading, paragraphs(t.result)) + `<aside class="note">${h(t.limits)}</aside>`;
  const url = new URL(page.path, base).href, image = new URL('athenos-mark.png', base).href;
  const toc = page.kind === 'about' ? [['problems', t.problemsHeading], ['tools', t.toolsHeading], ['boundaries', t.boundaryHeading], ['reuse', t.reuseHeading]] : [['steps', t.stepsHeading], ['example', t.exampleHeading], ['verdict', t.verdictHeading], ['result', t.resultHeading]];
  return `<!doctype html>
<html lang="${language.lang}" dir="${language.dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${h(t.description)}">
  <meta name="referrer" content="no-referrer">
  <meta name="theme-color" content="#080b12">
  <meta http-equiv="x-dns-prefetch-control" content="off">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="AthenOS · HaLab">
  <meta property="og:title" content="${h(t.title)}">
  <meta property="og:description" content="${h(t.description)}">
  <meta property="og:locale" content="${language.locale}">
  <meta name="twitter:card" content="summary">
  <meta name="twitter:title" content="${h(t.title)}">
  <meta name="twitter:description" content="${h(t.description)}">
  <title>${h(t.title)}</title>
  <link rel="icon" href="${href('athenos-mark.png')}" type="image/png">
  <link rel="stylesheet" href="${href('public.css')}">
  <meta name="athenos-public-url" content="${h(url)}">
  <meta name="athenos-github-url" content="">
  <link rel="canonical" href="${h(url)}">
  <meta property="og:url" content="${h(url)}">
  <meta property="og:image" content="${h(image)}">
  <meta name="twitter:image" content="${h(image)}">
${publicSeoBlock(page, catalog, base)}
</head>
<body>
  <a class="skip-link" href="#content">${h(s.skip)}</a>
  <header><a class="brand" href="${app}"><img src="${href('athenos-mark.png')}" alt="" width="44" height="44"><span>ATHENOS <small>${h(s.subtitle)}</small></span></a><nav aria-label="${h(s.nav)}"><a href="${app}">${h(s.lab)}</a><a href="${related}">${h(s[relatedKind])}</a></nav></header>
  <nav class="language-nav" aria-label="${h(s.language)}">${PUBLIC_LANGUAGES.map(item => `<a href="${href(publicPage(item.id, page.kind).path)}" lang="${item.lang}" hreflang="${item.lang}" dir="auto"${item.id === page.language ? ' aria-current="page"' : ''}>${h(item.label)}</a>`).join('')}</nav>
  <main id="content" tabindex="-1">
    <ol class="breadcrumbs" aria-label="${h(s.nav)}"><li><a href="${href('')}">${h(s.lab)}</a></li><li aria-current="page">${h(s[page.kind])}</li></ol>
    <p class="eyebrow">${h(t.eyebrow)}</p>
    <h1>${h(t.heading)}</h1>
    <p class="lead">${h(t.intro)}</p>
    <a class="button" href="${app}">${h(s.openLab)}</a>
    <nav class="contents-nav" aria-label="${h(s.contents)}">${toc.map(([id, title]) => `<a href="#${id}">${h(title)}</a>`).join('')}</nav>
    ${body}
    <a class="button" href="${app}">${h(s.openLab)}</a>
    <p><a href="${related}">${h(t.guideLink || t.aboutLink)}</a></p>
  </main>
  <footer>${h(s.footer)}</footer>
</body>
</html>
`;
}

export function renderPublicPages(catalogs, { publicUrl } = {}) {
  const base = normalizePublicBase(publicUrl), files = {};
  if (Object.keys(catalogs).sort().join() !== PUBLIC_LANGUAGES.map(item => item.id).sort().join()) throw new Error('content_languages');
  for (const page of PUBLIC_PAGES) files[page.file] = renderPublicPage(page, catalogs[page.language], base);
  return { files, public_url: base.href, urls: PUBLIC_PAGES.map(page => new URL(page.path, base).href) };
}

export async function buildPublicPages(argv, output = text => process.stdout.write(text + '\n')) {
  const args = { directory: fileURLToPath(new URL('../dist/', import.meta.url)), dryRun: false }, seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i]; if (seen.has(option)) throw new Error('duplicate_option'); seen.add(option);
    if (option === '--dry-run') { args.dryRun = true; continue; }
    const key = { '--public-url': 'publicUrl', '--directory': 'directory' }[option];
    if (!key || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('arguments'); args[key] = argv[++i];
  }
  const plan = renderPublicPages(await loadPublicContent(), args);
  const result = await writePublicFiles(args.directory, plan.files, args);
  output(JSON.stringify({ ok: true, ...result, public_url: plan.public_url, languages: PUBLIC_LANGUAGES.map(item => item.id), pages: plan.urls, network_performed: false, published: false }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) buildPublicPages(process.argv.slice(2)).catch(error => {
  process.stderr.write(JSON.stringify({ ok: false, error: error.message, files_replaced: error.files_replaced || [], publication_attempted: false }) + '\n'); process.exitCode = 1;
});
