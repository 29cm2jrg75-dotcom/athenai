/** Explicit public files for local serving and source redistribution. */
import { PUBLIC_PAGES } from './public-pages.mjs';
import { DISCOVERY_FILES } from '../dist/discovery-manifest.mjs';
import { SPREAD_FILES } from './build-spread-kit.mjs';

export const VIDEO_FILES = Object.freeze([
  'demos/index.html', 'en/demos/index.html', 'demos.css',
  ...['ru', 'en'].flatMap(lang => ['mp4', 'png', 'vtt'].map(ext => `media/halab-lost-condition-${lang}.${ext}`)),
]);
export const DISTRIBUTION_FILES = Object.freeze([...new Set([
  ...PUBLIC_PAGES.map(page => page.file), ...DISCOVERY_FILES, ...VIDEO_FILES, ...SPREAD_FILES,
  'public.css', 'robots.txt', 'sitemap.xml', 'indexnow-settings.json',
  '7a8fcfac231fccc31209ea1f32f9283e.txt',
])].sort());

for (const name of DISTRIBUTION_FILES) {
  if (!/^[a-zA-Z0-9._/-]+$/.test(name) || name.startsWith('/') || name.split('/').some(part => !part || part === '.' || part === '..')) throw new Error('Invalid public distribution path');
}
