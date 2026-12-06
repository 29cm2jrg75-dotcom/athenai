#!/usr/bin/env node
/** Rebuild public discovery from the project's configured canonical URL. No network. */
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {buildDiscovery} from './build-discovery.mjs';
import {buildDemoPages} from './build-demo-pages.mjs';
import {configurePublicSite} from './configure-public-site.mjs';
import {buildSpreadKit} from './build-spread-kit.mjs';

export async function buildPublicDiscovery(){
 const root=fileURLToPath(new URL('../dist/',import.meta.url));
 const html=await readFile(resolve(root,'index.html'),'utf8');
 const publicUrl=html.match(/<meta name="athenos-public-url" content="([^"]+)">/)?.[1];
 const githubUrl=html.match(/<meta name="athenos-github-url" content="([^"]*)">/)?.[1]||'';
 if(!publicUrl)throw new Error('Configure the canonical public URL first');
 const reports=[];
 await buildDiscovery(['--public-url',publicUrl],line=>reports.push(JSON.parse(line)));
 const video=await buildDemoPages({publicUrl});
 const spread=await buildSpreadKit({publicUrl});
 await configurePublicSite(['--public-url',publicUrl,'--include-discovery',...(githubUrl?['--github-url',githubUrl]:[])],line=>reports.push(JSON.parse(line)));
 return {ok:true,readback_confirmed:reports.every(report=>report.readback_confirmed)&&video.readback_confirmed&&spread.readback_confirmed,public_url:publicUrl,indexed_candidate_urls:reports.at(-1).pages.length,network_performed:false,published:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await buildPublicDiscovery()));
