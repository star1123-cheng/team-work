import { warnBattleAnimation } from './battle-animation.js';

// 雷霆重拳 V1 的 600 × 655 邏輯網格。三張正式 WebP 分別依原比例套用。
const width = 600;
const height = 655;
const pad = 128;
const fist = [506, 378];
const keys = [
  [0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
  [420, -18, 8, -5, 1.04, .94, -22, 12, -12, -5, 5],
  [560, -28, 8, -8, 1.04, .94, -30, 15, -18, -7, 7],
  [690, 245, -8, 8, 1.03, 1, -18, -10, 40, 8, -6],
  [790, 245, -8, 8, 1.03, 1, -18, -10, 40, 8, -6],
  [930, 210, 0, 5, 1, 1, -8, -4, 20, 4, -3],
  [1450, 0, 5, -2, 1.01, .98, -5, 3, 0, -2, 2],
  [1800, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0],
];
const clamp = (value) => Math.min(1, Math.max(0, value));
const smooth = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};

export function isThunderArt(art) {
  return art?.dataset.robotId === 'classic' && ['blue', 'red', 'green'].includes(art.dataset.skin);
}

export function thunderPose(elapsed, { releaseMs, impactMs, durationMs }, mode) {
  if (mode === 'reduced') return { x: 0, y: 0, angle: 0, scale: 1, joints: [0, 0, 0, 0, 0] };
  const stops = [[0, 0], [releaseMs, 690], [impactMs, 790], [durationMs, 1800]];
  const end = stops.findIndex(([time], index) => index > 0 && elapsed <= time);
  const [from, to] = end < 0 ? stops.slice(-2) : stops.slice(end - 1, end + 1);
  const time = from[1] + (to[1] - from[1]) * clamp((elapsed - from[0]) / (to[0] - from[0]));
  const index = keys.findIndex(([timepoint], i) => i > 0 && time <= timepoint);
  const a = keys[index - 1], b = keys[index];
  const blend = smooth((time - a[0]) / (b[0] - a[0]));
  const values = a.slice(1).map((value, i) => value + (b[i + 1] - value) * blend);
  const [x, y, tilt, scaleX, scaleY, ...joints] = values;
  const strength = mode === 'simple' ? .55 : 1;
  return {
    x: x * strength, y: y * strength, angle: tilt * strength * Math.PI / 180,
    scale: 1 + ((scaleX + scaleY) / 2 - 1) * strength,
    joints: joints.map((joint) => joint * strength),
  };
}

function warp(x, y, joints, output, offset) {
  let dx = 0, dy = 0;
  function rotate(px, py, degrees, weight) {
    const a = degrees * Math.PI / 180, u = x - px, v = y - py;
    dx += weight * (u * Math.cos(a) - v * Math.sin(a) - u);
    dy += weight * (u * Math.sin(a) + v * Math.cos(a) - v);
  }
  const front = smooth((x - 350) / 65) * smooth((y - 285) / 45) * smooth((475 - y) / 55);
  rotate(390, 330, joints[0], front);
  dx += joints[2] * front;
  rotate(260, 310, joints[1], smooth((280 - x) / 65) * smooth((y - 205) / 45) * smooth((415 - y) / 45));
  rotate(270, 430, joints[3], smooth((y - 440) / 65) * smooth((320 - x) / 70));
  rotate(400, 430, joints[4], smooth((y - 440) / 65) * smooth((x - 320) / 70));
  dy += joints[1] * .6 * smooth((220 - x) / 100) * smooth((y - 350) / 70) * smooth((540 - y) / 60);
  output[offset] = x + dx;
  output[offset + 1] = y + dy;
}

