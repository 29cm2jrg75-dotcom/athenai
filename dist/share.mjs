/* Public sharing contracts. No location fallback, requests, SDKs or tracking. */
export const HELPFUL_STORAGE_KEY = 'athenos.share.helpful.v1';
export const SHARE_COPY = Object.freeze({
  title: 'Поделиться AthenOS',
  afterUse: 'Помогло разобраться? Передайте дальше.',
  lead: 'Поделитесь инструментом для безопасных экспериментов с ИИ.',
  privacy: 'Только описание проекта и публичная ссылка. Карточки, файлы и показатели не передаются.',
  publicPending: 'Публичная ссылка появится после публикации',
  publicInvalid: 'Публичная ссылка не прошла проверку. Распространение ссылки отключено.',
  copyLink: 'Копировать ссылку', copyDescription: 'Копировать описание',
  nativeShare: 'Поделиться через устройство', nativeUnavailable: 'Системное меню недоступно в этом браузере.',
  externalNotice: 'Откроется сайт сервиса. Публикацию или отправку вы подтверждаете самостоятельно.',
  helpful: 'Было полезно', helpfulOn: 'Отмечено на этом устройстве',
  helpfulNote: 'Личная отметка на этом устройстве, без общего счётчика и отправки на сервер.',
  helpfulSaved: 'Отметка сохранена на этом устройстве.', helpfulRemoved: 'Отметка снята на этом устройстве.',
  helpfulError: 'Не удалось сохранить отметку на этом устройстве.',
  copiedLink: 'Ссылка скопирована.', copiedDescription: 'Описание скопировано.',
  manualTitle: 'Скопируйте текст вручную',
  manualNote: 'Браузер не подтвердил копирование. Выделите текст и скопируйте его самостоятельно.',
  manualField: 'Текст для копирования', close: 'Закрыть',
  nativeOpened: 'Запрос передан системному меню. Отправка или публикация не подтверждены.',
  nativeCanceled: 'Публикация или отправка не подтверждены.',
  nativeFailed: 'Не удалось открыть системное меню. Скопируйте ссылку или описание.',
  githubStar: 'Поставить звезду на GitHub', githubPending: 'Подтверждённая ссылка на репозиторий пока не добавлена.',
  githubInvalid: 'Ссылка на репозиторий не прошла проверку.',
  githubNotice: 'Откроется репозиторий. Звезду можно поставить самостоятельно в GitHub.',
  description: 'AthenOS — открытая лаборатория безопасной передачи задач между ИИ-агентами. Синтетические данные, проверяемые сценарии и исходный код для самостоятельной доработки.',
  shareTitle: 'AthenOS — лаборатория безопасных экспериментов',
  copyBusy: 'Копирование…', nativeBusy: 'Открываем системное меню…', previewLabel: 'Описание проекта',
  noAuto: 'Никакие внешние сервисы не подключаются автоматически.',
  x: 'Поделиться в X', linkedin: 'Поделиться в LinkedIn', telegram: 'Поделиться в Telegram', whatsapp: 'Поделиться в WhatsApp',
  serviceSelect: 'Выберите сервис', serviceOpenForm: 'Открыть форму',
  serviceCopyFor: 'Копировать ссылку для {n0}', serviceIntentFor: 'Открыть форму для {n0}',
  serviceOpenFor: 'Открыть {n0}',
  serviceIntentHint: 'Форма откроется с публичной ссылкой. Отправку или публикацию подтверждаете вы.',
  serviceCopyHint: 'Вставьте скопированную ссылку там, где сервис это разрешает. Открытие сервиса — отдельное действие.',
  serviceNamesNote: 'Это способы поделиться ссылкой, а не аккаунты AthenOS в соцсетях.',
  serviceCopied: 'Ссылка скопирована. Вставьте её в выбранном сервисе; публикация не подтверждена.',
});

/** Fixed service directory. Copy actions do not claim a supported web-post API. */
export const SOCIAL_SERVICES = Object.freeze([
  { id: 'vk', name: 'VK', home: 'https://vk.com/' },
  { id: 'youtube', name: 'YouTube', home: 'https://www.youtube.com/' },
  { id: 'instagram', name: 'Instagram', home: 'https://www.instagram.com/' },
  { id: 'x', name: 'X', home: 'https://x.com/' },
  { id: 'linkedin', name: 'LinkedIn', home: 'https://www.linkedin.com/' },
  { id: 'telegram', name: 'Telegram', home: 'https://telegram.org/' },
  { id: 'whatsapp', name: 'WhatsApp', home: 'https://www.whatsapp.com/' },
  { id: 'facebook', name: 'Facebook', home: 'https://www.facebook.com/' },
  { id: 'reddit', name: 'Reddit', home: 'https://www.reddit.com/' },
  { id: 'threads', name: 'Threads', home: 'https://www.threads.com/' },
  { id: 'bluesky', name: 'Bluesky', home: 'https://bsky.app/' },
  { id: 'pinterest', name: 'Pinterest', home: 'https://www.pinterest.com/' },
  { id: 'tiktok', name: 'TikTok', home: 'https://www.tiktok.com/' },
].map(Object.freeze));

