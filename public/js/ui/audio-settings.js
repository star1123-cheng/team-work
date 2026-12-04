import { audio } from './audio-manager.js';

const panel = document.getElementById('audio-dialog');
const muted = document.getElementById('audio-muted');
const countdown = document.getElementById('audio-countdown');
const music = document.getElementById('audio-music');
const effects = document.getElementById('audio-effects');
const enable = document.getElementById('audio-enable');
const status = document.getElementById('audio-status');
const muteButtons = [...document.querySelectorAll('[data-audio-mute]')];
let preferences;

audio.subscribe((settings, ready) => {
  preferences = settings;
  muted.checked = settings.muted;
  countdown.checked = settings.countdown;
  music.value = settings.music;
  effects.value = settings.effects;
  music.setAttribute('aria-valuetext', `${settings.music}%`);
  effects.setAttribute('aria-valuetext', `${settings.effects}%`);
  document.getElementById('audio-music-value').textContent = `${settings.music}%`;
  document.getElementById('audio-effects-value').textContent = `${settings.effects}%`;
  enable.hidden = ready || settings.muted;
  status.textContent = settings.muted ? '已靜音' : ready ? '聲音已開啟' : '聲音尚未啟用';
  for (const button of muteButtons) {
    button.setAttribute('aria-pressed', String(settings.muted));
    button.title = settings.muted ? '取消靜音' : '全域靜音';
    button.querySelector('use').setAttribute('href', `/assets/icons.svg#speaker${settings.muted ? '-off' : ''}`);
  }
});

for (const button of document.querySelectorAll('[data-audio-open]')) {
  button.addEventListener('click', () => {
    if (!panel.open) panel.showModal();
  });
}
for (const button of muteButtons) {
  button.addEventListener('click', (event) => {
    audio.setPreferences({ muted: !preferences.muted });
    audio.unlock(event);
  });
}
muted.addEventListener('change', (event) => {
  audio.setPreferences({ muted: muted.checked });
  audio.unlock(event);
});
countdown.addEventListener('change', () => audio.setPreferences({ countdown: countdown.checked }));
music.addEventListener('input', () => audio.setPreferences({ music: music.valueAsNumber }));
effects.addEventListener('input', () => audio.setPreferences({ effects: effects.valueAsNumber }));
enable.addEventListener('click', audio.unlock);
document.getElementById('audio-reset').addEventListener('click', (event) => {
  audio.resetPreferences();
  audio.unlock(event);
});

document.addEventListener('click', (event) => {
  if (!event.isTrusted) return;
  const control = event.target.closest?.('button, summary');
  if (!control || control.disabled || control.matches('[data-audio-mute], [data-audio-cue="none"]')) return;
  audio.play(control.dataset.audioCue ?? 'click');
}, true);
