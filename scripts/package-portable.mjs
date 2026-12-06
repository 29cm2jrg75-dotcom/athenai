#!/usr/bin/env node
/**
 * Package the trusted, local Handoff Lab modules into one offline HTML file.
 * This is a deliberately bounded packager, not a general JavaScript compiler.
 * It reads source only, checks syntax without executing it, and performs no network I/O.
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validatePublicShareUrl } from '../dist/share.mjs';
import { PUBLIC_LANGUAGES, PUBLIC_PAGES } from './public-pages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const globals = Object.freeze({
  './core.mjs': 'Core',
  './workspace-store.mjs': 'WorkspaceStore',
  './reliability.mjs': 'Reliability',
  './progress.mjs': 'Progress',
  './reliability-ui.mjs': 'ReliabilityUI',
  './seed.mjs': 'Seed',
  './matrix.mjs': 'Matrix',
  './telemetry.mjs': 'Telemetry',
  './planning.mjs': 'Planning',
  './public-demo.mjs': 'PublicDemo',
  './insights.mjs': 'Insights',
  './guardian.mjs': 'Guardian',
  './centerfx.mjs': 'CenterFX',
  './mission.mjs': 'Mission',
  './mission-ui.mjs': 'MissionUI',
  './share.mjs': 'Share',
  './share-ui.mjs': 'ShareUI',
  './locales.mjs': 'LocaleData',
  './i18n.mjs': 'I18n',
  './access.mjs':'Access',
  './access-ui.mjs':'AccessUI',
  './files.mjs':'Files',
  './files-ui.mjs':'FilesUI',
});

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function hash(text, encoding = 'base64') {
  return createHash('sha256').update(text, 'utf8').digest(encoding);
}

function replaceExactlyOnce(text, expression, replacement, description) {
  let matches = 0;
  const result = text.replace(expression, (...args) => {
    matches += 1;
    return typeof replacement === 'function' ? replacement(...args) : replacement;
  });
  ensure(matches === 1, `${description}: expected exactly one match, found ${matches}.`);
  return result;
}

function makeModule(filename, source, namespace) {
  const dependencies = [];
  const exportedNames = [];
  let body = source.replace(
    /^import\s+\{([\s\S]*?)\}\s+from\s+(['"])([^'"]+)\2\s*;[\t ]*\r?\n?/gm,
    (_match, bindings, _quote, specifier) => {
      const importedNamespace = globals[specifier];
      ensure(importedNamespace, `${filename}: unsupported dependency ${specifier}.`);
      const members = bindings.split(',').map(binding => binding.trim()).filter(Boolean);
      ensure(members.every(member => /^[A-Za-z_$][\w$]*(?:\s+as\s+[A-Za-z_$][\w$]*)?$/.test(member)),
        `${filename}: unsupported named-import syntax.`);
      dependencies.push(`const { ${members.map(member => member.replace(/\s+as\s+/, ': ')).join(', ')} } = ${importedNamespace};`);
      return '';
    },
  );
  body = body.replace(/^export\s+((?:async\s+)?(?:function|class|const|let|var)\s+)([A-Za-z_$][\w$]*)/gm,
    (_match, declaration, identifier) => {
      exportedNames.push(identifier);
      return `${declaration}${identifier}`;
    });
  ensure(!/^\s*(?:import|export)\b/m.test(body), `${filename}: unsupported module declaration remains.`);
  ensure(!/\bimport\s*\(/.test(body), `${filename}: dynamic imports are not supported in the offline package.`);
  ensure(new Set(exportedNames).size === exportedNames.length, `${filename}: repeated exported identifier.`);

  const preamble = dependencies.length ? `${dependencies.join('\n')}\n\n` : '';
  if (namespace) {
    ensure(exportedNames.length > 0, `${filename}: no named exports were found.`);
    return `const ${namespace} = (() => {\n${preamble}${body}\nreturn Object.freeze({ ${exportedNames.join(', ')} });\n})();\n`;
  }
  ensure(exportedNames.length === 0, `${filename}: the application entry must not export bindings.`);
  return `(() => {\n${preamble}${body}\n})();\n`;
}

function verifyCss(css) {
  ensure(!/@import\b/i.test(css), 'The offline stylesheet must not use @import.');
  ensure(!/<\/style/i.test(css), 'The stylesheet contains an unexpected closing style tag.');
  const urls = css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi);
  for (const match of urls) {
    const url = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    ensure(/^(?:data:|#)/i.test(url), `The stylesheet references an external resource: ${url}`);
  }
}

function verifyMarkupResources(html, { allowGuideBrand = false } = {}) {
  const tags = html.matchAll(/<(?:script|link|img|iframe|frame|audio|video|source|object|embed)\b[^>]*>/gi);
  for (const tag of tags) {
    // Only the exact canonical-only tag emitted by configure-sharing is
    // exempt. Extra or duplicate attributes and mixed rel tokens fail below.
    const canonical = tag[0].match(/^<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?>$/i);
    if (canonical) {
      ensure(validatePublicShareUrl(canonical[1]).ok, 'The canonical URL failed public sharing validation.');
      continue;
    }
    const references = tag[0].matchAll(/\b(?:src|href|data)\s*=\s*(['"])(.*?)\1/gi);
    for (const reference of references) {
      if (allowGuideBrand && reference[2] === '__ATHENOS_OFFLINE_ASSET_brand__') continue;
      ensure(/^(?:data:|#)/i.test(reference[2]), `An unpackaged resource remains: ${reference[2]}`);
    }
  }
}

const publicDocumentDownloads = Object.freeze({
  '/AthenOS_Source.zip': ['source', 'AthenOS_Source.zip'],
  '/DEVELOPMENT.md': ['development', 'DEVELOPMENT.md'],
  '/SELF_HOSTING.md': ['hosting', 'SELF_HOSTING.md'],
  '/SERVER_GUIDE.md': ['server', 'SERVER_GUIDE.md'],
  '/GLOSSARY.md': ['glossary', 'GLOSSARY.md'],
  '/LICENSE.txt': ['license', 'LICENSE.txt'],
});
const htmlText = value => String(value).replace(/[&"<>]/g, character => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[character]);

/** A single local document avoids circular Blob URLs across translated guides. */
export function createOfflinePublicGuide({ pages, catalogs, css, brandData }) {
  verifyCss(css);
  ensure(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(brandData), 'The offline guide requires an embedded brand image.');
  const brandReference = '__ATHENOS_OFFLINE_ASSET_brand__';
  const identities = new Set();
  ensure(Array.isArray(pages) && pages.length > 0, 'Public guide pages are required.');
  for (const page of pages) {
    ensure(PUBLIC_PAGES.some(known => known.file === page.file && known.language === page.language && known.kind === page.kind), 'Unknown public guide page.');
    ensure(!identities.has(page.file), 'Repeated public guide page.'); identities.add(page.file);
  }
  const languages = PUBLIC_LANGUAGES.filter(language => pages.some(page => page.language === language.id));
  for (const language of languages) {
    ensure(['about','guide'].every(kind => pages.some(page => page.language === language.id && page.kind === kind)), 'Both guide kinds are required for each language.');
    const shared = catalogs[language.id]?.shared;
    ensure(shared && ['offlineTitle','offlineReturnTitle','offlineReturnHint','about','guide','language','footer'].every(key => typeof shared[key] === 'string' && shared[key]), 'Missing localized offline guide labels: ' + language.id);
  }
  function section(page) {
    const { html, language: languageId, kind } = page;
    const id = languageId + '-' + kind;
    const language = PUBLIC_LANGUAGES.find(item => item.id === languageId);
    const shared = catalogs[languageId].shared;
    const mains = [...html.matchAll(/<main\b[^>]*>([\s\S]*?)<\/main>/gi)];
    ensure(mains.length === 1, `${id}: expected one public main element.`);
    let content = mains[0][1];
    ensure(!/<(?:script|iframe|frame|object|embed|form|base)\b/i.test(content), `${id}: unsupported active document element.`);
    ensure(!/\bon\w+\s*=/i.test(content), `${id}: inline handlers are not allowed.`);
    const localIds = new Set([...content.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map(match => match[1]));
    content = content.replace(/<a\b[^>]*>/gi, tag => {
      const links = [...tag.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gi)];
      ensure(links.length === 1, `${id}: every guide link requires one quoted href.`);
      const href = links[0][2].replaceAll('&amp;', '&');
      const url = new URL(href, 'https://offline.invalid/' + page.path);
      let replacement;
      if (url.origin === 'https://offline.invalid') {
        const target = PUBLIC_PAGES.find(item => url.pathname === '/' + item.path || url.pathname === '/' + item.file);
        if (url.pathname === '/' || url.pathname === '/index.html') {
          ensure([...url.searchParams.keys()].every(key => key === 'lang') && (!url.searchParams.has('lang') || PUBLIC_LANGUAGES.some(item => item.id === url.searchParams.get('lang'))), 'Unsupported laboratory query.');
          replacement = '#offline-return-' + id;
        } else if (target) {
          ensure(identities.has(target.file) && !url.search, 'Unpackaged guide language or query.');
          replacement = '#' + target.language + '-' + target.kind;
          if (url.hash && url.hash !== '#content') replacement += '-' + decodeURIComponent(url.hash.slice(1));
        } else if (publicDocumentDownloads[url.pathname] && !url.search && !url.hash) {
          const [key, filename] = publicDocumentDownloads[url.pathname];
          replacement = `__ATHENOS_OFFLINE_ASSET_${key}__`;
          if (!/\bdownload(?:\s*=|\s|>)/i.test(tag)) tag = tag.replace(/>$/, ` download="${filename}">`);
        } else throw new Error(`${id}: unsupported guide link ${href}.`);
      } else {
        ensure(validatePublicShareUrl(href).ok, `${id}: unsupported guide link ${href}.`);
        replacement = href;
      }
      return tag.replace(/\bhref\s*=\s*(["'])(.*?)\1/i, `href="${htmlText(replacement)}"`);
    });
    content = content.replace(/\bid="([A-Za-z][\w-]*)"/g, (_match, localId) => `id="${id}-${localId}"`);
    content = content.replace(/\b(aria-labelledby|aria-describedby)="([^"]*)"/g, (_match, attribute, value) => `${attribute}="${value.split(/\s+/).map(key => localIds.has(key) ? id + '-' + key : key).join(' ')}"`);
    content = content.replace(/\bsrc="([^"]*)"/g, (_match, src) => {
      const url = new URL(src, 'https://offline.invalid/' + page.path);
      return url.origin === 'https://offline.invalid' && url.pathname === '/athenos-mark.png' ? `src="${brandReference}"` : _match;
    });
    content = content.replace(/<(\/?)(h[1-5])\b/gi, (_all, slash, heading) => `<${slash}h${Number(heading[1]) + 1}`);
    verifyMarkupResources(content, { allowGuideBrand: true });
    const navigation = languages.map(item => `<a href="#${item.id}-${kind}" lang="${item.lang}" dir="auto">${htmlText(item.label)}</a>`).join(' ');
    return `<article id="${id}" class="offline-public-page" lang="${language.lang}" dir="${language.dir}"><p class="eyebrow">${htmlText(shared.offlineTitle)}</p><nav aria-label="${htmlText(shared.language)}">${navigation}</nav><nav aria-label="HaLab"><a href="#${languageId}-about">${htmlText(shared.about)}</a><a href="#${languageId}-guide">${htmlText(shared.guide)}</a><a href="#offline-return-${id}">${htmlText(shared.offlineReturnTitle)}</a></nav><aside id="offline-return-${id}" class="note"><strong>${htmlText(shared.offlineReturnTitle)}.</strong> ${htmlText(shared.offlineReturnHint)}</aside>${content}<p class="offline-attribution">${htmlText(shared.footer)}</p></article>`;
  }
  const sections = pages.map(section).join('\n');
  const styleText = `\n${css}\n.offline-public-page{scroll-margin-top:1.5rem;border-top:1px solid #294032;margin-top:3rem;padding-top:1.5rem}.offline-public-page nav{display:flex;flex-wrap:wrap;gap:.75rem;margin-block:1rem}.offline-attribution{margin-block:2rem;color:#a6bbc9}header img{width:2.5rem;height:2.5rem;object-fit:contain}\n`;
  verifyCss(styleText);
  const html = `<!doctype html>
<html lang="${languages[0].lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><meta http-equiv="x-dns-prefetch-control" content="off">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'sha256-${hash(styleText)}'; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>AthenOS · HaLab</title><link rel="icon" href="${brandReference}" type="image/png"><style>${styleText}</style></head>
<body><header><span><img src="${brandReference}" alt=""> ATHENOS · HaLab</span><nav aria-label="HaLab">${languages.map(item => `<a href="#${item.id}-about" lang="${item.lang}" dir="auto">${htmlText(item.label)}</a>`).join(' ')}</nav></header>
<main id="content"><h1>AthenOS · HaLab</h1>${sections}</main><footer>AthenOS · HaLab</footer></body></html>`;
  verifyMarkupResources(html, { allowGuideBrand: true });
  return html;
}

