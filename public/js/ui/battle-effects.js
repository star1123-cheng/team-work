import { ART_PATH } from './art.js';
import { getRobotEffectAnchor } from './robot-catalog.js';
import { audio } from './audio-manager.js';
import { getEffectMode, getEffectSetting, setEffectSetting } from './effect-preferences.js';
import { createBattleAnimation, warnBattleAnimation } from './battle-animation.js';
import { getBattleAnimationTiming } from './battle-animation-presets.js';
import { createThunderRenderer, isThunderArt } from './thunder-renderer.js';
import { canRenderDragon, createDragonRenderer, prepareDragonArt } from './dragon-renderer.js';
import { canRenderCosmic, createCosmicRenderer, prepareCosmicArt } from './cosmic-renderer.js';
import { createRabbitRenderer } from './rabbit-renderer.js';
import { createShadowRenderer } from './shadow-renderer.js';
import { createAngelRenderer } from './angel-renderer.js';
import { createTitanRenderer } from './titan-renderer.js';
import { createCatRenderer } from './cat-renderer.js';

const effectFiles = {
  lightning: 'vfx-lightning.webp',
  impact: 'vfx-impact.webp',
  shield: 'vfx-shield.webp',
  correct: 'vfx-correct.webp',
};
const warmedArt = new Map();

export function prepareBattleEffects() {
  return Object.values(effectFiles).map((file) => {
    if (!warmedArt.has(file)) {
      const image = new Image();
      image.src = ART_PATH + file;
      warmedArt.set(file, image);
    }
    return warmedArt.get(file);
  });
}

