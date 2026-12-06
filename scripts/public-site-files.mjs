/** Bounded local output writer shared by the public-page build and configuration. */
import { lstat, readFile, open, mkdir, rename, unlink } from 'node:fs/promises';
import { resolve, join, parse, sep } from 'node:path';

export async function inspectPublicTarget(directory, file, { create = false } = {}) {
  if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(file) || file.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('output_path');
  const root = resolve(directory);
  let checked = parse(root).root;
  for (const part of root.slice(checked.length).split(sep).filter(Boolean)) {
    checked = join(checked, part);
    const info = await lstat(checked);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('output_directory');
  }
  let parent = root, missing = false;
  for (const part of file.split('/').slice(0, -1)) {
    parent = join(parent, part);
    try {
      const info = await lstat(parent);
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('output_directory');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (create) await mkdir(parent); else missing = true;
    }
  }
  const path = resolve(root, file);
  if (missing) return { path, previous: null };
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 2000000) throw new Error('output_file');
    return { path, previous: await readFile(path, 'utf8') };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { path, previous: null };
  }
}

export async function writePublicFiles(directory, files, { dryRun = false } = {}) {
  const pending = [], replaced = [];
  for (const [file, contents] of Object.entries(files)) {
    if (typeof contents !== 'string' || Buffer.byteLength(contents) > 2000000) throw new Error('output_size');
    const target = await inspectPublicTarget(directory, file);
    pending.push({ ...target, file, contents, temporary: target.path + `.seo-${process.pid}.tmp`, staged: false });
  }
  if (dryRun) return { written: false, files: pending.map(item => item.file) };
  try {
    for (const item of pending) {
      const target = await inspectPublicTarget(directory, item.file, { create: true });
      if (target.previous !== item.previous) throw new Error('file_changed:' + item.file);
      const handle = await open(item.temporary, 'wx', 0o644); item.staged = true;
      try { await handle.writeFile(item.contents, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    }
    for (const item of pending) {
      const target = await inspectPublicTarget(directory, item.file);
      if (target.previous !== item.previous) throw new Error('file_changed:' + item.file);
    }
    for (const item of pending) {
      await inspectPublicTarget(directory, item.file);
      await rename(item.temporary, item.path); item.staged = false; replaced.push(item.file);
      if (await readFile(item.path, 'utf8') !== item.contents) throw new Error('readback_failed:' + item.file);
    }
    return { written: true, readback_confirmed: true, files: replaced };
  } catch (error) { error.files_replaced = [...replaced]; throw error; }
  finally { for (const item of pending) if (item.staged) { try { await unlink(item.temporary); } catch { /* No unrelated paths. */ } } }
}
