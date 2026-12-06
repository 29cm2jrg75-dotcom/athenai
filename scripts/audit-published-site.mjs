#!/usr/bin/env node
/** Read-only HTTP checks for an operator-supplied public HaLab deployment.
 * No cookies, credentials, crawler submission, analytics or remote mutations.
 * This is a bounded metadata check, not a search-index or security verdict.
 */
import {writeFile,readFile,mkdir,lstat,rename} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {validatePublicShareUrl} from '../dist/share.mjs';

const MAX_BYTES=512*1024;
const SAFE_HEADERS=['content-type','x-robots-tag','content-security-policy','x-content-type-options','cache-control','strict-transport-security'];
const REDIRECTS=new Set([301,302,303,307,308]);
const decode=value=>String(value).replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,entity=>{
 const map={'&amp;':'&','&quot;':'"','&apos;':"'",'&lt;':'<','&gt;':'>'};
 if(map[entity.toLowerCase()])return map[entity.toLowerCase()];
 const number=entity.toLowerCase().startsWith('&#x')?parseInt(entity.slice(3,-1),16):parseInt(entity.slice(2,-1),10);
 return number>0&&number<=0x10ffff?String.fromCodePoint(number):'�';
});
const plain=value=>decodeHtml(value).replace(/\s+/g,' ').trim();
const VOID_HTML=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);
const RAW_HTML=new Set(['script','style','title','textarea']);
const HEAD_HTML=new Set(['base','link','meta','title','script','style','template']);
function decodeHtml(value){
 // The extractor intentionally supports only the entities emitted by HaLab.
 // Unknown or unterminated references could otherwise hide robots directives.
 if(/&(?!(?:amp|quot|apos|lt|gt|#\d+|#[xX][0-9a-fA-F]+);)/.test(value))throw new Error('unsupported_html_entity');
 return decode(value);
}
function decodeXml(value){
 if(/&(?!(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-fA-F]+);)/.test(value))throw new Error('invalid_sitemap_entity');
 for(const match of value.matchAll(/&#(x[0-9a-fA-F]+|\d+);/g)){
  const code=match[1].startsWith('x')?parseInt(match[1].slice(1),16):Number(match[1]);
  if(![9,10,13].includes(code)&&!(code>=0x20&&code<=0xd7ff)&&!(code>=0xe000&&code<=0xfffd)&&!(code>=0x10000&&code<=0x10ffff))throw new Error('invalid_sitemap_entity');
 }
 return decode(value);
}

/** Conservative markup reader, not a browser's error-recovering HTML parser.
 * Unsupported or ambiguous input fails closed instead of creating evidence.
 */
function commentEnd(source,start,kind){
 const end=source.indexOf('-->',start+4);
 if(end<0)throw new Error('unclosed_'+kind+'_comment');
 const contents=source.slice(start+4,end);
 // Reject abrupt/nested comment syntax whose recovery differs across parsers.
 if(contents.startsWith('>')||contents.startsWith('->')||contents.includes('--'))throw new Error('ambiguous_'+kind+'_comment');
 return end+3;
}
function readMarkupTag(source,start,{xml=false}={}){
 const kind=xml?'sitemap':'html',opening=/^<(\/?)([A-Za-z][A-Za-z0-9:-]*)/.exec(source.slice(start));
 if(!opening)throw new Error('invalid_'+kind+'_tag');
 const closing=opening[1]==='/',name=xml?opening[2]:opening[2].toLowerCase();
 const attributes=Object.create(null);let cursor=start+opening[0].length;
 if(closing){
  const suffix=/^\s*>/.exec(source.slice(cursor));
  if(!suffix)throw new Error('invalid_'+kind+'_closing_tag');
  return {name,attributes,closing:true,selfClosing:false,end:cursor+suffix[0].length};
 }
 for(;;){
  const whitespace=/^\s*/.exec(source.slice(cursor))[0];cursor+=whitespace.length;
  if(source[cursor]==='>')return {name,attributes,closing:false,selfClosing:false,end:cursor+1};
  if(source.slice(cursor,cursor+2)==='/>')return {name,attributes,closing:false,selfClosing:true,end:cursor+2};
  if(!whitespace||cursor>=source.length)throw new Error('invalid_'+kind+'_attributes');
  const attribute=/^[A-Za-z_:][A-Za-z0-9_.:-]*/.exec(source.slice(cursor));
  if(!attribute)throw new Error('invalid_'+kind+'_attribute');
  const key=xml?attribute[0]:attribute[0].toLowerCase();cursor+=attribute[0].length;
  if(Object.hasOwn(attributes,key))throw new Error('duplicate_'+kind+'_attribute');
  // Preserve whitespace for the next attribute when this one is boolean.
  const afterName=cursor;cursor+=/^\s*/.exec(source.slice(cursor))[0].length;
  let value='';
  if(source[cursor]==='='){
   cursor++;cursor+=/^\s*/.exec(source.slice(cursor))[0].length;
   const quote=source[cursor];
   if(quote==='"'||quote==="'"){
    const end=source.indexOf(quote,cursor+1);if(end<0)throw new Error('unclosed_'+kind+'_attribute');
    value=source.slice(cursor+1,end);cursor=end+1;
   }else{
    if(xml)throw new Error('unquoted_sitemap_attribute');
    const unquoted=/^[^\s"'=<>`]+/.exec(source.slice(cursor));
    if(!unquoted)throw new Error('invalid_html_attribute');
    value=unquoted[0];cursor+=value.length;
   }
  }else{
   if(xml)throw new Error('invalid_sitemap_attribute');
   cursor=afterName;
  }
  if(value.includes('<'))throw new Error('ambiguous_'+kind+'_attribute');
  attributes[key]=xml?decodeXml(value):decodeHtml(value);
 }
}
export function parseHtmlMetadata(html){
 if(typeof html!=='string'||html.includes('\0'))throw new Error('invalid_html');
 const stack=[],meta=[],links=[],robots=[],counts={html:0,head:0,body:0};let language='',title='',titles=0,h1=0,cursor=0,doctype=false;
 while(cursor<html.length){
  const next=html.indexOf('<',cursor),end=next<0?html.length:next,text=html.slice(cursor,end);
  const inert=stack.includes('template')||stack.includes('noscript'),parent=stack.at(-1);
  if(text.trim()&&!inert&&(!parent||parent==='html'||parent==='head'))throw new Error('invalid_html_structure');
  if(next<0){cursor=html.length;break;}
  cursor=next;
  if(html.startsWith('<!--',cursor)){cursor=commentEnd(html,cursor,'html');continue;}
  if(/^<!doctype\b/i.test(html.slice(cursor))){
   const declaration=/^<!doctype\s+html\s*>/i.exec(html.slice(cursor));
   if(!declaration||doctype||counts.html||stack.length)throw new Error('invalid_html_doctype');
   doctype=true;cursor+=declaration[0].length;continue;
  }
  const token=readMarkupTag(html,cursor);cursor=token.end;
  if(token.closing){
   if(stack.pop()!==token.name)throw new Error('unbalanced_html_structure');
   continue;
  }
  if(token.selfClosing&&!VOID_HTML.has(token.name))throw new Error('ambiguous_html_self_closing');
  if(['plaintext','xmp','noembed','noframes','iframe','svg','math'].includes(token.name))throw new Error('unsupported_html_element');
  if(!inert){
   if(token.name==='html'){
    if(parent||counts.html++)throw new Error('invalid_html_structure');language=token.attributes.lang||'';
   }else if(token.name==='head'){
    if(parent!=='html'||counts.head++||counts.body)throw new Error('invalid_html_structure');
   }else if(token.name==='body'){
    if(parent!=='html'||counts.head!==1||counts.body++)throw new Error('invalid_html_structure');
   }else if(!parent||parent==='html'||(parent==='head'&&!HEAD_HTML.has(token.name))){
    throw new Error('invalid_html_structure');
   }
   if(token.name==='title'&&parent!=='head')throw new Error('ambiguous_html_title');
   // Select parsing can discard otherwise balanced heading/metadata tags.
   if((parent==='select'&&!['option','optgroup','script','template'].includes(token.name))
    ||(parent==='optgroup'&&!['option','script','template'].includes(token.name))||parent==='option')throw new Error('unsupported_html_select_content');
   if(token.name==='meta'){
    if(parent==='head')meta.push(token.attributes);
    // Crawlers may honor active robots directives in the body as well.
    // Inert/raw-text contents are excluded by the surrounding parser.
    if(['robots','googlebot','bingbot'].includes((token.attributes.name||'').toLowerCase()))robots.push(token.attributes.content||'');
   }
   if(parent==='head'&&token.name==='link')links.push(token.attributes);
   if(token.name==='h1')h1++;
  }
  if(RAW_HTML.has(token.name)){
   const close=new RegExp('</'+token.name+'(?=[\\s/>])','ig');close.lastIndex=cursor;
   const match=close.exec(html);if(!match)throw new Error('unclosed_html_raw_text');
   const raw=html.slice(cursor,match.index),closing=readMarkupTag(html,match.index);
   if(!closing.closing||closing.name!==token.name)throw new Error('unclosed_html_raw_text');
   // Script double-escaped states require a full browser parser; never guess.
   if(token.name==='script'&&/<!--|<script\b/i.test(raw))throw new Error('ambiguous_html_raw_text');
   if(!inert&&token.name==='title'){
    if(titles++)throw new Error('ambiguous_html_title');title=plain(raw);
   }
   cursor=closing.end;continue;
  }
  if(!VOID_HTML.has(token.name)){
   stack.push(token.name);if(stack.length>128)throw new Error('html_depth_limit');
  }
 }
 if(stack.length||counts.html!==1||counts.head!==1||counts.body!==1)throw new Error('unclosed_html_structure');
 const canonical=links.filter(x=>(x.rel||'').toLowerCase()==='canonical').map(x=>x.href||'');
 const alternates=links.filter(x=>(x.rel||'').toLowerCase()==='alternate'&&x.hreflang).map(x=>({language:x.hreflang,url:x.href||''}));
 return {title,
  description:meta.filter(x=>(x.name||'').toLowerCase()==='description').map(x=>x.content||''),
  html_language:language,
  canonical,alternates,robots,
  h1_count:h1,
  open_graph_url:meta.filter(x=>x.property==='og:url').map(x=>x.content||''),
  csp_meta:meta.filter(x=>(x['http-equiv']||'').toLowerCase()==='content-security-policy').map(x=>x.content||'')};
}
export function normalizeSiteUrl(input){
 const checked=validatePublicShareUrl(input);
 if(!checked.ok)throw new Error('invalid_public_url:'+checked.reason);
 const url=new URL(checked.url);if(!url.pathname.endsWith('/'))url.pathname+='/';return url.href;
}
function insideSite(input,base){
 const checked=validatePublicShareUrl(input);if(!checked.ok)return false;
 const url=new URL(checked.url),root=new URL(base);
 return url.origin===root.origin&&url.pathname.startsWith(root.pathname);
}
export function parseSitemap(xml,base,maxPages=60){
 if(!Number.isInteger(maxPages)||maxPages<1||maxPages>100)throw new Error('invalid_page_limit');
 if(typeof xml!=='string'||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(xml))throw new Error('invalid_sitemap');
 xml=xml.replace(/^\uFEFF/,'');
 const declaration=/^<\?xml\s+version=(['"])1\.0\1(?:\s+encoding=(['"])(?:UTF-8|utf-8)\2)?\s*\?>/.exec(xml);
 let cursor=declaration?declaration[0].length:0,rootSeen=false,current=null;
 const stack=[],urls=[],fields=new Set(['loc','lastmod','changefreq','priority']);
 const finish=token=>{
  if(stack.at(-1)?.name!==token.name)throw new Error('unbalanced_sitemap_structure');
  const item=stack.pop();
  if(token.name==='loc'){
   const value=item.text.trim();
   if(!value)throw new Error('invalid_sitemap_location');
   current.location=decodeXml(value);
  }
  if(token.name==='url'){
   if(!current?.location||urls.length>=maxPages)throw new Error('invalid_sitemap_urls');
   urls.push(current.location);current=null;
  }
 };
 while(cursor<xml.length){
  const next=xml.indexOf('<',cursor),end=next<0?xml.length:next,text=xml.slice(cursor,end),parent=stack.at(-1);
  if(parent&&fields.has(parent.name)){decodeXml(text);parent.text+=text;}
  else if(text.trim())throw new Error('invalid_sitemap_structure');
  if(next<0){cursor=xml.length;break;}
  cursor=next;
  if(xml.startsWith('<!--',cursor)){cursor=commentEnd(xml,cursor,'sitemap');continue;}
  const token=readMarkupTag(xml,cursor,{xml:true});cursor=token.end;
  if(token.closing){finish(token);continue;}
  if(Object.keys(token.attributes).some(key=>token.name!=='urlset'||key!=='xmlns'))throw new Error('unsupported_sitemap_attribute');
  if(token.name==='urlset'){
   if(rootSeen||parent)throw new Error('invalid_sitemap_structure');rootSeen=true;
   if(token.attributes.xmlns&&token.attributes.xmlns!=='http://www.sitemaps.org/schemas/sitemap/0.9')throw new Error('invalid_sitemap_namespace');
  }else if(token.name==='url'){
   if(parent?.name!=='urlset')throw new Error('invalid_sitemap_structure');current={seen:new Set(),location:null};
  }else if(fields.has(token.name)){
   if(parent?.name!=='url'||current.seen.has(token.name))throw new Error('invalid_sitemap_structure');current.seen.add(token.name);
  }else throw new Error('unsupported_sitemap_element');
  stack.push({name:token.name,text:''});
  if(token.selfClosing)finish(token);
 }
 if(!rootSeen||stack.length)throw new Error('unclosed_sitemap_structure');
 if(!urls.length||urls.length>maxPages||new Set(urls).size!==urls.length)throw new Error('invalid_sitemap_urls');
 if(urls.some(url=>!insideSite(url,base)))throw new Error('sitemap_outside_site');
 return urls;
}
export function inspectRobots(text,expectedSitemap){
 const groups=[];let agents=[],rules=[];
 const flush=()=>{if(agents.length)groups.push({agents,rules});agents=[];rules=[];};
 const sitemaps=[];
 for(const raw of text.split(/\r\n|\r|\n/)){
  const line=raw.split('#')[0].trim(),split=line.indexOf(':');if(split<0)continue;
  const key=line.slice(0,split).trim().toLowerCase(),value=line.slice(split+1).trim();
  if(key==='sitemap'){sitemaps.push(value);continue;}
  if(key==='user-agent'){if(rules.length)flush();agents.push(value.toLowerCase());}
  else if(['allow','disallow'].includes(key)&&agents.length)rules.push({key,value});
 }
 flush();
 const universalRules=groups.filter(g=>g.agents.includes('*')).flatMap(g=>g.rules);
 const universalBlock=universalRules.some(r=>r.key==='disallow'&&r.value==='/')&&!universalRules.some(r=>r.key==='allow'&&r.value==='/');
 return {sitemap_declared:sitemaps.includes(expectedSitemap),universal_block:universalBlock,
  scope:'Merged wildcard groups with basic root Disallow:/ detection; not a full crawler-specific robots evaluator.'};
}
export async function fetchPublicDocument(url,{base,fetchImpl=fetch,timeoutMs=15000,maxBytes=MAX_BYTES}={}){
 if(!base||!insideSite(url,base))throw new Error('request_outside_site');
 let current=url;
 for(let redirect=0;redirect<4;redirect++){
  const response=await fetchImpl(current,{method:'GET',redirect:'manual',credentials:'omit',
   headers:{'User-Agent':'AthenOS-HaLab-ReadOnly-SEO-Check/1.0','Accept':'text/html,text/plain,application/xml,text/xml;q=0.9'},signal:AbortSignal.timeout(timeoutMs)});
  if(REDIRECTS.has(response.status)){
   const location=response.headers.get('location');await response.body?.cancel();
   if(!location)throw new Error('redirect_without_location');
   let target;try{target=new URL(location,current).href;}catch{throw new Error('invalid_redirect');}
   if(!insideSite(target,base))throw new Error('redirect_outside_site');
   current=target;continue;
  }
  const declared=Number(response.headers.get('content-length'));
  if(Number.isFinite(declared)&&declared>maxBytes){await response.body?.cancel();throw new Error('response_too_large');}
  const reader=response.body?.getReader(),chunks=[];let bytes=0;
  if(reader)for(;;){const result=await reader.read();if(result.done)break;bytes+=result.value.byteLength;
   if(bytes>maxBytes){await reader.cancel();throw new Error('response_too_large');}chunks.push(result.value);}
  const body=Buffer.concat(chunks).toString('utf8');
  return {requested_url:url,final_url:current,status:response.status,headers:Object.fromEntries(SAFE_HEADERS.map(k=>[k,response.headers.get(k)]).filter(([,v])=>v!==null)),bytes,body};
 }
 throw new Error('redirect_limit');
}
const noindex=value=>/(?:^|[\s,:;])(?:noindex|none)(?:$|[\s,;])/i.test(value||'');
const check=(id,pass)=>({id,status:pass?'PASS':'FAIL'});
function safeFailure(error){return ['AbortError','TimeoutError'].includes(error?.name)?'request_timeout':/^[a-z_]+(?::[a-z_]+)?$/.test(error?.message||'')?error.message:'request_failed';}
export async function auditPublishedSite({publicUrl,fetchImpl=fetch,maxPages=60,timeoutMs=15000,probeMissing=true}={}){
 const base=normalizeSiteUrl(publicUrl),report={schema_version:1,observed_at:new Date().toISOString(),public_url:base,
  method:'Anonymous bounded HTTP GET; no cookies or credentials',scope:'HTTP metadata checks only',
  existing_guardian_review:'unknown',search_index_status:'unknown',traffic_metrics:'not_collected',pages:[],checks:[],limitations:[
   'No search-engine index, ranking, accessibility, runtime behavior or security certification is implied.',
   'URL validation is structural; this CLI is for the operator-owned domain and is not an SSRF-safe server API.',
   'HTML and XML use a conservative well-formed subset; unsupported or ambiguous markup is rejected, not browser-repaired.',
   'Robots evaluation detects a universal root block only; crawler-specific policy remains a separate check.'
  ]};
 const get=url=>fetchPublicDocument(url,{base,fetchImpl,timeoutMs});
 let urls=[];
 for(const kind of ['robots','sitemap']){
  const url=base+(kind==='robots'?'robots.txt':'sitemap.xml');
  try{
   const {body,...response}=await get(url);report[kind]=response;
   report.checks.push(check(kind+'_http_200',response.status===200));
   if(kind==='robots'){
    report.robots.evaluation=inspectRobots(body,base+'sitemap.xml');
    report.checks.push(check('robots_text_content',/^text\/plain\b/i.test(response.headers['content-type']||'')),check('robots_sitemap_declared',report.robots.evaluation.sitemap_declared),check('robots_no_universal_block',!report.robots.evaluation.universal_block));
   }else{
    report.checks.push(check('sitemap_xml_content',/^(?:text|application)\/xml\b/i.test(response.headers['content-type']||'')));
    urls=parseSitemap(body,base,maxPages);report.sitemap.urls=urls;
   }
  }catch(error){report[kind]={requested_url:url,error:safeFailure(error)};report.checks.push(check(kind+'_readable',false));}
 }
 if(!urls.length)urls=[base];
 for(const url of urls){
  try{
   const {body,...response}=await get(url),metadata=parseHtmlMetadata(body);
   const checks=[check('http_200',response.status===200),check('html_content_type',/^text\/html\b/i.test(response.headers['content-type']||'')),
    check('title_present',!!metadata.title),check('one_description',metadata.description.length===1&&!!metadata.description[0]),
    check('one_h1',metadata.h1_count===1),check('html_language_present',!!metadata.html_language),
    check('canonical_self',metadata.canonical.length===1&&metadata.canonical[0]===response.final_url),
    check('open_graph_url_self',metadata.open_graph_url.length===1&&metadata.open_graph_url[0]===response.final_url),
    check('no_noindex_directive',!noindex(response.headers['x-robots-tag'])&&!metadata.robots.some(noindex))];
   report.pages.push({...response,metadata,checks});
  }catch(error){report.pages.push({requested_url:url,error:safeFailure(error),checks:[check('page_readable',false)]});}
 }
 const byUrl=new Map(report.pages.filter(p=>p.metadata).map(p=>[p.final_url,p]));
 for(const page of report.pages.filter(p=>p.metadata?.alternates.length)){
  const alts=page.metadata.alternates,unique=new Set(alts.map(a=>a.language)).size===alts.length;
  const reciprocal=alts.every(a=>{const target=byUrl.get(a.url);return target&&alts.every(other=>target.metadata.alternates.some(t=>t.language===other.language&&t.url===other.url));});
  page.checks.push(check('hreflang_unique',unique),check('hreflang_reciprocal',reciprocal));
 }
 const titles=report.pages.filter(p=>p.metadata).map(p=>p.metadata.title);
 report.checks.push(check('page_titles_unique',new Set(titles).size===titles.length));
 if(probeMissing){
  const url=base+'__halab_missing_page_probe__';
  try{const {body,...response}=await get(url);report.missing_page=response;report.checks.push(check('missing_page_returns_404_or_410',[404,410].includes(response.status)));}
  catch(error){report.missing_page={requested_url:url,error:safeFailure(error)};report.checks.push(check('missing_page_verified',false));}
 }
 const checks=[...report.checks,...report.pages.flatMap(p=>p.checks)];
 report.summary={pages:report.pages.length,checks:checks.length,passed:checks.filter(c=>c.status==='PASS').length,failed:checks.filter(c=>c.status==='FAIL').length};
 report.result=report.summary.failed?'FAIL':'PASS';return report;
}
async function cli(args){
 const options={};
 for(let i=0;i<args.length;i+=2){if(!['--public-url','--output'].includes(args[i])||options[args[i]]||!args[i+1])throw new Error('invalid_arguments');options[args[i]]=args[i+1];}
 if(!options['--public-url'])throw new Error('missing_public_url');
 const report=await auditPublishedSite({publicUrl:options['--public-url']}),json=JSON.stringify(report,null,2)+'\n';
 if(options['--output']){
  const path=resolve(options['--output']);let info;try{info=await lstat(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  if(info&&(!info.isFile()||info.isSymbolicLink()))throw new Error('unsafe_report_path');
  await mkdir(dirname(path),{recursive:true});const temporary=path+'.tmp-'+process.pid;
  await writeFile(temporary,json,{flag:'wx',mode:0o600});await rename(temporary,path);
  if(await readFile(path,'utf8')!==json)throw new Error('report_readback_failed');
  console.log(JSON.stringify({result:report.result,summary:report.summary,report:path}));
 }else process.stdout.write(json);
 if(report.result==='FAIL')process.exitCode=2;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))cli(process.argv.slice(2)).catch(error=>{console.error(JSON.stringify({error:safeFailure(error)}));process.exitCode=1;});
