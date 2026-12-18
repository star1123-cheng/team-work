import assert from 'node:assert/strict';
import test from 'node:test';
import { createBattleAnimation } from '../public/js/ui/battle-animation.js';
import { getBattleAnimationTiming } from '../public/js/ui/battle-animation-presets.js';

function fixture() {
  let timestamp = 0;
  let next = 0;
  const frames = new Map();
  const events = [];
  const animation = createBattleAnimation({
    now: () => timestamp,
    requestFrame: (callback) => {
      frames.set(++next, callback);
      return next;
    },
    cancelFrame: (id) => frames.delete(id),
  });
  const timing = getBattleAnimationTiming('full');
  return {
    animation, events, frames, timing,
    play(renderers = [], name = '') {
      animation.play({ timing, renderers,
        onRelease: () => events.push(name + 'release'),
        onImpact: () => events.push(name + 'impact'),
        onComplete: () => events.push(name + 'complete'),
      });
    },
    frame(at) {
      timestamp = at;
      assert.equal(frames.size, 1);
      const [[id, callback]] = frames;
      frames.delete(id);
      callback(at);
    },
  };
}

test('正常演出按序釋放、接觸、復位及完成，待機無待處理影格', () => {
  const f = fixture();
  assert.equal(f.frames.size, 0);
  f.play([() => ({ render() {}, dispose: () => f.events.push('restore') })]);
  f.frame(f.timing.releaseMs);
  f.frame(f.timing.impactMs);
  f.frame(f.timing.durationMs);
  assert.deepEqual(f.events, ['release', 'impact', 'restore', 'complete']);
  assert.equal(f.frames.size, 0);
});

test('跨越多個事件點與背景分頁時間跳躍仍依序通知一次', () => {
  for (const elapsed of [1800, 60_000]) {
    const f = fixture();
    f.play();
    f.frame(elapsed);
    assert.deepEqual(f.events, ['release', 'impact', 'complete']);
    assert.equal(f.frames.size, 0);
  }
});

test('接觸前後取消、重複清理及舊影格均不會送出新事件', () => {
  for (const impacted of [false, true]) {
    const f = fixture();
    f.play();
    if (impacted) f.frame(750);
    const [stale] = f.frames.values();
    f.animation.cancel();
    f.animation.cancel();
    f.animation.dispose();
    f.animation.dispose();
    stale(60_000);
    f.play();
    assert.equal(f.frames.size, 0);
    assert.deepEqual(f.events, impacted ? ['release', 'impact'] : []);
  }
});

test('快速連播時舊影格無法清除或推進新演出', () => {
  const f = fixture();
  f.play([], '舊：');
  const [stale] = f.frames.values();
  f.play([], '新：');
  stale(60_000);
  f.frame(1800);
  assert.deepEqual(f.events, ['新：release', '新：impact', '新：complete']);
});

test('素材初始化失敗、接觸前與接觸後渲染失敗皆安全降級', () => {
  for (const faultAt of [0, 400, 900]) {
    const f = fixture();
    const broken = () => {
      if (faultAt === 0) throw Error('素材失效');
      return {
        render(elapsed) { if (elapsed >= faultAt) throw Error('渲染失效'); },
        dispose: () => f.events.push('釋放原渲染器'),
      };
    };
    const fallback = (elapsed) => {
      assert.equal(elapsed, faultAt);
      f.events.push('降級');
      return { render() {} };
    };
    f.play(f.animation.prepare(broken, fallback));
    for (const time of [400, 750, 900, 1800]) f.frame(time);
    assert.equal(f.events.filter((event) => event === '降級').length, 1);
    assert.deepEqual(f.events.filter((event) => ['release', 'impact', 'complete'].includes(event)),
      ['release', 'impact', 'complete']);
  }
});

test('動效切換後完成本次演出，三種模式的時標完整且有序', () => {
  const [full, simple, reduced] = ['full', 'simple', 'reduced'].map(getBattleAnimationTiming);
  for (const { releaseMs, impactMs, durationMs } of [full, simple, reduced]) {
    assert(releaseMs > 0 && releaseMs < impactMs && impactMs < durationMs);
  }
  assert(full.durationMs > simple.durationMs && simple.durationMs > reduced.durationMs);
  const f = fixture();
  f.play();
  f.frame(750);
  f.animation.finish();
  f.animation.finish();
  assert.deepEqual(f.events, ['release', 'impact', 'complete']);
  assert.equal(f.frames.size, 0);
});

