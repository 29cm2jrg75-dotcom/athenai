const MOTION_KEY = 'athenos.handoff.motion';
const GLYPHS = '0123456789';
const RAIN_INTERVAL = 1000 / 12;
const POINTER_INTERVAL = 1000 / 24;
const PARTICLE_LIMIT = 50;
const PARTICLE_LIFETIME = 500;
const PAUSE_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M8 5v14M16 5v14"/></svg>';
const PLAY_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="m9 5 10 7-10 7V5Z"/></svg>';

/** Local decoration only: no task operations, external resources, or telemetry. */
export function initMatrix(canvas, button) {
  if (!canvas || !button) return () => {};
  const context = canvas.getContext('2d');
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine) and (hover: hover)');
  const cursorCanvas = document.createElement('canvas');
  cursorCanvas.className = 'matrix-cursor';
  cursorCanvas.setAttribute('aria-hidden', 'true');
  cursorCanvas.setAttribute('role', 'presentation');
  cursorCanvas.setAttribute('data-particles', '0');
  document.body.appendChild(cursorCanvas);
  const cursorContext = cursorCanvas.getContext('2d');
  let requested = true;
  try { requested = localStorage.getItem(MOTION_KEY) !== 'off'; } catch { /* Optional local preference. */ }

  let enabled = false;
  let disposed = false;
  let frame = 0;
  let timer = 0;
  let nextRain = 0;
  let nextPointer = 0;
  let lastRain = 0;
  let width = 0;
  let height = 0;
  let fontSize = 21;
  let columns = [];
  let particles = [];
  let cursorPainted = false;
  const pointer = { x: 0, y: 0, at: 0, emittedAt: -Infinity, seen: false };
  const now = () => performance.now();
  const glyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('role', 'presentation');

  function clearSurface(surface, ctx) {
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, surface.width, surface.height);
    ctx.restore();
  }

  function clearPointer() {
    clearSurface(cursorCanvas, cursorContext);
    particles = [];
    pointer.seen = false;
    cursorPainted = false;
    cursorCanvas.setAttribute('data-particles', '0');
  }

  function stop() {
    if (frame) window.cancelAnimationFrame(frame);
    if (timer) window.clearTimeout(timer);
    frame = 0;
    timer = 0;
    lastRain = 0;
    nextRain = 0;
    nextPointer = 0;
  }

  function motionState() {
    if (disposed) return 'disposed';
    if (!context) return 'unsupported';
    if (preference.matches) return 'reduced';
    if (!enabled) return 'off';
    if (document.hidden) return 'paused';
    return 'on';
  }

  function publishState(pointerActive = false) {
    const state = motionState();
    canvas.setAttribute('data-motion', state);
    button.setAttribute('data-motion', state);
    cursorCanvas.setAttribute('data-motion', state !== 'on' ? state : !finePointer.matches ? 'coarse' : pointerActive ? 'on' : 'idle');
    cursorCanvas.setAttribute('data-particles', String(particles.length));
  }

  function resize() {
    if (disposed) return;
    width = Math.max(1, canvas.clientWidth || window.innerWidth);
    height = Math.max(1, canvas.clientHeight || window.innerHeight);
    const ratio = Math.min(1.5, Math.max(1, window.devicePixelRatio || 1));
    for (const [surface, ctx] of [[canvas, context], [cursorCanvas, cursorContext]]) {
      surface.width = Math.round(width * ratio);
      surface.height = Math.round(height * ratio);
      if (ctx) ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    fontSize = Math.max(20, Math.ceil(width / 70));
    if (context) {
      context.font = `${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      context.textBaseline = 'top';
    }
    const count = Math.min(70, Math.ceil(width / fontSize));
    columns = Array.from({ length: count }, (_, index) => {
      const length = 6 + Math.floor(Math.random() * 9);
      return {
        x: index * fontSize,
        y: Math.random() * (height + fontSize * 16) - fontSize * 8,
        speed: 30 + Math.random() * 48,
        active: Math.random() < 0.46,
        intensity: 0.2 + Math.random() * 0.15,
        phase: Math.random() * Math.PI * 2,
        symbols: Array.from({ length }, glyph),
      };
    });
    nextRain = 0;
    lastRain = 0;
    clearPointer();
    if (!enabled) clearSurface(canvas, context);
    publishState();
  }

  function drawRain(timestamp) {
    if (!context) return;
    const elapsed = lastRain ? Math.min(140, timestamp - lastRain) : RAIN_INTERVAL;
    lastRain = timestamp;
    context.clearRect(0, 0, width, height);
    for (const column of columns) {
      column.y += column.speed * elapsed / 1000;
      if (column.y - column.symbols.length * fontSize > height) {
        column.y = -fontSize * (1 + Math.random() * 8);
        column.active = Math.random() < 0.46;
      }
      if (!column.active) continue;
      const glow = 0.58 + Math.sin(timestamp / 2500 + column.phase) * 0.08;
      for (let index = column.symbols.length - 1; index >= 0; index -= 1) {
        const y = column.y - index * fontSize;
        if (y < -fontSize || y > height) continue;
        const alpha = index === 0 ? glow : column.intensity * Math.pow(1 - index / column.symbols.length, 1.45);
        context.fillStyle = index === 0 ? `rgba(131, 247, 171, ${alpha})` : `rgba(41, 204, 108, ${alpha})`;
        context.shadowColor = index === 0 ? 'rgba(57, 224, 120, 0.3)' : 'transparent';
        context.shadowBlur = index === 0 ? 6 : 0;
        if (Math.random() < 0.018) column.symbols[index] = glyph();
        context.fillText(column.symbols[index], column.x, y);
      }
    }
    context.shadowBlur = 0;
  }

  function pointerWork(timestamp) {
    return Boolean(cursorContext && finePointer.matches &&
      (particles.length || (pointer.seen && timestamp - pointer.at < PARTICLE_LIFETIME)));
  }

  function drawPointer(timestamp) {
    if (!cursorContext) return;
    cursorContext.clearRect(0, 0, width, height);
    particles = particles.filter(particle => timestamp - particle.born < PARTICLE_LIFETIME);
    cursorContext.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    cursorContext.textBaseline = 'middle';
    cursorContext.textAlign = 'center';
    for (const particle of particles) {
      const age = Math.max(0, timestamp - particle.born);
      const alpha = 0.44 * Math.pow(1 - age / PARTICLE_LIFETIME, 1.4);
      cursorContext.fillStyle = `rgba(100, 242, 154, ${alpha})`;
      cursorContext.fillText(particle.symbol, particle.x + particle.vx * age, particle.y + particle.vy * age);
    }
    const pointerAge = timestamp - pointer.at;
    if (pointer.seen && pointerAge < PARTICLE_LIFETIME) {
      const alpha = 0.38 * Math.pow(1 - Math.max(0, pointerAge) / PARTICLE_LIFETIME, 0.8);
      const { x, y } = pointer;
      cursorContext.strokeStyle = `rgba(96, 238, 146, ${alpha})`;
      cursorContext.lineWidth = 0.8;
      cursorContext.beginPath();
      cursorContext.arc(x, y, 10, 0, Math.PI * 2);
      cursorContext.moveTo(x - 15, y); cursorContext.lineTo(x - 12, y);
      cursorContext.moveTo(x + 12, y); cursorContext.lineTo(x + 15, y);
      cursorContext.moveTo(x, y - 15); cursorContext.lineTo(x, y - 12);
      cursorContext.moveTo(x, y + 12); cursorContext.lineTo(x, y + 15);
      cursorContext.stroke();
    }
    cursorPainted = particles.length > 0 || (pointer.seen && pointerAge < PARTICLE_LIFETIME);
    publishState(cursorPainted);
  }

  function canRun() {
    return !disposed && enabled && !preference.matches && !document.hidden;
  }

  // One rAF pipeline. Timers limit scheduling as well as drawing frequency.
  // Cursor work stops after its 500 ms trail has faded; only 12 fps rain remains.
  function schedule(urgent = false) {
    if (!canRun() || frame) return;
    if (timer) {
      if (!urgent) return;
      window.clearTimeout(timer);
      timer = 0;
    }
    const timestamp = now();
    const due = Math.min(nextRain, pointerWork(timestamp) ? nextPointer : Infinity);
    const delay = Math.max(0, due - timestamp);
    const queue = () => {
      timer = 0;
      if (canRun() && !frame) frame = window.requestAnimationFrame(tick);
    };
    if (delay > 4) timer = window.setTimeout(queue, delay);
    else queue();
  }

  function tick(timestamp) {
    frame = 0;
    if (!canRun()) return;
    if (timestamp >= nextRain) {
      drawRain(timestamp);
      nextRain = timestamp + RAIN_INTERVAL;
    }
    if (pointerWork(timestamp)) {
      if (timestamp >= nextPointer) {
        drawPointer(timestamp);
        nextPointer = timestamp + POINTER_INTERVAL;
      }
    } else if (cursorPainted) {
      clearPointer();
      publishState();
    }
    schedule();
  }

  function addParticle(x, y, timestamp, burstIndex = -1) {
    const angle = burstIndex >= 0 ? burstIndex * Math.PI / 3 : Math.random() * Math.PI * 2;
    const speed = burstIndex >= 0 ? 0.035 : 0.012;
    particles.push({
      x: x + (Math.random() - 0.5) * 5,
      y: y + (Math.random() - 0.5) * 5,
      born: timestamp, symbol: glyph(),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed + 0.012,
    });
    if (particles.length > PARTICLE_LIMIT) particles.splice(0, particles.length - PARTICLE_LIMIT);
  }

  function acceptsPointer(event) {
    return canRun() && Boolean(cursorContext) && finePointer.matches &&
      event.pointerType !== 'touch' && event.isPrimary !== false &&
      Number.isFinite(event.clientX) && Number.isFinite(event.clientY);
  }

  function pointerMoved(event) {
    if (!acceptsPointer(event)) return;
    const timestamp = now();
    const distance = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
    pointer.x = event.clientX; pointer.y = event.clientY;
    pointer.at = timestamp; pointer.seen = true;
    if (distance > 3 && timestamp - pointer.emittedAt >= 22) {
      addParticle(pointer.x, pointer.y, timestamp);
      pointer.emittedAt = timestamp;
    }
    schedule(true);
  }

  function pointerClicked(event) {
    if (!acceptsPointer(event) || (event.button !== undefined && event.button !== 0)) return;
    const timestamp = now();
    pointer.x = event.clientX; pointer.y = event.clientY;
    pointer.at = timestamp; pointer.seen = true;
    for (let index = 0; index < 6; index += 1) addParticle(pointer.x, pointer.y, timestamp, index);
    schedule(true);
  }

  function pointerLeft(event) {
    if (event.relatedTarget) return;
    pointer.seen = false;
    if (canRun()) schedule(true);
  }

  function applyPreference() {
    if (disposed) return;
    enabled = Boolean(context) && requested && !preference.matches;
    document.body.classList.toggle('motion-off', !enabled);
    button.disabled = preference.matches || !context;
    button.setAttribute('aria-pressed', String(enabled));
    button.setAttribute('aria-label', enabled ? 'Отключить анимацию матрицы и курсора' : 'Включить анимацию матрицы и курсора');
    button.title = preference.matches
      ? 'Анимация отключена системной настройкой уменьшения движения'
      : !context ? 'Анимация недоступна в этом браузере'
        : enabled ? 'Отключить цифровой дождь и след курсора' : 'Включить цифровой дождь и след курсора';
    button.innerHTML = enabled ? PAUSE_ICON : PLAY_ICON;
    publishState();
    if (enabled) schedule(true);
    else { stop(); clearSurface(canvas, context); clearPointer(); publishState(); }
  }

  function toggle() {
    if (disposed || preference.matches || !context) return;
    requested = !requested;
    try { localStorage.setItem(MOTION_KEY, requested ? 'on' : 'off'); } catch { /* Local animation remains usable. */ }
    applyPreference();
  }

  function visibilityChanged() {
    if (document.hidden) { stop(); clearPointer(); publishState(); }
    else { publishState(); schedule(true); }
  }

  function pointerPreferenceChanged() {
    clearPointer();
    publishState();
    if (canRun()) schedule(true);
  }

  const addMediaListener = (media, listener) => media.addEventListener
    ? media.addEventListener('change', listener) : media.addListener(listener);
  const removeMediaListener = (media, listener) => media.removeEventListener
    ? media.removeEventListener('change', listener) : media.removeListener(listener);
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', visibilityChanged);
  document.addEventListener('pointermove', pointerMoved, { passive: true });
  document.addEventListener('pointerdown', pointerClicked, { passive: true });
  document.addEventListener('pointerout', pointerLeft, { passive: true });
  button.addEventListener('click', toggle);
  addMediaListener(preference, applyPreference);
  addMediaListener(finePointer, pointerPreferenceChanged);
  resize();
  applyPreference();

  return function cleanup() {
    if (disposed) return;
    disposed = true;
    stop();
    clearSurface(canvas, context);
    clearPointer();
    document.body.classList.add('motion-off');
    button.setAttribute('aria-pressed', 'false');
    publishState();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', visibilityChanged);
    document.removeEventListener('pointermove', pointerMoved);
    document.removeEventListener('pointerdown', pointerClicked);
    document.removeEventListener('pointerout', pointerLeft);
    button.removeEventListener('click', toggle);
    removeMediaListener(preference, applyPreference);
    removeMediaListener(finePointer, pointerPreferenceChanged);
    cursorCanvas.remove();
  };
}