/** 演出使用既有事件。回呼只用於呈現已確定的狀態與恢復操作。 */
export function createBattleEffects(stage, { select, note, robotId }) {
  const layer = stage.querySelector('.battle-effects');
  const camera = stage.querySelector('.battle-camera');
  const cue = stage.querySelector('.battle-cue');
  if (!layer || !cue || !select || !note) throw new Error('競技場特效介面不完整');
  const rigs = new Map([...stage.querySelectorAll('[data-fighter]')]
    .map((fighter) => [fighter.dataset.fighter, fighter.querySelector('.fighter-rig')]));
  prepareBattleEffects();
  if (robotId === 'cosmic' && getEffectMode() !== 'reduced') prepareCosmicArt();

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const getMode = getEffectMode;
  const timeline = createBattleAnimation();
  let layoutVersion = 0;
  const resize = new ResizeObserver(() => { layoutVersion += 1; });
  let disposed = false;
  let sequence;
  let cueAnimation;
  let cueTimer;

  function clearCue() {
    const animation = cueAnimation;
    cueAnimation = undefined;
    clearTimeout(cueTimer);
    cueTimer = undefined;
    cue.hidden = true;
    try {
      animation?.cancel();
    } catch (error) {
      warnBattleAnimation('對戰提示動畫清理失敗', error);
    }
  }

  function announce(text) {
    if (disposed) return;
    clearCue();
    if (disposed) return;
    cue.textContent = text;
    cue.hidden = false;
    const mode = getMode();
    const duration = mode === 'full' ? 890 : 530;
    if (mode !== 'reduced') {
      cueAnimation = cue.animate([
        { opacity: 0, transform: 'translateY(5px)' },
        { opacity: 1, transform: 'translateY(0)', offset: .22 },
        { opacity: 1, transform: 'translateY(0)', offset: .76 },
        { opacity: 0, transform: 'translateY(-3px)' },
      ], { duration, easing: 'ease-out' });
    }
    cueTimer = setTimeout(clearCue, duration);
  }

  function clearMotion() {
    if (!sequence) return;
    const { animations } = sequence;
    sequence = undefined;
    const errors = [];
    for (const animation of animations) {
      try {
        animation.cancel();
      } catch (error) {
        errors.push(error);
      }
    }
    try {
      layer.replaceChildren();
    } finally {
      delete stage.dataset.playing;
    }
    if (errors.length) throw new AggregateError(errors, '競技場特效動畫清理失敗');
  }

  function start(kind, mode) {
    stage.dataset.playing = kind;
    const animations = new Set();
    const run = {
      animations,
      mode,
      animate(element, frames, duration, easing = 'ease-out') {
        animations.add(element.animate(frames, { duration, easing, fill: 'both' }));
      },
    };
    sequence = run;
    return run;
  }

  function syncMode() {
    if (disposed) return;
    const mode = getMode();
    // 依場上角色與有效動效模式背景載入，不加入入口等待。
    if (mode !== 'reduced' && [...rigs.values()].some((rig) => rig.querySelector('.fighter-art')?.dataset.robotId === 'dragon')) {
      prepareDragonArt();
    }
    select.value = getEffectSetting();
    stage.dataset.effectMode = mode;
    note.textContent = mode === 'reduced' ? '已依系統設定減少動態效果。' : '';
    note.classList.toggle('visually-hidden', mode !== 'reduced');
    clearCue();
    if (sequence && mode !== sequence.mode) timeline.finish();
  }

  function changeSetting() {
    if (disposed) return;
    setEffectSetting(select.value);
    syncMode();
  }
  const anchorMarkers = new Map([...rigs].map(([side, rig]) => {
    const marker = document.createElement('span');
    marker.className = 'fighter-effect-anchor';
    marker.setAttribute('aria-hidden', 'true');
    rig.querySelector('.fighter-stance').append(marker);
    return [side, marker];
  }));

  function anchor(side) {
    const art = rigs.get(side).querySelector('.fighter-art');
    const bounds = layer.getBoundingClientRect();
    const ratio = art.naturalWidth / art.naturalHeight || 1201 / 1310;
    const height = Math.min(art.clientHeight, art.clientWidth / ratio);
    const width = height * ratio;
    const { x, y } = getRobotEffectAnchor(art.dataset.robotId);
    const horizontal = art.dataset.mirrored === 'true' ? 1 - x : x;
    const marker = anchorMarkers.get(side);
    marker.style.left = `${(art.clientWidth - width) / 2 + width * horizontal}px`;
    marker.style.top = `${art.clientHeight - height * (1 - y)}px`;
    const point = marker.getBoundingClientRect();
    return {
      x: point.left - bounds.left,
      y: point.top - bounds.top,
      width,
    };
  }

  function place(className, point, file) {
    const source = file && warmedArt.get(file);
    if (file && !source?.naturalWidth) throw new Error('競技場特效素材尚未就緒');
    const element = source ? source.cloneNode() : document.createElement('span');
    element.className = `arena-effect ${className}`;
    element.style.left = `${point.x}px`;
    element.style.top = `${point.y}px`;
    layer.append(element);
    return element;
  }

  function sprite(kind, point, side) {
    const image = place(`effect-${kind}`, point, effectFiles[kind]);
    image.dataset.side = side;
    return image;
  }

  function ring(run, point, theme, duration = 380) {
    const ripple = place(`effect-ring effect-${theme}`, point);
    const reduced = run.mode === 'reduced';
    run.animate(ripple, [
      { opacity: .72, scale: reduced ? 1 : .42 },
      { opacity: 0, scale: reduced ? 1 : 1.36 },
    ], duration);
  }

  function particles(run, point, theme) {
    const count = run.mode === 'full' ? 7 : run.mode === 'simple' ? 2 : 0;
    for (let index = 0; index < count; index += 1) {
      const angle = index * 2.4 - 1;
      const distance = (run.mode === 'full' ? 1 : .55) * (32 + index * 5);
      const particle = place(`effect-particle particle-${theme}`, point);
      run.animate(particle, [
        { opacity: 1, transform: 'scale(.7)' },
        { opacity: 0, transform: `translate(${Math.cos(angle) * distance}px, ${Math.sin(angle) * distance}px) scale(.32)` },
      ], 420 + index * 19);
    }
  }

  function charge(run, startPoint, kind, launch) {
    if (run.mode === 'reduced') return;
    const glow = place(`effect-charge charge-${kind}`, startPoint);
    run.animate(glow, [
      { opacity: 0, scale: .65 }, { opacity: .75, scale: 1.16, offset: .72 }, { opacity: 0, scale: 1.26 },
    ], launch + 130);
    if (run.mode === 'full') {
      const shade = place('effect-shade', startPoint);
      run.animate(shade, [{ opacity: 0 }, { opacity: .6, offset: .55 }, { opacity: 0 }], launch + 180);
    }
    return glow;
  }

  function projectile(run, kind, from, to, timing, fist) {
    const startPoint = () => fist ? fist(timing.releaseMs) : anchor(from);
    let origin = startPoint();
    let target = anchor(to);
    let version = layoutVersion;
    let direction = Math.sign(target.x - origin.x);
    const duration = timing.impactMs - timing.releaseMs;
    const reduced = run.mode === 'reduced';
    const stationaryPoint = () => fist ? origin : target;
    const bolt = kind === 'lightning'
      ? sprite(kind, reduced ? stationaryPoint() : origin, to)
      : place('effect-orb', reduced ? stationaryPoint() : origin);
    if (fist) bolt.classList.add('thunder-bolt');
    if (fist && run.mode === 'reduced') bolt.classList.add('thunder-bolt-reduced');
    function orientBolt() {
      bolt.style.setProperty('--direction', String(direction));
      bolt.classList.toggle('thunder-bolt-mirrored', Boolean(fist) && direction < 0);
    }
    orientBolt();
    const speedLines = [];
    if (run.mode === 'full') {
      for (const offset of [-28, 15]) {
        const line = place('effect-speed', { x: origin.x, y: origin.y + offset });
        speedLines.push(line);
        line.style.setProperty('--direction', String(direction));
        run.animate(line, [
          { opacity: 0, transform: 'translateX(0)' },
          { opacity: .62, offset: .32 },
          { opacity: 0, transform: `translateX(${(target.x - origin.x) * .86}px)` },
        ], duration);
      }
    }
    return (elapsed) => {
      if (elapsed >= timing.impactMs) {
        bolt.remove();
        return;
      }
      if (version !== layoutVersion) {
        origin = startPoint();
        target = anchor(to);
        direction = Math.sign(target.x - origin.x);
        orientBolt();
        // 速度線的 Web Animation 使用舊舞台座標，重排後移除該批裝飾。
        for (const line of speedLines.splice(0)) line.remove();
        version = layoutVersion;
      }
      const progress = ((elapsed - timing.releaseMs) / duration) ** 2;
      const point = reduced ? stationaryPoint() : {
        x: origin.x + (target.x - origin.x) * progress,
        y: origin.y + (target.y - origin.y) * progress,
      };
      bolt.style.left = `${point.x}px`;
      bolt.style.top = `${point.y}px`;
    };
  }

  function react(run, side, direction) {
    if (run.mode !== 'full') return;
    const rig = rigs.get(side);
    run.animate(rig, [
      { transform: 'translateX(0)' },
      { transform: `translateX(${direction * 15}px) rotate(${direction * 2}deg)`, offset: .27 },
      { transform: `translateX(${direction * 7}px)`, offset: .5 },
      { transform: `translateX(${direction * 10}px)`, offset: .65 },
      { transform: 'translateX(0)' },
    ], 370);
    run.animate(camera, [
      { transform: 'translateX(0)' }, { transform: `translateX(${direction * 3}px)` },
      { transform: `translateX(${-direction * 2}px)` }, { transform: 'translateX(0)' },
    ], 170);
  }

  function dragonBreath(run, actor, to, timing) {
    const reduced = run.mode === 'reduced';
    const count = reduced ? 1 : run.mode === 'simple' ? 5 : 14;
    let source = actor.anchor(timing.releaseMs);
    let target = anchor(to);
    let version = layoutVersion;
    const flames = Array.from({ length: count },
      () => place('effect-dragon-flame dragon-breath', source));
    return (elapsed) => {
      if (elapsed >= timing.impactMs) {
        for (const flame of flames.splice(0)) flame.remove();
        return;
      }
      if (version !== layoutVersion) {
        source = actor.anchor(timing.releaseMs);
        target = anchor(to);
        version = layoutVersion;
      }
      const progress = (elapsed - timing.releaseMs) / (timing.impactMs - timing.releaseMs);
      flames.forEach((flame, index) => {
        const t = reduced ? 0 : Math.max(0, progress - index * .026);
        const travel = t * t * (3 - 2 * t);
        const arc = Math.sin(t * Math.PI) * Math.min(17, source.width * .08);
        const curl = Math.sin(t * Math.PI) * Math.sin(index * .85 + progress * 15) * index * .33;
        flame.style.left = `${source.x + (target.x - source.x) * travel}px`;
        flame.style.top = `${source.y + (target.y - source.y) * travel - arc + curl}px`;
        flame.style.scale = String(reduced ? .58 : 1 - index / (count * 1.6));
        flame.style.opacity = String(reduced ? .7 : .92 - index / (count * 1.35));
      });
    };
  }

  function renderAttack(run, kind, { from, to, landed, label }, timing, startAt, actor) {
    const origin = actor?.anchor ? actor.anchor(startAt) : anchor(from);
    const direction = Math.sign(anchor(to).x - origin.x);
    let glow;
    let coreGlow;
    if (startAt < timing.releaseMs) {
      announce('攻擊發動！');
      if (!actor?.ownsAttackVisuals) glow = charge(run, origin, kind, timing.releaseMs);
      if (actor?.core && run.mode === 'full') {
        coreGlow = place('effect-dragon-flame', actor.core(startAt));
        run.animate(coreGlow, [{ opacity: 0 }, { opacity: .68, offset: .75 }, { opacity: 0 }], timing.releaseMs + 90);
      }
    }
    if (!actor && startAt < timing.releaseMs && run.mode !== 'reduced') {
      const recoil = run.mode === 'full' ? 9 : 4;
      const lunge = run.mode === 'full' ? 20 : 8;
      run.animate(rigs.get(from), [
        { transform: 'translateX(0)' },
        { transform: `translateX(${-direction * recoil}px)`, offset: .34 },
        { transform: `translateX(${direction * lunge}px)`, offset: .57 },
        { transform: 'translateX(0)' },
      ], timing.releaseMs + 300, 'ease-in-out');
    }
    let flight;
    let contact = false;
    let followShield;
    return (elapsed) => {
      if (elapsed >= timing.durationMs) return;
      actor?.render(elapsed);
      if (glow && actor && elapsed < timing.releaseMs) {
        const point = actor.anchor(elapsed);
        glow.style.left = `${point.x}px`;
        glow.style.top = `${point.y}px`;
      }
      if (coreGlow && elapsed < timing.releaseMs + 90) {
        const point = actor.core(elapsed);
        coreGlow.style.left = `${point.x}px`;
        coreGlow.style.top = `${point.y}px`;
      } else if (coreGlow) {
        coreGlow.remove();
        coreGlow = null;
      }
      if (!actor?.ownsAttackVisuals && elapsed >= timing.releaseMs && elapsed < timing.impactMs) {
        flight ??= actor?.core
          ? dragonBreath(run, actor, to, timing)
          : projectile(run, kind, from, to, timing, actor?.anchor);
      }
      flight?.(elapsed);
      followShield?.(elapsed - timing.impactMs);
      if (contact || elapsed < timing.impactMs) return;
      contact = true;
      const point = anchor(to);
      if (!landed) {
        followShield = shieldContact(run, to, label, timing.durationMs - timing.impactMs);
        return;
      }
      ring(run, point, kind === 'lightning' ? 'electric' : 'ember', 415);
      if (kind === 'impact') {
        const burst = sprite('impact', point, to);
        run.animate(burst, run.mode === 'reduced'
          ? [{ opacity: .82 }, { opacity: 0 }]
          : [{ opacity: 0, scale: .52 }, { opacity: .98, scale: 1, offset: .34 }, { opacity: 0, scale: 1.38 }],
        run.mode === 'reduced' ? 260 : 690);
        ring(run, point, 'quiet', 430);
      }
      particles(run, point, kind === 'lightning' ? 'electric' : 'ember');
      react(run, to, direction);
    };
  }

  function shieldContact(run, side, label, duration) {
    const point = anchor(side);
    const shield = sprite('shield', point, side);
    const full = run.mode === 'full';
    shield.style.width = `${point.width * 1.3}px`;
    run.animate(shield, run.mode === 'reduced'
      ? [{ opacity: .9 }, { opacity: 0 }]
      : [{ opacity: 0, scale: .66 }, { opacity: .95, scale: 1, offset: .22 },
        { opacity: .82, scale: 1.02, offset: .64 }, { opacity: 0, scale: 1.07 }],
    duration - 90);
    ring(run, point, 'shield-glow');
    announce(label);
    let starShown = false;
    let shieldReleased = false;
    return (elapsed) => {
      if (!shieldReleased && elapsed >= duration - 180) {
        shieldReleased = true;
        audio.play('shieldRelease', 'battle');
      }
      if (starShown || elapsed < (full ? 175 : 85)) return;
      starShown = true;
      const target = anchor(side);
      const other = side === 'player' ? 'computer' : 'player';
      target.x += Math.sign(anchor(other).x - target.x) * target.width * .43;
      target.y -= target.width * .23;
      const star = sprite('correct', target, side);
      run.animate(star, run.mode === 'reduced'
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ opacity: .25, scale: .64 }, { opacity: 1, scale: 1.08, offset: .25 },
          { opacity: 1, scale: 1.02, offset: .65 },
          { opacity: 0, scale: 1, transform: 'translateY(-16px)' }],
      full ? 690 : 330);
      particles(run, target, 'star');
      if (full) run.animate(rigs.get(side), [
        { transform: 'translateY(0)' }, { transform: 'translateY(-7px)' }, { transform: 'translateY(0)' },
      ], 420, 'ease-in-out');
    };
  }

  function attack(kind, { from, to, landed, label, wrong = false, onImpact, onComplete }) {
    if (disposed) return;
    timeline.cancel();
    if (disposed) return;
    audio.clearBattle();
    if (disposed) return;
    if (wrong) audio.play('wrong', 'battle');
    if (disposed) return;
    const mode = getMode();
    const timing = getBattleAnimationTiming(mode);
    const art = rigs.get(from).querySelector('.fighter-art');
    const resolvedKind = art.dataset.robotId === 'dragon' ? 'impact' : isThunderArt(art) ? 'lightning' : kind;
    const renderer = (setup, actor) => (elapsed) => {
      const run = start(resolvedKind, mode);
      const dispose = () => {
        try {
          actor?.dispose();
        } finally {
          clearMotion();
        }
      };
      try {
        return { render: setup(run, elapsed, actor), dispose };
      } catch (error) {
        dispose();
        throw error;
      }
    };
    const classic = renderer((run, elapsed) => renderAttack(run, resolvedKind, { from, to, landed, label }, timing, elapsed));
    const dragon = art.dataset.robotId === 'dragon';
    const cosmic = art.dataset.robotId === 'cosmic';
    const rabbit = art.dataset.robotId === 'rabbit';
    const shadow = art.dataset.robotId === 'shadow';
    const angel = art.dataset.robotId === 'angel';
    const titan = art.dataset.robotId === 'titan';
    const cat = art.dataset.robotId === 'cat';
    if (dragon && mode !== 'reduced') prepareDragonArt();
    if (cosmic && mode !== 'reduced') prepareCosmicArt();
    let character;
    let actor;
    if (cat || titan || angel || shadow || rabbit || (cosmic && canRenderCosmic(mode)) || (dragon && canRenderDragon(mode)) || isThunderArt(art)) {
      try {
        // 在共用時鐘啟動前上傳貼圖，避免第一幀跳過蓄力。
        const createActor = cat ? createCatRenderer : titan ? createTitanRenderer : angel ? createAngelRenderer : shadow ? createShadowRenderer : rabbit ? createRabbitRenderer
          : cosmic ? createCosmicRenderer : dragon ? createDragonRenderer : createThunderRenderer;
        actor = createActor({
          art, layer, target: () => anchor(to), mode, timing, getLayoutVersion: () => layoutVersion,
        });
        character = renderer((run, elapsed) => renderAttack(run, resolvedKind,
          { from, to, landed, label }, timing, elapsed, actor), actor);
      } catch (error) {
        warnBattleAnimation('角色專屬動畫準備失敗，沿用通用演出', error);
      }
    }
    const minimal = renderer(() => {
      let contact;
      return (elapsed) => {
        if (!contact && elapsed >= timing.impactMs && elapsed < timing.durationMs) {
          contact = place(landed ? (resolvedKind === 'lightning' ? 'effect-ring effect-electric' : 'effect-ring effect-ember') : 'effect-ring effect-shield-glow', anchor(to));
        }
      };
    });
    if (!disposed) audio.play(`${resolvedKind}Charge`, 'battle');
    if (disposed) {
      // actor 尚未交給 timeline，銷毀時必須由本次建立流程收回。
      try { actor?.dispose(); } catch (error) { warnBattleAnimation('角色專屬動畫清理失敗', error); }
      return;
    }
    timeline.play({
      timing,
      renderers: [...timeline.prepare(character, classic), minimal],
      onRelease: () => audio.play(`${resolvedKind}Launch`, 'battle'),
      onImpact() {
        if (landed) {
          audio.play(`${resolvedKind}Hit`, 'battle');
          audio.play('hurt', 'battle');
        } else {
          audio.play('shield', 'battle');
          audio.play('shieldContact', 'battle');
          audio.play('correct', 'battle');
        }
        onImpact?.();
      },
      onComplete,
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    audio.clearBattle();
    select.removeEventListener('change', changeSetting);
    motion.removeEventListener('change', syncMode);
    resize.disconnect();
    timeline.dispose();
    clearCue();
    anchorMarkers.forEach((marker) => marker.remove());
  }

  try {
    select.addEventListener('change', changeSetting);
    motion.addEventListener('change', syncMode);
    resize.observe(layer);
    syncMode();
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    getMode,
    attack,
    announce,
    clear() {
      if (disposed) return;
      timeline.cancel();
      if (disposed) return;
      clearCue();
      if (!disposed) audio.clearBattle();
    },
    dispose,
  };
}