const fail = reason => ({ ok: false, url: '', reason });
const controls = /[\u0000-\u0020\u007f<>"`\\]/;
const privateSuffixes = ['localhost', 'local', 'localdomain', 'internal', 'test', 'invalid', 'example', 'lan', 'home', 'corp', 'onion', 'arpa',
  'chatgpt-team.site', 'trycloudflare.com', 'loca.lt', 'ngrok.io', 'ngrok.app', 'ngrok-free.app'];
const previewHost = /(?:^|[.-])(?:preview|previews|staging|sandbox|localhost)(?:[.-]|$)|-git-/i;
const privatePath = /(?:^|\/)(?:preview|previews|editor|draft|owner|admin|settings|auth|api)(?:\/|$)/i;

function parseHttps(input) {
  if (typeof input !== 'string') return fail('url_type');
  if (!input.trim()) return fail('not_configured');
  if (input.length > 2048 || controls.test(input) || !/^https:\/\//i.test(input)) return fail('invalid_url');
  // Empty query/hash delimiters also fail; nothing is silently stripped.
  if (input.includes('?') || input.includes('#')) return fail('query_or_fragment');
  const authority = input.replace(/^https:\/\//i, '').split('/')[0];
  if (authority.includes('@')) return fail('credentials');
  let url;
  try { url = new URL(input); } catch { return fail('invalid_url'); }
  if (url.protocol !== 'https:' || url.username || url.password) return fail('credentials');
  if (url.port) return fail('nonstandard_port');
  return { ok: true, parsed: url };
}

/**
 * Structural public-canonical policy, not DNS, ownership or reputation proof.
 * A domain name is required: all literal IPs are excluded, including public IPs,
 * to avoid private/IPv6/numeric-address ambiguity in a published share target.
 */
export function validatePublicShareUrl(input) {
  const parsed = parseHttps(input);
  if (!parsed.ok) return parsed;
  const url = parsed.parsed, host = url.hostname.toLowerCase();
  const labels = host.split('.');
  if (host.includes(':') || host.includes('[') || /^\d+(?:\.\d+){3}$/.test(host)
    || labels.length < 2 || labels.some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    || /^\d+$/.test(labels.at(-1)) || privateSuffixes.some(suffix => host === suffix || host.endsWith('.' + suffix))) return fail('host_not_public');
  if (previewHost.test(host)) return fail('preview_url');
  let path = url.pathname;
  // Inspect decoded path markers too, without accepting encoded separators or
  // control characters that could disguise an editor/preview route.
  for (let round = 0; round < 3; round++) {
    if (privatePath.test(path)) return fail('preview_url');
    if (/%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(path)) return fail('invalid_path');
    let decoded;
    try { decoded = decodeURIComponent(path); } catch { return fail('invalid_path'); }
    if (/[\u0000-\u001f\u007f\\]/.test(decoded)) return fail('invalid_path');
    if (decoded === path) break;
    path = decoded;
  }
  if (privatePath.test(path) || /%[0-9a-f]{2}/i.test(path)) return fail('invalid_path');
  // A raw dot-segment must not hide an explicitly configured private route.
  const rawPath = input.replace(/^https:\/\/[^/]+/i, '');
  if (privatePath.test(rawPath)) return fail('preview_url');
  return { ok: true, url: url.href, reason: null };
}

export function validateGitHubRepoUrl(input, { allowOpenAI = false } = {}) {
  const parsed = parseHttps(input);
  if (!parsed.ok) return parsed;
  const url = parsed.parsed;
  if (url.hostname.toLowerCase() !== 'github.com') return fail('github_host');
  const rawPath = input.replace(/^https:\/\/[^/]+/i, '');
  if (rawPath !== url.pathname) return fail('github_repository');
  const match = url.pathname.match(/^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?)\/([A-Za-z0-9_.-]{1,100})\/?$/);
  if (!match || match[2] === '.' || match[2] === '..' || /\.git$/i.test(match[2]) || /--/.test(match[1])) return fail('github_repository');
  if (match[1].toLowerCase() === 'openai' && allowOpenAI !== true) return fail('github_affiliation');
  return { ok: true, url: `https://github.com/${match[1]}/${match[2]}`, reason: null };
}

/** Only explicitly passed static marketing copy is projected into the payload. */
export function createSharePayload(publicUrl, { title = SHARE_COPY.shareTitle, description = SHARE_COPY.description } = {}) {
  if (typeof title !== 'string' || typeof description !== 'string' || !title.trim() || !description.trim()
    || title.length > 180 || description.length > 800 || /[\u0000-\u001f\u007f]/.test(title + description)) {
    return { ok: false, reason: 'share_text', can_share: false, url: '' };
  }
  const checked = validatePublicShareUrl(publicUrl);
  return { ok: true, title, text: description, url: checked.ok ? checked.url : '',
    can_share: checked.ok, url_state: checked.reason,
    copyText: checked.ok ? `${description}\n${checked.url}` : description };
}

export function createSocialIntents(payload) {
  const checked = createSharePayload(payload?.url, { title: payload?.title ?? 'AthenOS · HaLab', description: payload?.text ?? '' });
  if (!checked.ok || !checked.can_share) return [];
  const address = checked.url, description = checked.text;
  const intent = (id, name, endpoint, parameters) => ({ id, name,
    url: endpoint + '?' + new URLSearchParams(parameters).toString() });
  // Keep the full public URL. If the short draft exceeds Bluesky's limit,
  // the UI offers a copy action instead of a predictably oversized draft.
  const blueskyText = `${checked.title}\n${address}`;
  return [
    intent('x', 'X', 'https://x.com/intent/tweet', { url: address, text: description }),
    intent('telegram', 'Telegram', 'https://t.me/share/url', { url: address, text: description }),
    intent('whatsapp', 'WhatsApp', 'https://wa.me/', { text: `${description}\n${address}` }),
    intent('threads', 'Threads', 'https://www.threads.com/intent/post', { url: address, text: description }),
    ...(Array.from(blueskyText).length <= 300 ? [intent('bluesky', 'Bluesky', 'https://bsky.app/intent/compose', { text: blueskyText })] : []),
  ];
}

export function readHelpfulPreference(storage) {
  try {
    const raw = storage.getItem(HELPFUL_STORAGE_KEY);
    if (raw === null) return { ok: true, value: false, present: false };
    if (raw === 'true' || raw === 'false') return { ok: true, value: raw === 'true', present: true };
    return { ok: false, value: false, present: true, reason: 'invalid_preference' };
  } catch { return { ok: false, value: false, present: false, reason: 'storage_unavailable' }; }
}

export function writeHelpfulPreference(storage, value) {
  if (typeof value !== 'boolean') return { ok: false, value: false, reason: 'boolean_required' };
  const expected = String(value);
  try { storage.setItem(HELPFUL_STORAGE_KEY, expected); } catch { /* Read back before reporting the outcome. */ }
  try {
    if (storage.getItem(HELPFUL_STORAGE_KEY) === expected) return { ok: true, value, saved: true };
  } catch { /* Saving is not confirmed. */ }
  return { ok: false, value, saved: false, reason: 'storage_unconfirmed' };
}

/** A fulfilled writeText means the clipboard operation completed. No fallback claim. */
export async function copyShareText(clipboard, value) {
  if (typeof value !== 'string' || !value || value.length > 3000) return { ok: false, copied: false, reason: 'share_text' };
  if (typeof clipboard?.writeText !== 'function') return { ok: false, copied: false, reason: 'clipboard_unavailable' };
  try { await clipboard.writeText(value); return { ok: true, copied: true }; }
  catch { return { ok: false, copied: false, reason: 'clipboard_unconfirmed' }; }
}

/** A share promise does not confirm delivery, publication or recipient receipt. */
export async function requestNativeShare(navigatorLike, payload) {
  const checked = createSharePayload(payload?.url, { title: payload?.title, description: payload?.text });
  if (!checked.ok || !checked.can_share) return { ok: false, reason: 'not_configured', delivered: false };
  if (typeof navigatorLike?.share !== 'function') return { ok: false, reason: 'native_unavailable', delivered: false };
  const data = { title: checked.title, text: checked.text, url: checked.url };
  try {
    if (typeof navigatorLike.canShare === 'function' && !navigatorLike.canShare(data)) return { ok: false, reason: 'native_unavailable', delivered: false };
    await navigatorLike.share(data);
    return { ok: true, handed_to_system: true, delivered: false, published: false };
  } catch (error) {
    return { ok: false, reason: error?.name === 'AbortError' ? 'native_canceled' : 'native_unconfirmed', delivered: false, published: false };
  }
}
