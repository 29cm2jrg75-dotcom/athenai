#!/usr/bin/env node
/** Public, self-contained materials. No account access, telemetry or posting. */
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizePublicBase, escapeHtml as h, jsonForHtml} from './build-public-pages.mjs';
import {relativePublicHref} from './public-pages.mjs';
import {writePublicFiles} from './public-site-files.mjs';
import {SCENARIOS, discoveryPath} from './discovery-data.mjs';
import {discoveryEmbedCode} from '../dist/discovery.mjs';

export const SPREAD_FILES=Object.freeze(['spread/index.html','en/spread/index.html','spread.css','knowledge/share-kit.ru.md','knowledge/share-kit.en.md','knowledge/share-kit.json']);
const copy={
 ru:{title:'Материалы для распространения HaLab',heading:'Поделитесь задачей, которую полезно разобрать',
  lead:'Пять коротких упражнений о передаче задач ИИ-агентам: обязательные условия, доказательства результата, разрешения, версии и блокировки. Выберите тему для коллег, урока или сообщества.',
  lab:'Лаборатория',catalog:'Сценарии',demo:'Видео',skip:'К содержимому',language:'Язык страницы',
  intro:'Как использовать за минуту',steps:['Откройте один сценарий и прочитайте ошибочный ответ.','Проверьте три условия и сравните объяснение результата.','Поделитесь постоянной ссылкой на выбранный вариант. Другой человек сможет открыть свою редактируемую версию.'],
  text:'Готовый текст',textHint:'Выделите и скопируйте нужный текст. Вы сами выбираете площадку и отправляете публикацию.',
  open:'Открыть упражнение',example:'Посмотреть исправленный вариант',embed:'Код для вашего сайта',
  embedHint:'Ширина подстраивается под контейнер до 560 пикселей. Страница упражнения прокручивается внутри рамки; посетитель также может открыть её отдельно. Ваш сайт должен разрешать встраивание этого адреса.',
  download:'Скачать все тексты Markdown',context:'Скачать контекст для ИИ',videos:'Короткая видеодемонстрация',
  videoHint:'Вертикальное видео 720 × 1280, 12 секунд, без звука; с отдельными субтитрами и расшифровкой на странице. Оно показывает учебную последовательность.',
  mp4:'Скачать видео MP4',vtt:'Скачать субтитры VTT',watch:'Видео и расшифровка',
  session:'Мини-урок для команды',lesson:['Попросите участников назвать условие, которое нельзя потерять при передаче.','Сравните ответ без доказательств и ответ с проверяемым результатом.','Измените одно условие и объясните, почему прежний вывод больше не подходит.'],
  reuse:'Открытый материал для повторного использования',rights:'Автор: AthenOS · HaLab. Лицензия MIT: сохраняйте уведомление об авторских правах и текст лицензии при распространении копий. Ссылайтесь на конкретный сценарий, чтобы читатель мог повторить упражнение.',
  boundary:'Учебный PASS описывает выбранные условия. Настоящие агенты, отправка сообщений и внешняя проверка не выполняются. Тексты и ссылки на этой странице подготовлены для самостоятельного использования; публикации и охват не подтверждены.',
  measure:'Как оценить пользу размещения',measureText:'Отдельно фиксируйте ссылку на состоявшуюся публикацию, переходы по данным площадки и завершённые упражнения по данным измерения. Копирование текста не является отправкой, а число открытий страницы не равно числу людей. Общего счётчика посещений HaLab сейчас нет.',
  post:(s,url)=>`${s.question}\n\nВ AthenOS · HaLab есть открытое учебное упражнение: три условия, разбор ошибки и воспроизводимый результат. Проверьте свой вариант и сравните объяснение. Реальные агенты и внешние действия не запускаются.\n\n${url}`},
 en:{title:'HaLab sharing materials',heading:'Share a problem worth working through',
  lead:'Five short exercises about AI-agent handoffs: required conditions, outcome evidence, permissions, revisions and blockers. Choose a useful topic for a colleague, class or community.',
  lab:'Lab',catalog:'Scenarios',demo:'Video',skip:'Skip to content',language:'Page language',
  intro:'How to use it in a minute',steps:['Open one scenario and read the incorrect response.','Check three conditions and compare the explanation of the result.','Share the stable link to your chosen variant. Another person can open their own editable version.'],
  text:'Ready-to-use text',textHint:'Select and copy the text you need. Choose the destination and publish it yourself.',
  open:'Open exercise',example:'View corrected example',embed:'Embed on your website',
  embedHint:'The frame adapts to its container up to 560 pixels wide. The exercise scrolls within the frame and can also be opened separately. Your website must allow embedding this address.',
  download:'Download all Markdown texts',context:'Download context for AI',videos:'Short video demonstration',
  videoHint:'A vertical 720 × 1280 video, 12 seconds, without audio, with separate captions and a page transcript. It illustrates a learning sequence.',
  mp4:'Download MP4 video',vtt:'Download VTT captions',watch:'Video and transcript',
  session:'A short team exercise',lesson:['Ask participants to name the condition a handoff must preserve.','Compare a response without evidence with one that has a verifiable result.','Change one condition and explain why the previous conclusion no longer applies.'],
  reuse:'Open materials you can reuse',rights:'Author: AthenOS · HaLab. MIT license: retain the copyright notice and license text when distributing copies. Link to the exact scenario so readers can repeat the exercise.',
  boundary:'Learning PASS describes selected conditions. No real agents, messages or external verification are run. These texts and links are prepared for independent use; publication and reach are not confirmed.',
  measure:'How to assess a placement',measureText:'Record the URL of an actual publication, click data from the destination platform, and completed exercises from measurement separately. Copying is not sending, and page loads are not a count of people. HaLab currently has no site-wide visitor counter.',
  post:(s,url)=>`${s.question}\n\nAthenOS · HaLab offers an open learning exercise: three conditions, an explanation of the failure, and a reproducible result. Try your own variant and compare the explanation. No real agents or external actions are run.\n\n${url}`}
};
const list=items=>`<ol>${items.map(text=>`<li>${h(text)}</li>`).join('')}</ol>`;

