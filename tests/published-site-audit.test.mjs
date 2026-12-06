import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHtmlMetadata,parseSitemap,inspectRobots,fetchPublicDocument,auditPublishedSite} from '../scripts/audit-published-site.mjs';
const base='https://halab.example.org/';
const page=(url=base,extra='')=>`<!doctype html><html lang="ru"><head><title>HaLab</title><meta name="description" content="Synthetic handoff exercise"><link rel="canonical" href="${url}"><meta property="og:url" content="${url}">${extra}</head><body><h1>HaLab</h1></body></html>`;
test('audit extracts metadata without evaluating page scripts',()=>{
 const data=parseHtmlMetadata(page(base,'<meta name="robots" content="noindex,follow"><script>throw new Error("must not execute")</script>'));
 assert.deepEqual(data.canonical,[base]);assert.equal(data.title,'HaLab');assert.equal(data.h1_count,1);assert.deepEqual(data.robots,['noindex,follow']);
});
test('sitemap rejects cross-origin, credential, entity and duplicate targets before fetching',()=>{
 const xml=urls=>`<urlset>${urls.map(u=>`<url><loc>${u}</loc></url>`).join('')}</urlset>`;
 assert.deepEqual(parseSitemap(xml([base,base+'guide/']),base),[base,base+'guide/']);
 for(const urls of [[base,base],[base+'?token=demo'],['https://other.example.org/'],['https://user:pass@halab.example.org/']])assert.throws(()=>parseSitemap(xml(urls),base));
 assert.throws(()=>parseSitemap('<!DOCTYPE root [<!ENTITY x SYSTEM "file:///private">]>'+xml([base]),base));
});
test('robots distinguishes universal denial from a separate agent policy',()=>{
 const text='User-agent: GPTBot\nDisallow: /\nUser-agent: *\nAllow: /\nSitemap: '+base+'sitemap.xml';
 assert.deepEqual(inspectRobots(text,base+'sitemap.xml').universal_block,false);
 assert.equal(inspectRobots('User-agent: *\nDisallow: /',base+'sitemap.xml').universal_block,true);
});
test('HTTP check refuses external or credential-bearing redirects and never sends credentials',async()=>{
 const calls=[];
 const fake=async(url,options)=>{calls.push({url,options});return new Response('',{status:302,headers:{location:'https://other.example.org/private?token=hidden'}});};
 await assert.rejects(fetchPublicDocument(base,{base,fetchImpl:fake}),/redirect_outside_site/);
 assert.equal(calls.length,1);assert.equal(calls[0].options.credentials,'omit');assert.equal(calls[0].options.redirect,'manual');
 assert.equal(Object.keys(calls[0].options.headers).some(k=>/cookie|authorization/i.test(k)),false);
});
test('HTTP check limits actual response bytes, including missing content-length',async()=>{
 await assert.rejects(fetchPublicDocument(base,{base,maxBytes:8,fetchImpl:async()=>new Response('123456789')}),/response_too_large/);
});
test('complete audit detects live noindex and soft404 while leaving indexing unknown',async()=>{
 const fake=async url=>url.endsWith('robots.txt')?new Response('User-agent: *\nAllow: /\nSitemap: '+base+'sitemap.xml',{headers:{'content-type':'text/plain'}}):
  url.endsWith('sitemap.xml')?new Response(`<urlset><url><loc>${base}</loc></url></urlset>`,{headers:{'content-type':'application/xml'}}):
  new Response(page(base),{headers:{'content-type':'text/html','x-robots-tag':'googlebot: noindex'}});
 const report=await auditPublishedSite({publicUrl:base,fetchImpl:fake});
 assert.equal(report.result,'FAIL');assert.equal(report.search_index_status,'unknown');assert.equal(report.existing_guardian_review,'unknown');
 assert.equal(report.pages[0].checks.find(c=>c.id==='no_noindex_directive').status,'FAIL');
 assert.equal(report.checks.find(c=>c.id==='missing_page_returns_404_or_410').status,'FAIL');
 assert.equal('body' in report.pages[0],false);
});
test('sitemap target outside the site is reported without making that request',async()=>{
 const calls=[];const fake=async url=>{calls.push(url);return url.endsWith('sitemap.xml')?new Response('<urlset><url><loc>https://other.example.org/</loc></url></urlset>',{headers:{'content-type':'application/xml'}}):new Response(page(base),{headers:{'content-type':'text/html'}});};
 const report=await auditPublishedSite({publicUrl:base,fetchImpl:fake,probeMissing:false});
 assert.equal(report.sitemap.error,'sitemap_outside_site');assert.ok(calls.every(url=>url.startsWith(base)));
});