export function thunderFistPoint(pose, box, direction, distance) {
  const point = [];
  warp(...fist, pose.joints, point, 0);
  const localX = (point[0] / width - .5) * box.width * direction * pose.scale;
  const localY = (point[1] / height - 1) * box.height * pose.scale;
  const angle = pose.angle * direction;
  return {
    x: box.x + box.width / 2 + direction * pose.x / 480 * distance +
      localX * Math.cos(angle) - localY * Math.sin(angle),
    y: box.y + box.height + pose.y / height * box.height +
      localX * Math.sin(angle) + localY * Math.cos(angle),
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
        warnBattleAnimation('雷霆 WebGL 資源清理失敗', error);
      }
    }
  };
  function allocate(resource, remove) {
    if (!resource) throw new Error('雷霆網格資源建立失敗');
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
    const coordinates = [];
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const right = Math.min(width, x + step), bottom = Math.min(height, y + step);
        coordinates.push(x, y, right, y, x, bottom, x, bottom, right, y, right, bottom);
      }
    }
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
    if (gl.getError() !== gl.NO_ERROR) throw new Error('雷霆貼圖載入失敗');
    return {
      draw(joints) {
        if (gl.isContextLost()) throw new Error('雷霆 WebGL 繪圖內容已中斷');
        for (let i = 0; i < coordinates.length; i += 2) {
          warp(coordinates[i], coordinates[i + 1], joints, pixels, i);
          pixels[i] = (pixels[i] + pad) * 2 / (width + 2 * pad) - 1;
          pixels[i + 1] = 1 - (pixels[i + 1] + pad) * 2 / (height + 2 * pad);
        }
        gl.bufferData(gl.ARRAY_BUFFER, pixels, gl.DYNAMIC_DRAW);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, coordinates.length / 2);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export function createThunderRenderer({ art, layer, target, mode, timing, getLayoutVersion }) {
  if (!isThunderArt(art) || !art.naturalWidth || !art.naturalHeight) throw new Error('雷霆立繪尚未就緒');
  const direction = art.dataset.mirrored === 'true' ? -1 : 1;
  const originalVisibility = art.style.visibility;
  const canvas = mode === 'reduced' ? null : document.createElement('canvas');
  let gl, mesh, layout, version;
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    canvas?.remove();
    art.style.visibility = originalVisibility;
    mesh?.dispose();
    try {
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch (error) {
      warnBattleAnimation('雷霆 WebGL context 清理失敗', error);
    }
  }

  try {
    if (canvas) {
      canvas.className = 'thunder-mesh';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.width = mode === 'full' ? 856 : 428;
      canvas.height = mode === 'full' ? 911 : 456;
      gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false });
      if (!gl) throw new Error('瀏覽器無法使用雷霆 WebGL 網格');
      mesh = createMesh(gl, art, mode === 'full' ? 12 : 24);
      mesh.draw([0, 0, 0, 0, 0]);
      art.after(canvas);
    }

    function measure() {
      const nextVersion = getLayoutVersion();
      if (layout && version === nextVersion) return layout;
      version = nextVersion;
      const stance = art.parentElement.getBoundingClientRect();
      const stage = layer.getBoundingClientRect();
      const ratio = art.naturalWidth / art.naturalHeight;
      const drawHeight = Math.min(art.clientHeight, art.clientWidth / ratio);
      const drawWidth = drawHeight * ratio;
      const left = (art.clientWidth - drawWidth) / 2;
      const top = art.clientHeight - drawHeight;
      const box = { x: stance.left - stage.left + left, y: stance.top - stage.top + top, width: drawWidth, height: drawHeight };
      const separation = Math.abs(target().x - box.x - box.width / 2);
      // 限制窄版舞台的突進距離，為對手保留站位空間。
      const distance = Math.min(separation, Math.max(0, separation - box.width * .82) * 480 / 245);
      if (canvas) {
        const insetX = pad / width * drawWidth, insetY = pad / height * drawHeight;
        Object.assign(canvas.style, {
          left: `${left - insetX}px`, top: `${top - insetY}px`,
          width: `${drawWidth + 2 * insetX}px`, height: `${drawHeight + 2 * insetY}px`,
          transformOrigin: `50% ${drawHeight + insetY}px`,
        });
      }
      layout = { box, distance };
      return layout;
    }
    return {
      render(elapsed) {
        const { box, distance } = measure();
        if (!canvas) return;
        if (elapsed === 0) return;
        const pose = thunderPose(elapsed, timing, mode);
        mesh.draw(pose.joints);
        canvas.style.transform = `translate(${direction * pose.x / 480 * distance}px, ${pose.y / height * box.height}px) rotate(${pose.angle * direction}rad) scale(${direction * pose.scale}, ${pose.scale})`;
        canvas.style.visibility = 'visible';
        art.style.visibility = 'hidden';
      },
      anchor(elapsed) {
        const { box, distance } = measure();
        return thunderFistPoint(thunderPose(elapsed, timing, mode), box, direction, distance);
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
