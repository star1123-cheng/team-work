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

for (const delayedResize of [false, true]) test(delayedResize ? '星穹於版面通知前同步更新 viewport 與舞台尺寸' : '星穹版面快取，動態目標及鏡像掛點保持即時', async () => {
  const oldImage = globalThis.Image;
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  const nodes = new Set();
  const reads = { rect: 0, width: 0, height: 0 };
  let stanceReads = 0;
  let stageSize = { width: 700, height: 350 };
  globalThis.window = { innerWidth: 1440, innerHeight: 1000 };
  let version = 0;
  let box = { left: 30, top: 40, width: 220, height: 250 };
  let end = { x: 600, y: 150 };
  function node() {
    return {
      style: {}, attrs: {}, children: [],
      setAttribute(key, value) { this.attrs[key] = value; },
      append(child) { this.children.push(child); nodes.add(child); },
      remove() { this.children.forEach(child => child.remove()); nodes.delete(this); },
    };
  }
  const stance = {
    getBoundingClientRect() { reads.rect++; stanceReads++; return box; },
    insertBefore(child) { nodes.add(child); },
  };
  const layer = node();
  layer.getBoundingClientRect = () => { reads.rect++; return { left: 10, top: 20, ...stageSize }; };
  const art = {
    parentElement: stance, naturalWidth: 702, naturalHeight: 768,
    dataset: {}, style: { opacity: '0.9' },
    get clientWidth() { reads.width++; return box.width; },
    get clientHeight() { reads.height++; return box.height; },
  };
  globalThis.Image = class {
    naturalWidth = 702;
    naturalHeight = 768;
    async decode() {}
    cloneNode() { return node(); }
  };
  globalThis.document = { createElementNS: () => node() };
  try {
    const cosmic = await import('../public/js/ui/cosmic-renderer.js?layout=' + delayedResize);
    cosmic.prepareCosmicArt();
    await new Promise(setImmediate);
    for (const mode of ['full', 'simple', 'reduced']) {
      const timing = getBattleAnimationTiming(mode);
      for (const mirrored of [false, true]) {
        art.dataset.mirrored = String(mirrored);
        const renderer = cosmic.createCosmicRenderer({ art, layer, target: () => end, timing, mode, getLayoutVersion: () => version });
        const find = name => [...nodes].find(n => n.attrs.class === name);
        function verify() {
          const height = Math.min(box.height, box.width * 768 / 702);
          const width = height * 702 / 768;
          const side = cosmicPlacement({ center: box.width / 2, bottom: box.height, height, availableWidth: box.width }, mirrored);
          const origin = { x: box.left - 10 + side.palm.x, y: box.top - 20 + side.palm.y };
          if (mode !== 'reduced') {
            const angle = Math.atan2(end.y - origin.y, end.x - origin.x) * 180 / Math.PI;
            assert.equal(find('cosmic-ray').attrs.transform, `translate(${origin.x} ${origin.y}) rotate(${angle})`);
            assert.equal(find('cosmic-ray-core').attrs.x2, Math.hypot(end.x - origin.x, end.y - origin.y));
          } else {
            assert.ok(Math.abs(find('cosmic-charge').attrs.cx - (box.left - 10 + box.width / 2 + width * ((mirrored ? 1 - 540 / 702 : 540 / 702) - .5))) < 1e-8);
            assert.equal(find('cosmic-ray'), undefined);
          }
        }
        const prior = reads.rect;
        renderer.render(0);
        assert.equal(reads.rect, prior + 2);
        const first = { ...reads };
        const firstMeasure = stanceReads;
        renderer.render(timing.releaseMs);
        renderer.render(timing.impactMs);
        verify();
        end = { x: mirrored ? 5 : 650, y: 180 };
        renderer.render(timing.impactMs);
        verify();
        console.log('layout reads', mode, mirrored, first, reads);
        assert.equal(stanceReads, firstMeasure);
        assert.equal(reads.width, first.width);
        assert.equal(reads.height, first.height);
        if (delayedResize) {
          // viewport 改變而舞台尺寸保持不變。
          window.innerHeight -= 100;
          box = { left: 60, top: 35, width: 200, height: 210 };
          renderer.render(timing.impactMs);
          verify();
          // viewport 不變，舞台單獨改變寬度及高度，通知尚未送達。
          for (const size of [{ width: 340, height: 350 }, { width: 340, height: 200 }, { width: 390, height: 214.5 }]) {
            stageSize = size;
            box = { left: size.width / 4, top: 45, width: size.width / 3, height: size.height - 10 };
            renderer.render(timing.impactMs);
            verify();
          }
          const fixed = stanceReads;
          renderer.render(timing.impactMs);
          assert.equal(stanceReads, fixed);
          version++;
          renderer.render(timing.impactMs);
          verify();
          assert.equal(stanceReads, fixed + 1);
        }
        const beforeVersion = stanceReads;
        box = { left: 80, top: 45, width: 125, height: 190 };
        version++;
        renderer.render(timing.impactMs);
        verify();
        assert.equal(stanceReads, beforeVersion + 1);
        renderer.render(timing.durationMs);
        renderer.dispose();
        renderer.dispose();
        assert.equal(nodes.size, 0);
        assert.equal(art.style.opacity, '0.9');
        // 不變更版面版本，下一個 instance 仍須重新測量。
        box = { left: 30, top: 40, width: 220, height: 250 };
      }
    }
  } finally {
    globalThis.Image = oldImage;
    globalThis.document = oldDocument;
    globalThis.window = oldWindow;
  }
});