import { warnBattleAnimation } from './battle-animation.js';

const width = 768, height = 705, pad = 192;
const fist = [62, 396];
const radians = Math.PI / 180;
const keys = [
  [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [420, -18, 8, -5, 1.04, .94, -22, 12, -12, -5, 5],
  [560, -28, 8, -8, 1.04, .94, -30, 15, -18, -7, 7],
  [690, 270, -8, 12, 1.03, 1, 22, -10, 65, 8, -6],
  [790, 280, -8, 12, 1.03, 1, 22, -10, 65, 8, -6],
  [930, 245, 0, 7, 1, 1, 10, -4, 25, 4, -3],
  [1450, 0, 5, -2, 1.01, .98, -5, 3, 0, -2, 2],
  [1800, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
];
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function titanPose(elapsed, timing, mode) {
  const stops = [[0, 0], [timing.releaseMs, 690], [timing.impactMs, 790], [timing.durationMs, 1800]];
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

export function prepareTitanWarp(joints) {
  const [lead, back, , front, rear] = joints.map((angle) => angle * radians / 8);
  let x, y, dx, dy;
  function rotate(px, py, base, weight) {
    if (!base || !weight) return;
    const angle = base * weight, u = x - px, v = y - py;
    // 每小步最多約 0.066 rad，展開式誤差低於網格的 Float32 精度。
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
      if (x < 300 && y > 180 && y < 540) {
        const weight = smooth((300 - x) / 120) * smooth((y - 180) / 110) * smooth((540 - y) / 65);
        rotate(205, 205, lead, weight);
        dx -= joints[2] * weight / 8;
      }
      if (x > 440 && y > 170 && y < 560) {
        rotate(555, 205, back, smooth((x - 440) / 130) * smooth((y - 170) / 100) * smooth((560 - y) / 65));
      }
      if (y > 400) {
        const lower = smooth((y - 400) / 120);
        if (x < 350) rotate(255, 390, front, lower * smooth((350 - x) / 120));
        if (x > 350) rotate(430, 390, rear, lower * smooth((x - 350) / 120));
      }
      // 下一步以變形後座標重新取樣權重。
      if (!dx && !dy) break;
      x += dx;
      y += dy;
    }
    output[offset] = x;
    output[offset + 1] = y;
  };
}

export function titanWarp(x, y, joints, output, offset) {
  prepareTitanWarp(joints)(x, y, output, offset);
}

export const titanDirection = (art) => art.dataset.mirrored === 'true' ? 1 : -1;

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

export function titanFistPoint(pose, box, direction, shift, step = 12) {
  const left = Math.floor(fist[0] / step) * step, top = Math.floor(fist[1] / step) * step;
  let u = (fist[0] - left) / step, v = (fist[1] - top) / step;
  const triangle = [[left, top], [left + step, top], [left, top + step]];
  if (u + v > 1) {
    triangle[0] = [left + step, top + step];
    [u, v] = [1 - v, 1 - u];
  }
  const vertices = [];
  triangle.forEach(([x, y], i) => titanWarp(x, y, pose.joints, vertices, 2 * i));
  const point = [0, 1].map((i) => vertices[i] * (1 - u - v) + vertices[i + 2] * u + vertices[i + 4] * v);
  return onStage(rotatedPoint(point, pose, box, direction), shift, box);
}

const outline = [[383, 4], [323, 20], [633, 91], [765, 371], [0, 406], [64, 492], [45, 683], [640, 696], [570, 522]];

export function titanShift(pose, box, direction) {
  const x = direction * Math.min(pose.x * box.width / 260, box.gap);
  const y = pose.y * box.width / 260;
  // 頭部、肩甲與雙拳輪廓與網格使用相同變形，依舞台可見空間限制懸浮。
  const points = outline.map(([u, v]) => {
    const warped = [];
    titanWarp(u, v, pose.joints, warped, 0);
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
        warnBattleAnimation('泰坦破滅者 WebGL 資源清理失敗', error);
      }
    }
  };
  function allocate(resource, remove) {
    if (!resource) throw new Error('泰坦破滅者網格資源建立失敗');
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
    if (gl.getError() !== gl.NO_ERROR) throw new Error('泰坦破滅者貼圖載入失敗');
    return {
      draw(joints) {
        if (gl.isContextLost()) throw new Error('泰坦破滅者 WebGL 繪圖內容已中斷');
        const warp = prepareTitanWarp(joints);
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

export function createTitanRenderer({ art, layer, target, mode, timing, getLayoutVersion }) {
  if (art.naturalWidth !== width || art.naturalHeight !== height) throw new Error('泰坦破滅者立繪尺寸不符 V1');
  const reduced = mode === 'reduced';
  const step = mode === 'simple' ? 24 : 12;
  const direction = titanDirection(art);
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
      try { cleanup(); } catch (error) { warnBattleAnimation('泰坦重擊清理失敗', error); }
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
    const fx = element('svg', 'titan-effects', layer);
    nodes.push(fx);
    fx.setAttribute('aria-hidden', 'true');
    const glow = element('ellipse', 'titan-charge', fx);
    const shock = reduced ? null : element('ellipse', 'titan-shock', fx);
    const sparks = Array.from({ length: reduced ? 0 : mode === 'simple' ? 6 : 22 },
      () => element('circle', 'titan-fleck', fx));
    const cracks = Array.from({ length: reduced ? 0 : mode === 'simple' ? 3 : 7 },
      () => element('path', 'titan-crack', fx));

    let canvas;
    if (!reduced) {
      canvas = document.createElement('canvas');
      nodes.push(canvas);
      canvas.className = 'titan-mesh';
      canvas.setAttribute('aria-hidden', 'true');
      const density = mode === 'simple' ? .5 : 1;
      canvas.width = Math.ceil((width + 2 * pad) * density);
      canvas.height = Math.ceil((height + 2 * pad) * density);
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('瀏覽器無法使用泰坦破滅者 WebGL 網格');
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
      version = v;
      layout = box;
      return layout;
    }

    return {
      ownsAttackVisuals: true,
      render(elapsed) {
        const box = measure();
        const pose = titanPose(elapsed, timing, mode);
        const shift = reduced ? { x: 0, y: 0 } : titanShift(pose, box, direction);
        if (canvas && elapsed > 0 && elapsed < timing.durationMs) {
          mesh.draw(pose.joints);
          canvas.style.transform = `translate(${shift.x}px,${shift.y}px) rotate(${direction * pose.tilt}rad) scale(${-direction * pose.sx},${pose.sy})`;
          canvas.style.visibility = 'visible';
          art.style.visibility = 'hidden';
        }
        const source = titanFistPoint(pose, box, direction, shift, step);
        const charge = reduced
          ? .55 * smooth(elapsed / timing.releaseMs) * (1 - smooth((elapsed - timing.impactMs) / 120))
          : pose.time > 180 && pose.time < 690 ? Math.sin(Math.PI * (pose.time - 180) / 510) * .85 : 0;
        const radius = box.width * (42 + charge * 13) / 260;
        attrs(glow, { cx: source.x, cy: source.y, rx: reduced ? 9 : radius,
          ry: reduced ? 9 : radius, opacity: charge, 'stroke-width': reduced ? 2 : 4 });
        if (!shock) return;
        const burst = clamp((pose.time - 790) / (1200 - 690));
        const opacity = elapsed < timing.impactMs ? 0 : 1 - burst;
        const size = Math.min(1, box.width / 260);
        const impactPose = titanPose(timing.impactMs, timing, mode);
        const origin = titanFistPoint(impactPose, box, direction, titanShift(impactPose, box, direction), step);
        const hitX = origin.x;
        const hitY = origin.y;
        const floor = Math.min(box.stageHeight - 5 * size, box.y + box.width * height / width);
        attrs(shock, { cx: hitX, cy: hitY, rx: (25 + burst * 125) * size, ry: (15 + burst * 75) * size,
          opacity, 'stroke-width': (1 + 7 * opacity) * size });
        sparks.forEach((fleck, i) => {
          const angle = i * 2.399;
          attrs(fleck, { cx: hitX + Math.cos(angle) * burst * 145 * size,
            cy: hitY + Math.sin(angle) * burst * 110 * size, r: 2.5 * size, opacity });
        });
        cracks.forEach((crack, i) => {
          const angle = i * Math.PI * 2 / cracks.length;
          const length = burst * size;
          const x1 = hitX + Math.cos(angle) * length * 60, y1 = floor + Math.sin(angle) * length * 14;
          const x2 = hitX + Math.cos(angle + .15) * length * 120, y2 = floor + Math.sin(angle + .15) * length * 28;
          attrs(crack, { d: `M${hitX} ${floor} L${x1} ${y1} L${x2} ${y2}`, opacity });
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
