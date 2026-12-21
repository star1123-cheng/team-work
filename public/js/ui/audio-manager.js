import { createSynth, tracks } from './audio-synth.js';

const storageKey = 'teachbot.audioPreferences';
const defaults = { muted: false, music: 25, effects: 50, countdown: true };
const fadeOut = .22;
const fadeIn = .24;
const limit = 8;
const volume = (value, fallback) => Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : fallback;

function normalize(value = {}) {
  return {
    muted: typeof value.muted === 'boolean' ? value.muted : defaults.muted,
    music: volume(value.music, defaults.music),
    effects: volume(value.effects, defaults.effects),
    countdown: typeof value.countdown === 'boolean' ? value.countdown : defaults.countdown,
  };
}

function loadPreferences() {
  try {
    return normalize(JSON.parse(localStorage.getItem(storageKey)) ?? {});
  } catch {
    return { ...defaults };
  }
}

let preferences = loadPreferences();
let scene = 'login';
let pendingResult;
let context;
let synth;
let musicMix;
let effectMix;
let master;
let track;
let fadeTimer;
let resumeTask;
let suspendTask;
let pageActive = true;
let started = false;
let ducked = false;
let pausedStep = 0;
let lastCueTime = -Infinity;
let deadlineKey;
const countdownSeconds = new Set();
const groups = new Set();
const listeners = new Set();
const gainTargets = new WeakMap();

const visible = () => pageActive && document.visibilityState !== 'hidden';
const ready = () => context?.state === 'running';

function notify() {
  for (const listener of listeners) listener({ ...preferences }, ready());
}

function ramp(param, value, duration) {
  if (gainTargets.get(param) === value) return;
  const now = context.currentTime;
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(value, now + duration);
  gainTargets.set(param, value);
}

function applyMix() {
  if (!context) return;
  ramp(master.gain, preferences.muted ? 0 : .82, .024);
  ramp(musicMix.gain, preferences.music / 100 * (ducked ? .46 : 1), .1);
  ramp(effectMix.gain, preferences.effects / 100, .045);
}

function disconnect(group) {
  for (const [source, release] of group.sources) {
    try { source.stop(); } catch { /* 音源可能已結束。 */ }
    release(false);
  }
  group.output.disconnect();
}

function stopCue(group) {
  if (!groups.delete(group)) return;
  disconnect(group);
}

function clearCues(scopes) {
  // 只清理本次呼叫開始時的音源，避免同步重入新增的音源被停止。
  for (const group of [...groups]) {
    if (!scopes || scopes.includes(group.scope)) stopCue(group);
  }
}

function stopTrack({ preservePosition = false } = {}) {
  clearTimeout(fadeTimer);
  fadeTimer = undefined;
  if (!track) return;
  if (preservePosition && track.scene === scene) pausedStep = track.step;
  clearInterval(track.interval);
  track.file?.pause();
  track.file?.removeAttribute('src');
  track.media?.disconnect();
  disconnect(track);
  track = undefined;
}

function makeGroup(destination, initialGain = 1) {
  const output = context.createGain();
  output.gain.value = initialGain;
  output.connect(destination);
  return { output, sources: new Map() };
}

function schedule(group, score) {
  const stepLength = 30 / score.bpm;
  const next = () => {
    if (!ready() || track !== group) return;
    const now = context.currentTime;
    if (group.nextTime < now) group.nextTime = now + .02;
    while (group.nextTime < now + .13) {
      synth.step(group, score, group.step, group.nextTime);
      group.step += 1;
      group.nextTime += stepLength;
    }
  };
  group.interval = setInterval(() => {
    try { next(); } catch { stopTrack(); }
  }, 32);
  next();
}

function startTrack(score) {
  const group = makeGroup(musicMix, 0);
  Object.assign(group, { scene, nextTime: context.currentTime + .025, step: pausedStep });
  track = group;
  ramp(group.output.gain, .8, fadeIn);
  if (!score.loopFile) {
    schedule(group, score);
    return;
  }
  // 本機素材可由曲目設定指定，播放失敗時使用同一曲目的合成編曲。
  const file = new Audio(score.loopFile);
  group.file = file;
  file.loop = true;
  group.media = context.createMediaElementSource(file);
  group.media.connect(group.output);
  Promise.resolve(file.play()).catch(() => {
    if (track !== group || !ready() || !visible()) return;
    file.pause();
    group.media.disconnect();
    try { schedule(group, score); } catch { stopTrack(); }
  });
}

function updateScene() {
  if (!ready() || !visible() || preferences.muted || fadeTimer !== undefined) return;
  if (track && track.scene !== scene) {
    ramp(track.output.gain, 0, fadeOut);
    fadeTimer = setTimeout(() => {
      stopTrack();
      sync();
    }, fadeOut * 1000 + 6);
    return;
  }
  if (!track && tracks[scene]) startTrack(tracks[scene]);
  if (scene === 'result' && pendingResult) {
    const cue = pendingResult;
    pendingResult = undefined;
    audio.play(cue, 'result');
  }
}

