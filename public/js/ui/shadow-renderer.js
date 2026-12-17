import { warnBattleAnimation } from './battle-animation.js';

const width = 768, height = 739, pad = 192;
const blade = [18, 623];
const radians = Math.PI / 180;
const keys = [
  [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [320, -22, 0, -7, 1.02, .94, -22, 10, 8, -6, 5],
  [480, 10, -12, -10, 1, 1, -32, 15, 13, 8, -8],
  [650, 275, -25, -12, 1, 1, 38, -12, -15, 12, -10],
  [760, 285, -18, 5, 1, 1, 48, -8, -12, 8, -5],
  [850, 285, -18, 5, 1, 1, 48, -8, -12, 8, -5],
  [1100, 0, -12, -4, 1, 1, -8, 4, 10, -4, 5],
  [1450, 0, 0, 0, 1.02, .97, 3, 0, -4, 2, -2],
  [1800, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
];
const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => { const t = clamp(n); return t * t * (3 - 2 * t); };

export function shadowPose(elapsed, timing, mode) {
  const stops = [[0, 0], [timing.releaseMs, 620], [timing.impactMs, 760], [timing.durationMs, 1800]];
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

export function shadowWarp(x, y, joints, output, offset) {
  // 保留 V1 的五個旋轉中心與權重區域，小步積分避免硬拉接縫。
  for (let step = 0; step < 8; step += 1) {
    let dx = 0, dy = 0;
    function rotate(px, py, angle, weight) {
      if (!angle || !weight) return;
      const a = angle * radians * weight / 8, u = x - px, v = y - py;
      dx += u * Math.cos(a) - v * Math.sin(a) - u;
      dy += u * Math.sin(a) + v * Math.cos(a) - v;
    }
    rotate(190, 365, joints[0], smooth((245 - x) / 85) * smooth((y - 335) / 80));
    rotate(395, 355, joints[1], smooth((x - 380) / 90) * smooth((y - 300) / 65) * smooth((520 - y) / 65));
    rotate(440, 300, joints[2], smooth((x - 440) / 120) * smooth((y - 125) / 70) * smooth((550 - y) / 90));
    rotate(235, 475, joints[3], smooth((y - 480) / 100) * smooth((300 - x) / 90));
    rotate(365, 475, joints[4], smooth((y - 490) / 100) * smooth((x - 330) / 100));
    x += dx;
    y += dy;
  }
  output[offset] = x;
  output[offset + 1] = y;
}

function translation(pose, box, direction, gap) {
  return {
    x: direction * Math.min(pose.x * box.width / 260, gap),
    y: Math.max(pose.y * box.width / 260, -Math.max(0, box.headroom ?? Infinity)),
  };
}

export function shadowBladePoint(pose, box, direction, gap, step = 12) {
  const left = Math.floor(blade[0] / step) * step, top = Math.floor(blade[1] / step) * step;
  let u = (blade[0] - left) / step, v = (blade[1] - top) / step;
  const triangle = [[left, top], [left + step, top], [left, top + step]];
  if (u + v > 1) {
    triangle[0] = [left + step, top + step];
    [u, v] = [1 - v, 1 - u];
  }
  const vertices = [];
  triangle.forEach(([x, y], i) => shadowWarp(x, y, pose.joints, vertices, 2 * i));
  const point = [0, 1].map((i) => vertices[i] * (1 - u - v) + vertices[i + 2] * u + vertices[i + 4] * v);
  const scale = box.width / width, shift = translation(pose, box, direction, gap);
  const x = (point[0] - width / 2) * -direction * pose.sx * scale;
  const y = (point[1] - height) * pose.sy * scale;
  const angle = pose.tilt * direction;
  return { x: box.x + box.width / 2 + shift.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: box.y + height * scale + shift.y + x * Math.sin(angle) + y * Math.cos(angle) };
}

function createMesh(gl, art, step) {
  const cleanups = [];
  const dispose = () => {
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        warnBattleAnimation('暗夜弒神者 WebGL 資源清理失敗', error);
      }
    }
  };
  function allocate(resource, remove) {
    if (!resource) throw new Error('暗夜弒神者網格資源建立失敗');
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
    gl.enableVertexAttribArray(positionAttribute);
    gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);
    const texture = allocate(gl.createTexture(), gl.deleteTexture);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('暗夜弒神者貼圖載入失敗');
    return {
      draw(joints) {
        if (gl.isContextLost()) throw new Error('暗夜弒神者 WebGL 繪圖內容已中斷');
        for (let i = 0; i < coordinates.length; i += 2) {
          shadowWarp(coordinates[i], coordinates[i + 1], joints, pixels, i);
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

export function createShadowRenderer({ art, layer, target, mode, timing, getLayoutVersion }) {
  if (art.naturalWidth !== width || art.naturalHeight !== height) throw new Error('暗夜弒神者立繪尺寸不符 V1');
  const reduced = mode === 'reduced';
  const direction = art.dataset.mirrored === 'true' ? 1 : -1;
  const gridStep = mode === 'simple' ? 24 : 12;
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
      try { cleanup(); } catch (error) { warnBattleAnimation('暗影瞬斬清理失敗', error); }
    }
  }
  try {
    const svg = (tag) => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const mark = svg('svg');
    nodes.push(mark);
    mark.setAttribute('class', 'shadow-slash');
    mark.setAttribute('aria-hidden', 'true');
    mark.setAttribute('viewBox', '-115 -115 230 230');
    for (const angle of [-37, 37]) {
      const path = svg('path');
      path.setAttribute('d', 'M-100 0 Q0 -30 100 0 Q0 9 -100 0Z');
      path.setAttribute('transform', `rotate(${angle})`);
      mark.append(path);
    }
    const particles = Array.from({ length: reduced ? 0 : mode === 'full' ? 18 : 4 }, () => {
      const fleck = svg('rect');
      fleck.setAttribute('width', '4');
      fleck.setAttribute('height', '4');
      mark.append(fleck);
      return fleck;
    });
    layer.append(mark);

    const ghosts = [];
    let canvas;
    if (!reduced) {
      for (let i = 0; i < (mode === 'full' ? 3 : 1); i += 1) {
        const ghost = art.cloneNode();
        nodes.push(ghost);
        ghost.removeAttribute('data-player-art');
        ghost.removeAttribute('data-computer-art');
        ghost.className = 'shadow-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        art.parentElement.insertBefore(ghost, art);
        ghosts.push(ghost);
      }
      canvas = document.createElement('canvas');
      nodes.push(canvas);
      canvas.className = 'shadow-mesh';
      canvas.setAttribute('aria-hidden', 'true');
      const density = mode === 'full' ? 1 : .5;
      canvas.width = Math.ceil((width + 2 * pad) * density);
      canvas.height = Math.ceil((height + 2 * pad) * density);
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('瀏覽器無法使用暗夜弒神者 WebGL 網格');
      mesh = createMesh(gl, art, gridStep);
      mesh.draw([0, 0, 0, 0, 0]);
      art.after(canvas);
    }
    function measure() {
      const nextVersion = getLayoutVersion();
      if (layout && version === nextVersion) return layout;
      const stance = art.parentElement.getBoundingClientRect(), stage = layer.getBoundingClientRect();
      const scale = Math.min(art.clientWidth / width, art.clientHeight / height);
      const left = (art.clientWidth - width * scale) / 2, top = art.clientHeight - height * scale;
      const box = { x: stance.left - stage.left + left, y: stance.top - stage.top + top,
        width: width * scale, headroom: Math.max(0, stance.top - stage.top + top - width * scale * .13) };
      const end = target();
      const gap = Math.max(0, Math.abs(end.x - box.x - box.width / 2) - box.width * .88);
      if (canvas) Object.assign(canvas.style, {
        left: `${left - pad * scale}px`, top: `${top - pad * scale}px`,
        width: `${(width + 2 * pad) * scale}px`, height: `${(height + 2 * pad) * scale}px`,
        transformOrigin: `50% ${(height + pad) * scale}px`,
      });
      for (const ghost of ghosts) Object.assign(ghost.style, {
        left: `${left}px`, top: `${top}px`, width: `${box.width}px`, height: `${height * scale}px`,
      });
      version = nextVersion;
      layout = { box, end, gap };
      return layout;
    }
    return {
      ownsAttackVisuals: true,
      render(elapsed) {
        const { box, end, gap } = measure();
        const pose = shadowPose(elapsed, timing, mode);
        const offset = translation(pose, box, direction, gap);
        if (canvas && elapsed > 0 && elapsed < timing.durationMs) {
          mesh.draw(pose.joints);
          canvas.style.transform = `translate(${offset.x}px, ${offset.y}px) rotate(${direction * pose.tilt}rad) scale(${-direction * pose.sx}, ${pose.sy})`;
          canvas.style.visibility = 'visible';
          art.style.visibility = 'hidden';
        }
        ghosts.forEach((ghost, i) => {
          const trail = Math.max(0, Math.abs(offset.x) - (i + 1) * 45 * box.width / 260);
          ghost.style.transform = `translate(${direction * trail}px, ${offset.y}px) scaleX(${-direction})`;
          ghost.style.opacity = pose.time >= 480 && pose.time < 760 && trail < Math.abs(offset.x)
            ? String(.12 * (1 - (pose.time - 480) / 280)) : '0';
        });
        const progress = clamp((elapsed - timing.releaseMs) / (timing.impactMs - timing.releaseMs));
        const fade = 1 - clamp((pose.time - 760) / 290);
        if (elapsed < timing.releaseMs || fade === 0) {
          mark.style.opacity = '0';
          return;
        }
        const source = shadowBladePoint(shadowPose(timing.releaseMs, timing, mode), box, direction, gap, gridStep);
        const reach = reduced ? 0 : progress;
        mark.style.left = `${source.x + (end.x - source.x) * reach}px`;
        mark.style.top = `${source.y + (end.y - source.y) * reach}px`;
        mark.style.scale = reduced ? '0.35' : `${direction} 1`;
        mark.style.opacity = String(fade * (reduced ? .52 : 1));
        particles.forEach((fleck, i) => {
          const angle = i * 2.399;
          const spread = (1 - fade) * 82;
          fleck.setAttribute('x', Math.cos(angle) * spread);
          fleck.setAttribute('y', Math.sin(angle) * spread);
          fleck.style.opacity = String(1 - fade);
        });
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
