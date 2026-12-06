import test from 'node:test';
import assert from 'node:assert/strict';
import { initMatrixCore } from '../dist/centerfx.mjs';

class Target {
  constructor() { this.attributes = new Map(); this.listeners = new Map(); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, new Set());
    this.listeners.get(name).add(callback);
  }
  removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback); }
  emit(name) { for (const callback of [...(this.listeners.get(name) || [])]) callback({ type: name, target: this }); }
  get listenerCount() { return [...this.listeners.values()].reduce((sum, listeners) => sum + listeners.size, 0); }
}

function fixture({ reduced = false, supported = true } = {}) {
  let time = 0;
  let sequence = 0;
  const pending = new Map();
  const paints = [];
  const arcs = [];
  const mutations = [];
  const sizes = [];
  const win = new Target();
  const doc = new Target();
  const media = new Target();
  media.matches = reduced;
  doc.defaultView = win;
  doc.hidden = false;
  const bodyClasses = new Set();
  doc.body = { classList: { contains: value => bodyClasses.has(value) } };
  const toggle = new Target();
  toggle.setAttribute('aria-pressed', 'true');
  doc.getElementById = id => id === 'motion-toggle' ? toggle : null;
  win.performance = { now: () => time };
  win.devicePixelRatio = 3;
  win.matchMedia = () => media;
  win.setTimeout = (callback, delay) => {
    const id = ++sequence;
    pending.set(id, { callback, at: time + delay, kind: 'timer' });
    return id;
  };
  win.clearTimeout = id => pending.delete(id);
  win.requestAnimationFrame = callback => {
    const id = ++sequence;
    pending.set(id, { callback, at: time + 16, kind: 'frame' });
    return id;
  };
  win.cancelAnimationFrame = id => pending.delete(id);
  class Observer {
    constructor(callback, group) { this.callback = callback; this.disconnected = false; this.observed = []; group.push(this); }
    observe(target, options) { this.observed.push([target, options]); }
    disconnect() { this.disconnected = true; }
    signal() { if (!this.disconnected) this.callback([]); }
  }
  win.MutationObserver = class extends Observer { constructor(callback) { super(callback, mutations); } };
  win.ResizeObserver = class extends Observer { constructor(callback) { super(callback, sizes); } };
  const context = {};
  for (const name of ['save', 'restore', 'setTransform', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'arc', 'quadraticCurveTo', 'closePath', 'fillRect']) {
    context[name] = (...args) => { for (const arg of args) if (typeof arg === 'number') assert.ok(Number.isFinite(arg), `${name}: finite geometry`); };
  }
  context.createLinearGradient = context.createRadialGradient = () => ({ addColorStop() {} });
  context.clearRect = () => paints.push({ at: time, text: [] });
  context.fillText = text => paints.at(-1)?.text.push(text);
  const checkedArc = context.arc;
  context.arc = (...args) => { checkedArc(...args); arcs.push(args); };
  const canvas = new Target();
  canvas.ownerDocument = doc;
  canvas.clientWidth = 640;
  canvas.clientHeight = 360;
  canvas.getBoundingClientRect = () => ({ width: canvas.clientWidth, height: canvas.clientHeight });
  canvas.getContext = () => supported ? context : null;
  const controls = ['digits', 'handoff', 'guardian'].map(effect => {
    const button = new Target();
    button.setAttribute('data-core-effect', effect);
    button.setAttribute('aria-pressed', 'true');
    return button;
  });
  const root = { querySelectorAll: () => controls };
  canvas.parentElement = root;
  const advance = duration => {
    const end = time + duration;
    let turns = 0;
    while (true) {
      const next = [...pending.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      assert.ok(++turns < 5000, 'scheduler must not spin');
      const [id, job] = next;
      pending.delete(id);
      time = job.at;
      job.callback(time);
    }
    time = end;
  };
  return { canvas, root, controls, win, doc, media, toggle, bodyClasses, pending, paints, arcs, advance, mutations, sizes,
    signal: () => mutations.forEach(observer => observer.signal()),
    state: () => canvas.getAttribute('data-core-motion') };
}

test('Matrix Core renders a decorative still and caps automatic paint cadence at 24 fps with DPR 1.5', () => {
  const f = fixture();
  const cleanup = initMatrixCore(f.canvas, f.root);
  assert.equal(f.state(), 'on');
  assert.equal(f.canvas.getAttribute('aria-hidden'), 'true');
  assert.equal(f.canvas.getAttribute('role'), 'presentation');
  assert.equal(f.canvas.width, 960);
  assert.equal(f.canvas.height, 540);
  assert.ok(f.paints[0].text.includes('A'));
  assert.ok(f.paints[0].text.includes('СТРАЖ'));
  f.advance(1000);
  assert.ok(f.paints.length > 10 && f.paints.length <= 25);
  for (let index = 1; index < f.paints.length; index += 1) {
    assert.ok(f.paints[index].at - f.paints[index - 1].at >= 1000 / 24 - 0.000001);
  }
  assert.equal(f.pending.size, 1);
  cleanup();
});

test('layer controls are independent and all-off keeps the core still without a scheduler', () => {
  const f = fixture();
  const cleanup = initMatrixCore(f.canvas);
  f.controls[0].emit('click');
  assert.equal(f.controls[0].getAttribute('aria-pressed'), 'false');
  assert.equal(f.controls[1].getAttribute('aria-pressed'), 'true');
  assert.equal(f.canvas.getAttribute('data-core-effects'), 'handoff,guardian');
  assert.deepEqual(f.paints.at(-1).text, ['A', 'ИСТОЧНИК', 'ИСПОЛНИТЕЛЬ', 'СТРАЖ']);
  f.controls[1].emit('click');
  f.controls[2].emit('click');
  assert.equal(f.state(), 'effects-off');
  assert.equal(f.pending.size, 0);
  const count = f.paints.length;
  f.advance(5000);
  assert.equal(f.paints.length, count);
  f.controls[2].emit('click');
  assert.equal(f.state(), 'on');
  assert.equal(f.canvas.getAttribute('data-core-effects'), 'guardian');
  assert.equal(f.pending.size, 1);
  cleanup();
});

test('body motion-off and the global button independently pause without blanking the still', () => {
  const f = fixture();
  const cleanup = initMatrixCore(f.canvas);
  f.advance(100);
  f.bodyClasses.add('motion-off');
  f.signal();
  assert.equal(f.state(), 'off');
  assert.equal(f.pending.size, 0);
  assert.ok(f.paints.at(-1).text.includes('A'));
  const count = f.paints.length;
  f.advance(2000);
  assert.equal(f.paints.length, count);
  f.controls[0].emit('click');
  assert.equal(f.pending.size, 0);
  f.toggle.setAttribute('aria-pressed', 'false');
  f.bodyClasses.delete('motion-off');
  f.signal();
  assert.equal(f.state(), 'off');
  f.toggle.setAttribute('aria-pressed', 'true');
  f.signal();
  assert.equal(f.state(), 'on');
  assert.equal(f.pending.size, 1);
  cleanup();
});

test('reduced motion is respected initially and after live changes, including queued animation frames', () => {
  const f = fixture({ reduced: true });
  const cleanup = initMatrixCore(f.canvas);
  assert.equal(f.state(), 'reduced');
  assert.equal(f.pending.size, 0);
  assert.ok(f.paints.at(-1).text.includes('A'));
  f.controls[1].emit('click');
  assert.equal(f.pending.size, 0);
  f.media.matches = false;
  f.media.emit('change');
  assert.equal(f.state(), 'on');
  f.advance(42);
  assert.ok([...f.pending.values()].some(job => job.kind === 'frame'));
  f.media.matches = true;
  f.media.emit('change');
  assert.equal(f.state(), 'reduced');
  assert.equal(f.pending.size, 0);
  const count = f.paints.length;
  f.advance(10000);
  assert.equal(f.paints.length, count);
  cleanup();
});

test('hidden documents stop all callbacks and visible documents resume without accumulating jobs', () => {
  const f = fixture();
  const cleanup = initMatrixCore(f.canvas);
  f.advance(250);
  f.doc.hidden = true;
  f.doc.emit('visibilitychange');
  assert.equal(f.state(), 'hidden');
  assert.equal(f.pending.size, 0);
  const count = f.paints.length;
  f.advance(60000);
  assert.equal(f.paints.length, count);
  f.doc.hidden = false;
  f.doc.emit('visibilitychange');
  assert.equal(f.state(), 'on');
  assert.equal(f.pending.size, 1);
  f.advance(100);
  assert.ok(f.paints.length > count);
  cleanup();
});

test('resize updates the drawing buffer and cleanup releases timers, observers and listeners exactly once', () => {
  const f = fixture();
  const cleanup = initMatrixCore(f.canvas);
  f.canvas.clientWidth = 800;
  f.canvas.clientHeight = 420;
  f.sizes[0].signal();
  assert.equal(f.canvas.width, 1200);
  assert.equal(f.canvas.height, 630);
  assert.equal(f.pending.size, 1);
  const count = f.paints.length;
  f.sizes[0].signal();
  assert.equal(f.paints.length, count);
  f.advance(42);
  cleanup();
  assert.equal(f.state(), 'disposed');
  assert.equal(f.pending.size, 0);
  assert.ok([...f.mutations, ...f.sizes].every(observer => observer.disconnected));
  assert.equal(f.win.listenerCount + f.doc.listenerCount + f.media.listenerCount, 0);
  assert.ok(f.controls.every(button => button.listenerCount === 0));
  const after = f.paints.length;
  cleanup();
  f.signal();
  f.sizes[0].signal();
  f.advance(10000);
  assert.equal(f.paints.length, after);
});

test('missing Canvas support has an explicit static fallback and schedules no work', () => {
  const f = fixture({ supported: false });
  const cleanup = initMatrixCore(f.canvas);
  assert.equal(f.state(), 'unsupported');
  assert.equal(f.pending.size, 0);
  assert.equal(f.controls.reduce((sum, control) => sum + control.listenerCount, 0), 0);
  cleanup();
  assert.equal(f.state(), 'disposed');
  assert.doesNotThrow(() => initMatrixCore(null)());
});

test('role labels accept localized text and retain Russian defaults for missing or invalid values', () => {
  const f = fixture({ reduced: true });
  const cleanup = initMatrixCore(f.canvas, f.root, { source: 'ORIGEN', executor: 'EJECUTOR', guardian: 'GUARDIÁN' });
  assert.ok(f.paints[0].text.includes('ORIGEN'));
  assert.ok(f.paints[0].text.includes('EJECUTOR'));
  assert.ok(f.paints[0].text.includes('GUARDIÁN'));
  assert.ok(f.paints[0].text.includes('A'));
  assert.equal(f.pending.size, 0);
  cleanup();
  const fallback = fixture({ reduced: true });
  const dispose = initMatrixCore(fallback.canvas, fallback.root, { source: '  ', executor: 42, guardian: '守護者' });
  assert.ok(fallback.paints[0].text.includes('ИСТОЧНИК'));
  assert.ok(fallback.paints[0].text.includes('ИСПОЛНИТЕЛЬ'));
  assert.ok(fallback.paints[0].text.includes('守護者'));
  dispose();
});

test('interactive animation follows actual role geometry after layout changes without measuring every frame', () => {
  const f = fixture();
  let measurements = 0;
  const boxes = {
    '.core-center-action img': { left: 290, top: 160, width: 80, height: 80 },
    '.core-role-source': { left: 30, top: 50, width: 170, height: 78 },
    '.core-role-executor': { left: 460, top: 50, width: 170, height: 78 },
    '.core-role-guardian': { left: 245, top: 292, width: 170, height: 68 },
  };
  const targets = Object.fromEntries(Object.entries(boxes).map(([selector, box]) => [selector, {
    getBoundingClientRect() { measurements += 1; return box; },
  }]));
  f.root.querySelector = selector => targets[selector] || null;
  f.canvas.getBoundingClientRect = () => ({ left: 10, top: 20, width: 640, height: 360 });
  const cleanup = initMatrixCore(f.canvas, f.root, { interactive: true });
  const hasNode = (x, y) => f.arcs.some(([actualX, actualY, radius]) => actualX === x && actualY === y && radius === 8);
  assert.ok(hasNode(105, 69));
  assert.ok(hasNode(535, 69));
  assert.ok(hasNode(320, 306));
  assert.equal(f.sizes[0].observed.length, 5, 'canvas, logo and each role are observed');
  const readsAfterLayout = measurements;
  f.advance(1000);
  assert.equal(measurements, readsAfterLayout, 'animation frames reuse cached layout geometry');

  // A wrapped translation can move the lower rows without changing the canvas size.
  boxes['.core-role-guardian'].top = 282;
  f.arcs.length = 0;
  f.sizes[0].signal();
  assert.ok(hasNode(320, 296));
  const afterChange = f.paints.length;
  f.sizes[0].signal();
  assert.equal(f.paints.length, afterChange, 'an unchanged layout must not trigger an extra paint');
  assert.equal(f.pending.size, 1);
  cleanup();
  assert.equal(f.pending.size, 0);
});