function sync() {
  try { updateScene(); } catch { stopTrack(); }
  notify();
}

function initialize() {
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) return;
  const instance = new Context();
  try {
    const limiter = instance.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 13;
    limiter.ratio.value = 8;
    limiter.attack.value = .004;
    limiter.release.value = .19;
    master = instance.createGain();
    master.gain.value = 0;
    musicMix = instance.createGain();
    effectMix = instance.createGain();
    musicMix.connect(master);
    effectMix.connect(master);
    master.connect(limiter);
    limiter.connect(instance.destination);
    synth = createSynth(instance);
    context = instance;
    applyMix();
    instance.addEventListener('statechange', () => {
      if (!ready()) {
        stopTrack({ preservePosition: true });
        clearCues();
      }
      sync();
    });
  } catch (error) {
    void instance.close().catch(() => {});
    throw error;
  }
}

function resume() {
  if (!context || !visible() || !started || preferences.muted || resumeTask || suspendTask) return;
  if (ready()) {
    sync();
    return;
  }
  try {
    resumeTask = Promise.resolve(context.resume()).catch(() => {}).finally(() => {
      resumeTask = undefined;
      if (visible()) sync();
      else pause();
    });
  } catch { /* 降級為無聲，等待下次操作。 */ }
}

function unlock(event) {
  if (!event.isTrusted || navigator.userActivation?.isActive === false || !visible() || preferences.muted) return;
  try {
    if (!context) initialize();
    if (!context) return;
    started = true;
    resume();
  } catch { /* 音訊不可用時保留遊戲操作。 */ }
}

function pause() {
  stopTrack({ preservePosition: true });
  clearCues();
  pendingResult = undefined;
  if (!context || suspendTask || context.state !== 'running') return;
  try {
    suspendTask = Promise.resolve(context.suspend()).catch(() => {}).finally(() => {
      suspendTask = undefined;
      if (visible()) resume();
      else notify();
    });
  } catch { /* 瀏覽器可能已暫停音訊。 */ }
}

function play(name, scope = 'ui') {
  const musicCue = scope === 'result';
  if (!ready() || !visible() || preferences.muted || (musicCue ? preferences.music : preferences.effects) === 0) return;
  const now = context.currentTime;
  if (scope === 'ui' && now - lastCueTime < .045) return;
  const duplicate = [...groups].some((group) => group.name === name && now - group.startedAt < .075);
  if (duplicate) return;
  if (groups.size >= limit) {
    const oldest = [...groups].find((group) => group.scope === 'ui') ?? groups.values().next().value;
    stopCue(oldest);
  }
  let group;
  try {
    group = makeGroup(musicCue ? musicMix : effectMix);
    Object.assign(group, { name, scope, startedAt: now, onIdle: () => stopCue(group) });
    groups.add(group);
    synth.cue(group, name, now + .008);
    if (!group.sources.size) stopCue(group);
    if (scope === 'ui') lastCueTime = now;
  } catch {
    if (group) stopCue(group);
  }
}

export const audio = {
  unlock,
  play,
  clearCueScope(scope) { clearCues([scope]); },
  subscribe(listener) {
    listeners.add(listener);
    listener({ ...preferences }, ready());
    return () => listeners.delete(listener);
  },
  setPreferences(update) {
    preferences = normalize({ ...preferences, ...update });
    try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* 本次預覽仍可調整。 */ }
    try {
      applyMix();
      if (preferences.muted) {
        stopTrack({ preservePosition: true });
        clearCues();
      } else {
        resume();
      }
    } catch { /* 音訊故障時維持無聲。 */ }
    notify();
  },
  resetPreferences() { audio.setPreferences(defaults); },
  setScene(next, resultCue) {
    if (scene === next) return;
    scene = next;
    pausedStep = 0;
    pendingResult = resultCue;
    clearCues(['battle', 'countdown', 'result', 'skill-collection', 'skill-battle', 'skill-reward']);
    try {
      ducked = false;
      applyMix();
      sync();
    } catch { /* 場景導航不依賴音訊。 */ }
  },
  setAnswering(answering) {
    if (ducked === answering) return;
    ducked = answering;
    try { applyMix(); } catch { /* 場景導航不依賴音訊。 */ }
  },
  countdown(deadline, seconds) {
    if (deadline !== deadlineKey) {
      deadlineKey = deadline;
      countdownSeconds.clear();
    }
    if (deadline === null || seconds < 1 || seconds > 3 || countdownSeconds.has(seconds)) return;
    countdownSeconds.add(seconds);
    if (preferences.countdown) audio.play('countdown', 'countdown');
  },
  clearBattle() { clearCues(['battle', 'countdown']); },
};

for (const type of ['pointerup', 'keydown', 'click']) {
  document.addEventListener(type, unlock, { capture: true, passive: true });
}
document.addEventListener('visibilitychange', () => visible() ? resume() : pause());
window.addEventListener('pagehide', () => { pageActive = false; pause(); });
window.addEventListener('pageshow', () => { pageActive = true; resume(); });