function failingCleanup(t, f, render = () => {}) {
  const error = Error('清理失敗');
  const warning = t.mock.method(console, 'warn', () => {});
  return {
    renderer: () => ({
      render,
      dispose() {
        f.events.push('cleanup');
        throw error;
      },
    }),
    verify() {
      assert.equal(warning.mock.callCount(), 1);
      assert.equal(warning.mock.calls[0].arguments[1], error);
    },
  };
}

for (const faultAt of [400, 900]) {
  test(`渲染與清理同時失敗（${faultAt} ms）仍在原時間軸降級`, (t) => {
    const f = fixture();
    const broken = failingCleanup(t, f, (elapsed) => {
      if (elapsed === faultAt) throw Error('渲染失敗');
    });
    f.play(f.animation.prepare(broken.renderer, (elapsed) => {
      assert.equal(elapsed, faultAt);
      f.events.push('fallback');
      return { render() {} };
    }));
    for (const at of [370, 400, 750, 900, 1800]) f.frame(at);
    assert.deepEqual(f.events, faultAt < 750
      ? ['release', 'cleanup', 'fallback', 'impact', 'complete']
      : ['release', 'impact', 'cleanup', 'fallback', 'complete']);
    assert.equal(f.frames.size, 0);
    broken.verify();
  });
}

test('演出到期時清理失敗仍恰好完成一次', (t) => {
  const f = fixture();
  const broken = failingCleanup(t, f);
  f.play([broken.renderer]);
  const [stale] = f.frames.values();
  f.frame(1800);
  stale(1900);
  f.animation.finish();
  f.animation.dispose();
  assert.deepEqual(f.events, ['release', 'impact', 'cleanup', 'complete']);
  assert.equal(f.frames.size, 0);
  broken.verify();
});

for (const impacted of [false, true]) {
  test(`接觸${impacted ? '後' : '前'}取消時清理失敗仍隔離舊回呼`, (t) => {
    const f = fixture();
    const broken = failingCleanup(t, f);
    f.play([broken.renderer]);
    if (impacted) f.frame(750);
    const [stale] = f.frames.values();
    f.animation.cancel();
    f.animation.cancel();
    f.animation.dispose();
    stale(1800);
    assert.deepEqual(f.events, impacted ? ['release', 'impact', 'cleanup'] : ['cleanup']);
    assert.equal(f.frames.size, 0);
    broken.verify();
  });
}

test('快速連播時舊演出清理失敗不會阻斷新演出', (t) => {
  const f = fixture();
  const broken = failingCleanup(t, f);
  f.play([broken.renderer], '舊：');
  const [stale] = f.frames.values();
  f.play([], '新：');
  stale(1800);
  f.frame(1800);
  assert.deepEqual(f.events, ['cleanup', '新：release', '新：impact', '新：complete']);
  assert.equal(f.frames.size, 0);
  broken.verify();
});

test('到期清理期間取消，不再通知舊演出完成', () => {
  const f = fixture();
  f.play([() => ({ render() {}, dispose: () => f.animation.cancel() })]);
  f.frame(1800);
  assert.deepEqual(f.events, ['release', 'impact']);
  assert.equal(f.frames.size, 0);
});

function countedRenderer(f, name, { create, render, dispose } = {}) {
  return () => {
    f.events.push(name + '建立');
    create?.();
    return {
      render(elapsed) { render?.(elapsed); },
      dispose() {
        f.events.push(name + '清理');
        dispose?.();
      },
    };
  };
}

for (const action of ['play', 'dispose', 'cancel']) {
  test(`換播清理重入 ${action} 時以最新操作為準`, () => {
    const f = fixture();
    const newer = countedRenderer(f, 'C');
    f.play([countedRenderer(f, 'A', { dispose() {
      if (action === 'play') f.play([newer], 'C');
      else f.animation[action]();
    } })], 'A');
    const [stale] = f.frames.values();
    f.play([countedRenderer(f, 'B')], 'B');
    stale(1800);
    assert.equal(f.frames.size, action === 'play' ? 1 : 0);
    if (action === 'play') f.frame(1800);
    assert.equal(f.frames.size, 0);
    assert.deepEqual(f.events, action === 'play'
      ? ['A建立', 'A清理', 'C建立', 'Crelease', 'Cimpact', 'C清理', 'Ccomplete']
      : ['A建立', 'A清理']);
  });
}

