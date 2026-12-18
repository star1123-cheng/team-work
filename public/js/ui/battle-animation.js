export function warnBattleAnimation(message, error) {
  try {
    console.warn(message, error);
  } catch {
    // 診斷輸出不可影響演出或場景清理。
  }
}

/** 每次操作先取得身分。跨過外部呼叫後，只允許最新有效操作接管資源。 */
export function createBattleAnimation({
  requestFrame = (callback) => requestAnimationFrame(callback),
  cancelFrame = (id) => cancelAnimationFrame(id),
  now = () => performance.now(),
} = {}) {
  let current;
  let generation = 0;
  let disposed = false;
  const rendererBoundaries = [];

  // 正式回呼可能經由同步換播穿過舊渲染器。只在目前呼叫鏈保留例外身分。
  function callBattleEvent(run, name) {
    try {
      run[name]?.();
    } catch (error) {
      for (const errors of rendererBoundaries) errors.add(error);
      throw error;
    }
  }

  function rendererBoundary(action, onFailure) {
    const errors = new Set();
    rendererBoundaries.push(errors);
    try {
      return action();
    } catch (error) {
      if (errors.has(error)) throw error;
      return onFailure(error);
    } finally {
      rendererBoundaries.pop();
    }
  }

  function disposeRenderer(renderer) {
    rendererBoundary(() => renderer?.dispose?.(), (error) => {
      warnBattleAnimation('對戰動畫渲染器清理失敗', error);
    });
  }

  function releaseRenderer(run) {
    const renderer = run.renderer;
    run.renderer = undefined;
    disposeRenderer(renderer);
  }

  function cancelScheduledFrame(id) {
    if (id === undefined) return;
    rendererBoundary(() => cancelFrame(id), (error) => {
      warnBattleAnimation('對戰動畫影格取消失敗', error);
    });
  }

  function stop(run) {
    if (!run || current !== run) return;
    current = undefined;
    const frame = run.frame;
    run.frame = undefined;
    try {
      cancelScheduledFrame(frame?.id);
    } finally {
      releaseRenderer(run);
    }
  }

  function cancel() {
    generation += 1;
    stop(current);
  }

  function prepare(primary, fallback) {
    return [primary, fallback].filter(Boolean);
  }

  function draw(run, elapsed) {
    while (current === run && (run.renderer || run.renderers.length)) {
      const rendered = rendererBoundary(() => {
        if (!run.renderer) {
          const renderer = run.renderers.shift()(elapsed);
          if (current !== run) {
            disposeRenderer(renderer);
            return true;
          }
          run.renderer = renderer;
        }
        run.renderer?.render(elapsed);
        return true;
      }, () => {
        // 素材與渲染失敗只切換畫面，既有的接觸紀錄由同一個 run 保留。
        releaseRenderer(run);
        return false;
      });
      if (rendered) return;
    }
  }

  function deliver(run, elapsed) {
    const { releaseMs, impactMs, durationMs } = run.timing;
    draw(run, Math.min(elapsed, durationMs));
    if (current !== run) return;
    if (!run.released && elapsed >= releaseMs) {
      run.released = true;
      callBattleEvent(run, 'onRelease');
    }
    if (current !== run) return;
    if (!run.impacted && elapsed >= impactMs) {
      run.impacted = true;
      callBattleEvent(run, 'onImpact');
    }
  }

  function advance(run, elapsed) {
    if (current !== run || run.advancing) return;
    run.advancing = true;
    const { durationMs } = run.timing;
    try {
      deliver(run, elapsed);
      if (current !== run) return;
      // 外部回呼要求提前完成時，等它返回後才推進，避免重複進入渲染器。
      if (run.finishRequested && elapsed < durationMs) {
        elapsed = durationMs;
        deliver(run, elapsed);
      }
      if (current !== run) return;
      if (elapsed >= durationMs) {
        const operation = generation;
        stop(run);
        if (!disposed && operation === generation) callBattleEvent(run, 'onComplete');
      } else if (!run.frame) {
        const frame = {};
        run.frame = frame;
        frame.id = requestFrame((timestamp) => {
          if (current !== run || run.frame !== frame) return;
          run.frame = undefined;
          advance(run, Math.max(0, timestamp - run.start));
        });
        // 排程期間若已換播，僅取消這次外部呼叫取得的舊影格。
        if (current !== run) cancelScheduledFrame(frame.id);
        else if (run.finishRequested) {
          run.advancing = false;
          advance(run, durationMs);
        }
      }
    } catch (error) {
      stop(run);
      throw error;
    } finally {
      run.advancing = false;
    }
  }

  return {
    prepare,
    play(options) {
      if (disposed) return;
      const operation = ++generation;
      stop(current);
      if (disposed || operation !== generation) return;
      const { timing: { releaseMs, impactMs, durationMs }, renderers, onRelease, onImpact, onComplete } = options;
      const run = { timing: { releaseMs, impactMs, durationMs }, renderers: [...renderers], onRelease, onImpact, onComplete };
      if (disposed || operation !== generation) return;
      run.start = now();
      if (disposed || operation !== generation) return;
      current = run;
      advance(run, 0);
    },
    finish() {
      const run = current;
      if (!run) return;
      run.finishRequested = true;
      advance(run, run.timing.durationMs);
    },
    cancel,
    dispose() {
      disposed = true;
      cancel();
    },
  };
}