const fakeSite=html=>async url=>url.endsWith('robots.txt')
 ?new Response('User-agent: *\nAllow: /\nSitemap: '+base+'sitemap.xml',{headers:{'content-type':'text/plain'}})
 :url.endsWith('sitemap.xml')
 ?new Response(`<urlset><url><loc>${base}</loc></url></urlset>`,{headers:{'content-type':'application/xml'}})
 :new Response(html,{headers:{'content-type':'text/html'}});

test('comment-only metadata and headings cannot produce a successful audit',async()=>{
 const html=`<!doctype html><html lang="ru"><head><!-- <title>Fake</title><meta name="description" content="Fake"><link rel="canonical" href="${base}"><meta property="og:url" content="${base}"> --></head><body><!-- <h1>Fake</h1> --></body></html>`;
 const report=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(html),probeMissing:false});
 assert.equal(report.result,'FAIL');
 const metadata=report.pages[0].metadata;
 assert.equal(metadata.title,'');assert.equal(metadata.h1_count,0);
 assert.deepEqual(metadata.description,[]);assert.deepEqual(metadata.canonical,[]);assert.deepEqual(metadata.open_graph_url,[]);
 assert.equal(report.pages[0].checks.find(c=>c.id==='title_present').status,'FAIL');
 assert.equal(report.pages[0].checks.find(c=>c.id==='one_h1').status,'FAIL');
});

test('script, style, textarea, noscript and nested templates do not supply active metadata or headings',async()=>{
 const inertHead='<script type="application/ld+json">{"text":"<title>Fake</title><h1>Fake</h1><meta name=robots content=noindex>"}</script>'
  +'<style>h2::before{content:"<h1>Fake</h1>"}</style>'
  +'<template><title>Fake</title><meta name="robots" content="noindex"><template><h1>Fake</h1></template></template>';
 const inertBody='<textarea><h1>Fake</h1></textarea><noscript><h1>Fallback</h1></noscript><template><h1>Fake</h1></template>';
 const html=page(base,inertHead).replace('</body>',inertBody+'</body>');
 const metadata=parseHtmlMetadata(html);
 assert.equal(metadata.title,'HaLab');assert.equal(metadata.h1_count,1);assert.deepEqual(metadata.robots,[]);
 const real=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(html),probeMissing:false});
 assert.equal(real.result,'PASS');
 const noHeading=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(html.replace('<h1>HaLab</h1>','')),probeMissing:false});
 assert.equal(noHeading.result,'FAIL');
 assert.equal(noHeading.pages[0].checks.find(c=>c.id==='one_h1').status,'FAIL');
});

test('quoted greater-than characters are preserved and do not conceal a noindex directive',async()=>{
 const html=page(base,'<meta content="noindex > additional text" name="robots">').replace('Synthetic handoff exercise','Synthetic &amp; text > marker');
 const metadata=parseHtmlMetadata(html);
 assert.deepEqual(metadata.description,['Synthetic & text > marker']);
 assert.deepEqual(metadata.robots,['noindex > additional text']);
 const report=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(html),probeMissing:false});
 assert.equal(report.result,'FAIL');assert.equal(report.pages[0].checks.find(c=>c.id==='no_noindex_directive').status,'FAIL');
});

test('active robots directives in body prevent PASS while inert body markup stays excluded',async()=>{
 const inert='<template><meta name="robots" content="noindex"></template>'
  +'<script type="application/ld+json">{"text":"<meta name=robots content=noindex>"}</script>'
  +'<style>h2::before{content:"<meta name=robots content=noindex>"}</style>'
  +'<textarea><meta name="robots" content="noindex"></textarea>'
  +'<noscript><meta name="robots" content="noindex"></noscript>'
  +'<!-- <meta name="robots" content="noindex"> -->';
 const inertPage=page().replace('</body>',inert+'</body>');
 assert.deepEqual(parseHtmlMetadata(inertPage).robots,[]);
 assert.equal((await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(inertPage),probeMissing:false})).result,'PASS');
 for(const [agent,directive] of [['robots','noindex'],['GOOGLEBOT','noindex,follow'],['bingbot','none']]){
  const html=inertPage.replace('</body>',`<section><meta name="${agent}" content="${directive}"></section></body>`);
  assert.deepEqual(parseHtmlMetadata(html).robots,[directive]);
  const report=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(html),probeMissing:false});
  assert.equal(report.result,'FAIL');
  assert.equal(report.pages[0].checks.find(c=>c.id==='no_noindex_directive').status,'FAIL');
 }
});

