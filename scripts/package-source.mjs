#!/usr/bin/env node
/** Anonymous, reproducible source archive. Only explicit public paths are included. */
import {readFile,writeFile,mkdir,readdir,lstat} from 'node:fs/promises';
import {resolve,dirname,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateRawSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {PUBLIC_PAGES} from './public-pages.mjs';
import {PUBLIC_DATA_FILES} from './export-public-data.mjs';
import {DISTRIBUTION_FILES} from './distribution-files.mjs';

const defaultRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');

export async function collectPublicSourceFiles(root=defaultRoot){
root=resolve(root);
const files=[];
async function checkedPath(path,kind='file'){
 if(!path||path.startsWith('/')||path.includes('\\')||path.split('/').some(part=>part==='..'||part===''))throw Error('Unsafe source path');
 let current=root;
 const rootInfo=await lstat(root);
 if(!rootInfo.isDirectory()||rootInfo.isSymbolicLink())throw Error('Source root must be a regular directory');
 const parts=path.split('/');
 for(let index=0;index<parts.length;index++){
  current=resolve(current,parts[index]);
  const info=await lstat(current),directory=index<parts.length-1||kind==='directory';
  if(info.isSymbolicLink()||(directory?!info.isDirectory():!info.isFile()))throw Error('Unsafe source entry: '+path);
 }
 return current;
}
async function add(path){if(!files.some(file=>file.name===path))files.push({name:path,data:await readFile(await checkedPath(path))});}
async function addDirectory(path){
 for(const entry of (await readdir(await checkedPath(path,'directory'),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(entry.name.startsWith('.'))continue;
  if(entry.isDirectory())await addDirectory(path+'/'+entry.name);
  else if(/\.(?:mjs|json|py)$/u.test(entry.name))await add(path+'/'+entry.name);
 }
}
for(const name of (await readdir(resolve(root,'dist'))).sort()){
 if(!name.startsWith('.')&&(/\.(?:html|css|mjs|svg|png|md)$/u.test(name)||name==='LICENSE.txt'))await add('dist/'+name);
}
// Only these nested public pages and crawl-discovery files belong in the ZIP.
for(const name of DISTRIBUTION_FILES)await add('dist/'+name);
for(const directory of ['i18n','scripts','tests'])await addDirectory(directory);
// Only server source files are portable. Runtime databases, sessions and keys are excluded.
for(const directory of ['server','server/public']){
 for(const entry of (await readdir(resolve(root,directory),{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
  if(entry.isFile()&&/\.(?:mjs|html|css)$/u.test(entry.name))await add(directory+'/'+entry.name);
 }
}
await add('package.json');
await add('.gitignore');
// Include only the reviewed CI workflow, not other repository automation.
await add('.github/workflows/ci.yml');
await add('README.md');
await add('README.en.md');
await add('LICENSE');
await add('CONTRIBUTING.md');
await add('SECURITY.md');
for(const name of PUBLIC_DATA_FILES)await add('public-data/'+name);
await add('docs/SELF_HOSTING.md');
await add('docs/RECOVERY_AND_IMPORT.md');
await add('docs/RELIABILITY.md');
await add('docs/GLOSSARY.md');
await add('docs/THIRD_PARTY_NOTICES.md');
await add('docs/unit-tests-public.xml');
await add('docs/unit-tests-v2-public.xml');
await add('docs/VERIFICATION_V3_PUBLIC.md');
await add('docs/COPY_REVIEW_V3.md');
await add('docs/DESIGN_REVIEW_V3.md');
await add('docs/API_SECURITY_REVIEW_V3.md');
await add('docs/PRODUCT_REVIEW_V3.md');
await add('docs/SHARING.md');
await add('docs/RELEASE_V3.md');
await add('docs/SEO_PUBLICATION.md');
await add('docs/AI_DISCOVERY.md');
await add('docs/PUBLIC_DISTRIBUTION.md');
await addDirectory('docs/qa-public');
await add('docs/PUBLICATION_REVIEW.md');
await add('docs/SELF_HOST_SERVER.md');
await add('docs/SERVER_SECURITY_REVIEW.md');
try{await add('docs/PUBLIC_VERIFICATION.md');}catch(error){if(error.code!=='ENOENT')throw error;}
files.push({name:'.openai/hosting.example.json',data:Buffer.from(JSON.stringify({static:{directory:'dist'}},null,2)+'\n')});
return files;
}

export async function packageSource({root=defaultRoot}={}){
root=resolve(root);
const files=await collectPublicSourceFiles(root);

// Metadata is fictional and deterministic; no workstation paths, users or mtimes.
const crcTable=Uint32Array.from({length:256},(_,value)=>{for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;return value>>>0;});
const crc32=buffer=>{let crc=0xffffffff;for(const byte of buffer)crc=crcTable[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;};
const local=[],central=[];let offset=0;
const dosDate=((2030-1980)<<9)|(1<<5)|15;
for(const file of files.sort((a,b)=>a.name.localeCompare(b.name))){
 if(file.name.includes('..')||file.name.startsWith('/')||file.name.includes('\\'))throw Error('Unsafe archive path');
 const name=Buffer.from(file.name),body=deflateRawSync(file.data,{level:9}),crc=crc32(file.data);
 const header=Buffer.alloc(30);header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(8,8);header.writeUInt16LE(dosDate,12);header.writeUInt32LE(crc,14);header.writeUInt32LE(body.length,18);header.writeUInt32LE(file.data.length,22);header.writeUInt16LE(name.length,26);
 local.push(header,name,body);
 const directory=Buffer.alloc(46);directory.writeUInt32LE(0x02014b50,0);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);directory.writeUInt16LE(0x800,8);directory.writeUInt16LE(8,10);directory.writeUInt16LE(dosDate,14);directory.writeUInt32LE(crc,16);directory.writeUInt32LE(body.length,20);directory.writeUInt32LE(file.data.length,24);directory.writeUInt16LE(name.length,28);directory.writeUInt32LE(offset,42);central.push(directory,name);offset+=header.length+name.length+body.length;
}
const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
const archive=Buffer.concat([...local,directory,end]);
for(const path of ['dist/AthenOS_Source.zip','releases/AthenOS_Handoff_Lab_Source.zip']){
 const destination=resolve(root,path);await mkdir(dirname(destination),{recursive:true});await writeFile(destination,archive);
 if(!(await readFile(destination)).equals(archive))throw Error('Archive read-back failed: '+relative(root,destination));
}
return {files:files.length,bytes:archive.length,sha256:createHash('sha256').update(archive).digest('hex'),anonymous_paths:true,outputs:['dist/AthenOS_Source.zip','releases/AthenOS_Handoff_Lab_Source.zip']};
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await packageSource()));
