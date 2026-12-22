import test from 'node:test';
import assert from 'node:assert/strict';
import { dragonPoint, dragonPose } from '../public/js/ui/dragon-renderer.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';
import { canRenderDragon, prepareDragonArt } from '../public/js/ui/dragon-renderer.js';

test('赤龍選用素材在背景解碼，入口只等待必要特效，失敗也不重試', async (t) => {
  const originalImage = globalThis.Image;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalMatchMedia = globalThis.matchMedia;
  const originalResizeObserver = globalThis.ResizeObserver;
  const requests = new Map();
  globalThis.Image = class {
    naturalWidth = 768;
    naturalHeight = 653;
    decode() {
      if (!this.src.includes('robot-dragon')) return Promise.resolve();
      assert.equal(requests.has(this.src), false);
      const deferred = Promise.withResolvers();
      requests.set(this.src, deferred);
      return deferred.promise;
    }
  };
  try {
    const element = () => ({
      dataset: {}, style: {}, classList: { toggle() {} },
      append() {}, remove() {}, setAttribute() {},
      addEventListener(type, callback) { this[type] = callback; },
      removeEventListener() {},
    });
    globalThis.document = { addEventListener() {}, createElement: element };
    const motion = element();
    motion.matches = false;
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.window = { addEventListener() {} };
    globalThis.matchMedia = () => motion;
    const { prepareBattleEffects, createBattleEffects } = await import('../public/js/ui/battle-effects.js');
    const required = prepareBattleEffects();
    assert.equal(required.length, 4);
    assert.ok(required.every(({ src }) => !src.includes('robot-dragon')));
    await Promise.all(required.map((image) => image.decode()));
    await t.test('雙方角色與有效模式決定預載，離場重進共用圖片快取', () => {
      assert.equal(requests.size, 0);
      function scene(player, computer) {
        const stage = element(), select = element(), note = element();
        stage.querySelector = () => element();
        stage.querySelectorAll = () => [player, computer].map((robotId, index) => {
          const art = element();
          art.dataset.robotId = robotId;
          const rig = element();
          rig.querySelector = name => name === '.fighter-art' ? art : element();
          return { dataset: { fighter: index ? 'computer' : 'player' }, querySelector: () => rig };
        });
        return { effects: createBattleEffects(stage, { select, note, robotId: player }), select };
      }
      scene('classic', 'classic').effects.dispose();
      assert.equal(requests.size, 0);
      motion.matches = true;
      const reduced = scene('classic', 'dragon');
      assert.equal(requests.size, 0);
      reduced.select.value = 'simple';
      reduced.select.change();
      assert.equal(requests.size, 0);
      motion.matches = false;
      motion.change();
      assert.equal(requests.size, 2);
      reduced.effects.dispose();
      for (const [player, computer] of [['dragon', 'classic'], ['classic', 'dragon'], ['dragon', 'dragon']]) {
        scene(player, computer).effects.dispose();
        assert.equal(requests.size, 2);
      }
    });
    assert.equal(canRenderDragon('full'), false);
    assert.equal(canRenderDragon('reduced'), true);
    assert.equal(prepareDragonArt(), prepareDragonArt());

    const [body, head] = requests.values();
    body.resolve();
    await new Promise(setImmediate);
    assert.equal(canRenderDragon('simple'), false);
    head.resolve();
    await new Promise(setImmediate);
    assert.equal(canRenderDragon('simple'), true);

    requests.clear();
    const failed = await import('../public/js/ui/dragon-renderer.js?decode-failure');
    failed.prepareDragonArt();
    const [failedBody, failedHead] = requests.values();
    failedHead.reject(new Error('測試解碼失敗'));
    failedBody.resolve();
    await new Promise(setImmediate);
    assert.equal(failed.canRenderDragon('full'), false);
    assert.equal(failed.canRenderDragon('reduced'), true);
    failed.prepareDragonArt();
    assert.equal(requests.size, 2);
  } finally {
    globalThis.Image = originalImage;
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    globalThis.matchMedia = originalMatchMedia;
    globalThis.ResizeObserver = originalResizeObserver;
  }
});

test('赤龍重現頭頸後仰、前衝、命中停頓及復位', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = (elapsed) => dragonPose(elapsed, timing, 'full');
  assert.equal(pose(250).headAngle < 0, true);
  assert.equal(pose(timing.releaseMs).headAngle, 10);
  assert.equal(pose(timing.releaseMs).x, -19);
  assert.deepEqual(pose(timing.impactMs), pose(timing.impactMs + 74));
  assert.equal(pose(timing.impactMs + 150).headAngle < 10, true);
  assert.deepEqual(pose(timing.durationMs), pose(0));
});

test('龍息從原型嘴部出發，掛點隨頭頸變形、水平鏡像與版面縮放', () => {
  const timing = getBattleAnimationTiming('full');
  const box = { x: 20, y: 40, width: 300 };
  const idle = dragonPose(0, timing, 'full');
  assert.deepEqual(dragonPoint(idle, box, false), { x: 61.5, y: 132, width: 300 });
  assert.deepEqual(dragonPoint(idle, box, false, true), { x: 89, y: 182, width: 300 });
  const released = dragonPose(timing.releaseMs, timing, 'full');
  const point = dragonPoint(released, box, false);
  const reflected = dragonPoint(released, box, true);
  assert.ok(point.x < 61.5);
  assert.ok(Math.abs(point.x + reflected.x - 340) < 1e-9);
  assert.equal(reflected.y, point.y);
  const smaller = dragonPoint(released, { ...box, width: 150 }, false);
  assert.ok(Math.abs((point.x - 20) / 2 - (smaller.x - 20)) < 1e-9);
  assert.ok(Math.abs((point.y - 40) / 2 - (smaller.y - 40)) < 1e-9);
});

test('赤龍精簡模式降低動作幅度，減少動態保留固定口部且不變更時標', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    assert.equal(timing.durationMs, duration);
    const released = dragonPose(timing.releaseMs, timing, mode);
    assert.ok(Math.abs(released.x - (-19 * { full: 1, simple: .58, reduced: 0 }[mode])) < 1e-9);
    assert.deepEqual(dragonPose(duration, timing, mode), dragonPose(0, timing, mode));
  }
});