test('ambiguous and unclosed HTML fails closed rather than using browser recovery assumptions',async()=>{
 const malformed=[
  page().replace('</head>','<!-- unterminated </head>'),
  page().replace('</head>','<script>unclosed</head>'),
  page().replace('</head>','<style>unclosed</head>'),
  page().replace('</head>','<template></head>'),
  page().replace('</head>','<template><title>Fake</title></head>'),
  page().replace('</head>','<script><!--<script>ambiguous</script></head>'),
  page().replace('name="description"','name="description" NAME="robots"'),
  page().replace('content="Synthetic handoff exercise"','content="unterminated'),
  page(base,'<meta name="robots" content="noindex&NewLine;">'),
  page(base,'<meta name="robots" content="noindex&#10">'),
  page().replace('</body>',''),
  page().replace('<h1>HaLab</h1>','<select><h1>Discarded by HTML parsing</h1></select>'),
  page().replace('<head>','<head><noscript><meta name="robots" content="noindex"></noscript>'),
  page().replace('<h1>HaLab</h1>','<h1/>'),
 ];
 for(const html of malformed)assert.throws(()=>parseHtmlMetadata(html));
 const report=await auditPublishedSite({publicUrl:base,fetchImpl:fakeSite(malformed[0]),probeMissing:false});
 assert.equal(report.result,'FAIL');assert.equal(report.pages[0].checks[0].id,'page_readable');
 assert.match(report.pages[0].error,/^[a-z_]+$/);
 assert.equal('body' in report.pages[0],false);
});

test('sitemap comments cannot add locations, while comments beside real entries remain supported',()=>{
 const xml=`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><!-- <url><loc>https://other.example.org/</loc></url> --><url><loc>${base}<!-- ordinary comment -->guide/</loc><lastmod>2030-01-15</lastmod></url></urlset>`;
 assert.deepEqual(parseSitemap(xml,base),[base+'guide/']);
 assert.throws(()=>parseSitemap(`<urlset><!-- <url><loc>${base}</loc></url> --></urlset>`,base),/invalid_sitemap_urls/);
});

test('unbalanced or ambiguous sitemap structures and invalid entities fail closed',()=>{
 const valid=`<urlset><url><loc>${base}</loc></url></urlset>`;
 const malformed=[
  valid.replace('</urlset>',''),
  valid.replace('</loc>','</url>'),
  valid.replace('</url>',`<loc>${base}guide/</loc></url>`),
  valid.replace('<url>','<!-- unclosed <url>'),
  valid+valid,
  valid.replace('<url>','<url duplicate="one" duplicate="two">'),
  valid.replace(base,base+'&unknown;'),
  valid.replace(base,base+'&#0;'),
  valid.replace(base,base+'&#xD800;'),
  `<urlset><loc>${base}</loc></urlset>`,
  `<urlset><url><loc><span>${base}</span></loc></url></urlset>`,
  '<!DOCTYPE urlset>'+valid,
 ];
 for(const xml of malformed)assert.throws(()=>parseSitemap(xml,base));
});

test('basic robots evaluation merges repeated wildcard groups and preserves its declared limits',()=>{
 const denied='User-agent: *\nDisallow: /\n',allowed='User-agent: *\nAllow: /\n';
 for(const text of [denied+'\n'+allowed,allowed+'\n'+denied]){
  const result=inspectRobots(text,base+'sitemap.xml');assert.equal(result.universal_block,false);
  assert.match(result.scope,/Merged wildcard groups/);assert.match(result.scope,/not a full/);
 }
 assert.equal(inspectRobots(denied+'\nUser-agent: Googlebot\nAllow: /',base+'sitemap.xml').universal_block,true);
 assert.equal(inspectRobots('User-agent: *\nDisallow: /\nAllow: /guide/',base+'sitemap.xml').universal_block,true);
});

test('CR-only and mixed robots line endings cannot conceal a universal block',async()=>{
 for(const newline of ['\n','\r\n','\r']){
  const text='Sitemap: '+base+'sitemap.xml\nUser-agent: *'+newline+'Disallow: /'+newline;
  const parsed=inspectRobots(text,base+'sitemap.xml');
  assert.equal(parsed.sitemap_declared,true);assert.equal(parsed.universal_block,true);
  const normal=fakeSite(page());
  const fetchImpl=async url=>url.endsWith('robots.txt')?new Response(text,{headers:{'content-type':'text/plain'}}):normal(url);
  const report=await auditPublishedSite({publicUrl:base,fetchImpl,probeMissing:false});
  assert.equal(report.result,'FAIL');
  assert.equal(report.checks.find(c=>c.id==='robots_no_universal_block').status,'FAIL');
 }
 const combined='User-agent: *\rDisallow: /\r\nUser-agent: *\nAllow: /\r';
 assert.equal(inspectRobots(combined,base+'sitemap.xml').universal_block,false);
});
