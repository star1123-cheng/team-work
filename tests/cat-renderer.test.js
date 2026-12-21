import test from 'node:test';
import assert from 'node:assert/strict';
import { setBattleRobotArt } from '../public/js/ui/art.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';
import { prepareCatWarp, catDirection, catPawPoint, catPose, catShift } from '../public/js/ui/cat-renderer.js';

test('幻影靈貓使用 V1 出爪側鏡像，定點提示也落在面向對手的一側', () => {
  const box = { x: 20, y: 30, width: 240, skew: 0, stanceBottom: 260 };
  for (const facing of ['right', 'left']) {
    const art = { dataset: {} };
    setBattleRobotArt(art, { robotId: 'cat' }, facing);
    const pose = catPose(0, getBattleAnimationTiming('reduced'), 'reduced');
    const tip = catPawPoint(pose, box, catDirection(art), { x: 0, y: 0 });
    assert.equal(art.dataset.mirrored, String(facing === 'right'));
    assert.equal(tip.x > box.x + box.width / 2, facing === 'right');
  }
});

test('V1 蓄力、躍撲出爪與復位沿用共用時標，窄版限制突進', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    const pose = (ms) => catPose(ms, timing, mode);
    assert.equal(timing.durationMs, duration);
    const { time: start, ...rest } = pose(0);
    const { time: end, ...final } = pose(duration);
    assert.equal(start, 0);
    assert.equal(end, 1800);
    assert.deepEqual(rest, final);
    assert.equal(pose(timing.releaseMs).time, 620);
    assert.equal(pose(timing.impactMs).time, 650);
    if (mode === 'reduced') assert.equal(pose(timing.releaseMs).x, 0);
    else assert.ok(pose(timing.releaseMs * 320 / 620).joints[0] < 0 && pose(timing.impactMs).joints[0] < -17);
  }
  const pose = catPose(370, getBattleAnimationTiming('full'), 'full');
  const box = { x: 16, y: 34, width: 145, skew: 0, stanceBottom: 180,
    gap: 16, ceiling: 0, stageWidth: 360, stageHeight: 185 };
  const narrow = catPawPoint(pose, box, 1, catShift(pose, box, 1));
  const wider = { ...box, gap: 100, stageWidth: 800 };
  const wide = catPawPoint(pose, wider, 1, catShift(pose, wider, 1));
  assert.ok(wide.x > narrow.x);
});

test('飛撲出爪的 12／24 px 網格維持有向面積', () => {
  const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [mode, step] of [['full', 12], ['simple', 24]]) {
    const timing = getBattleAnimationTiming(mode);
    for (const ms of [timing.releaseMs * .81, timing.releaseMs, timing.impactMs, timing.impactMs + 60]) {
      const warp = prepareCatWarp(catPose(ms, timing, mode).joints);
      for (let y = 0; y < 702; y += step) for (let x = 0; x < 768; x += step) {
        const bottom = Math.min(y + step, 702);
        const [a, b, c, d] = [[x, y], [x + step, y], [x, bottom], [x + step, bottom]].map(([u, v]) => {
          const p = [];
          warp(u, v, p, 0);
          return p;
        });
        if (area(a, b, c) <= 0 || area(c, b, d) <= 0) assert.fail(`${mode} ${ms} ms 網格翻面 (${x},${y})`);
      }
    }
  }
});
