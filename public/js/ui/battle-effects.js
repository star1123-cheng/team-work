import { ART_PATH } from './art.js';
import { getRobotEffectAnchor } from './robot-catalog.js';
import { audio } from './audio-manager.js';
import { getEffectMode, getEffectSetting, setEffectSetting } from './effect-preferences.js';

const effectFiles = {
  lightning: 'vfx-lightning.webp',
  impact: 'vfx-impact.webp',
  shield: 'vfx-shield.webp',
  correct: 'vfx-correct.webp',
};
const attackTiming = {
  full: { launch: 370, contact: 750, lightningEnd: 1680, impactEnd: 1780 },
  simple: { launch: 150, contact: 390, lightningEnd: 820, impactEnd: 900 },
  reduced: { launch: 80, contact: 240, lightningEnd: 500, impactEnd: 560 },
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
export function createBattleEffects(stage, { select, note }) {
  const layer = stage.querySelector('.battle-effects');
  const camera = stage.querySelector('.battle-camera');
  const cue = stage.querySelector('.battle-cue');
  if (!layer || !cue || !select || !note) throw new Error('競技場特效介面不完整');
  const rigs = new Map([...stage.querySelectorAll('[data-fighter]')]
    .map((fighter) => [fighter.dataset.fighter, fighter.querySelector('.fighter-rig')]));
  prepareBattleEffects();

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const getMode = getEffectMode;
  let sequence;
  let cueAnimation;
  let cueTimer;

  function clearCue() {
    cueAnimation?.cancel();
    clearTimeout(cueTimer);
    cue.hidden = true;
  }

  function announce(text) {
    clearCue();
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
    for (const timer of sequence.timers) clearTimeout(timer);
    for (const animation of sequence.animations) animation.cancel();
    sequence = undefined;
    layer.replaceChildren();
    delete stage.dataset.playing;
  }

  function start(kind, { onImpact, onComplete } = {}) {
    if (sequence) audio.clearBattle();
    clearMotion();
    stage.dataset.playing = kind;
    const timers = new Set();
    const animations = new Set();
    let impacted = false;
    const run = {
      timers,
      animations,
      mode: getMode(),
      at(delay, callback) {
        const timer = setTimeout(() => {
          timers.delete(timer);
          if (sequence === run) callback();
        }, delay);
        timers.add(timer);
      },
      animate(element, frames, duration, easing = 'ease-out') {
        animations.add(element.animate(frames, { duration, easing, fill: 'both' }));
      },
      impact() {
        if (impacted || sequence !== run) return;
        impacted = true;
        onImpact?.();
      },
      finish() {
        if (sequence !== run) return;
        run.impact();
        clearMotion();
        onComplete?.();
      },
    };
    sequence = run;
    return run;
  }

  function syncMode() {
    const mode = getMode();
    select.value = getEffectSetting();
    stage.dataset.effectMode = mode;
    note.textContent = mode === 'reduced' ? '已依系統設定減少動態效果。' : '';
    note.classList.toggle('visually-hidden', mode !== 'reduced');
    clearCue();
    if (sequence && mode !== sequence.mode) sequence.finish();
  }

  function changeSetting() {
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
    const element = file ? warmedArt.get(file) : document.createElement('span');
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
  }

  function projectile(run, kind, from, to, timing) {
    const origin = anchor(from);
    const target = anchor(to);
    const direction = Math.sign(target.x - origin.x);
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const duration = timing.contact - timing.launch;
    const bolt = kind === 'lightning'
      ? sprite(kind, run.mode === 'reduced' ? target : origin, to)
      : place('effect-orb', run.mode === 'reduced' ? target : origin);
    bolt.style.setProperty('--direction', String(direction));
    const reduced = run.mode === 'reduced';
    const final = reduced ? 'none' : `translate(${dx}px, ${dy}px) scale(.9)`;
    run.animate(bolt, [
      { opacity: .83, transform: reduced ? 'none' : 'scale(.76)' },
      { opacity: 1, offset: .65 },
      { opacity: .72, transform: final },
    ], duration, 'ease-in');
    run.at(duration + 35, () => bolt.remove());

    if (run.mode === 'full') {
      for (const offset of [-28, 15]) {
        const line = place('effect-speed', { x: origin.x, y: origin.y + offset });
        line.style.setProperty('--direction', String(direction));
        run.animate(line, [
          { opacity: 0, transform: 'translateX(0)' },
          { opacity: .62, offset: .32 },
          { opacity: 0, transform: `translateX(${dx * .86}px)` },
        ], duration);
      }
    }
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

  function attack(kind, { from, to, landed = false, onImpact, onComplete }) {
    const run = start(kind, { onImpact, onComplete });
    audio.play(`${kind}Charge`, 'battle');
    const timing = attackTiming[run.mode];
    const origin = anchor(from);
    const direction = Math.sign(anchor(to).x - origin.x);
    announce('攻擊發動！');
    charge(run, origin, kind, timing.launch);
    if (run.mode !== 'reduced') {
      const recoil = run.mode === 'full' ? 9 : 4;
      const lunge = run.mode === 'full' ? 20 : 8;
      run.animate(rigs.get(from), [
        { transform: 'translateX(0)' },
        { transform: `translateX(${-direction * recoil}px)`, offset: .34 },
        { transform: `translateX(${direction * lunge}px)`, offset: .57 },
        { transform: 'translateX(0)' },
      ], timing.launch + 300, 'ease-in-out');
    }
    run.at(timing.launch, () => {
      audio.play(`${kind}Launch`, 'battle');
      projectile(run, kind, from, to, timing);
    });
    run.at(timing.contact, () => {
      run.impact();
      const point = anchor(to);
      ring(run, point, kind === 'lightning' ? 'electric' : 'ember', 415);
      if (!landed) return;
      audio.play(`${kind}Hit`, 'battle');
      audio.play('hurt', 'battle');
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
    });
    run.at(kind === 'lightning' ? timing.lightningEnd : timing.impactEnd, run.finish);
  }

  function defend(side, { onComplete, label = '答對了！' } = {}) {
    const run = start('defend', { onComplete });
    audio.play('shield', 'battle');
    const point = anchor(side);
    const shield = sprite('shield', point, side);
    const full = run.mode === 'full';
    const duration = full ? 1260 : run.mode === 'simple' ? 730 : 510;
    shield.style.width = `${point.width * 1.3}px`;
    run.animate(shield, run.mode === 'reduced'
      ? [{ opacity: .9 }, { opacity: 0 }]
      : [{ opacity: 0, scale: .66 }, { opacity: .95, scale: 1, offset: .22 },
        { opacity: .82, scale: 1.02, offset: .64 }, { opacity: 0, scale: 1.07 }],
    duration - 90);
    run.at(full ? 220 : 100, () => {
      audio.play('shieldContact', 'battle');
      ring(run, anchor(side), 'shield-glow');
    });
    run.at(full ? 370 : 160, () => {
      announce(label);
      audio.play('correct', 'battle');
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
    });
    run.at(duration - 250, () => audio.play('shieldRelease', 'battle'));
    run.at(duration, run.finish);
  }

  function dispose() {
    select.removeEventListener('change', changeSetting);
    motion.removeEventListener('change', syncMode);
    clearMotion();
    clearCue();
    audio.clearBattle();
    anchorMarkers.forEach((marker) => marker.remove());
  }

  try {
    select.addEventListener('change', changeSetting);
    motion.addEventListener('change', syncMode);
    syncMode();
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    getMode,
    attack,
    defend,
    announce,
    clear() {
      clearMotion();
      clearCue();
      audio.clearBattle();
    },
    dispose,
  };
}
