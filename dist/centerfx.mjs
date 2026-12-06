/* Decorative Matrix Core. Local visual simulation only: no task data or I/O. */
const CORE_FRAME_MS = 1000 / 24;
const CORE_GLYPHS = '0123456789';
const CORE_EFFECTS = ['digits', 'handoff', 'guardian'];

/**
 * Three independent visual layers. Paused states retain a static composition.
 * Controls: button[data-core-effect="digits|handoff|guardian"].
 * Returns an idempotent cleanup that releases every listener and scheduler.
 */
export function initMatrixCore(canvas, controlsRoot = canvas?.parentElement, labels = {}) {
  if (!canvas || typeof canvas.getContext !== 'function') return () => {};
  const doc = canvas.ownerDocument || globalThis.document;
  const win = doc?.defaultView || globalThis.window;
  let ctx;
  try { ctx = canvas.getContext('2d'); } catch { ctx = null; }
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('role', 'presentation');
  if (!ctx || !doc || !win) {
    canvas.setAttribute('data-core-motion', 'unsupported');
    return () => canvas.setAttribute('data-core-motion', 'disposed');
  }

  const media = win.matchMedia?.('(prefers-reduced-motion: reduce)') || { matches: false };
  const roleLabels = { source: 'ИСТОЧНИК', executor: 'ИСПОЛНИТЕЛЬ', guardian: 'СТРАЖ' };
  for (const role of Object.keys(roleLabels)) {
    if (typeof labels?.[role] === 'string' && labels[role].trim()) roleLabels[role] = labels[role].trim();
  }
  const interactive = labels.interactive === true;
  // Read only layout geometry. The buttons retain all task data and actions.
  const layoutTargets = interactive && controlsRoot?.querySelector ? {
    center: controlsRoot.querySelector('.core-center-action img'),
    source: controlsRoot.querySelector('.core-role-source'),
    executor: controlsRoot.querySelector('.core-role-executor'),
    guardian: controlsRoot.querySelector('.core-role-guardian'),
  } : null;
  const globalToggle = doc.getElementById?.('motion-toggle');
  const buttons = Array.from(controlsRoot?.querySelectorAll?.('button[data-core-effect]') || [])
    .filter(button => CORE_EFFECTS.includes(button.getAttribute('data-core-effect')));
  const enabled = Object.fromEntries(CORE_EFFECTS.map(effect => [effect, true]));
  for (const button of buttons) {
    if (button.getAttribute('aria-pressed') === 'false') enabled[button.getAttribute('data-core-effect')] = false;
  }

  let disposed = false;
  let timer = null;
  let frame = null;
  let width = 0;
  let height = 0;
  let ratio = 1;
  let elapsed = 1900;
  let lastTick = null;
  let lastPaint = -Infinity;
  let columns = [];
  let layoutPoints = null;
  let layoutSignature = '';
  const now = () => win.performance?.now?.() ?? Date.now();
  const globalOff = () => doc.body?.classList.contains('motion-off') || globalToggle?.getAttribute('aria-pressed') === 'false';
  const motionState = () => disposed ? 'disposed' : media.matches ? 'reduced' : globalOff() ? 'off'
    : doc.hidden ? 'hidden' : !CORE_EFFECTS.some(effect => enabled[effect]) ? 'effects-off' : 'on';

  function publish() {
    const state = motionState();
    canvas.setAttribute('data-core-motion', state);
    canvas.setAttribute('data-core-effects', CORE_EFFECTS.filter(effect => enabled[effect]).join(','));
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(enabled[button.getAttribute('data-core-effect')]));
      button.setAttribute('data-core-motion', state);
    }
  }

  function stop() {
    if (timer !== null) win.clearTimeout(timer);
    if (frame !== null) win.cancelAnimationFrame(frame);
    timer = null;
    frame = null;
    lastTick = null;
  }

  function line(x1, y1, x2, y2, color, thickness = 1) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }

  function circle(x, y, radius, color, thickness = 1) {
    ctx.beginPath();
    ctx.arc(x, y, Math.max(0.1, radius), 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness;
    ctx.stroke();
  }

  function drawDigits(cx, cy, radius, time) {
    const font = Math.max(8, Math.min(12, radius * 0.095));
    ctx.font = `${font}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const column of columns) {
      const x = column.x * radius;
      const tail = font * 7;
      const head = ((column.offset * radius + time / 1000 * column.speed) % (2 * radius + tail)) - radius;
      for (let index = 6; index >= 0; index -= 1) {
        const y = head - index * font * 1.08;
        const distance = Math.hypot(x, y * 0.96);
        if (distance > radius * 0.94 || distance < radius * 0.43) continue;
        const depth = 0.55 + 0.45 * (y / radius + 1) / 2;
        const alpha = (index === 0 ? 0.82 : 0.38 * (1 - index / 8)) * depth;
        ctx.fillStyle = index === 0 ? `rgba(169,255,194,${alpha})` : `rgba(55,222,124,${alpha})`;
        ctx.shadowColor = index === 0 ? 'rgba(63,241,135,.38)' : 'transparent';
        ctx.shadowBlur = index === 0 ? 5 : 0;
        const symbol = column.symbols[(index + Math.floor(time / 1800 + column.offset)) % column.symbols.length];
        ctx.fillText(symbol, cx + x, cy + y);
      }
    }
    ctx.shadowBlur = 0;
  }

  function curvePoint(a, control, b, t) {
    const inverse = 1 - t;
    return { x: inverse * inverse * a.x + 2 * inverse * t * control.x + t * t * b.x,
      y: inverse * inverse * a.y + 2 * inverse * t * control.y + t * t * b.y };
  }

  function drawHandoff(nodes, cx, cy, radius, time) {
    for (let index = 0; index < nodes.length; index += 1) {
      const a = nodes[index];
      const b = nodes[(index + 1) % nodes.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const length = Math.max(1, Math.hypot(mid.x - cx, mid.y - cy));
      const control = { x: mid.x + (mid.x - cx) / length * radius * 0.65,
        y: mid.y + (mid.y - cy) / length * radius * 0.65 };
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(control.x, control.y, b.x, b.y);
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(84,224,142,.17)';
      ctx.stroke();
      const phase = (time / 9600 + index / 3) % 1;
      for (let trail = 11; trail >= 0; trail -= 1) {
        const t = phase - trail * 0.011;
        if (t <= 0) continue;
        const from = curvePoint(a, control, b, Math.max(0, t - 0.012));
        const to = curvePoint(a, control, b, t);
        const alpha = 0.86 * (1 - trail / 13);
        ctx.shadowBlur = trail < 3 ? 9 : 0;
        ctx.shadowColor = 'rgba(73,255,150,.52)';
        line(from.x, from.y, to.x, to.y, `rgba(118,255,172,${alpha})`, trail < 3 ? 2 : 1.4);
      }
      const head = curvePoint(a, control, b, phase);
      ctx.beginPath();
      ctx.arc(head.x, head.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(187,255,210,.94)';
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  function drawGuardian(cx, cy, radius, time) {
    const phase = time / 6300;
    circle(cx, cy, radius * 1.03, 'rgba(66,221,127,.15)');
    for (let index = 0; index < 24; index += 1) {
      const start = phase - index * 0.035;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 1.03, start, start + 0.041);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(124,255,170,${0.68 * (1 - index / 25)})`;
      ctx.shadowBlur = index < 4 ? 9 : 0;
      ctx.shadowColor = 'rgba(72,249,139,.45)';
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.52, -phase * 0.66 + Math.PI, -phase * 0.66 + Math.PI + 1.12);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(143,255,182,.42)';
    ctx.stroke();
    const scanX = cx + Math.cos(phase) * radius * 1.03;
    const scanY = cy + Math.sin(phase) * radius * 1.03;
    circle(scanX, scanY, 3.2, 'rgba(189,255,209,.8)', 1.2);
  }

  function drawCore(cx, cy, radius) {
    if (interactive) { circle(cx, cy, radius * 0.39, 'rgba(190,166,255,.26)', 1.2); return; }
    const size = radius * 0.31;
    const gradient = ctx.createLinearGradient(cx - size, cy - size, cx + size, cy + size);
    gradient.addColorStop(0, '#153d29');
    gradient.addColorStop(1, '#07130e');
    ctx.beginPath();
    ctx.moveTo(cx, cy - size);
    ctx.lineTo(cx + size * 0.78, cy - size * 0.65);
    ctx.lineTo(cx + size * 0.69, cy + size * 0.36);
    ctx.quadraticCurveTo(cx + size * 0.5, cy + size * 0.75, cx, cy + size);
    ctx.quadraticCurveTo(cx - size * 0.5, cy + size * 0.75, cx - size * 0.69, cy + size * 0.36);
    ctx.lineTo(cx - size * 0.78, cy - size * 0.65);
    ctx.closePath();
    ctx.fillStyle = gradient;
    ctx.shadowBlur = enabled.guardian ? 20 : 6;
    ctx.shadowColor = 'rgba(77,237,135,.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(137,255,179,.64)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#b7ffd1';
    ctx.font = `600 ${Math.max(17, size * 0.92)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', cx, cy - size * 0.03);
  }

  function draw(time) {
    if (disposed || !width || !height) return;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    const cx = layoutPoints?.center?.x ?? width / 2;
    const cy = layoutPoints?.center?.y ?? height * 0.47;
    const radius = Math.max(16, Math.min(width * 0.29, height * 0.32));
    const ambient = ctx.createRadialGradient(cx, cy, radius * 0.16, cx, cy, radius * 1.55);
    ambient.addColorStop(0, 'rgba(126,83,205,.20)');
    ambient.addColorStop(0.6, 'rgba(16,123,83,.14)');
    ambient.addColorStop(1, 'rgba(3,10,7,0)');
    ctx.fillStyle = ambient;
    ctx.fillRect(0, 0, width, height);
    circle(cx, cy, radius * 0.98, 'rgba(100,200,138,.12)');
    circle(cx, cy, radius * 0.45, 'rgba(106,234,151,.17)');
    for (let index = 0; index < 48; index += 1) {
      const angle = index / 48 * Math.PI * 2;
      const outer = radius * (index % 4 === 0 ? 1.105 : 1.08);
      line(cx + Math.cos(angle) * radius * 1.06, cy + Math.sin(angle) * radius * 1.06,
        cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer, 'rgba(112,223,150,.22)');
    }
    const nodes = interactive ? (layoutPoints?.nodes ?? [{ x: width * .19, y: height * .28 }, { x: width * .81, y: height * .28 }, { x: width * .5, y: height * .83 }]) : [-5 * Math.PI / 6, -Math.PI / 6, Math.PI / 2].map((angle, index) => ({
      x: cx + Math.cos(angle) * radius * 1.22,
      y: cy + Math.sin(angle) * radius * 1.22,
      label: [roleLabels.source, roleLabels.executor, roleLabels.guardian][index],
    }));
    if (enabled.digits) drawDigits(cx, cy, radius, time);
    if (enabled.handoff) drawHandoff(nodes, cx, cy, radius, time);
    if (enabled.guardian) drawGuardian(cx, cy, radius, time);
    drawCore(cx, cy, radius);
    for (const node of nodes) {
      ctx.beginPath();
      ctx.arc(node.x, node.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#081a10';
      ctx.fill();
      circle(node.x, node.y, 8, 'rgba(118,241,161,.45)');
      circle(node.x, node.y, 3, 'rgba(172,255,195,.8)', 1.7);
      ctx.fillStyle = 'rgba(161,208,176,.76)';
      ctx.font = `${Math.max(8, Math.min(10, radius * 0.085))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      if (!interactive) ctx.fillText(node.label, node.x, node.y + 17);
    }
    ctx.restore();
    lastPaint = now();
  }

  function schedule() {
    if (motionState() !== 'on' || timer !== null || frame !== null) return;
    const wait = Math.max(1, CORE_FRAME_MS - (now() - lastPaint));
    timer = win.setTimeout(() => {
      timer = null;
      if (motionState() !== 'on') return;
      frame = win.requestAnimationFrame(timestamp => {
        frame = null;
        if (motionState() !== 'on') return;
        if (now() - lastPaint < CORE_FRAME_MS) { schedule(); return; }
        elapsed += lastTick === null ? CORE_FRAME_MS : Math.max(0, Math.min(100, timestamp - lastTick));
        lastTick = timestamp;
        draw(elapsed);
        schedule();
      });
    }, wait);
  }

  function reconcile() {
    if (disposed) return;
    stop();
    publish();
    if (!doc.hidden) draw(elapsed);
    schedule();
  }

  function resize() {
    if (disposed) return;
    const bounds = canvas.getBoundingClientRect?.() || {};
    const nextWidth = Math.max(1, bounds.width || canvas.clientWidth || 600);
    const nextHeight = Math.max(1, bounds.height || canvas.clientHeight || 360);
    const nextRatio = Math.min(1.5, Math.max(1, win.devicePixelRatio || 1));
    const point = element => {
      const rect = element?.getBoundingClientRect?.();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
      const x = (rect.left ?? rect.x) - (bounds.left ?? bounds.x ?? 0) + rect.width / 2;
      const y = (rect.top ?? rect.y) - (bounds.top ?? bounds.y ?? 0) + rect.height / 2;
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    };
    const center = point(layoutTargets?.center);
    const nodes = ['source', 'executor', 'guardian'].map(role => point(layoutTargets?.[role]));
    const nextPoints = center && nodes.every(Boolean) ? { center, nodes } : null;
    const nextSignature = JSON.stringify(nextPoints);
    if (width === nextWidth && height === nextHeight && ratio === nextRatio && layoutSignature === nextSignature) return;
    layoutPoints = nextPoints;
    layoutSignature = nextSignature;
    width = nextWidth;
    height = nextHeight;
    ratio = nextRatio;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.min(30, Math.max(12, Math.round(width / 20)));
    columns = Array.from({ length: count }, (_, index) => ({
      x: -0.91 + index / Math.max(1, count - 1) * 1.82,
      offset: ((index * 0.61803398875) % 1) * 3,
      speed: 15 + (index * 17 % 20),
      symbols: Array.from({ length: 9 }, (_, position) => CORE_GLYPHS[(index * 7 + position * 13) % CORE_GLYPHS.length]),
    }));
    reconcile();
  }

  const handlers = buttons.map(button => {
    const handler = () => {
      if (disposed) return;
      const effect = button.getAttribute('data-core-effect');
      enabled[effect] = !enabled[effect];
      reconcile();
    };
    button.addEventListener('click', handler);
    return [button, handler];
  });
  const mutation = win.MutationObserver ? new win.MutationObserver(reconcile) : null;
  if (doc.body) mutation?.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
  if (globalToggle) mutation?.observe(globalToggle, { attributes: true, attributeFilter: ['aria-pressed', 'data-motion'] });
  const sizing = win.ResizeObserver ? new win.ResizeObserver(resize) : null;
  sizing?.observe(canvas);
  for (const element of Object.values(layoutTargets || {})) if (element) sizing?.observe(element);
  win.addEventListener('resize', resize, { passive: true });
  doc.addEventListener('visibilitychange', reconcile);
  if (media.addEventListener) media.addEventListener('change', reconcile);
  else media.addListener?.(reconcile);
  resize();

  return function cleanup() {
    if (disposed) return;
    disposed = true;
    stop();
    mutation?.disconnect();
    sizing?.disconnect();
    win.removeEventListener('resize', resize);
    doc.removeEventListener('visibilitychange', reconcile);
    if (media.removeEventListener) media.removeEventListener('change', reconcile);
    else media.removeListener?.(reconcile);
    for (const [button, handler] of handlers) button.removeEventListener('click', handler);
    ctx.clearRect(0, 0, width, height);
    publish();
  };
}
