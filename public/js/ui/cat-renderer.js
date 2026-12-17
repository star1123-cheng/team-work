import { warnBattleAnimation } from './battle-animation.js';

const width = 768, height = 702, pad = 192;
const paw = [184, 653];
const radians = Math.PI / 180;
const keys = [
  [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [320, -18, 17, -3, 1.05, .92, -12, 14, 10, -9, 8],
  [480, 85, -55, 8, 1.08, .96, 24, -25, -14, 7, -7],
  [650, 265, -40, 12, 1.06, 1, -32, 18, 12, -6, 6],
  [740, 275, -25, 5, 1, 1, 25, -8, -8, 4, -4],
  [830, 265, -15, 9, 1, 1, -25, 10, 8, -4, 4],
  [1050, 180, -55, -8, 1, 1, 15, -18, -12, 6, -6],
  [1450, 0, 8, 0, 1.02, .97, -8, 8, 5, -3, 3],
  [1800, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
];
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function catPose(elapsed, timing, mode) {
  const stops = [[0, 0], [timing.releaseMs, 620], [timing.impactMs, 650], [timing.durationMs, 1800]];
  const index = stops.findIndex(([ms], i) => i > 0 && elapsed <= ms);
  const [a, b] = index < 0 ? stops.slice(-2) : stops.slice(index - 1, index + 1);
  const time = a[1] + (b[1] - a[1]) * clamp((elapsed - a[0]) / (b[0] - a[0]));
  if (mode === 'reduced') return { time, x: 0, y: 0, tilt: 0, sx: 1, sy: 1, joints: [0, 0, 0, 0, 0] };
  const next = keys.findIndex(([ms], i) => i > 0 && time <= ms);
  const previous = keys[next - 1], target = keys[next];
  const t = smooth((time - previous[0]) / (target[0] - previous[0]));
  const [x, y, tilt, sx, sy, ...angles] = previous.slice(1).map((value, i) => value + (target[i + 1] - value) * t);
  const strength = mode === 'simple' ? .56 : 1;
  return { time, x: x * strength, y: y * strength, tilt: tilt * strength * radians,
    sx: 1 + (sx - 1) * strength, sy: 1 + (sy - 1) * strength, joints: angles.map((angle) => angle * strength) };
}

export function prepareCatWarp(joints) {
  const [front, rear, tail, leftEar, rightEar] = joints.map((angle) => angle * radians / 8);
  let x, y, dx, dy;
  function rotate(px, py, base, weight) {
    if (!base || !weight) return;
    const angle = base * weight, u = x - px, v = y - py;
    // 每小步最多約 0.070 rad，展開式誤差低於網格的 Float32 精度。
    const a2 = angle * angle;
    const cos = 1 + a2 * (-.5 + a2 * (1 / 24 + a2 * (-1 / 720 + a2 / 40320)));
    const sin = angle * (1 + a2 * (-1 / 6 + a2 * (1 / 120 - a2 / 5040)));
    dx += u * cos - v * sin - u;
    dy += u * sin + v * cos - v;
  }
  return (sourceX, sourceY, output, offset) => {
    x = sourceX;
    y = sourceY;
    for (let step = 0; step < 8; step += 1) {
      dx = 0;
      dy = 0;
      if (x < 360 && y > 370) rotate(225, 395, front, smooth((360 - x) / 120) * smooth((y - 370) / 130));
      if (x > 340 && y > 400) rotate(475, 425, rear, smooth((x - 340) / 150) * smooth((y - 400) / 110));
      if (x > 450 && y < 360) rotate(480, 270, tail, smooth((x - 450) / 120) * smooth((360 - y) / 130));
      if (x < 240 && y < 190) rotate(155, 190, leftEar, smooth((190 - y) / 100) * smooth((240 - x) / 80));
      if (x > 230 && x < 480 && y < 220) rotate(330, 210, rightEar, smooth((220 - y) / 110) * smooth((x - 230) / 90) * smooth((480 - x) / 70));
      // 下一步以變形後座標重新取樣權重。
      if (!dx && !dy) break;
      x += dx;
      y += dy;
    }
    output[offset] = x;
    output[offset + 1] = y;
  };
}

export function catWarp(x, y, joints, output, offset) {
  prepareCatWarp(joints)(x, y, output, offset);
}

export const catDirection = (art) => art.dataset.mirrored === 'true' ? 1 : -1;

function rotatedPoint(point, pose, box, direction) {
  const scale = box.width / width;
  const x = (point[0] - width / 2) * -direction * pose.sx * scale;
  const y = (point[1] - height) * pose.sy * scale;
  const angle = direction * pose.tilt;
  return {
    x: box.x + box.width / 2 + x * Math.cos(angle) - y * Math.sin(angle),
    y: box.y + height * scale + x * Math.sin(angle) + y * Math.cos(angle),
  };
}

function onStage(point, shift, box) {
  const y = point.y + shift.y;
  return { x: point.x + shift.x + (y - box.stanceBottom) * box.skew, y };
}

export function catPawPoint(pose, box, direction, shift, step = 12) {
  const left = Math.floor(paw[0] / step) * step, top = Math.floor(paw[1] / step) * step;
  let u = (paw[0] - left) / step, v = (paw[1] - top) / step;
  const triangle = [[left, top], [left + step, top], [left, top + step]];
  if (u + v > 1) {
    triangle[0] = [left + step, top + step];
    [u, v] = [1 - v, 1 - u];
  }
  const vertices = [];
  triangle.forEach(([x, y], i) => catWarp(x, y, pose.joints, vertices, 2 * i));
  const point = [0, 1].map((i) => vertices[i] * (1 - u - v) + vertices[i + 2] * u + vertices[i + 4] * v);
  return onStage(rotatedPoint(point, pose, box, direction), shift, box);
}

const outline = [[140, 5], [458, 29], [83, 130], [735, 164], [751, 490], [696, 361], [23, 633], [169, 690], [627, 646]];

export function catShift(pose, box, direction) {
  const x = direction * Math.min(pose.x * box.width / 260, box.gap);
  const y = pose.y * box.width / 260;
  // 耳尖、尾巴與前後腳輪廓與網格使用相同變形，依舞台可見空間限制懸浮。
  const points = outline.map(([u, v]) => {
    const warped = [];
    catWarp(u, v, pose.joints, warped, 0);
    return rotatedPoint(warped, pose, box, direction);
  });
  const top = Math.min(...points.map((point) => point.y));
  let ceiling = box.ceiling;
  if (box.cue) {
    const head = points.filter((point) => point.y < top + box.width * .18)
      .map((point) => onStage(point, { x, y }, box));
    const overlap = Math.min(Math.max(...head.map((p) => p.x)) - box.cue.left,
      box.cue.right - Math.min(...head.map((p) => p.x)));
    ceiling += Math.max(0, box.cue.bottom - ceiling) * smooth(overlap / (box.width * .08));
  }
  const bottom = Math.max(...points.map((point) => point.y));
  const rise = Math.min(Math.max(y, ceiling - top), box.stageHeight - bottom);
  const projected = points.map((point) => onStage(point, { x, y: rise }, box).x);
  const min = Math.min(...projected), max = Math.max(...projected);
  const move = Math.max(-min, Math.min(0, box.stageWidth - max));
  return { x: x + move, y: rise };
}

function createMesh(gl, art, step) {
  const cleanups = [];
  const dispose = () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        warnBattleAnimation('幻影靈貓 WebGL 資源清理失敗', error);
      }
    }
  };
  function allocate(resource, remove) {
    if (!resource) throw new Error('幻影靈貓網格資源建立失敗');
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
    const columns = Math.ceil(width / step) + 1;
    const rows = Math.ceil(height / step) + 1;
    const coordinates = [], indices = [];
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < columns; col += 1) {
        coordinates.push(Math.min(width, col * step), Math.min(height, row * step));
        if (row < rows - 1 && col < columns - 1) {
          const a = row * columns + col, b = a + 1, c = a + columns;
          indices.push(a, b, c, c, b, c + 1);
        }
      }
    }
    const pixels = new Float32Array(coordinates.length);
    const positions = allocate(gl.createBuffer(), gl.deleteBuffer);
    const uv = allocate(gl.createBuffer(), gl.deleteBuffer);
    const indexBuffer = allocate(gl.createBuffer(), gl.deleteBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, uv);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(coordinates.map((value, i) => value / (i % 2 ? height : width))), gl.STATIC_DRAW);
    const texAttribute = gl.getAttribLocation(program, 'uv');
    gl.enableVertexAttribArray(texAttribute);
    gl.vertexAttribPointer(texAttribute, 2, gl.FLOAT, false, 0, 0);
    const positionAttribute = gl.getAttribLocation(program, 'p');
    gl.bindBuffer(gl.ARRAY_BUFFER, positions);
    gl.bufferData(gl.ARRAY_BUFFER, pixels.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(positionAttribute);
    gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);
    const texture = allocate(gl.createTexture(), gl.deleteTexture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('幻影靈貓貼圖載入失敗');
    return {
      draw(joints) {
        if (gl.isContextLost()) throw new Error('幻影靈貓 WebGL 繪圖內容已中斷');
        const warp = prepareCatWarp(joints);
        for (let i = 0; i < coordinates.length; i += 2) {
          warp(coordinates[i], coordinates[i + 1], pixels, i);
          pixels[i] = (pixels[i] + pad) * 2 / (width + 2 * pad) - 1;
          pixels[i + 1] = 1 - (pixels[i + 1] + pad) * 2 / (height + 2 * pad);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, pixels);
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

export function createCatRenderer({ art, layer, target, mode, timing, getLayoutVersion }) {
  if (art.naturalWidth !== width || art.naturalHeight !== height) throw new Error('幻影靈貓立繪尺寸不符 V1');
  const reduced = mode === 'reduced';
  const step = mode === 'simple' ? 24 : 12;
  const direction = catDirection(art);
  const visibility = art.style.visibility;
  const nodes = [];
  let gl, mesh, layout, version, disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    art.style.visibility = visibility;
    const cleanups = [...nodes.splice(0).map((node) => () => node.remove()),
      () => mesh?.dispose(), () => gl?.getExtension('WEBGL_lose_context')?.loseContext()];
    for (const cleanup of cleanups) {
      try { cleanup(); } catch (error) { warnBattleAnimation('幻影爪擊清理失敗', error); }
    }
  }
  function element(tag, name, parent) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    node.setAttribute('class', name);
    parent.append(node);
    return node;
  }
  function attrs(node, values) {
    for (const [name, value] of Object.entries(values)) node.setAttribute(name, value);
  }
  try {
    const fx = element('svg', 'cat-effects', layer);
    nodes.push(fx);
    fx.setAttribute('aria-hidden', 'true');
    const glow = element('ellipse', 'cat-charge', fx);
    const claws = reduced ? [] : Array.from({ length: 3 }, (_, i) => {
      const claw = element('path', 'cat-claw', fx);
      const x = i * 20;
      claw.setAttribute('d', `M${-65 + x} -75 Q${30 + x} -15 ${55 + x} 65`);
      return claw;
    });
    const sparks = Array.from({ length: reduced ? 0 : mode === 'simple' ? 6 : 24 },
      () => element('circle', 'cat-fleck', fx));

    const ghosts = [];
    let canvas;
    if (!reduced) {
      for (let i = 0; i < (mode === 'full' ? 3 : 1); i += 1) {
        const ghost = art.cloneNode();
        ghost.removeAttribute('data-player-art');
        ghost.removeAttribute('data-computer-art');
        ghost.className = 'cat-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        nodes.push(ghost);
        ghosts.push(ghost);
        art.parentElement.insertBefore(ghost, art);
      }
      canvas = document.createElement('canvas');
      nodes.push(canvas);
      canvas.className = 'cat-mesh';
      canvas.setAttribute('aria-hidden', 'true');
      const density = mode === 'simple' ? .5 : 1;
      canvas.width = Math.ceil((width + 2 * pad) * density);
      canvas.height = Math.ceil((height + 2 * pad) * density);
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('瀏覽器無法使用幻影靈貓 WebGL 網格');
      mesh = createMesh(gl, art, step);
      mesh.draw([0, 0, 0, 0, 0]);
      art.after(canvas);
    }

    function measure() {
      const v = getLayoutVersion();
      if (layout && version === v) return layout;
      const stance = art.parentElement;
      const bounds = stance.getBoundingClientRect(), stage = layer.getBoundingClientRect();
      const matrix = getComputedStyle(stance).transform;
      const skew = matrix === 'none' ? 0 : new DOMMatrixReadOnly(matrix).c;
      const scale = Math.min(art.clientWidth / width, art.clientHeight / height);
      const left = (art.clientWidth - width * scale) / 2, top = art.clientHeight - height * scale;
      const grid = layer.closest('.battle-grid');
      const cue = grid.querySelector('.battle-cue');
      const cueBounds = cue && !cue.hidden ? cue.getBoundingClientRect() : null;
      const hud = grid.parentElement.querySelector('.battle-hud')?.getBoundingClientRect();
      const box = {
        x: bounds.left - Math.min(0, -stance.clientHeight * skew) - stage.left + left,
        y: bounds.top - stage.top + top, width: width * scale, skew,
        stanceBottom: bounds.bottom - stage.top, stageWidth: stage.width, stageHeight: stage.height,
        ceiling: Math.max(0, (hud?.bottom ?? stage.top) - stage.top) + 2,
        cue: cueBounds && { left: cueBounds.left - stage.left, right: cueBounds.right - stage.left,
          bottom: cueBounds.bottom - stage.top + 2 },
      };
      if (canvas) Object.assign(canvas.style, {
        left: `${left - pad * scale}px`, top: `${top - pad * scale}px`,
        width: `${(width + 2 * pad) * scale}px`, height: `${(height + 2 * pad) * scale}px`,
        transformOrigin: `50% ${(height + pad) * scale}px`,
      });
      const end = target();
      box.gap = Math.max(0, Math.abs(end.x - box.x - box.width / 2) - box.width * .92);
      box.target = end;
      for (const ghost of ghosts) Object.assign(ghost.style, {
        left: `${left}px`, top: `${top}px`, width: `${box.width}px`, height: `${height * scale}px`,
      });
      version = v;
      layout = box;
      return layout;
    }

    return {
      ownsAttackVisuals: true,
      render(elapsed) {
        const box = measure();
        const pose = catPose(elapsed, timing, mode);
        const shift = reduced ? { x: 0, y: 0 } : catShift(pose, box, direction);
        if (canvas && elapsed > 0 && elapsed < timing.durationMs) {
          mesh.draw(pose.joints);
          canvas.style.transform = `translate(${shift.x}px,${shift.y}px) rotate(${direction * pose.tilt}rad) scale(${-direction * pose.sx},${pose.sy})`;
          canvas.style.visibility = 'visible';
          art.style.visibility = 'hidden';
        }
        const source = catPawPoint(pose, box, direction, shift, step);
        const scale = Math.min(1, box.width / 260);
        ghosts.forEach((ghost, i) => {
          const trail = Math.max(0, Math.abs(shift.x) - (i + 1) * 35 * scale);
          ghost.style.transform = `translate(${direction * trail}px,${shift.y}px) scaleX(${-direction})`;
          ghost.style.opacity = pose.time >= 480 && pose.time < 850 && trail < Math.abs(shift.x)
            ? String(.10 * (1 - (pose.time - 480) / 370)) : '0';
        });
        const end = box.target;
        const ground = box.y + box.width * height / width;
        const charge = reduced
          ? .55 * smooth(elapsed / timing.releaseMs) * (1 - smooth((elapsed - timing.impactMs) / 120))
          : pose.time > 100 && pose.time < 480 ? Math.sin(Math.PI * (pose.time - 100) / 380) : 0;
        attrs(glow, {
          cx: reduced ? source.x : box.x + box.width / 2, cy: reduced ? source.y : ground,
          rx: reduced ? 9 : (80 + 20 * charge) * scale, ry: reduced ? 8 : 15 * scale,
          opacity: charge, 'stroke-width': reduced ? 2 : 3,
        });
        if (reduced) return;
        const fire = clamp((elapsed - timing.releaseMs) / (timing.impactMs - timing.releaseMs));
        const fade = 1 - clamp((pose.time - 650) / 530);
        const opacity = elapsed >= timing.releaseMs ? fade : 0;
        const x = source.x + (end.x - source.x) * fire, y = source.y + (end.y - source.y) * fire;
        const room = Math.min(x, box.stageWidth - x, y, box.stageHeight - y);
        const clawScale = Math.min(scale, Math.max(0, room - 2) / 102);
        claws.forEach((claw) => attrs(claw, {
          transform: `translate(${x} ${y}) scale(${direction * clawScale} ${clawScale})`,
          opacity, 'stroke-width': 2 + 10 * fade,
        }));
        sparks.forEach((fleck, i) => {
          const angle = i * 2.399, drift = (1 - fade) * scale;
          attrs(fleck, { cx: x + Math.cos(angle) * 140 * drift, cy: y + Math.sin(angle) * 95 * drift,
            r: 2 * scale, opacity: elapsed >= timing.impactMs ? opacity : 0 });
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
