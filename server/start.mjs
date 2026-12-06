#!/usr/bin/env node
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createApp,validateOrigin} from './app.mjs';

export function readServerConfig(env=process.env,args=process.argv.slice(2)){
 const managed=env.SITES_MANAGED_LINUX_CONTAINER==='1';
 if(env.NODE_ENV==='production')throw Error('NODE_ENV=production is refused by the synthetic laboratory.');
 let host=env.HOST||(managed?'0.0.0.0':'127.0.0.1'),portText=env.PORT||(managed?'4173':'8000');
 for(let index=0;index<args.length;index++){
  const key=args[index];if(key==='--strictPort')continue;
  if(!['--port','--host'].includes(key)||!args[index+1])throw Error('Use --port N, --host HOST and optional --strictPort.');
  if(key==='--port')portText=args[++index];else host=args[++index];
 }
 if(env.ATHENOS_MODE&&env.ATHENOS_MODE!=='lab')throw Error('Only synthetic lab mode is supported. Production is unavailable.');
 if(!['127.0.0.1','localhost','::1'].includes(host)&&!(managed&&host==='0.0.0.0'))throw Error('Non-loopback binding is available only in the managed internal preview.');
 if(!/^\d+$/u.test(String(portText)))throw Error('PORT must be an integer.');
 const port=Number(portText);if(port<1||port>65535)throw Error('PORT must be in 1..65535.');
 const hostForUrl=host==='::1'?'[::1]':host==='0.0.0.0'?'127.0.0.1':host;
 const origin=env.ATHENOS_ORIGIN||'http://'+hostForUrl+':'+port;
 validateOrigin(origin);
 const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
 return {host,port,origin,dbPath:resolve(env.ATHENOS_DATA_DIR||resolve(root,'.athenos-data'),'laboratory.sqlite'),allowManagedPreview:managed,mode:'lab'};
}

export async function start(config=readServerConfig()){
 const app=createApp(config);
 try{await app.listen(config);}catch(error){await app.close();throw error;}
 return app;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const app=await start();
  process.stdout.write('AthenOS synthetic server laboratory: '+app.origin+'/portal/\nEmail delivery: disabled. Production: unavailable.\n');
  let stopping=false;const stop=async()=>{if(stopping)return;stopping=true;await app.close();process.exitCode=0;};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
 }catch(error){process.stderr.write('AthenOS laboratory could not start: '+error.message+'\n');process.exitCode=1;}
}