export function markOfflinePublicLinks(html) {
  const counts = { about: 0, guide: 0 };
  const updated = html.replace(/<a\b[^>]*\bdata-online-only\b[^>]*>[\s\S]*?<\/a>/g, '').replace(/\bhref="\.\/(?:([a-z]{2})\/)?(about|guide)\/"/g, (all, prefix, section) => {
    const language = prefix || 'ru';
    if (!PUBLIC_PAGES.some(page => page.language === language && page.kind === section)) return all;
    counts[section] += 1;
    return `href="#offline-${language}-${section}" data-offline-document="${section}" data-offline-language="${language}"`;
  });
  ensure(counts.about > 0 && counts.guide > 0, 'Both offline public-document links must be present.');
  return updated;
}

export function resolveOfflinePublicGuide(template, assets) {
  return template.replace(/__ATHENOS_OFFLINE_ASSET_([a-z]+)__/g, (_marker, key) => {
    const value = assets[key];
    const valid = typeof value === 'string' && (key === 'brand'
      ? /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value)
      : /^blob:[^\s"'<>]+$/.test(value));
    if (!valid) throw new Error('Missing local guide asset: ' + key);
    return value;
  });
}

export async function packagePortable({ sourceRoot = root, outputPath } = {}) {
const dist = resolve(sourceRoot, 'dist');
const destination = outputPath ? resolve(outputPath) : resolve(sourceRoot, 'releases', 'AthenOS_Handoff_Lab.html');
const names = ['index.html', 'style.css', 'workspace-store.mjs', 'reliability.mjs', 'progress.mjs', 'reliability-ui.mjs', 'reliability.css', 'core.mjs', 'seed.mjs', 'matrix.mjs', 'telemetry.mjs', 'planning.mjs', 'public-demo.mjs', 'insights.mjs', 'guardian.mjs', 'centerfx.mjs', 'mission.mjs', 'mission-ui.mjs', 'share.mjs', 'share-ui.mjs', 'locales.mjs', 'i18n.mjs', 'access.mjs','access-ui.mjs','access.css','files.mjs','files-ui.mjs','files.css','app.mjs', 'favicon.svg'];
const contents = await Promise.all(names.map(name => readFile(resolve(dist, name), 'utf8')));
const files = Object.fromEntries(names.map((name, index) => [name, contents[index].replace(/\r\n?/g, '\n')]));
// The standalone file has no indexable site URL. Keep the online JSON-LD in
// source pages, but omit this known inert metadata script from the offline file.
const rootSchema=/<script\b(?=[^>]*\btype=['"]application\/ld\+json['"])(?=[^>]*\bid=['"]athenos-site-schema['"])[^>]*>([\s\S]*?)<\/script>/gi;
const schemaBlocks=[...files['index.html'].matchAll(rootSchema)];
ensure(schemaBlocks.length<=1,'Repeated root JSON-LD metadata.');
if(schemaBlocks.length){JSON.parse(schemaBlocks[0][1]);files['index.html']=files['index.html'].replace(rootSchema,'');}

const brandData='data:image/png;base64,'+(await readFile(resolve(dist,'athenos-mark.png'))).toString('base64');
files['index.html']=files['index.html'].replaceAll('src="./athenos-mark.png"','src="'+brandData+'"');
files['index.html']=markOfflinePublicLinks(files['index.html']);
for(const name of names.filter(name=>name.endsWith('.mjs')))files[name]=files[name].replaceAll('src="./athenos-mark.png"','src="${BrandAsset}"');
const pages=await Promise.all(PUBLIC_PAGES.map(async page=>({...page,html:await readFile(resolve(dist,page.file),'utf8')})));
const catalogs=Object.fromEntries(await Promise.all(PUBLIC_LANGUAGES.map(async language=>[language.id,JSON.parse(await readFile(resolve(sourceRoot,'i18n/public-content',language.id+'.json'),'utf8'))])));
const publicCss=await readFile(resolve(dist,'public.css'),'utf8');
const offlinePublicGuide=createOfflinePublicGuide({pages,catalogs,css:publicCss,brandData});
const guideStyleDigest=hash(offlinePublicGuide.match(/<style>([\s\S]*?)<\/style>/)[1]);

// Offline downloads share one embedded value, even when linked from several pages.
const offlineAssets={};
for(const [key,name,type] of [['source','AthenOS_Source.zip','application/zip'],['development','DEVELOPMENT.md','text/markdown;charset=utf-8'],['hosting','SELF_HOSTING.md','text/markdown;charset=utf-8'],['server','SERVER_GUIDE.md','text/markdown;charset=utf-8'],['glossary','GLOSSARY.md','text/markdown;charset=utf-8'],['license','LICENSE.txt','text/plain;charset=utf-8']]){
 const payload=await readFile(resolve(dist,name));offlineAssets[key]='data:'+type+';base64,'+payload.toString('base64');
 let count=0;
 for(const module of names.filter(name=>name.endsWith('.mjs'))){
  const needle='href="./'+name+'"';
  count+=files[module].split(needle).length-1;
  files[module]=files[module].replaceAll(needle,'href="${OfflineAssets.'+key+'}"');
 }
 ensure(count>0,'Missing download control: '+name);
}
for(const name of ['style.css','access.css','files.css','reliability.css'])verifyCss(files[name]);
let javascript = [
  '/* AthenOS Handoff Lab — standalone offline package. Source modules retain isolated scopes. */',
  'const OfflineAssetData='+JSON.stringify(offlineAssets)+';',
  // Preview servers may insert live-reload scripts before the first raw
  // closing body tag, even inside a JS string. JSON Unicode escapes preserve
  // the guide HTML at runtime while keeping that markup out of this module.
  'const OfflinePublicGuideTemplate='+JSON.stringify(offlinePublicGuide).replace(/</g,'\\u003c')+';',
  'const resolveOfflinePublicGuide='+resolveOfflinePublicGuide.toString()+';',
  `const BrandAsset=document.querySelector('.brand-asset').getAttribute('src');document.querySelector('link[rel=icon]').setAttribute('href',BrandAsset);`,
  `const OfflineAssets=(()=>{const assets=Object.fromEntries(Object.entries(OfflineAssetData).map(([key,value])=>{const separator=value.indexOf(',');const type=value.slice(5,value.indexOf(';base64,'));const bytes=Uint8Array.from(atob(value.slice(separator+1)),character=>character.charCodeAt(0));return [key,URL.createObjectURL(new Blob([bytes],{type}))];}));assets.publicGuide=URL.createObjectURL(new Blob([resolveOfflinePublicGuide(OfflinePublicGuideTemplate,{...assets,brand:BrandAsset})],{type:'text/html;charset=utf-8'}));return Object.freeze(assets);})();`,
  `for(const link of document.querySelectorAll('a[data-offline-document]')){link.href=OfflineAssets.publicGuide+'#'+(link.dataset.offlineLanguage||'ru')+'-'+link.dataset.offlineDocument;link.target='_blank';link.rel='noopener noreferrer';}`,
  `window.addEventListener('pagehide',event=>{if(!event.persisted)for(const url of Object.values(OfflineAssets))URL.revokeObjectURL(url);});`,
  makeModule('core.mjs', files['core.mjs'], 'Core'),
  makeModule('matrix.mjs', files['matrix.mjs'], 'Matrix'),
  makeModule('telemetry.mjs', files['telemetry.mjs'], 'Telemetry'),
  makeModule('seed.mjs', files['seed.mjs'], 'Seed'),
  makeModule('planning.mjs', files['planning.mjs'], 'Planning'),
  makeModule('insights.mjs', files['insights.mjs'], 'Insights'),
  makeModule('guardian.mjs', files['guardian.mjs'], 'Guardian'),
  makeModule('mission.mjs', files['mission.mjs'], 'Mission'),
  makeModule('workspace-store.mjs', files['workspace-store.mjs'], 'WorkspaceStore'),
  makeModule('reliability.mjs', files['reliability.mjs'], 'Reliability'),
  makeModule('progress.mjs', files['progress.mjs'], 'Progress'),
  makeModule('public-demo.mjs', files['public-demo.mjs'], 'PublicDemo'),
  makeModule('centerfx.mjs', files['centerfx.mjs'], 'CenterFX'),
  makeModule('locales.mjs', files['locales.mjs'], 'LocaleData'),
  makeModule('i18n.mjs', files['i18n.mjs'], 'I18n'),
  makeModule('mission-ui.mjs', files['mission-ui.mjs'], 'MissionUI'),
  makeModule('reliability-ui.mjs', files['reliability-ui.mjs'], 'ReliabilityUI'),
  makeModule('share.mjs', files['share.mjs'], 'Share'),
  makeModule('share-ui.mjs', files['share-ui.mjs'], 'ShareUI'),
  makeModule('access.mjs',files['access.mjs'],'Access'),
  makeModule('access-ui.mjs',files['access-ui.mjs'],'AccessUI'),
  makeModule('files.mjs',files['files.mjs'],'Files'),
  makeModule('files-ui.mjs',files['files-ui.mjs'],'FilesUI'),
  makeModule('app.mjs', files['app.mjs'], null),
].join('\n');

// HTML's script parser treats closing tags specially even inside JS strings.
// Escaped slashes preserve the value of ordinary JS strings and cooked templates.
// Fail explicitly for raw templates rather than risk changing their literal value.
ensure(!(/<\/script/i.test(javascript) && /\bString\s*\.\s*raw\s*`/.test(javascript)),
  'A raw template and closing script tag require an explicit source-level packaging decision.');
javascript = javascript.replace(/<\/script/gi, '<\\/script');
const scriptText = `\n${javascript}\n`;
const styleText = `\n${['style.css','access.css','files.css','reliability.css'].map(name=>files[name]).join('\n')}\n`;

// --check parses the generated module; it never runs the application.
const syntax = spawnSync(process.execPath, ['--check', '--input-type=module'], {
  input: scriptText, encoding: 'utf8', maxBuffer: 1024 * 1024,
});
ensure(!syntax.error && syntax.status === 0,
  `Generated module syntax check failed: ${syntax.error?.message || syntax.stderr || 'unknown error'}`);

const scriptDigest = hash(scriptText);
const styleDigest = hash(styleText);
let html = files['index.html'];
for(const name of ['access','files','reliability'])html=replaceExactlyOnce(html,new RegExp('<link\\b(?=[^>]*\\brel=[\'\"]stylesheet[\'\"])(?=[^>]*\\bhref=[\'\"]\\.\\/'+name+'\\.css[\'\"])[^>]*>','gi'),'','Extra stylesheet embedding '+name);
html = replaceExactlyOnce(html,
  /<link\b(?=[^>]*\brel=['"]stylesheet['"])(?=[^>]*\bhref=['"]\.\/style\.css['"])[^>]*>/gi,
  `<style>${styleText}</style>`, 'Stylesheet embedding');
html = replaceExactlyOnce(html,
  /<script\b(?=[^>]*\btype=['"]module['"])(?=[^>]*\bsrc=['"]\.\/app\.mjs['"])[^>]*>\s*<\/script>/gi,
  '', 'Module entry removal');
html = replaceExactlyOnce(html,
  /<link\b(?=[^>]*\brel=['"]icon['"])[^>]*>/gi,
  `<link rel="icon" href="data:image/svg+xml;base64,${Buffer.from(files['favicon.svg'], 'utf8').toString('base64')}" type="image/svg+xml">`,
  'Favicon embedding');
html = replaceExactlyOnce(html,
  /(<meta\b(?=[^>]*http-equiv=['"]Content-Security-Policy['"])[^>]*\bcontent=")([^"]*)(")/gi,
  (_match, before, policy, after) => {
    ensure(/(?:^|;)\s*connect-src\s+'none'\s*(?:;|$)/i.test(policy), 'connect-src must remain none.');
    let updated = replaceExactlyOnce(policy, /(?:^|;)\s*script-src\s+[^;]*/gi,
      `; script-src 'sha256-${scriptDigest}'`, 'Script CSP hash');
    updated = replaceExactlyOnce(updated, /(?:^|;)\s*style-src\s+[^;]*/gi,
      `; style-src 'sha256-${styleDigest}' 'sha256-${guideStyleDigest}'`, 'Style CSP hash');
    return `${before}${updated}${after}`;
  }, 'Content Security Policy');

// Inspect the document before inserting trusted JS, which contains HTML templates.
verifyMarkupResources(html);
html = replaceExactlyOnce(html, /<\/body>/gi,
  `<script type="module">${scriptText}</script>\n</body>`, 'Inline module insertion');

await mkdir(dirname(destination), { recursive: true });
await writeFile(destination, html, 'utf8');
const written = await readFile(destination, 'utf8');
ensure(written === html, 'The written portable HTML did not match the generated content.');

return {
  output: destination,
  bytes: Buffer.byteLength(written, 'utf8'),
  sha256: hash(written, 'hex'),
  csp_script_sha256: scriptDigest,
  csp_style_sha256: styleDigest,
  csp_guide_style_sha256: guideStyleDigest,
  standalone: true,
  network_connections: 'blocked by connect-src none',
  offline_public_documents: PUBLIC_PAGES.map(page=>page.language+'-'+page.kind),
  sources: [...names,...PUBLIC_PAGES.map(page=>page.file),'public.css',...PUBLIC_LANGUAGES.map(language=>'../i18n/public-content/'+language.id+'.json')],
};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await packagePortable(),null,2));
