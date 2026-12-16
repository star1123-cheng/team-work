import test from 'node:test';
import assert from 'node:assert/strict';
import { cosmicPlacement, cosmicFrame } from '../public/js/ui/cosmic-renderer.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';

test('V11 側身腳底與待機對齊，手掌隨鏡像及窄版比例定位', () => {
  for (const availableWidth of [220, 125]) {
    const box = { height: 230, center: 115, bottom: 250, availableWidth };
    const right = cosmicPlacement(box, false);
    const left = cosmicPlacement(box, true);
    assert.equal(right.width <= availableWidth, true);
    assert.ok(Math.abs(right.top + right.height * 1140 / 1170 - box.bottom) < 1e-8);
    assert.ok(right.palm.x > box.center);
    assert.ok(left.palm.x < box.center);
    assert.equal(right.palm.y, left.palm.y);
    assert.ok(Math.abs(left.palm.x + right.palm.x - 2 * box.center) < 1e-8);
  }
});

test('V11 轉身早於光束，正式接觸抵達，收束後回到原姿態', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    const frame = (ms) => cosmicFrame(ms, timing, mode);
    assert.equal(timing.durationMs, duration);
    assert.equal(frame(0).blend, 0);
    assert.equal(frame(timing.releaseMs - 1).beamOpacity, 0);
    assert.equal(frame(timing.releaseMs).reach, 0);
    assert.equal(frame(timing.impactMs).reach, 1);
    assert.equal(frame(timing.impactMs).blend, mode === 'reduced' ? 0 : 1);
    assert.equal(frame(timing.impactMs).beamOpacity, mode === 'reduced' ? 0 : 1);
    assert.equal(frame(duration).beamOpacity, 0);
    assert.equal(frame(duration).blend, 0);
    assert.ok(frame(timing.releaseMs).charge > 0);
  }
});

test('星穹選用素材須全部解碼，減少動態可立即呈現，失敗不重試', async () => {
  const original = globalThis.Image;
  const requests = [];
  globalThis.Image = class {
    naturalWidth = 768;
    naturalHeight = 768;
    decode() {
      const pending = Promise.withResolvers();
      requests.push(pending);
      return pending.promise;
    }
  };
  try {
    const cosmic = await import('../public/js/ui/cosmic-renderer.js?readiness');
    assert.equal(cosmic.canRenderCosmic('reduced'), true);
    assert.equal(cosmic.prepareCosmicArt(), cosmic.prepareCosmicArt());
    assert.equal(requests.length, 2);
    requests[0].resolve();
    await new Promise(setImmediate);
    assert.equal(cosmic.canRenderCosmic('full'), false);
    requests[1].resolve();
    await new Promise(setImmediate);
    assert.equal(cosmic.canRenderCosmic('full'), true);
    const failed = await import('../public/js/ui/cosmic-renderer.js?failed');
    failed.prepareCosmicArt();
    requests[2].reject(new Error('解碼失敗'));
    requests[3].resolve();
    await new Promise(setImmediate);
    failed.prepareCosmicArt();
    assert.equal(requests.length, 4);
    assert.equal(failed.canRenderCosmic('simple'), false);
  } finally {
    globalThis.Image = original;
  }
});
