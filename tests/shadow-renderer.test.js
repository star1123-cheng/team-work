import test from 'node:test';
import assert from 'node:assert/strict';
import { shadowBladePoint, shadowPose, shadowWarp } from '../public/js/ui/shadow-renderer.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';

test('暗影瞬斬重現後收、突進、命中停頓及復位，減少動態維持定點', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    const pose = (ms) => shadowPose(ms, timing, mode);
    assert.equal(timing.durationMs, duration);
    const { time: start, ...rest } = pose(0);
    const { time: end, ...final } = pose(duration);
    assert.deepEqual(rest, final);
    assert.equal(start, 0);
    assert.equal(end, 1800);
    const { time, ...impact } = pose(timing.impactMs);
    const { time: holdTime, ...hold } = pose(timing.impactMs + 20);
    assert.equal(time, 760);
    assert.ok(holdTime > time);
    assert.deepEqual(impact, hold);
    if (mode !== 'reduced') {
      assert.ok(pose(timing.releaseMs * .64).joints[0] < 0);
      assert.ok(impact.x >= 150 && impact.joints[0] > 20);
      assert.ok(impact.joints[2] < 0 && impact.joints[3] > 0 && impact.joints[4] < 0);
    } else assert.deepEqual(impact, rest);
  }
});

test('劍刃掛點隨同網格、窄版突進上限與鏡像移動', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = shadowPose(timing.releaseMs, timing, 'full');
  const box = { x: 30, y: 40, width: 240 };
  const narrow = shadowBladePoint(pose, box, 1, 8);
  const wide = shadowBladePoint(pose, box, 1, 40);
  const mirrored = shadowBladePoint(pose, box, -1, 8);
  assert.ok(Math.abs(wide.x - narrow.x - 32) < 1e-8);
  assert.ok(Math.abs(narrow.x + mirrored.x - 2 * box.x - box.width) < 1e-8);
  assert.equal(narrow.y, mirrored.y);
  const compact = shadowBladePoint(pose, { ...box, width: 120 }, 1, 4);
  assert.ok(Math.abs(compact.x - box.x - (narrow.x - box.x) / 2) < 1e-8);
});

test('持劍手、披風及腿部變形期間，12 px 與 24 px 網格保有原三角形方向', () => {
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [mode, step] of [['full', 12], ['simple', 24]]) {
    const timing = getBattleAnimationTiming(mode);
    const xs = Array.from({ length: Math.ceil(768 / step) + 1 }, (_, i) => Math.min(768, i * step));
    const ys = Array.from({ length: Math.ceil(739 / step) + 1 }, (_, i) => Math.min(739, i * step));
    for (const ms of [0, timing.releaseMs * .7, timing.releaseMs, timing.impactMs, timing.impactMs + 100, timing.durationMs]) {
      const { joints } = shadowPose(ms, timing, mode);
      const grid = ys.map((y) => xs.map((x) => {
        const point = [];
        shadowWarp(x, y, joints, point, 0);
        return point;
      }));
      for (let y = 0; y < ys.length - 1; y += 1) {
        for (let x = 0; x < xs.length - 1; x += 1) {
          const a = grid[y][x], b = grid[y][x + 1], c = grid[y + 1][x], d = grid[y + 1][x + 1];
          if (area(a, b, c) <= 0 || area(c, b, d) <= 0) assert.fail(`${mode} ${ms} ms 的網格翻面`);
        }
      }
    }
  }
});
