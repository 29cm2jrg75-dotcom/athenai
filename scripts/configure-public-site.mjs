#!/usr/bin/env node
/* Local metadata configuration for the application and all public documents. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureSharingHtml } from './configure-sharing.mjs';
import { PUBLIC_LANGUAGES, PUBLIC_PAGES } from './public-pages.mjs';
import { normalizePublicBase, loadPublicContent, replacePublicSeoBlock, escapeHtml, jsonForHtml } from './build-public-pages.mjs';
import { inspectPublicTarget, writePublicFiles } from './public-site-files.mjs';
import { DISCOVERY_URLS } from '../dist/discovery-manifest.mjs';

const pages = Object.freeze(['index.html', ...PUBLIC_PAGES.map(page => page.file)]);
const publicContent = await loadPublicContent();

function rootSchema(html, base) {
  const start = '<!-- athenos-root-seo:start -->', end = '<!-- athenos-root-seo:end -->';
  const block = `${start}\n  <script type="application/ld+json" id="athenos-site-schema">${jsonForHtml({ '@context': 'https://schema.org', '@type': 'WebSite', '@id': base.href + '#website', url: base.href, name: 'AthenOS · HaLab', inLanguage: PUBLIC_LANGUAGES.map(item => item.lang) })}</script>\n${end}`;
  const a = html.indexOf(start), b = html.indexOf(end);
  if (a === -1 && b === -1) return html.replace('</head>', block + '\n</head>');
  if (a < 0 || b < a || html.indexOf(start, a + 1) >= 0 || html.indexOf(end, b + 1) >= 0 || b > html.indexOf('</head>')) throw new Error('root_seo_markers');
  return html.slice(0, a) + block + html.slice(b + end.length);
}

export function planPublicSite(htmlFiles, { publicUrl, githubUrl = '', includeDiscovery = false } = {}) {
  const base = normalizePublicBase(publicUrl), image = new URL('athenos-mark.png', base).href;
  const result = {}, urls = [];
  for (const file of pages) {
    const page = PUBLIC_PAGES.find(item => item.file === file);
    const url = new URL(page ? page.path : './', base).href;
    const plan = configureSharingHtml(htmlFiles[file], { publicUrl: url, githubUrl });
    if (!plan.ok) throw new Error(file + ':' + plan.error);
    let html = plan.html
      .replace(`<meta property="og:image" content="${escapeHtml(plan.image_url)}">`, `<meta property="og:image" content="${escapeHtml(image)}">`)
      .replace(`<meta name="twitter:image" content="${escapeHtml(plan.image_url)}">`, `<meta name="twitter:image" content="${escapeHtml(image)}">`);
    html = page ? replacePublicSeoBlock(html, page, publicContent[page.language], base) : rootSchema(html, base);
    result[file] = html.replace(/[\t ]+$/gm, '');
    urls.push(url);
  }
  if (includeDiscovery) for (const path of [...DISCOVERY_URLS, 'demos/', 'en/demos/', 'spread/', 'en/spread/']) {
    if (!/^(?:[a-z0-9-]+\/)+$/.test(path)) throw new Error('discovery_path');
    const url = new URL(path, base).href;
    if (!urls.includes(url)) urls.push(url);
  }
  const sitemap = new URL('sitemap.xml', base).href;
  result['robots.txt'] = `User-agent: *\nAllow: /\n\nSitemap: ${sitemap}\n`;
  result['sitemap.xml'] = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(url => `  <url><loc>${escapeHtml(url)}</loc></url>`).join('\n') + '\n</urlset>\n';
  return { files: result, public_url: base.href, urls, image_url: image, sitemap_url: sitemap };
}

export async function configurePublicSite(argv, output = value => process.stdout.write(value + '\n')) {
  const args = { directory: fileURLToPath(new URL('../dist/', import.meta.url)), dryRun: false, githubUrl: '', includeDiscovery: false }, seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const option = argv[i]; if (seen.has(option)) throw new Error('duplicate_option'); seen.add(option);
    if (option === '--dry-run') { args.dryRun = true; continue; }
    if (option === '--include-discovery') { args.includeDiscovery = true; continue; }
    const key = { '--public-url': 'publicUrl', '--github-url': 'githubUrl', '--directory': 'directory' }[option];
    if (!key || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error('arguments'); args[key] = argv[++i];
  }
  args.directory = resolve(args.directory);
  // Only inventory pages that really exist; a sitemap is not proof of indexing.
  if (args.includeDiscovery) for (const path of [...DISCOVERY_URLS, 'demos/', 'en/demos/', 'spread/', 'en/spread/']) {
    const target = await inspectPublicTarget(args.directory, path + 'index.html');
    if (target.previous === null || !target.previous.includes('<!doctype html>')) throw new Error('discovery_html_required:' + path);
  }
  const source = {};
  for (const file of pages) {
    const target = await inspectPublicTarget(args.directory, file);
    if (target.previous === null) throw new Error('html_file_required:' + file);
    source[file] = target.previous;
  }
  const plan = planPublicSite(source, args);
  // Re-read every input before staging any write, to avoid replacing a known stale page.
  for (const file of pages) if (await readFile(resolve(args.directory, file), 'utf8') !== source[file]) throw new Error('file_changed:' + file);
  const written = await writePublicFiles(args.directory, plan.files, args);
  output(JSON.stringify({ ok: true, dry_run: args.dryRun, public_url: plan.public_url,
    pages: plan.urls, image_url: plan.image_url, sitemap_url: plan.sitemap_url,
    ...written, network_performed: false, published: false }, null, 2));
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) configurePublicSite(process.argv.slice(2)).catch(error => {
  process.stderr.write(JSON.stringify({ ok: false, error: error.message, files_replaced: error.files_replaced || [], publication_attempted: false }) + '\n'); process.exitCode = 1;
});