export function renderSpreadKit(publicUrl){
 const base=normalizePublicBase(publicUrl),files={},items=[];
 for(const lang of ['ru','en']){
  const t=copy[lang],prefix=lang==='en'?'en/':'',path=prefix+'spread/';
  const href=target=>h(relativePublicHref(path+'index.html',target));
  const canonical=new URL(path,base).href;
  const entries=SCENARIOS.map(s=>({scenario_id:s.id,language:lang,title:s[lang].title,url:new URL(discoveryPath(s.id,lang),base).href,
   text:t.post(s[lang],new URL(discoveryPath(s.id,lang),base).href),embed:discoveryEmbedCode(s.id,lang,base.href)}));
  items.push(...entries);
  const md=`# ${t.title}\n\n${t.boundary}\n\n## ${t.intro}\n\n${t.steps.map((v,i)=>`${i+1}. ${v}`).join('\n')}\n\n`+entries.map(e=>`## ${e.title}\n\n${e.text}\n\n### ${t.embed}\n\n\`\`\`html\n${e.embed}\n\`\`\`\n`).join('\n')+`\n## ${t.measure}\n\n${t.measureText}\n\n## ${t.reuse}\n\n${t.rights}\n`;
  files[`knowledge/share-kit.${lang}.md`]=md;
  const cards=entries.map(e=>`<article class="spread-item" id="${e.scenario_id}"><h2>${h(e.title)}</h2><div class="download-row"><a class="button" href="${href(discoveryPath(e.scenario_id,lang))}">${t.open}</a><a class="button secondary" href="${href(discoveryPath(e.scenario_id,lang,7))}">${t.example}</a></div><h3>${t.text}</h3><p>${t.textHint}</p><pre class="copy-text" tabindex="0">${h(e.text)}</pre><details><summary>${t.embed}</summary><p>${t.embedHint}</p><pre class="copy-text" tabindex="0"><code>${h(e.embed)}</code></pre></details></article>`).join('\n');
  files[path+'index.html']=`<!doctype html>
<html lang="${lang}" dir="ltr"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title} · AthenOS</title><meta name="description" content="${h(t.lead)}">
<meta name="robots" content="index,follow"><meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'self'">
<link rel="canonical" href="${h(canonical)}">
${['ru','en'].map(l=>`<link rel="alternate" hreflang="${l}" href="${h(new URL((l==='en'?'en/':'')+'spread/',base).href)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${h(new URL('spread/',base).href)}">
<link rel="stylesheet" href="${href('discovery.css')}"><link rel="stylesheet" href="${href('spread.css')}">
<link rel="icon" href="${href('athenos-mark.png')}" type="image/png">
<meta property="og:type" content="website"><meta property="og:title" content="${h(t.title)}"><meta property="og:description" content="${h(t.lead)}"><meta property="og:url" content="${h(canonical)}"><meta property="og:image" content="${h(new URL('athenos-mark.png',base).href)}">
<script type="application/ld+json">${jsonForHtml({'@context':'https://schema.org','@type':'WebPage',name:t.title,url:canonical,inLanguage:lang,dateModified:'2026-12-06',isPartOf:{'@type':'WebSite',name:'AthenOS · HaLab',url:base.href}})}</script>
</head><body class="spread-page"><a class="skip-link" href="#content">${t.skip}</a>
<header><a class="brand" href="${href('./')}?lang=${lang}">ATHENOS <span>HaLab</span></a><nav aria-label="${t.lab}"><a href="${href(prefix+'scenarios/')}">${t.catalog}</a><a href="${href(prefix+'demos/')}">${t.demo}</a></nav></header>
<nav class="language-nav" aria-label="${t.language}">${['ru','en'].map(l=>`<a href="${href((l==='en'?'en/':'')+'spread/')}" lang="${l}" hreflang="${l}"${l===lang?' aria-current="page"':''}>${l==='ru'?'Русский':'English'}</a>`).join('')}</nav>
<main id="content" tabindex="-1"><p class="eyebrow">AthenOS · HaLab</p><h1>${t.heading}</h1><p class="lead">${t.lead}</p>
<div class="download-row"><a class="button" href="${href(`knowledge/share-kit.${lang}.md`)}" download>${t.download}</a><a class="button secondary" href="${href(`knowledge/halab-context.${lang}.md`)}" download>${t.context}</a></div>
<section><h2>${t.intro}</h2>${list(t.steps)}</section>${cards}
<section><h2>${t.videos}</h2><p>${t.videoHint}</p><div class="download-row"><a class="button" href="${href(`media/halab-lost-condition-${lang}.mp4`)}" download>${t.mp4}</a><a class="button secondary" href="${href(`media/halab-lost-condition-${lang}.vtt`)}" download>${t.vtt}</a></div><a href="${href(prefix+'demos/')}">${t.watch}</a></section>
<section><h2>${t.session}</h2>${list(t.lesson)}</section><section><h2>${t.measure}</h2><p>${t.measureText}</p></section>
<aside class="note"><p>${t.boundary}</p></aside><section><h2>${t.reuse}</h2><p>${t.rights}</p><a href="${href('LICENSE.txt')}">MIT</a></section></main>
<footer><p>AthenOS · HaLab · <time datetime="2026-12-06">2026-12-06</time></p><a href="${href('discovery-feed.xml')}">RSS</a></footer></body></html>\n`;
 }
 files['knowledge/share-kit.json']=JSON.stringify({schema:'athenos.public-sharing-kit',schema_version:1,prepared_on:'2026-12-06',synthetic_exercises:true,publication_performed:false,visitor_measurement_enabled:false,items},null,2)+'\n';
 return files;
}
export async function buildSpreadKit({publicUrl,directory=fileURLToPath(new URL('../dist/',import.meta.url))}={}){
 if(!publicUrl){const html=await readFile(resolve(directory,'index.html'),'utf8');publicUrl=html.match(/<meta name="athenos-public-url" content="([^"]+)">/)?.[1];}
 const files=renderSpreadKit(publicUrl);return writePublicFiles(directory,files,{dryRun:false});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await buildSpreadKit()));
