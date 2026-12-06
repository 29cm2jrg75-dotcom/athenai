#!/usr/bin/env node
/** Accessible watch pages for the checked-in instructional animation. */
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalizePublicBase,escapeHtml as h,jsonForHtml} from './build-public-pages.mjs';
import {writePublicFiles} from './public-site-files.mjs';
import {relativePublicHref} from './public-pages.mjs';
import {SCENARIOS} from './discovery-data.mjs';

export function demoPages(publicUrl){
 const base=normalizePublicBase(publicUrl),files={};
 for(const lang of ['ru','en']){
  const ru=lang==='ru',prefix=ru?'':'en/',path=prefix+'demos/',file=path+'index.html';
  const href=target=>h(relativePublicHref(file,target)),url=new URL(path,base).href;
  const title=ru?'Передача задачи за 12 секунд · HaLab':'A handoff in 12 seconds · HaLab';
  const description=ru?'Учебная анимация трёх условий передачи задачи между ИИ-агентами. Откройте сценарий, измените условия и получите воспроизводимую ссылку.':'An instructional animation of three conditions in an AI-agent task handoff. Open the scenario, change its conditions and obtain a reproducible link.';
  const stem=`media/halab-lost-condition-${lang}`;
  const transcript=[ru?'0–3 с: сначала показаны три ещё не отмеченных условия.':'0–3s: three conditions are shown, all unchecked.',...SCENARIOS[0][lang].criteria.map((criterion,i)=>`${(i+1)*3}–${(i+2)*3}${ru?' с': 's'}: ${criterion}`)];
  const schema={'@context':'https://schema.org','@type':'VideoObject',name:title,description,inLanguage:lang,duration:'PT12S',uploadDate:'2026-12-06',thumbnailUrl:new URL(stem+'.png',base).href,contentUrl:new URL(stem+'.mp4',base).href,transcript:transcript.join(' '),isFamilyFriendly:true};
  files[file]=`<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${h(title)}</title><meta name="description" content="${h(description)}"><meta name="robots" content="index,follow,max-image-preview:large"><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'none'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"><link rel="canonical" href="${h(url)}"><link rel="alternate" hreflang="ru" href="${h(new URL('demos/',base).href)}"><link rel="alternate" hreflang="en" href="${h(new URL('en/demos/',base).href)}"><link rel="icon" href="${href('athenos-mark.png')}"><link rel="stylesheet" href="${href('demos.css')}"><meta property="og:type" content="video.other"><meta property="og:title" content="${h(title)}"><meta property="og:description" content="${h(description)}"><meta property="og:url" content="${h(url)}"><meta property="og:image" content="${h(new URL(stem+'.png',base).href)}"><meta name="twitter:card" content="summary_large_image"><script type="application/ld+json">${jsonForHtml(schema)}</script></head>
<body><a class="skip" href="#main">${ru?'К содержимому':'Skip to content'}</a><header><a href="${href('')}">ATHENOS / HALAB</a><nav aria-label="${ru?'Навигация':'Navigation'}"><a href="${href(prefix+'scenarios/')}">${ru?'Сценарии':'Scenarios'}</a><a href="${href(ru?'en/demos/':'demos/')}" lang="${ru?'en':'ru'}">${ru?'English':'Русский'}</a></nav></header><main id="main"><p class="eyebrow">${ru?'УЧЕБНАЯ АНИМАЦИЯ · 12 СЕКУНД':'LEARNING ANIMATION · 12 SECONDS'}</p><h1>${h(title)}</h1><p class="intro">${h(description)}</p><div class="watch-layout"><section aria-label="${ru?'Видео':'Video'}"><video controls playsinline preload="metadata" poster="${href(stem+'.png')}" width="720" height="1280"><source src="${href(stem+'.mp4')}" type="video/mp4"><track kind="captions" src="${href(stem+'.vtt')}" srclang="${lang}" label="${ru?'Русский':'English'}" default><p><a href="${href(stem+'.mp4')}">${ru?'Скачать MP4':'Download MP4'}</a></p></video><p class="muted">${ru?'Без звука. Текстовая расшифровка доступна рядом.':'Silent. A text transcript is provided alongside.'}</p></section><section><h2>${ru?'Повторите в своём темпе':'Try it at your own pace'}</h2><p>${ru?'Это анимация учебных условий. Галочки обозначают выбор пользователя и не подтверждают действия реальных агентов.':'This animation illustrates learning conditions. Checkmarks represent a selection; they do not verify actions by real agents.'}</p><div class="actions"><a class="button" href="${href(prefix+'scenarios/lost-condition/')}">${ru?'Открыть сценарий':'Open the scenario'}</a><a class="button secondary" href="${href(prefix+'results/lost-condition/v1/7/')}">${ru?'Посмотреть результат 3/3':'View the 3/3 result'}</a><a class="button secondary" href="${href(stem+'.mp4')}" download>${ru?'Скачать видео MP4':'Download the MP4'}</a></div><h2>${ru?'Расшифровка':'Transcript'}</h2><ol>${transcript.map(text=>`<li>${h(text)}</li>`).join('')}</ol><p>${ru?'Далее: измените условия, проверьте результат и скопируйте его ссылку. Получатель откроет тот же учебный вариант и сможет создать свой.':'Next, change the conditions, check the result and copy its link. A recipient can open the same learning variant and create their own.'}</p><p class="muted">${ru?'Видео подготовлено 6 декабря 2026 года. Автор: команда AthenOS · HaLab. Лицензия MIT.':'Prepared on 6 December 2026. Author: AthenOS · HaLab team. MIT license.'}</p><a href="${href('LICENSE.txt')}">${ru?'Условия использования':'License'}</a></section></div><section class="embedded-demo"><h2>${ru?'Попробуйте мини-лабораторию':'Try the embedded exercise'}</h2><p>${ru?'Так выглядит упражнение внутри другой страницы. Можно изменить условия или открыть свою версию в лаборатории.':'This is how the exercise works inside another page. Change its conditions or open your own version in the lab.'}</p><iframe title="${ru?'Встроенный сценарий: не потерять условие':'Embedded scenario: keep the task condition'}" src="${href(prefix+'embed/lost-condition/')}" width="390" height="780" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe></section></main><footer><a href="${href(prefix+'scenarios/')}">${ru?'Все пять сценариев':'All five scenarios'}</a> · <a href="${href('discovery-feed.xml')}">RSS</a></footer></body></html>\n`;
 }
 return files;
}

export async function buildDemoPages({publicUrl,directory=fileURLToPath(new URL('../dist/',import.meta.url))}={}){
 const files=demoPages(publicUrl);
 for(const lang of ['ru','en']) for(const ext of ['mp4','png','vtt']){
  const body=await readFile(resolve(directory,`media/halab-lost-condition-${lang}.${ext}`));
  if(body.length<12)throw new Error('demo_media_missing');
 }
 return writePublicFiles(directory,files,{});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--public-url')throw new Error('Use --public-url https://your-public-site/');
 console.log(JSON.stringify(await buildDemoPages({publicUrl:args[1]})));
}
