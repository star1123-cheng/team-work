import { warnBattleAnimation } from './battle-animation.js';

const width = 768, height = 723, pad = 128;
const foot = [100, 669];
const radians = Math.PI / 180;
const keys = [
  [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [350, -12, 0, -6, 1.03, .94, -12, 8, -9, -8, 8],
  [650, 100, -95, -10, 1, 1, 20, -12, 9, 12, -10],
  [850, 145, -82, -12, 1, 1, 48, -16, 12, 9, -16],
  [1050, 110, -55, 4, 1, 1, 20, -8, -5, -6, 8],
  [1450, 0, 0, 0, 1.02, .96, -8, 5, 5, 6, -5],
  [1800, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
];
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function rabbitPose(elapsed, timing, mode) {
  const stops = [[0, 0], [timing.releaseMs, 780], [timing.impactMs, 1000], [timing.durationMs, 1800]];
  const end = stops.findIndex(([ms], index) => index > 0 && elapsed <= ms);
  const [a, b] = end < 0 ? stops.slice(-2) : stops.slice(end - 1, end + 1);
  const originalTime = a[1] + (b[1] - a[1]) * clamp((elapsed - a[0]) / (b[0] - a[0]));
  const index = keys.findIndex(([ms], i) => i > 0 && originalTime <= ms);
  const previous = keys[index - 1], next = keys[index];
  const t = smooth((originalTime - previous[0]) / (next[0] - previous[0]));
  const strength = mode === 'simple' ? .58 : 1;
  const [x, y, tilt, sx, sy, ...angles] = previous.slice(1).map((value, i) => value + (next[i + 1] - value) * t);
  if (mode === 'reduced') return { x: 0, y: 0, tilt: 0, sx: 1, sy: 1, joints: [0, 0, 0, 0, 0] };
  return { x: x * strength, y: y * strength, tilt: tilt * strength * radians,
    sx: 1 + (sx - 1) * strength, sy: 1 + (sy - 1) * strength, joints: angles.map((angle) => angle * strength) };
}

export function rabbitWarp(x, y, joints, output, offset) {
  let dx = 0, dy = 0;
  function rotate(px, py, angle, weight) {
    if (!weight || !angle) return;
    const a = angle * radians, u = x - px, v = y - py;
    dx += weight * (u * Math.cos(a) - v * Math.sin(a) - u);
    dy += weight * (u * Math.sin(a) + v * Math.cos(a) - v);
  }
  // 小步旋轉時重新取樣權重，讓腳和裝甲邊界一起轉動，避免插值把三角形拉過接縫。
  if (joints[0] && x < 335 && y > 475) {
    let u = x - 245, v = y - 510;
    for (let step = 0; step < 8; step += 1) {
      const weight = smooth((v + 35) / 125) * smooth((90 - u) / 100) * smooth((u + 345) / 145);
      const angle = joints[0] * radians * weight / 8;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      [u, v] = [u * cos - v * sin, u * sin + v * cos];
    }
    dx += u + 245 - x;
    dy += v + 510 - y;
  }
  if (joints[1] && x > 340 && y > 555) {
    let u = x - 405, v = y - 535;
    for (let step = 0; step < 8; step += 1) {
      const weight = smooth((v - 20) / 65) * smooth((u + 65) / 95);
      const angle = joints[1] * radians * weight / 8;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      [u, v] = [u * cos - v * sin, u * sin + v * cos];
    }
    dx += u + 405 - x;
    dy += v + 535 - y;
  }
  rotate(235, 205, joints[2], smooth((225 - y) / 100) * smooth((350 - x) / 65));
  rotate(375, 210, joints[3], smooth((245 - y) / 100) * smooth((x - 340) / 75));
  if (joints[4] && x > 450 && y > 255 && y < 450) {
    let u = x - 425, v = y - 365;
    for (let step = 0; step < 8; step += 1) {
      const weight = smooth((u - 25) / 120) * smooth((v + 110) / 40) * smooth((85 - v) / 35);
      const angle = joints[4] * radians * weight / 8;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const wave = weight * joints[4] * .8 * Math.sin((u - 25) / 90) / 8;
      [u, v] = [u * cos - v * sin, u * sin + v * cos + wave];
    }
    dx += u + 425 - x;
    dy += v + 365 - y;
  }
  output[offset] = x + dx;
  output[offset + 1] = y + dy;
}

export function rabbitTranslation(pose, box, gap, direction) {
  const scale = box.width / width;
  const x = direction * (pose.x > 0 ? Math.min(pose.x * box.width / 260, gap) : pose.x * box.width / 260);
  const jump = -pose.y * box.width / 260;
  if (box.ceiling === undefined) return { x, y: -jump || 0 };
  let headTop = Infinity, headLeft = Infinity, headRight = -Infinity;
  const warped = [];
  const angle = direction * pose.tilt;
  // 兩耳的不透明輪廓頂端及外緣取樣，與腳部共用姿態與鏡像。
  for (const [u, v] of [[345, 0], [290, 25], [195, 150], [350, 200], [490, 47], [632, 28], [662, 60], [570, 171]]) {
    rabbitWarp(u, v, pose.joints, warped, 0);
    const px = (warped[0] - width / 2) * -direction * pose.sx * scale;
    const py = (warped[1] - height) * pose.sy * scale;
    const screenX = box.x + box.width / 2 + x + px * Math.cos(angle) - py * Math.sin(angle);
    headLeft = Math.min(headLeft, screenX);
    headRight = Math.max(headRight, screenX);
    headTop = Math.min(headTop, box.y + height * scale + px * Math.sin(angle) + py * Math.cos(angle));
  }
  let ceiling = box.ceiling;
  if (box.cue) {
    const overlap = Math.min(headRight - box.cue.left, box.cue.right - headLeft);
    const proximity = smooth((overlap + box.width * .08) / (box.width * .08));
    ceiling += Math.max(0, box.cue.bottom - ceiling) * proximity;
  }
  const available = headTop - ceiling - box.width * .018;
  if (jump <= 0 || available <= 0) {
    // 窄版提示可能已蓋住原地旋轉後的耳朵，留出向下修正空間，落地時逐步解除。
    const correction = Math.max(0, -available) * smooth(Math.abs(pose.tilt) * 8);
    return { x, y: Math.max(-jump, correction) };
  }
  // 接近上限時平滑減速。沒有足夠空間時保留原地踢腿。
  const easing = Math.min(available, box.width * .08);
  const softStart = available - easing;
  const lift = jump <= softStart || !easing ? Math.min(jump, available)
    : softStart + easing * (1 - Math.exp(-(jump - softStart) / easing));
  return {
    x, y: -lift || 0,
  };
}

export function rabbitFootPoint(pose, box, direction, gap, step = 12) {
  const left = Math.floor(foot[0] / step) * step;
  const top = Math.floor(foot[1] / step) * step;
  let u = (foot[0] - left) / step, v = (foot[1] - top) / step;
  const triangle = [[left, top], [left + step, top], [left, top + step]];
  if (u + v > 1) {
    triangle[0] = [left + step, top + step];
    [u, v] = [1 - v, 1 - u];
  }
  const vertices = [];
  triangle.forEach(([x, y], i) => rabbitWarp(x, y, pose.joints, vertices, i * 2));
  const point = [0, 1].map((i) => vertices[i] * (1 - u - v) + vertices[i + 2] * u + vertices[i + 4] * v);
  const scale = box.width / width;
  const offset = rabbitTranslation(pose, box, gap, direction);
  const x = (point[0] - width / 2) * -direction * pose.sx * scale;
  const y = (point[1] - height) * pose.sy * scale;
  const angle = pose.tilt * direction;
  return {
    x: box.x + box.width / 2 + offset.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: box.y + height * scale + offset.y + x * Math.sin(angle) + y * Math.cos(angle),
    width: box.width,
  };
}

function createMesh(gl, art, step) {
  const cleanups = [];
  const dispose = () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        warnBattleAnimation('幻月星兔 WebGL 資源清理失敗', error);
      }
    }
  };
  function allocate(resource, remove) {
    if (!resource) throw new Error('幻月星兔網格資源建立失敗');
    cleanups.push(() => remove.call(gl, resource));
    return resource;
  }
  function shader(type, source) {
    const value = allocate(gl.createShader(type), gl.deleteShader);
    gl.shaderSource(value, source);
    gl.compileShader(value);
    if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(value));
    return value;
  }

  try {
    const program = allocate(gl.createProgram(), gl.deleteProgram);
    gl.attachShader(program, shader(gl.VERTEX_SHADER,
      'attribute vec2 p; attribute vec2 uv; varying vec2 tex; void main(){gl_Position=vec4(p,0.,1.); tex=uv;}'));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER,
      'precision mediump float; varying vec2 tex; uniform sampler2D image; void main(){gl_FragColor=texture2D(image,tex);}'));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const coordinates = [], indices = [];
    const columns = Math.ceil(width / step) + 1, rows = Math.ceil(height / step) + 1;
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        coordinates.push(Math.min(width, column * step), Math.min(height, row * step));
        if (row === rows - 1 || column === columns - 1) continue;
        const a = row * columns + column, b = a + 1, c = a + columns, d = c + 1;
        indices.push(a, b, c, c, b, d);
      }
    }
    const elements = allocate(gl.createBuffer(), gl.deleteBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    const pixels = new Float32Array(coordinates.length);
    const positions = allocate(gl.createBuffer(), gl.deleteBuffer);
    const uv = allocate(gl.createBuffer(), gl.deleteBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, uv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(coordinates.map((value, i) => value / (i % 2 ? height : width))), gl.STATIC_DRAW);
    const texAttribute = gl.getAttribLocation(program, 'uv');
    gl.enableVertexAttribArray(texAttribute);
    gl.vertexAttribPointer(texAttribute, 2, gl.FLOAT, false, 0, 0);
    const positionAttribute = gl.getAttribLocation(program, 'p');
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.enableVertexAttribArray(positionAttribute);
    gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);
    const texture = allocate(gl.createTexture(), gl.deleteTexture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('幻月星兔貼圖載入失敗');
    return {
      draw(joints) {
        if (gl.isContextLost()) throw new Error('幻月星兔 WebGL 繪圖內容已中斷');
        for (let i = 0; i < coordinates.length; i += 2) {
          rabbitWarp(coordinates[i], coordinates[i + 1], joints, pixels, i);
          pixels[i] = (pixels[i] + pad) * 2 / (width + 2 * pad) - 1;
          pixels[i + 1] = 1 - (pixels[i + 1] + pad) * 2 / (height + 2 * pad);
        }
        gl.bufferData(gl.ARRAY_BUFFER, pixels, gl.DYNAMIC_DRAW);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawElements(gl.TRIANGLES, indices.length, gl.UNSIGNED_SHORT, 0);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function createRabbitRenderer({ art, layer, target, mode, timing, getLayoutVersion }) {
  if (art.naturalWidth !== width || art.naturalHeight !== height) throw new Error('幻月星兔立繪尺寸不符 V3');
  const reduced = mode === 'reduced';
  const direction = art.dataset.mirrored === 'true' ? 1 : -1;
  const visibility = art.style.visibility;
  const canvas = reduced ? null : document.createElement('canvas');
  let gl, mesh, moon, layout, version;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    art.style.visibility = visibility;
    for (const cleanup of [() => moon?.remove(), () => canvas?.remove(), () => mesh?.dispose(),
      () => gl?.getExtension('WEBGL_lose_context')?.loseContext()]) {
      try { cleanup(); } catch (error) { warnBattleAnimation('幻月星兔演出清理失敗', error); }
    }
  }
  try {
    if (canvas) {
      canvas.className = 'rabbit-mesh';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = mode === 'full' ? width + 2 * pad : (width + 2 * pad) / 2;
      canvas.height = mode === 'full' ? height + 2 * pad : Math.ceil((height + 2 * pad) / 2);
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('瀏覽器無法使用幻月星兔 WebGL 網格');
      mesh = createMesh(gl, art, mode === 'full' ? 12 : 24);
      mesh.draw([0, 0, 0, 0, 0]);
      art.after(canvas);
    }
    const namespace = 'http://www.w3.org/2000/svg';
    moon = document.createElementNS(namespace, 'svg');
    moon.setAttribute('class', 'rabbit-moon');
    moon.setAttribute('aria-hidden', 'true');
    moon.setAttribute('viewBox', '-50 -50 100 100');
    const shape = document.createElementNS(namespace, reduced ? 'circle' : 'path');
    if (reduced) shape.setAttribute('r', '12');
    else shape.setAttribute('d', 'M-35 -45 Q65 0 -35 45 Q22 0 -35 -45Z');
    moon.append(shape);
    layer.append(moon);

    function measure() {
      const nextVersion = getLayoutVersion();
      if (layout && version === nextVersion) return layout;
      const stance = art.parentElement.getBoundingClientRect();
      const stage = layer.getBoundingClientRect();
      const scale = Math.min(art.clientWidth / width, art.clientHeight / height);
      const left = (art.clientWidth - width * scale) / 2;
      const top = art.clientHeight - height * scale;
      const grid = layer.closest('.battle-grid');
      const hud = grid.parentElement.querySelector('.battle-hud');
      const cue = grid.querySelector('.battle-cue');
      const cueBounds = cue && !cue.hidden ? cue.getBoundingClientRect() : null;
      const box = {
        x: stance.left - stage.left + left, y: stance.top - stage.top + top, width: width * scale,
        ceiling: Math.max(0, (hud?.getBoundingClientRect().bottom ?? stage.top) - stage.top),
        cue: cueBounds ? { left: cueBounds.left - stage.left, right: cueBounds.right - stage.left,
          bottom: cueBounds.bottom - stage.top } : null,
      };
      const end = target();
      const gap = Math.max(0, Math.abs(end.x - box.x - box.width / 2) - box.width * .75);
      if (canvas) Object.assign(canvas.style, {
        left: `${left - pad * scale}px`, top: `${top - pad * scale}px`,
        width: `${(width + 2 * pad) * scale}px`, height: `${(height + 2 * pad) * scale}px`,
        transformOrigin: `50% ${(height + pad) * scale}px`,
      });
      version = nextVersion;
      layout = { box, end, gap, scale };
      return layout;
    }

    return {
      ownsAttackVisuals: true,
      render(elapsed) {
        const { box, end, gap, scale } = measure();
        const pose = rabbitPose(elapsed, timing, mode);
        if (canvas && elapsed > 0 && elapsed < timing.durationMs) {
          const offset = rabbitTranslation(pose, box, gap, direction);
          mesh.draw(pose.joints);
          canvas.style.transform = `translate(${offset.x}px, ${offset.y}px) rotate(${direction * pose.tilt}rad) scale(${-direction * pose.sx}, ${pose.sy})`;
          canvas.style.visibility = 'visible';
          art.style.visibility = 'hidden';
        }
        const { releaseMs, impactMs } = timing;
        if ((!reduced && elapsed < releaseMs) || elapsed >= impactMs) {
          moon.style.opacity = '0';
          return;
        }
        const anchorPose = reduced ? pose : rabbitPose(releaseMs, timing, mode);
        const origin = rabbitFootPoint(anchorPose, box, direction, gap, mode === 'simple' ? 24 : 12);
        const progress = reduced ? 0 : clamp((elapsed - releaseMs) / (impactMs - releaseMs));
        moon.style.left = `${origin.x + (end.x - origin.x) * progress}px`;
        moon.style.top = `${origin.y + (end.y - origin.y) * progress}px`;
        moon.style.scale = `${direction} 1`;
        moon.style.opacity = reduced ? '.62' : '1';
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
