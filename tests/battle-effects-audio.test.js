import test from 'node:test';
import assert from 'node:assert/strict';

// 使用真正的 audio-manager 與 synth，替代瀏覽器音源及畫面節點。
const events = [];
let activeCue;
let serial = 0;
const param = () => ({
  value: 0, cancelScheduledValues() {}, setValueAtTime() {},
  linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
});
const node = () => ({ connect() {}, disconnect() {}, gain: param(), frequency: param(), Q: param() });
function source() {
  const id = ++serial;
  const name = activeCue;
  return {
    ...node(), start() { events.push({ action: 'start', id, name }); },
    stop(...args) { events.push({ action: 'stop', id, name, scheduled: args.length > 0 }); },
  };
}
class Context {
  state = 'running';
  currentTime = 0;
  sampleRate = 8000;
  destination = node();
  createGain = node;
  createOscillator = source;
  createBufferSource = source;
  createBiquadFilter = node;
  createBuffer() { return { getChannelData: () => new Float32Array(3360) }; }
  createDynamicsCompressor() {
    return Object.assign(node(), Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(key => [key, param()])));
  }
  addEventListener() {}
}
function element() {
  return {
    dataset: {}, style: { setProperty() {} }, classList: { toggle() {}, add() {} },
    naturalWidth: 768, naturalHeight: 723, clientWidth: 200, clientHeight: 200,
    addEventListener(type, fn) { this[type] = fn; }, removeEventListener() {},
    setAttribute() {}, append() {}, remove() {}, replaceChildren() {},
    cloneNode: () => element(), animate: () => ({ cancel() {} }),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 300 }),
    getContext: () => null,
  };
}
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null, setItem() {} } });
globalThis.document = { visibilityState: 'visible', addEventListener() {}, createElement: element };
globalThis.window = { AudioContext: Context, addEventListener() {} };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.Image = class { naturalWidth = 768; naturalHeight = 723; decode() { return new Promise(() => {}); } };
const frames = new Map();
let next = 0;
globalThis.requestAnimationFrame = cb => { frames.set(++next, cb); return next; };
globalThis.cancelAnimationFrame = id => frames.delete(id);
const { audio } = await import('../public/js/ui/audio-manager.js');
const { createBattleEffects } = await import('../public/js/ui/battle-effects.js');
audio.setScene('test');
audio.unlock({ isTrusted: true });
const actualPlay = audio.play;
audio.play = function (name, scope) {
  events.push({ action: 'play', name });
  activeCue = name;
  try { return actualPlay(name, scope); } finally { activeCue = undefined; }
};
const actualClear = audio.clearBattle;
audio.clearBattle = function () { events.push({ action: 'clear' }); actualClear(); };

function fixture(id, skin = 'original') {
  events.length = 0;
  const layer = element(), stage = element(), select = element(), note = element();
  stage.querySelector = () => layer;
  stage.querySelectorAll = () => ['player', 'computer'].map(side => {
    const art = element();
    art.dataset = { robotId: id, skin, mirrored: 'false' };
    const rig = element();
    rig.querySelector = key => key === '.fighter-art' ? art : element();
    return { dataset: { fighter: side }, querySelector: () => rig };
  });
  const effects = createBattleEffects(stage, { select, note, robotId: id });
  return { effects, stage, select,
    attack(kind, options = {}) { effects.attack(kind, { from: 'player', to: 'computer', landed: true, ...options }); },
    step(ms) {
      assert.equal(frames.size, 1);
      const [[id, cb]] = frames;
      frames.delete(id);
      cb(performance.now() + ms);
    },
  };
}
const played = () => events.filter(e => e.action === 'play').map(e => e.name);
const wrongIds = () => events.filter(e => e.action === 'start' && e.name === 'wrong').map(e => e.id);
const stopped = id => events.some(e => e.id === id && e.action === 'stop' && !e.scheduled);

