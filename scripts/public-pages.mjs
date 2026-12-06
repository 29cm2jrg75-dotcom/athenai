/** Shared, explicit inventory of public documentation; no network or writes. */
import { posix } from 'node:path';

export const PUBLIC_LANGUAGES = Object.freeze([
  { id: 'ru', label: 'Русский', lang: 'ru', locale: 'ru_RU', dir: 'ltr' },
  { id: 'en', label: 'English', lang: 'en', locale: 'en_US', dir: 'ltr' },
  { id: 'es', label: 'Español', lang: 'es', locale: 'es_ES', dir: 'ltr' },
  { id: 'pt', label: 'Português', lang: 'pt', locale: 'pt_BR', dir: 'ltr' },
  { id: 'fr', label: 'Français', lang: 'fr', locale: 'fr_FR', dir: 'ltr' },
  { id: 'de', label: 'Deutsch', lang: 'de', locale: 'de_DE', dir: 'ltr' },
  { id: 'it', label: 'Italiano', lang: 'it', locale: 'it_IT', dir: 'ltr' },
  { id: 'zh', label: '简体中文', lang: 'zh-Hans', locale: 'zh_CN', dir: 'ltr' },
  { id: 'ja', label: '日本語', lang: 'ja', locale: 'ja_JP', dir: 'ltr' },
  { id: 'ko', label: '한국어', lang: 'ko', locale: 'ko_KR', dir: 'ltr' },
  { id: 'ar', label: 'العربية', lang: 'ar', locale: 'ar_AR', dir: 'rtl' },
  { id: 'hi', label: 'हिन्दी', lang: 'hi', locale: 'hi_IN', dir: 'ltr' },
].map(Object.freeze));

export const PUBLIC_PAGES = Object.freeze(PUBLIC_LANGUAGES.flatMap(language =>
  ['about', 'guide'].map(kind => {
    const path = `${language.id === 'ru' ? '' : language.id + '/'}${kind}/`;
    return Object.freeze({ language: language.id, kind, path, file: path + 'index.html' });
  })));

export function publicPage(language, kind) {
  const found = PUBLIC_PAGES.find(page => page.language === language && page.kind === kind);
  if (!found) throw new Error('unknown_public_page');
  return found;
}

export function relativePublicHref(fromFile, targetPath) {
  const target = targetPath === '' ? '.' : targetPath;
  let value = posix.relative(posix.dirname(fromFile), target);
  if (!value) return './';
  if (!value.startsWith('.')) value = './' + value;
  if (targetPath === '' || targetPath.endsWith('/')) value += '/';
  return value;
}