for (const fallback of [false, true]) {
  test(`${fallback ? '降級' : '主要'} renderer 建立時換播會清理失效資源`, () => {
    const f = fixture();
    const old = countedRenderer(f, 'A', {
      create: () => f.play([countedRenderer(f, 'B')], 'B'),
      render: () => assert.fail('不應渲染已失效的 A'),
    });
    f.play(fallback ? [() => { throw Error('需要降級'); }, old] : [old], 'A');
    assert.equal(f.frames.size, 1);
    f.frame(1800);
    assert.equal(f.frames.size, 0);
    assert.deepEqual(f.events, ['A建立', 'B建立', 'A清理', 'Brelease', 'Bimpact', 'B清理', 'Bcomplete']);
  });
}

for (const failedRender of [false, true]) {
  test(`診斷與清理同時失敗仍可${failedRender ? '降級' : '到期'}完成`, (t) => {
    const f = fixture();
    const warn = t.mock.method(console, 'warn', () => { throw Error('無法輸出診斷'); });
    f.play([
      countedRenderer(f, 'A', {
        render(elapsed) { if (failedRender && elapsed >= 400) throw Error('渲染失敗'); },
        dispose() { throw Error('清理失敗'); },
      }),
      countedRenderer(f, 'B'),
    ], 'A');
    f.frame(400);
    assert.equal(f.frames.size, 1);
    f.frame(1800);
    assert.equal(f.frames.size, 0);
    assert.equal(warn.mock.callCount(), 1);
    assert.deepEqual(f.events, failedRender
      ? ['A建立', 'A清理', 'B建立', 'Arelease', 'Aimpact', 'B清理', 'Acomplete']
      : ['A建立', 'Arelease', 'Aimpact', 'A清理', 'Acomplete']);
  });
}

test('重複銷毀後所有公開方法均不會重新建立演出資源', () => {
  const f = fixture();
  f.play([countedRenderer(f, 'A')], 'A');
  const [stale] = f.frames.values();
  f.animation.dispose();
  f.animation.dispose();
  f.animation.cancel();
  f.animation.finish();
  f.play(f.animation.prepare(countedRenderer(f, 'B')), 'B');
  stale(1800);
  assert.equal(f.frames.size, 0);
  assert.deepEqual(f.events, ['A建立', 'A清理']);
});

test('接觸回呼要求完成不會重入，完成回呼可正常換播', () => {
  const f = fixture();
  f.animation.play({
    timing: f.timing, renderers: [countedRenderer(f, 'A')],
    onImpact() { f.events.push('Aimpact'); f.animation.finish(); },
    onComplete() { f.events.push('Acomplete'); f.play([countedRenderer(f, 'B')], 'B'); },
  });
  f.frame(750);
  assert.equal(f.frames.size, 1);
  f.frame(2550);
  assert.equal(f.frames.size, 0);
  assert.deepEqual(f.events, ['A建立', 'Aimpact', 'A清理', 'Acomplete', 'B建立', 'Brelease', 'Bimpact', 'B清理', 'Bcomplete']);
});

test('render 換播後即使拋錯，也只會保留新演出', () => {
  const f = fixture();
  f.play([
    countedRenderer(f, 'A', { render() {
      f.play([countedRenderer(f, 'B')], 'B');
      throw Error('舊渲染器失敗');
    } }),
    countedRenderer(f, '舊降級'),
  ], 'A');
  assert.equal(f.frames.size, 1);
  f.frame(1800);
  assert.equal(f.frames.size, 0);
  assert.deepEqual(f.events, ['A建立', 'A清理', 'B建立', 'Brelease', 'Bimpact', 'B清理', 'Bcomplete']);
});

test('影格註冊期間換播只取消剛取得的舊影格', () => {
  const pending = new Map();
  const events = [];
  let id = 0;
  const timing = getBattleAnimationTiming('full');
  const animation = createBattleAnimation({
    now: () => 0,
    requestFrame(callback) {
      const ticket = ++id;
      if (ticket === 1) animation.play({
        timing, renderers: [], onComplete: () => events.push('新完成'),
      });
      pending.set(ticket, callback);
      return ticket;
    },
    cancelFrame: (ticket) => pending.delete(ticket),
  });
  animation.play({ timing, renderers: [], onComplete: () => events.push('舊完成') });
  assert.deepEqual([...pending.keys()], [2]);
  const advance = pending.get(2);
  pending.delete(2);
  advance(1800);
  assert.deepEqual(events, ['新完成']);
  assert.equal(pending.size, 0);
});

