const layerFiles = ['body', 'head'].map((part) => `/assets/robots/robot-dragon-${part}.webp`);
let images;
let layersDecoded = false;
const clamp = (value) => Math.min(1, Math.max(0, value));
const smooth = (value) => value * value * (3 - 2 * value);
const percent = (value, size) => `${value / size * 100}%`;
const width = 300;
const height = width * 1156 / 1360;
const headHeight = 136 * 1199 / 1312;
const degrees = Math.PI / 180;

export function prepareDragonArt() {
  if (!images) {
    images = layerFiles.map((src) => Object.assign(new Image(), { src }));
    // 只更新素材狀態。網路或解碼失敗時，本頁後續演出沿用通用版本。
    void Promise.all(images.map(async (image) => image.decode())).then(
      () => { layersDecoded = true; },
      () => {},
    );
  }
  return images;
}

export function canRenderDragon(mode) {
  return mode === 'reduced' || (layersDecoded && images.every((image) => image.naturalWidth && image.naturalHeight));
}

export function dragonPose(elapsed, timing, mode) {
  const strength = mode === 'reduced' ? 0 : mode === 'simple' ? .58 : 1;
  const charge = clamp(elapsed / timing.releaseMs);
  const thrust = clamp((charge - 580 / 660) / (80 / 660)) ** 2.5;
  const recovery = smooth(clamp((elapsed - timing.impactMs - 75 * strength) /
    (timing.durationMs - timing.impactMs - 75 * strength)));
  const launch = thrust * (1 - recovery) * strength;
  const dip = smooth(clamp(charge * 660 / 580)) * (1 - thrust) * strength;
  return {
    x: 7 * dip - 19 * launch, y: 10 * dip - 2 * launch,
    lean: 4 * launch - 3 * dip,
    headAngle: 10 * launch - 13 * dip, headShift: -5 * launch + 2 * dip,
  };
}

function rotate(point, pivot, angle) {
  const [x, y] = point.map((value, index) => value - pivot[index]);
  const radians = angle * degrees;
  return [pivot[0] + x * Math.cos(radians) - y * Math.sin(radians),
    pivot[1] + x * Math.sin(radians) + y * Math.cos(radians)];
}

export function dragonPoint(pose, box, mirrored, core = false) {
  // 原型各座標以 300 px 身體寬度為基準。嘴部先繞頸軸，再套用身體姿態。
  const local = core ? [69, 142] :
    rotate([22.5 + pose.headShift, 85], [55, 92], pose.headAngle)
      .map((value, index) => value + [19, 7][index]);
  const [x, y] = rotate(local, [150, height * .98], pose.lean);
  const scale = box.width / width;
  return {
    x: box.x + (mirrored ? width - x - pose.x : x + pose.x) * scale,
    y: box.y + (y + pose.y) * scale,
    width: box.width,
  };
}

export function createDragonRenderer({ art, layer, timing, mode, getLayoutVersion }) {
  if (!art.naturalWidth || !art.naturalHeight) throw new Error('赤龍原始立繪尚未就緒');
  const originalVisibility = art.style.visibility;
  const mirrored = art.dataset.mirrored === 'true';
  let root, rig, head;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      root?.remove();
    } finally {
      art.style.visibility = originalVisibility;
    }
  }
  try {
    if (mode !== 'reduced') {
      if (!canRenderDragon(mode)) throw new Error('赤龍分層素材尚未就緒');
      const [body, headImage] = images;
      root = document.createElement('div');
      root.className = 'dragon-layered-art';
      root.setAttribute('aria-hidden', 'true');
      root.style.scale = mirrored ? '-1 1' : '1 1';
      rig = document.createElement('div');
      rig.className = 'dragon-pose';
      const neck = body.cloneNode();
      neck.className = 'dragon-neck-guard';
      const torso = body.cloneNode();
      torso.className = 'dragon-torso';
      head = headImage.cloneNode();
      head.className = 'dragon-head';
      Object.assign(head.style, {
        left: percent(19, width), top: percent(7, height), width: percent(136, width),
        transformOrigin: `${percent(55, 136)} ${percent(92, headHeight)}`,
      });
      rig.append(torso, head, neck);
      root.append(rig);
      art.after(root);
    }
    let layout, version;
    function measure() {
      const nextVersion = getLayoutVersion();
      if (layout && version === nextVersion) return layout;
      const stance = art.parentElement.getBoundingClientRect();
      const bounds = layer.getBoundingClientRect();
      const drawWidth = Math.min(art.clientWidth, art.clientHeight * width / height);
      const drawHeight = drawWidth * height / width;
      const left = (art.clientWidth - drawWidth) / 2;
      const top = art.clientHeight - drawHeight;
      version = nextVersion;
      layout = { left, top, x: stance.left - bounds.left + left, y: stance.top - bounds.top + top, width: drawWidth };
      return layout;
    }
    const point = (elapsed, core) => dragonPoint(dragonPose(elapsed, timing, mode), measure(), mirrored, core);
    return {
      render(elapsed) {
        if (!root || elapsed === 0) return;
        const box = measure();
        const pose = dragonPose(elapsed, timing, mode);
        Object.assign(root.style, {
          left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, aspectRatio: `${width} / ${height}`,
        });
        rig.style.transform = `translate(${percent(pose.x, width)}, ${percent(pose.y, height)}) rotate(${pose.lean}deg)`;
        head.style.transform = `rotate(${pose.headAngle}deg) translateX(${percent(pose.headShift, 136)})`;
        root.style.visibility = 'visible';
        art.style.visibility = 'hidden';
      },
      anchor: (elapsed) => point(elapsed, false),
      core: (elapsed) => point(elapsed, true),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
