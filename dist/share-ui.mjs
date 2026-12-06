import { translateText as t, formatUiText } from './i18n.mjs';
import { SHARE_COPY as S, SOCIAL_SERVICES, HELPFUL_STORAGE_KEY, validatePublicShareUrl, validateGitHubRepoUrl,
  createSharePayload, createSocialIntents, readHelpfulPreference, writeHelpfulPreference,
  copyShareText, requestNativeShare } from './share.mjs';

/**
 * Static project promotion only. The API intentionally accepts no workspace,
 * task, metrics, profile, email, current page URL or analytics callback.
 */
export function createSharing({ esc, icon, notify }) {
  let useful = false, busy = '', status = '', statusError = false, epoch = 0;
  let manualText = '', previousFocus = null, destroyed = false;
  const dialog = document.createElement('dialog');
  dialog.id = 'sharing-manual-dialog';
  dialog.className = 'task-dialog sharing-manual-dialog';
  dialog.setAttribute('aria-labelledby', 'sharing-manual-title');
  document.body.appendChild(dialog);
  const text = value => esc(t(value));
  const star = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9Z"/></svg>';
  const external = 'target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer"';
  const actions = new Set(['share-copy-link', 'share-copy-description', 'share-copy-service', 'share-native', 'share-helpful', 'share-manual-close']);
  const serviceIds = new Set(SOCIAL_SERVICES.map(service => service.id));
  const storage = () => { try { return globalThis.localStorage; } catch { return undefined; } };

  function readMeta(name) {
    const values = document.querySelectorAll(`meta[name="${name}"]`);
    return values.length > 1 ? { ambiguous: true, value: '' }
      : { ambiguous: false, value: values[0]?.getAttribute('content') || '' };
  }

  function configuration() {
    const publicMeta = readMeta('athenos-public-url'), githubMeta = readMeta('athenos-github-url');
    return {
      public: publicMeta.ambiguous ? { ok: false, url: '', reason: 'ambiguous_config' } : validatePublicShareUrl(publicMeta.value),
      github: githubMeta.ambiguous ? { ok: false, url: '', reason: 'ambiguous_config' } : validateGitHubRepoUrl(githubMeta.value),
    };
  }

  const publicMessage = config => config.public.reason === 'not_configured' ? S.publicPending : S.publicInvalid;
  const payloadFor = config => createSharePayload(config.public.ok ? config.public.url : '',
    { title: t(S.shareTitle), description: t(S.description) });
  const nativeAvailable = () => typeof globalThis.navigator?.share === 'function';

  function renderService(service, links, locked, config) {
    const { id, name, home } = service, intent = links.get(id), copied = busy === 'copy-service:' + id;
    const label = esc(formatUiText(intent ? S.serviceIntentFor : S.serviceCopyFor, [name]));
    const hint = text(intent ? S.serviceIntentHint : S.serviceCopyHint);
    const body = `<span class="sharing-service-copy"><strong translate="no">${esc(name)}</strong><span class="sharing-service-action">${text(intent ? S.serviceOpenForm : copied ? S.copyBusy : S.copyLink)}</span></span>${icon(intent ? 'chevron' : 'file')}`;
    const primary = intent && !locked
      ? `<a class="button secondary sharing-service" href="${esc(intent.url)}" ${external} aria-label="${label}" title="${hint}" data-share-service="${id}" data-share-mode="intent">${body}</a>`
      : `<button type="button" class="button secondary sharing-service" data-action="share-copy-service" data-id="${id}" ${locked || busy ? 'disabled' : ''} aria-label="${label}" title="${locked ? text(publicMessage(config)) : hint}" data-share-service="${id}" data-share-mode="copy">${body}</button>`;
    const open = !intent && !locked ? `<a class="sharing-service-open" href="${esc(home)}" ${external} data-share-home="${id}">${esc(formatUiText(S.serviceOpenFor, [name]))}${icon('chevron')}</a>` : '';
    return `<div class="sharing-destination">${primary}${open}</div>`;
  }

  function renderPanel() {
    const config = configuration(), payload = payloadFor(config), preference = readHelpfulPreference(storage());
    const helpful = preference.ok && preference.value;
    const links = new Map(createSocialIntents(payload).map(link => [link.id, link]));
    const locked = !config.public.ok;
    const nativeDisabled = locked || !nativeAvailable() || Boolean(busy);
    const copyLinkLabel = busy === 'copy-link' ? S.copyBusy : S.copyLink;
    const copyDescriptionLabel = busy === 'copy-description' ? S.copyBusy : S.copyDescription;
    const nativeLabel = busy === 'native' ? S.nativeBusy : S.nativeShare;
    return `<section class="panel sharing-panel ${useful ? 'sharing-after-use' : ''}" data-sharing-panel aria-labelledby="sharing-title">
      <div class="sharing-header"><span class="sharing-emblem" aria-hidden="true">${icon('branch')}</span><div><h2 id="sharing-title">${text(useful ? S.afterUse : S.title)}</h2><p class="sharing-lead">${text(S.lead)}</p></div></div>
      <div class="sharing-layout"><div class="sharing-message"><span class="section-overline">${text(S.previewLabel)}</span><p class="sharing-description" data-no-i18n>${esc(payload.text || t(S.description))}</p><p class="sharing-privacy">${icon('shield')}${text(S.privacy)}</p>
        <div class="button-row sharing-primary"><button type="button" class="button primary" data-action="share-copy-link" ${locked || busy ? 'disabled' : ''} ${locked ? `title="${text(publicMessage(config))}"` : ''}>${icon('branch')}${text(copyLinkLabel)}</button><button type="button" class="button secondary" data-action="share-copy-description" ${busy ? 'disabled' : ''}>${icon('file')}${text(copyDescriptionLabel)}</button><button type="button" class="button secondary" data-action="share-native" ${nativeDisabled ? 'disabled' : ''} ${!nativeAvailable() ? `title="${text(S.nativeUnavailable)}"` : ''}>${icon('upload')}${text(nativeLabel)}</button></div>
      </div><aside class="sharing-destinations"><div class="sharing-link-status">${config.public.ok ? `<a class="sharing-canonical" href="${esc(config.public.url)}" ${external} data-no-i18n>${esc(config.public.url)}</a>` : `<p class="${config.public.reason === 'not_configured' ? 'muted' : 'amber'}">${text(publicMessage(config))}</p>`}</div>
        <h3 class="sharing-social-title">${text(S.serviceSelect)}</h3><div class="sharing-social" role="group" aria-label="${text(S.serviceSelect)}">${SOCIAL_SERVICES.map(service => renderService(service, links, locked, config)).join('')}</div><p class="sharing-hint">${text(S.serviceIntentHint)}</p><p class="sharing-hint">${text(S.serviceCopyHint)}</p><p class="sharing-hint">${text(S.serviceNamesNote)}</p>
      </aside></div>
      <div class="sharing-footer"><div class="sharing-helpful"><button type="button" class="button secondary ${helpful ? 'sharing-helpful-on' : ''}" data-action="share-helpful" aria-pressed="${helpful}">${icon(helpful ? 'check' : 'plus')}${text(S.helpful)}</button>${helpful ? `<strong class="sharing-local-status">${text(S.helpfulOn)}</strong>` : ''}<p class="sharing-hint">${text(S.helpfulNote)}</p></div><div class="sharing-github">${config.github.ok ? `<a class="button secondary" href="${esc(config.github.url)}" ${external}>${star}${text(S.githubStar)}</a><p class="sharing-hint">${text(S.githubNotice)}</p>` : `<button type="button" class="button secondary" disabled>${star}${text(S.githubStar)}</button><p class="sharing-hint">${text(config.github.reason === 'not_configured' ? S.githubPending : S.githubInvalid)}</p>`}</div></div>
      <p class="sharing-boundary">${icon('lock')}${text(S.noAuto)}</p><div class="sharing-status ${statusError ? 'amber' : 'green'}" role="status" aria-live="polite" aria-atomic="true" data-sharing-status>${status ? text(status) : ''}</div>
    </section>`;
  }

  function refreshPanels() {
    if (destroyed) return;
    const active = document.activeElement?.closest?.('[data-sharing-panel]') ? document.activeElement : null;
    const focused = active?.dataset?.action, focusedId = active?.dataset?.id;
    for (const panel of document.querySelectorAll('[data-sharing-panel]')) panel.outerHTML = renderPanel();
    const idSelector = focused === 'share-copy-service' && serviceIds.has(focusedId) ? `[data-id="${focusedId}"]` : '';
    if (actions.has(focused)) document.querySelector(`[data-sharing-panel] [data-action="${focused}"]${idSelector}:not(:disabled)`)?.focus();
  }

  function announce(message, error = false) {
    status = message; statusError = error; refreshPanels();
    if (typeof notify === 'function') notify(t(message), error);
  }

  function renderManual() {
    dialog.innerHTML = `<div class="dialog-header"><div><h2 id="sharing-manual-title">${text(S.manualTitle)}</h2><p>${text(S.manualNote)}</p></div><button type="button" class="icon-button" data-action="share-manual-close" aria-label="${text(S.close)}">${icon('close')}</button></div><div class="dialog-inner"><label class="field"><span>${text(S.manualField)}</span><textarea id="sharing-manual-text" readonly rows="5" spellcheck="false" data-no-i18n>${esc(manualText)}</textarea></label></div><div class="dialog-actions"><button type="button" class="button primary" data-action="share-manual-close">${text(S.close)}</button></div>`;
  }

  function selectManual(value) {
    manualText = value; previousFocus = document.activeElement;
    renderManual();
    if (!dialog.open) dialog.showModal();
    const field = dialog.querySelector('#sharing-manual-text');
    field?.focus(); field?.select(); field?.setSelectionRange(0, value.length);
  }

  async function copy(kind, serviceId = '') {
    if (busy || destroyed) return;
    const config = configuration(), payload = payloadFor(config);
    if (kind === 'link' && !config.public.ok) { announce(publicMessage(config), true); return; }
    const value = kind === 'link' ? payload.url : payload.text;
    const started = epoch;
    busy = serviceId ? 'copy-service:' + serviceId : kind === 'link' ? 'copy-link' : 'copy-description'; refreshPanels();
    let clipboard;
    try { clipboard = globalThis.navigator?.clipboard; } catch { clipboard = undefined; }
    const result = await copyShareText(clipboard, value);
    if (started !== epoch || destroyed) return;
    busy = '';
    if (result.ok) announce(serviceId ? S.serviceCopied : kind === 'link' ? S.copiedLink : S.copiedDescription);
    else { announce(S.manualNote); selectManual(value); }
  }

  async function nativeShare() {
    if (busy || destroyed) return;
    const config = configuration();
    if (!config.public.ok) { announce(publicMessage(config), true); return; }
    const started = epoch, payload = payloadFor(config);
    busy = 'native'; refreshPanels();
    const result = await requestNativeShare(globalThis.navigator, payload);
    if (started !== epoch || destroyed) return;
    busy = '';
    if (result.ok) announce(S.nativeOpened);
    else if (result.reason === 'native_canceled') announce(S.nativeCanceled);
    else announce(result.reason === 'native_unavailable' ? S.nativeUnavailable : S.nativeFailed, true);
  }

  function toggleHelpful() {
    const current = readHelpfulPreference(storage());
    const next = !(current.ok && current.value);
    const result = writeHelpfulPreference(storage(), next);
    announce(result.ok ? next ? S.helpfulSaved : S.helpfulRemoved : S.helpfulError, !result.ok);
  }

  function handleAction(action, id, element) {
    void element;
    if (!actions.has(action) || destroyed) return false;
    if (action === 'share-copy-service') {
      if (!serviceIds.has(id)) return false;
      void copy('link', id);
    }
    if (action === 'share-copy-link') void copy('link');
    if (action === 'share-copy-description') void copy('description');
    if (action === 'share-native') void nativeShare();
    if (action === 'share-helpful') toggleHelpful();
    if (action === 'share-manual-close') dialog.close();
    return true;
  }

  const pagehide = () => { epoch += 1; busy = ''; };
  const storageChanged = event => { if (event.key === HELPFUL_STORAGE_KEY) refreshPanels(); };
  globalThis.addEventListener?.('pagehide', pagehide);
  globalThis.addEventListener?.('storage', storageChanged);
  dialog.addEventListener('close', () => {
    manualText = '';
    if (previousFocus?.isConnected) previousFocus.focus();
    previousFocus = null;
  });
  return Object.freeze({ renderPanel, handleAction,
    markUseful: () => { useful = true; refreshPanels(); },
    refreshLanguage: () => { refreshPanels(); if (dialog.open) renderManual(); },
    destroy: () => { destroyed = true; epoch += 1; globalThis.removeEventListener?.('pagehide', pagehide);
      globalThis.removeEventListener?.('storage', storageChanged); dialog.remove(); },
  });
}