test('對戰回呼例外繼續向上傳遞，已換播的資源不被舊回呼清理', () => {
  const f = fixture();
  f.animation.play({
    timing: f.timing, renderers: [countedRenderer(f, 'A')],
    onImpact() { f.play([countedRenderer(f, 'B')], 'B'); throw Error('對戰流程失敗'); },
    onComplete: () => assert.fail('舊演出不得完成'),
  });
  assert.throws(() => f.frame(750), /對戰流程失敗/);
  assert.equal(f.frames.size, 1);
  f.frame(2550);
  assert.equal(f.frames.size, 0);
  assert.deepEqual(f.events, ['A建立', 'A清理', 'B建立', 'Brelease', 'Bimpact', 'B清理', 'Bcomplete']);
});

for (const callback of ['onImpact', 'onComplete']) {
  test(`render 換播並完成新演出時，${callback} 例外保留原身分並向外傳遞`, () => {
    const f = fixture();
    const failure = Error('B 正式回呼失敗');
    const fallback = countedRenderer(f, '舊降級');
    f.play([countedRenderer(f, 'A', { render(elapsed) {
      if (elapsed === 0) return;
      f.animation.play({
        timing: f.timing, renderers: [countedRenderer(f, 'B'), countedRenderer(f, '新降級')],
        onRelease: () => f.events.push('Brelease'),
        onImpact() {
          f.events.push('Bimpact');
          if (callback === 'onImpact') throw failure;
        },
        onComplete() { f.events.push('Bcomplete'); throw failure; },
      });
      f.animation.finish();
    } }), fallback], 'A');
    const [stale] = f.frames.values();
    let caught;
    try { f.frame(400); } catch (error) { caught = error; }
    const expected = ['A建立', 'A清理', 'B建立', 'Brelease', 'Bimpact', 'B清理'];
    if (callback === 'onComplete') expected.push('Bcomplete');
    assert.equal(caught, failure);
    assert.deepEqual(f.events, expected);
    assert.equal(f.frames.size, 0);
    stale(1800);
    f.animation.finish();
    f.animation.cancel();
    assert.deepEqual(f.events, expected);
    f.play([countedRenderer(f, 'C')], 'C');
    f.frame(2200);
    f.animation.dispose();
    assert.deepEqual(f.events, [...expected, 'C建立', 'Crelease', 'Cimpact', 'C清理', 'Ccomplete']);
    assert.equal(f.frames.size, 0);
  });
}

test('普通接觸回呼失敗時原例外向外傳遞且只清理一次', () => {
  const f = fixture();
  const failure = Error('接觸失敗');
  f.animation.play({
    timing: f.timing, renderers: [countedRenderer(f, 'A'), countedRenderer(f, '降級')],
    onImpact() { f.events.push('Aimpact'); throw failure; },
    onComplete: () => assert.fail('接觸失敗不得完成'),
  });
  const [stale] = f.frames.values();
  assert.throws(() => f.frame(750), (error) => error === failure);
  stale(1800);
  f.animation.finish();
  f.animation.dispose();
  assert.deepEqual(f.events, ['A建立', 'Aimpact', 'A清理']);
  assert.equal(f.frames.size, 0);
});

test('清理重入新演出後的正式回呼失敗不被清理容錯吞掉', () => {
  const f = fixture();
  const failure = Error('新接觸失敗');
  f.play([countedRenderer(f, 'A', { dispose() {
    f.animation.play({
      timing: f.timing, renderers: [countedRenderer(f, 'B')],
      onImpact() { f.events.push('Bimpact'); throw failure; },
      onComplete: () => assert.fail('接觸失敗不得完成'),
    });
    f.animation.finish();
  } })], 'A');
  assert.throws(() => f.animation.cancel(), (error) => error === failure);
  assert.deepEqual(f.events, ['A建立', 'A清理', 'B建立', 'Bimpact', 'B清理']);
  assert.equal(f.frames.size, 0);
  // 相同例外物件之後若來自獨立渲染，仍屬於渲染故障。
  f.play([countedRenderer(f, 'C', { render() { throw failure; } }), countedRenderer(f, '降級')], 'C');
  f.frame(1800);
  f.animation.dispose();
  assert.deepEqual(f.events, ['A建立', 'A清理', 'B建立', 'Bimpact', 'B清理',
    'C建立', 'C清理', '降級建立', 'Crelease', 'Cimpact', '降級清理', 'Ccomplete']);
  assert.equal(f.frames.size, 0);
});
