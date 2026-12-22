const files = ['orbit', 'pose'].map((name) => `/assets/robots/robot-cosmic-v11-${name}.webp`);
const svgNamespace = 'http://www.w3.org/2000/svg';
let images;
let decoded = false;
const clamp = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function prepareCosmicArt() {
  if (!images) {
    images = files.map((src) => Object.assign(new Image(), { src }));
    void Promise.all(images.map(async (image) => image.decode())).then(
      () => { decoded = true; },
      () => {},
    );
  }
  return images;
}

export function canRenderCosmic(mode) {
  return mode === 'reduced' || (decoded && images.every((image) => image.naturalWidth && image.naturalHeight));
}

export function cosmicFrame(elapsed, timing, mode) {
  const { releaseMs, impactMs, durationMs } = timing;
  const reduced = mode === 'reduced';
  // V11 的 .48–.62 淡入與 1.25–1.43 復位映射到共用時標。
  const turn = elapsed / releaseMs;
  const settle = (elapsed - impactMs) / (durationMs - impactMs);
  return {
    blend: reduced ? 0 : smooth((turn - .48 / .7) / (.14 / .7)) * (1 - smooth((settle - .45) / .18)),
    charge: elapsed < impactMs ? Math.sin(Math.PI * clamp(elapsed / impactMs)) : 0,
    reach: clamp((elapsed - releaseMs) / (impactMs - releaseMs)),
    beamOpacity: reduced || elapsed < releaseMs ? 0 : 1 - smooth((settle - .12) / .31),
  };
}

export function cosmicPlacement(box, mirrored) {
  const height = Math.min(box.height * .9213, box.availableWidth * 1170 / 1125);
  const width = height * 1125 / 1170;
  const left = box.center - width / 2;
  // 側身圖最下方的腳底在第 1140 列，前掌亮邊取原始圖的 (885, 530)。
  const top = box.bottom - height * 1140 / 1170;
  return {
    left, top, width, height,
    palm: { x: left + width * (mirrored ? 1 - 885 / 1125 : 885 / 1125), y: top + height * 530 / 1170 },
  };
}

export function createCosmicRenderer({ art, layer, target, timing, mode, getLayoutVersion }) {
  if (!art.naturalWidth || !canRenderCosmic(mode)) throw new Error('星穹素材尚未就緒');
  const reduced = mode === 'reduced';
  const mirrored = art.dataset.mirrored === 'true';
  const originalOpacity = art.style.opacity;
  const nodes = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    art.style.opacity = originalOpacity;
    for (const node of nodes.splice(0)) node.remove();
  }
  function svg(tag, className, parent) {
    const node = document.createElementNS(svgNamespace, tag);
    node.setAttribute('class', className);
    parent.append(node);
    return node;
  }
  function place(node, x, y, width, height) {
    Object.assign(node.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
  }
  try {
    let orbit, pose;
    if (!reduced) {
      [orbit, pose] = images.map((image, index) => {
        const node = image.cloneNode();
        node.className = index ? 'cosmic-art cosmic-pose' : 'cosmic-art cosmic-orbit';
        node.alt = '';
        node.style.scale = mirrored ? '-1 1' : '1 1';
        nodes.push(node);
        art.parentElement.insertBefore(node, art);
        return node;
      });
    }
    const fx = svg('svg', 'cosmic-effects', layer);
    nodes.push(fx);
    fx.setAttribute('aria-hidden', 'true');
    const glow = svg('circle', 'cosmic-charge', fx);
    const ray = reduced ? null : svg('g', 'cosmic-ray', fx);
    const lines = ray ? ['halo', 'light', 'core'].map((name) => svg('line', `cosmic-ray-${name}`, ray)) : [];
    const rings = ray ? Array.from({ length: mode === 'simple' ? 2 : 6 }, () => svg('ellipse', 'cosmic-ray-ring', ray)) : [];
    let layout, version, viewportWidth, viewportHeight;
    function measure() {
      const nextVersion = getLayoutVersion();
      // RAF 可能早於 ResizeObserver；同步確認 viewport 與舞台實際尺寸。
      const nextWidth = window.innerWidth;
      const nextHeight = window.innerHeight;
      const stage = layer.getBoundingClientRect();
      if (layout && version === nextVersion && viewportWidth === nextWidth && viewportHeight === nextHeight
          && layout.stage.width === stage.width && layout.stage.height === stage.height) return layout;
      const stance = art.parentElement.getBoundingClientRect();
      const availableWidth = art.clientWidth;
      const bottom = art.clientHeight;
      const height = Math.min(bottom, availableWidth * art.naturalHeight / art.naturalWidth);
      const width = height * art.naturalWidth / art.naturalHeight;
      const center = availableWidth / 2;
      const side = cosmicPlacement({ center, bottom, height, availableWidth }, mirrored);
      // 待機圖右拳亮邊 (540, 290)，只用於原始立繪的定點提示。
      const idlePalm = { x: center + width * ((mirrored ? 1 - 540 / 702 : 540 / 702) - .5),
        y: bottom - height * (1 - 290 / 768) };
      layout = { stance, stage, height, width, center, bottom, side, idlePalm };
      version = nextVersion;
      viewportWidth = nextWidth;
      viewportHeight = nextHeight;
      return layout;
    }
    return {
      ownsAttackVisuals: true,
      render(elapsed) {
        const frame = cosmicFrame(elapsed, timing, mode);
        const { stance, stage, height, width, center, bottom, side, idlePalm } = measure();
        if (pose) {
          place(orbit, center - width / 2, bottom - height, width, height);
          place(pose, side.left, side.top, side.width, side.height);
          pose.style.opacity = orbit.style.opacity = frame.blend;
          art.style.opacity = 1 - frame.blend;
        }
        const palm = reduced ? idlePalm : side.palm;
        const origin = { x: stance.left - stage.left + palm.x, y: stance.top - stage.top + palm.y };
        const chargeX = stance.left - stage.left + idlePalm.x + (palm.x - idlePalm.x) * frame.blend;
        const chargeY = stance.top - stage.top + idlePalm.y + (palm.y - idlePalm.y) * frame.blend;
        glow.setAttribute('cx', chargeX);
        glow.setAttribute('cy', chargeY);
        glow.setAttribute('r', reduced ? 10 : Math.max(8, width * (.06 + frame.charge * .095)));
        glow.style.opacity = (reduced ? .48 : .54) * frame.charge;
        if (!ray) return;
        ray.style.opacity = frame.beamOpacity;
        if (!frame.beamOpacity) return;
        const end = target();
        const dx = end.x - origin.x, dy = end.y - origin.y;
        const length = Math.hypot(dx, dy) * frame.reach;
        const angle = Math.atan2(dy, dx) * 180 / Math.PI;
        ray.setAttribute('transform', `translate(${origin.x} ${origin.y}) rotate(${angle})`);
        const scale = Math.min(1, width / 180);
        lines.forEach((line, index) => {
          line.setAttribute('x2', length);
          line.style.strokeWidth = `${[40, 22, 8][index] * scale}px`;
        });
        rings.forEach((ring, index) => {
          const progress = (index / rings.length + (elapsed - timing.releaseMs) / 500) % 1;
          ring.setAttribute('cx', length * progress);
          ring.setAttribute('rx', 9 * scale);
          ring.setAttribute('ry', (22 + 8 * Math.sin(progress * 6)) * scale);
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
