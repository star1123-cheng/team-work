import test from 'node:test';
import assert from 'node:assert/strict';
import { angelBladePoint, angelDirection, angelPose, angelShift, angelWarp, prepareAngelWarp } from '../public/js/ui/angel-renderer.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';
import { setBattleRobotArt } from '../public/js/ui/art.js';

test('六翼原圖的持劍側朝左，左右站位都把劍尖放在面向對手的一側', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = angelPose(0, timing, 'reduced');
  const box = { x: 20, y: 40, width: 256, skew: 0, stanceBottom: 260 };
  for (const facing of ['right', 'left']) {
    const image = { dataset: {} };
    setBattleRobotArt(image, { robotId: 'angel' }, facing);
    assert.equal(image.dataset.mirrored, String(facing === 'right'));
    const blade = angelBladePoint(pose, box, angelDirection(image), { x: 0, y: 0 });
    assert.equal(blade.x > box.x + box.width / 2, facing === 'right');
  }
});

test('左右站姿、網格與劍尖共用立繪鏡像，不依賴攻擊方向推算鏡像', () => {
  assert.equal(angelDirection({ dataset: { facing: 'right', mirrored: 'false' } }), -1);
  assert.equal(angelDirection({ dataset: { facing: 'left', mirrored: 'true' } }), 1);
});

test('逐幀網格函式可重用，結果不受前一頂點或取樣順序影響', () => {
  const joints = [-42, 16, 15, -8, 8];
  const warp = prepareAngelWarp(joints);
  const vertices = new Float64Array(8);
  warp(7, 635, vertices, 0);
  warp(746, 170, vertices, 2);
  warp(7, 635, vertices, 4);
  warp(746, 170, vertices, 6);
  assert.deepEqual(vertices.slice(0, 4), vertices.slice(4));
  assert.ok(vertices[0] > 7 && vertices[1] > 635);
});

test('V1 舉劍蓄力、展翼與釋放對齊共用時標，減少動態維持原姿態', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    const pose = (ms) => angelPose(ms, timing, mode);
    const { time: start, ...rest } = pose(0);
    const { time: end, ...final } = pose(duration);
    const { time, ...impact } = pose(timing.impactMs);
    assert.equal(timing.durationMs, duration);
    assert.equal(start, 0);
    assert.equal(end, 1800);
    assert.equal(time, 760);
    assert.deepEqual(final, rest);
    if (mode === 'reduced') assert.deepEqual(impact, rest);
    else {
      assert.ok(pose(timing.releaseMs * 620 / 720).joints[0] < -20);
      assert.ok(impact.joints[0] > 13 && impact.joints[2] > 8);
      assert.ok(impact.joints[3] < 0 && impact.joints[4] > 0);
    }
  }
});

test('劍尖掛點包含實際變形、鏡像、懸浮與窄版限制', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = angelPose(timing.releaseMs, timing, 'full');
  const box = { x: 22, y: 45, width: 256, skew: 0, stanceBottom: 265,
    stageWidth: 320, stageHeight: 272, ceiling: 2 };
  const stationary = angelBladePoint(angelPose(0, timing, 'reduced'), box, -1, { x: 0, y: 0 });
  assert.ok(Math.abs(stationary.x - (22 + 7 / 3)) < 1e-8);
  assert.ok(Math.abs(stationary.y - (45 + 635 / 3)) < 1e-8);
  const reflectedBox = { ...box, x: box.stageWidth - box.x - box.width };
  const shift = angelShift(pose, box, -1), reflectedShift = angelShift(pose, reflectedBox, 1);
  const left = angelBladePoint(pose, box, -1, shift);
  const right = angelBladePoint(pose, reflectedBox, 1, reflectedShift);
  assert.ok(Math.abs(left.x + right.x - box.stageWidth) < 1e-8);
  assert.ok(Math.abs(left.y - right.y) < 1e-8);
  const raised = angelShift(pose, { ...box, ceiling: 56 }, -1);
  assert.ok(raised.y > shift.y);
  assert.equal(angelBladePoint(pose, box, -1, raised).y - left.y, raised.y - shift.y);
});

test('六翼、雙手與雙腿的網格維持三角形方向', () => {
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [mode, step] of [['full', 12], ['simple', 24]]) {
    const timing = getBattleAnimationTiming(mode);
    const xs = Array.from({ length: 768 / step + 1 }, (_, i) => i * step);
    const ys = Array.from({ length: Math.ceil(660 / step) + 1 }, (_, i) => Math.min(660, i * step));
    for (const ms of [0, timing.releaseMs * 620 / 720, timing.releaseMs, timing.impactMs, timing.impactMs + 80, timing.durationMs]) {
      const { joints } = angelPose(ms, timing, mode);
      const grid = ys.map((y) => xs.map((x) => {
        const point = [];
        angelWarp(x, y, joints, point, 0);
        return point;
      }));
      for (let y = 0; y < ys.length - 1; y += 1) {
        for (let x = 0; x < xs.length - 1; x += 1) {
          const a = grid[y][x], b = grid[y][x + 1], c = grid[y + 1][x], d = grid[y + 1][x + 1];
          if (area(a, b, c) <= 0 || area(c, b, d) <= 0) assert.fail(`${mode} ${ms} ms (${x}, ${y}) 翻面`);
        }
      }
    }
  }
});
