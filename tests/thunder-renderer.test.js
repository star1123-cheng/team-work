import assert from 'node:assert/strict';
import test from 'node:test';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';
import { createThunderRenderer, isThunderArt, thunderFistPoint, thunderPose } from '../public/js/ui/thunder-renderer.js';

test('雷霆三色使用同一套網格入口，其他角色留在通用演出', () => {
  for (const skin of ['blue', 'red', 'green']) assert(isThunderArt({ dataset: { robotId: 'classic', skin } }));
  assert(!isThunderArt({ dataset: { robotId: 'dragon', skin: 'blue' } }));
  assert(!isThunderArt({ dataset: { robotId: 'classic', skin: 'unknown' } }));
});

test('出拳掛點跟隨關節與位移，左右方向鏡像且完整復位', () => {
  const box = { x: 20, y: 40, width: 260, height: 280 };
  for (const mode of ['full', 'simple', 'reduced']) {
    const timing = getBattleAnimationTiming(mode);
    const neutral = thunderPose(0, timing, mode);
    const released = thunderPose(timing.releaseMs, timing, mode);
    const left = thunderFistPoint(released, box, 1, 320);
    const right = thunderFistPoint(released, box, -1, 320);
    assert(Math.abs(left.x + right.x - (2 * box.x + box.width)) < .00001);
    assert.equal(left.y, right.y);
    assert.deepEqual(thunderPose(timing.durationMs, timing, mode), neutral);
    if (mode === 'reduced') assert.deepEqual(released, neutral);
    else assert(left.x > thunderFistPoint(neutral, box, 1, 320).x);
  }
});

test('減少動態的掛點依新版面重新計算，釋放時保留原立繪', () => {
  let version = 0;
  const art = {
    dataset: { robotId: 'classic', skin: 'red', mirrored: 'true' },
    naturalWidth: 820, naturalHeight: 897, clientWidth: 200, clientHeight: 218,
    parentElement: { getBoundingClientRect: () => ({ left: 100, top: 40 }) },
    style: { visibility: 'visible' },
  };
  const adapter = createThunderRenderer({
    art, layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    target: () => ({ x: 10 }), mode: 'reduced',
    timing: getBattleAnimationTiming('reduced'), getLayoutVersion: () => version,
  });
  const initial = adapter.anchor(80);
  art.clientWidth = 100;
  art.clientHeight = 109;
  version++;
  adapter.render(80);
  assert(adapter.anchor(80).width < initial.width);
  adapter.dispose();
  assert.equal(art.style.visibility, 'visible');
});

for (const partial of [false, true]) {
  test(`雷霆 WebGL ${partial ? '部分初始化' : '重複清理'}時仍逐一釋放資源`, (t) => {
    const released = [];
    const gl = new Proxy({
      texImage2D() {
        if (partial) throw new Error('貼圖初始化失敗');
      },
      getExtension: () => ({ loseContext: () => released.push('context') }),
      getShaderParameter: () => true,
      getProgramParameter: () => true,
      getError: () => 0,
      isContextLost: () => false,
    }, {
      get(target, name) {
        if (name in target) return target[name];
        if (name.startsWith('create')) return () => ({});
        if (name.startsWith('delete')) return () => {
          released.push(name);
          if (name === 'deleteTexture') throw new Error('貼圖清理失敗');
        };
        return name === name.toUpperCase() ? 0 : () => {};
      },
    });
    const canvas = { style: {}, getContext: () => gl, setAttribute() {}, remove() { released.push('canvas'); } };
    const previousDocument = globalThis.document;
    globalThis.document = { createElement: () => canvas };
    t.after(() => {
      if (previousDocument === undefined) delete globalThis.document;
      else globalThis.document = previousDocument;
    });
    t.mock.method(console, 'warn', () => { throw new Error('診斷輸出失敗'); });
    const art = {
      dataset: { robotId: 'classic', skin: 'blue' },
      naturalWidth: 820, naturalHeight: 897, style: { visibility: 'visible' },
      after() {},
    };
    const create = () => createThunderRenderer({ art, mode: 'full' });
    if (partial) {
      assert.throws(create, /貼圖初始化失敗/);
    } else {
      const renderer = create();
      art.style.visibility = 'hidden';
      renderer.dispose();
      renderer.dispose();
    }
    const resources = ['deleteTexture', 'deleteBuffer', 'deleteBuffer',
      'deleteShader', 'deleteShader', 'deleteProgram'];
    assert.deepEqual(released, partial ? [...resources, 'canvas', 'context'] : ['canvas', ...resources, 'context']);
    assert.equal(art.style.visibility, 'visible');
  });
}
