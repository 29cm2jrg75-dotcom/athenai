#!/usr/bin/env node
/** Prepare a new public snapshot; no Git history, Git operations or network. */
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectPublicSourceFiles } from './package-source.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const digest = value => createHash('sha256').update(value).digest('hex');
const forbiddenPaths = /^(?:\.git\/|\.env(?:$|\.)|\.athenos-data\/|docs\/(?:private\/|INCIDENTS\.md$)|\.openai\/hosting\.json$)|\.(?:sqlite(?:-wal|-shm)?|tar\.gz)$/i;
const markers = [
  ['native_site_id', /appg(?:prj|ver|dep)_[0-9a-f]{24,}/i],
  ['private_conversation_url', /https:\/\/chatgpt\.com\/c\/[0-9a-f-]{24,}/i],
  ['private_git_endpoint', /https:\/\/git\.chatgpt-team\.site\//i],
  ['workstation_user_path', /\/Users\/[A-Za-z0-9_.-]+\//],
  ['github_token_pattern', /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['api_secret_pattern', /\bsk-[A-Za-z0-9_-]{32,}/],
  ['private_key_header', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
];

export function auditPublicEntries(files) {
  if (!Array.isArray(files) || files.length === 0 || files.length > 2000) throw new Error('Invalid public export inventory');
  const seen = new Set();
  let total = 0;
  for (const file of files) {
    const name = file.name;
    if (typeof name !== 'string' || !/^[A-Za-z0-9._/-]+$/.test(name) || name.startsWith('/') || name.includes('\\') || name.split('/').some(part => !part || part === '..' || part === '.') || forbiddenPaths.test(name) || seen.has(name)) throw new Error('Unsafe or duplicate public export path');
    if (!Buffer.isBuffer(file.data) || file.data.length > 20000000) throw new Error('Invalid public export file');
    seen.add(name); total += file.data.length;
    if (/\.(?:html|css|mjs|json|md|txt|svg|csv|xml|py|ya?ml)$/i.test(name) || ['LICENSE', '.gitignore'].includes(name)) {
      const contents = file.data.toString('utf8');
      for (const [kind, expression] of markers) if (expression.test(contents)) throw new Error('Public export review required: ' + kind + ' in ' + name);
    }
  }
  if (total > 100000000) throw new Error('Public export size exceeds the review bound');
  return { files: files.length, bytes: total, checks: markers.map(([kind]) => kind), universal_secret_detection: false };
}

export async function preparePublicRepository({ sourceRoot = root, output } = {}) {
  sourceRoot = resolve(sourceRoot);
  if (!output || !isAbsolute(output)) throw new Error('An absolute path to a new public-snapshot directory is required');
  output = resolve(output);
  const inside = relative(sourceRoot, output).replaceAll('\\', '/');
  if (!inside || (!inside.startsWith('../') && !isAbsolute(inside) && !inside.startsWith('releases/'))) throw new Error('Snapshot must be outside source or in a new releases subdirectory');
  try { await lstat(output); throw new Error('Public snapshot destination already exists'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const files = await collectPublicSourceFiles(sourceRoot);
  const audit = auditPublicEntries(files);
  const manifest = JSON.stringify({ format_version: 'athenos-public-source/v1', git_history_included: false, private_runtime_included: false, publication_performed: false, remote_repository_url: null, external_guardian_status: 'unknown', limited_marker_checks: audit.checks, universal_secret_detection: false, files: [...files].sort((a,b) => a.name.localeCompare(b.name)).map(file => ({ path: file.name, bytes: file.data.length, sha256: digest(file.data) })) }, null, 2) + '\n';
  await mkdir(dirname(output), { recursive: true });
  const stage = await mkdtemp(resolve(dirname(output), '.halab-public-stage-'));
  let moved = false;
  try {
    for (const file of [...files, { name: 'PUBLIC_EXPORT_MANIFEST.json', data: Buffer.from(manifest) }]) {
      const target = resolve(stage, file.name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.data, { flag: 'wx', mode: 0o644 });
      if (!(await readFile(target)).equals(file.data)) throw new Error('Public snapshot read-back failed: ' + file.name);
    }
    try { await lstat(output); throw new Error('Public snapshot destination appeared during preparation'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await rename(stage, output); moved = true;
    if (await readFile(resolve(output, 'PUBLIC_EXPORT_MANIFEST.json'), 'utf8') !== manifest) throw new Error('Public snapshot manifest read-back failed');
    return { output, files: files.length + 1, bytes: audit.bytes + Buffer.byteLength(manifest), manifest_sha256: digest(manifest), readback_confirmed: true, network_performed: false, git_history_included: false, published: false };
  } finally { if (!moved) await rm(stage, { recursive: true, force: true }); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--output') throw new Error('Use --output /absolute/path/to/new-public-snapshot');
  console.log(JSON.stringify(await preparePublicRepository({ output: args[1] }), null, 2));
}