test('答錯音源在清理後建立，換播只停止前一輪，離場停止新音源', t => {
  t.mock.method(console, 'warn', () => {});
  const f = fixture('classic', 'red');
  try {
    f.attack('impact', { wrong: true });
    assert.deepEqual(events.filter(e => ['clear', 'play'].includes(e.action)).map(e => e.name ?? e.action), ['clear', 'wrong', 'lightningCharge']);
    const old = wrongIds();
    assert.equal(old.length, 2);
    assert(old.every(id => !stopped(id)));
    f.attack('impact', { wrong: true });
    const fresh = wrongIds().filter(id => !old.includes(id));
    assert.equal(fresh.length, 2);
    assert(old.every(stopped));
    assert(fresh.every(id => !stopped(id)));
    f.effects.clear();
    assert(fresh.every(stopped));
    assert.equal(frames.size, 0);
  } finally { f.effects.dispose(); }
});

test('雷霆三色及赤龍建立降級時，通用演出與三段音效共用角色類型', t => {
  t.mock.method(console, 'warn', () => {});
  for (const [id, skin, kind, expected] of [
    ['classic', 'blue', 'impact', 'lightning'], ['classic', 'red', 'impact', 'lightning'],
    ['classic', 'green', 'impact', 'lightning'], ['dragon', 'original', 'lightning', 'impact'],
    ['unknown', 'original', 'impact', 'impact'],
  ]) {
    const f = fixture(id, skin);
    let impact = 0, complete = 0;
    try {
      f.attack(kind, { onImpact: () => impact++, onComplete: () => complete++ });
      assert.equal(f.stage.dataset.playing, expected);
      f.step(400);
      assert.equal(f.stage.dataset.playing, expected);
      f.step(800);
      f.step(1900);
      assert.deepEqual(played().filter(n => /Charge|Launch|Hit/.test(n)), ['Charge', 'Launch', 'Hit'].map(n => expected + n));
      assert.equal(impact, 1);
      assert.equal(complete, 1);
      assert.equal(frames.size, 0);
    } finally { f.effects.dispose(); }
  }
});

test('答對護盾只完成一次，清理後可開始新對戰演出', t => {
  t.mock.method(console, 'warn', () => {});
  const f = fixture('classic', 'red');
  let impact = 0, complete = 0;
  try {
    f.attack('impact', { landed: false, label: '答對', onImpact: () => impact++, onComplete: () => complete++ });
    f.step(400);
    f.step(800);
    f.step(1900);
    assert.equal(played().filter(name => name === 'shieldContact').length, 1);
    assert.equal(played().filter(name => name === 'correct').length, 1);
    assert(!played().includes('wrong') && !played().includes('lightningHit'));
    assert.equal(impact, 1);
    assert.equal(complete, 1);
    f.effects.clear();
    f.attack('impact', { wrong: true });
    const ids = wrongIds();
    assert.equal(ids.length, 2);
    f.effects.dispose();
    assert(ids.every(stopped));
    assert.equal(frames.size, 0);
  } finally { f.effects.dispose(); }
});

test('接觸前切換模式仍只播放一次答錯與正式接觸音效', t => {
  t.mock.method(console, 'warn', () => {});
  const f = fixture('classic', 'red');
  let impact = 0, complete = 0;
  try {
    f.attack('impact', { wrong: true, onImpact: () => impact++, onComplete: () => complete++ });
    const ids = wrongIds();
    assert.equal(ids.length, 2);
    f.select.value = 'simple';
    f.select.change();
    assert.equal(impact, 1);
    assert.equal(complete, 1);
    assert.equal(frames.size, 0);
    assert.equal(played().filter(name => name === 'wrong').length, 1);
    assert.deepEqual(played().filter(name => /^lightning(Charge|Launch|Hit)$/.test(name)), ['lightningCharge', 'lightningLaunch', 'lightningHit']);
    assert(ids.every(id => !stopped(id)));
    f.effects.clear();
    assert(ids.every(stopped));
  } finally { f.effects.dispose(); }
});
