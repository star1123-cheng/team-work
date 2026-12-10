import { audio } from './audio-manager.js';
import { getEffectMode } from './effect-preferences.js';

const revealDuration = { 1: 840, 2: 1060, 3: 1350 };

export function createSkillMotion(scope) {
  let current;

  function clearVisuals() {
    if (current) {
      for (const animation of current.animations) animation.cancel();
      for (const node of current.nodes) node.remove();
      delete current.card.dataset.skillMotion;
      current = undefined;
    }
  }

  function clear() {
    clearVisuals();
    audio.clearCueScope(scope);
  }

  function play(card, kind) {
    if (current?.card === card && current.kind === kind) return;
    clear();
    const mode = getEffectMode();
    const tier = Number(card.dataset.difficulty);
    const run = { card, kind, animations: [], nodes: [] };
    current = run;
    card.dataset.skillMotion = kind;
    const cue = kind === 'select' ? 'skill'
      : kind === 'launch' ? 'skillLaunch' : tier === 3 ? 'skillRewardRare' : 'skillReward';
    audio.play(cue, scope);

    const reduced = mode === 'reduced';
    const full = mode === 'full';
    const duration = reduced ? 200 : kind === 'select' ? 280
      : kind === 'launch' ? (full ? 640 : 500)
        : full ? (revealDuration[tier] ?? 840) : 800;
    const frames = reduced ? [{ opacity: .82 }, { opacity: 1 }]
      : kind === 'select' ? [{ scale: 1 }, { scale: 1.035, offset: .4 }, { scale: 1 }]
        : kind === 'launch' ? [{ scale: 1, translate: '0 0' },
          { scale: 1.046, translate: '0 -5px', offset: .27 }, { scale: 1, translate: '0 0' }]
          : [{ transform: 'perspective(720px) rotateY(75deg)', opacity: .42 },
            { transform: 'perspective(720px) rotateY(-7deg)', opacity: 1, offset: .48 },
            { transform: 'perspective(720px) rotateY(0deg)', opacity: 1 }];
    const animate = (target, keyframes, time = duration) => {
      if (typeof target?.animate !== 'function') return;
      run.animations.push(target.animate(keyframes, { duration: time, easing: 'ease-out' }));
    };
    const decoration = (className) => {
      const node = document.createElement('span');
      node.className = className;
      node.setAttribute('aria-hidden', 'true');
      card.append(node);
      run.nodes.push(node);
      return node;
    };

    animate(card, frames);
    if (!reduced) {
      const edge = decoration('skill-motion-edge');
      animate(edge, [{ opacity: 0, scale: .95 },
        { opacity: .78, scale: 1, offset: .32 },
        { opacity: 0, scale: kind === 'reward' && tier === 3 ? 1.11 : 1.025 }]);
      if (kind === 'select') {
        const line = document.createElement('span');
        line.className = 'skill-motion-line';
        edge.append(line);
        animate(line, [{ opacity: 0, translate: '-110% 0' },
          { opacity: 1, offset: .35 }, { opacity: 0, translate: '240% 0' }]);
      } else {
        animate(card.querySelector('.skill-totem'), [
          { scale: 1, opacity: .78, filter: 'brightness(1)' },
          { scale: 1.09, opacity: 1, filter: 'brightness(1.3)', offset: .38 },
          { scale: 1, opacity: 1, filter: 'brightness(1)' },
        ]);
      }
      if (full && kind === 'reward' && tier >= 2) {
        const count = tier === 3 ? 8 : 4;
        for (let index = 0; index < count; index += 1) {
          const spark = decoration('skill-motion-spark');
          const angle = index * 2 * Math.PI / count;
          const x = Math.cos(angle) * (tier === 3 ? 105 : 70);
          const y = Math.sin(angle) * 55;
          animate(spark, [{ opacity: 0, translate: '0 0' },
            { opacity: 1, offset: .38 }, { opacity: 0, translate: `${x}px ${y}px` }]);
        }
      }
    }

    void Promise.allSettled(run.animations.map((animation) => animation.finished)).then(() => {
      if (current === run) clearVisuals();
    });
  }

  return { play, clear };
}
