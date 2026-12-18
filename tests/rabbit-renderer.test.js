import test from 'node:test';
import assert from 'node:assert/strict';
import { rabbitFootPoint, rabbitPose, rabbitTranslation, rabbitWarp } from '../public/js/ui/rabbit-renderer.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';

test('V3 在三種正式時標下復位，完整與精簡保有帶角度的跳踢', () => {
  for (const [mode, duration] of [['full', 1800], ['simple', 900], ['reduced', 560]]) {
    const timing = getBattleAnimationTiming(mode);
    const kick = rabbitPose(timing.releaseMs, timing, mode);
    assert.equal(timing.durationMs, duration);
    assert.deepEqual(rabbitPose(duration, timing, mode), rabbitPose(0, timing, mode));
    if (mode === 'reduced') assert.deepEqual(kick, rabbitPose(0, timing, mode));
    else {
      assert.ok(kick.y < 0);
      assert.ok(kick.joints[0] > 15);
      assert.ok(kick.joints[1] < 0 && kick.joints[4] < 0);
    }
  }
});

test('V3 雙耳、兩腿及飄帶各自變形，胸口不變形', () => {
  const samples = [[100, 669], [550, 668], [275, 80], [570, 95], [644, 380]];
  for (const [joint, [x, y]] of samples.entries()) {
    const joints = [0, 0, 0, 0, 0];
    joints[joint] = 24;
    const point = [];
    rabbitWarp(x, y, joints, point, 0);
    assert.ok(Math.hypot(point[0] - x, point[1] - y) > 8);
    rabbitWarp(310, 440, joints, point, 0);
    assert.deepEqual(point, [310, 440]);
  }
});

test('前腳掛點套用變形、突進上限、左右鏡像及視窗縮放', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = rabbitPose(timing.releaseMs, timing, 'full');
  const box = { x: 20, y: 15, width: 230 };
  const left = rabbitFootPoint(pose, box, 1, 35);
  const right = rabbitFootPoint(pose, box, -1, 35);
  assert.ok(left.x > box.x + box.width / 2);
  assert.ok(Math.abs(left.x + right.x - 2 * box.x - box.width) < 1e-8);
  assert.equal(left.y, right.y);
  const small = rabbitFootPoint(pose, { ...box, width: box.width / 2 }, 1, 17.5);
  assert.ok(Math.abs((left.x - box.x) / 2 - (small.x - box.x)) < 1e-8);
  assert.ok(Math.abs((left.y - box.y) / 2 - (small.y - box.y)) < 1e-8);
});

test('V3 攻擊腿整段 12 px 與 24 px 網格不翻面', () => {
  const orientation = ([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [mode, step] of [['full', 12], ['simple', 24]]) {
    const timing = getBattleAnimationTiming(mode);
    for (const ms of [382, 535, ...Array.from({ length: timing.durationMs / 8 + 1 }, (_, i) => i * 8)]) {
      const { joints } = rabbitPose(ms, timing, mode);
      for (let y = Math.ceil(490 / step) * step; y < 723; y += step) {
        for (let x = 0; x <= 315; x += step) {
          const bottom = Math.min(y + step, 723);
          const corners = [[x, y], [x + step, y], [x, bottom], [x + step, bottom]].map(([u, v]) => {
            const point = [];
            rabbitWarp(u, v, joints, point, 0);
            return point;
          });
          const [a, b, c, d] = corners;
          if (orientation([a, b, c]) <= 0 || orientation([c, b, d]) <= 0) {
            assert.fail(`${mode} ${ms} ms 的 (${x}, ${y}) 網格翻面`);
          }
        }
      }
    }
  }
});

test('頭頂空間縮小時限制跳高，兩側月牙掛點與網格共用同一垂直位移', () => {
  const timing = getBattleAnimationTiming('full');
  const pose = rabbitPose(382, timing, 'full');
  for (const direction of [-1, 1]) {
    for (const width of [310, 160, 128]) {
      const box = { x: 30, y: 82, width };
      const open = rabbitTranslation(pose, box, 70, direction);
      const limited = { ...box, ceiling: 40, cue: { left: 0, right: 900, bottom: 60 } };
      const offset = rabbitTranslation(pose, limited, 70, direction);
      assert.ok(open.y < offset.y && offset.y <= 0);
      const delta = rabbitFootPoint(pose, limited, direction, 70).y - rabbitFootPoint(pose, box, direction, 70).y;
      assert.ok(Math.abs(delta - (offset.y - open.y)) < 1e-8);
      const nudged = { ...limited, cue: { ...limited.cue, bottom: 61 } };
      assert.ok(Math.abs(rabbitTranslation(pose, nudged, 70, direction).y - offset.y) <= 1);
    }
  }
});

test('V3 全網格每 4 ms 掃描，支撐腿及飄帶不再翻面，僅保留既有小耳區域', () => {
  const orientation = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const [mode, step] of [['full', 12], ['simple', 24]]) {
    const timing = getBattleAnimationTiming(mode);
    const sampleTimes = new Set([382, 535, ...Array.from({ length: timing.durationMs / 4 + 1 }, (_, i) => i * 4)]);
    for (const ms of sampleTimes) {
      const { joints } = rabbitPose(ms, timing, mode);
      let reversed = 0;
      for (let y = 0; y < 723; y += step) {
        for (let x = 0; x < 768; x += step) {
          const right = Math.min(x + step, 768), bottom = Math.min(y + step, 723);
          const [a, b, c, d] = [[x, y], [right, y], [x, bottom], [right, bottom]].map(([u, v]) => {
            const point = [];
            rabbitWarp(u, v, joints, point, 0);
            return point;
          });
          for (const area of [orientation(a, b, c), orientation(c, b, d)]) {
            if (area > 0) continue;
            reversed += 1;
            assert.ok(mode === 'full' && x >= 340 && y < 245, `${mode} ${ms} ms (${x}, ${y}) 新增區域翻面`);
          }
        }
      }
      assert.ok(reversed <= (mode === 'full' ? 32 : 0));
      if (ms === 382 || ms === 535) assert.equal(reversed, 0);
    }
  }
});
