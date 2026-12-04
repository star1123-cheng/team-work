import { ROBOT_NAMES } from '../mock-data.js';
import { audio } from './audio-manager.js';
import { getEffectMode } from './effect-preferences.js';
import {
  NICKNAME_PARTS, chooseNicknameWord, createNicknameDraft, getNickname,
  shuffleNickname, stepNicknameWord, toggleNicknameLock, unlockNickname,
} from './nickname-catalog.js';

export function createNicknameEditor(view, onChange) {
  const preset = view.querySelector('[data-workshop-name]');
  const parts = view.querySelector('[data-nickname-parts]');
  const shuffle = view.querySelector('[data-nickname-shuffle]');
  const unlock = view.querySelector('[data-nickname-unlock]');
  const lockNote = view.querySelector('[data-nickname-lock-note]');
  let draft = createNicknameDraft();
  let roll;
  shuffle.dataset.audioCue = unlock.dataset.audioCue = 'none';

  preset.add(new Option('三段式暱稱', ''));
  for (const name of ROBOT_NAMES) preset.add(new Option(name, name));

  const cards = NICKNAME_PARTS.map(({ label, words }, part) => {
    const card = document.createElement('fieldset');
    card.className = 'nickname-part';
    card.dataset.part = String(part);
    const legend = document.createElement('legend');
    legend.textContent = label;
    const row = document.createElement('div');
    row.className = 'nickname-part-controls';
    const previous = makeButton('‹', label + '上一個', () => update(stepNicknameWord(draft, part, -1), 'click'));
    const next = makeButton('›', label + '下一個', () => update(stepNicknameWord(draft, part, 1), 'click'));
    const slot = document.createElement('div');
    slot.className = 'nickname-slot';
    const display = document.createElement('div');
    display.className = 'nickname-reel';
    display.setAttribute('aria-hidden', 'true');
    const select = document.createElement('select');
    select.className = 'input';
    select.setAttribute('aria-label', label);
    words.forEach((word, index) => select.add(new Option(word, String(index))));
    select.addEventListener('change', () => update(chooseNicknameWord(draft, part, Number(select.value)), 'click'));
    const lock = makeButton('', '鎖定' + label, () => update(toggleNicknameLock(draft, part), 'skill'));
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('class', 'icon');
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    icon.append(use);
    const lockText = document.createElement('span');
    lock.append(icon, lockText);
    slot.append(display, select);
    row.append(previous, slot, next, lock);
    card.append(legend, row);
    parts.append(card);
    return { card, previous, next, select, lock, lockText, use, display };
  });

  function makeButton(text, label, action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-secondary';
    button.dataset.audioCue = 'none';
    button.textContent = text;
    button.setAttribute('aria-label', label);
    button.addEventListener('click', action);
    return button;
  }

  function render() {
    preset.value = draft.legacyName ?? '';
    preset.disabled = Boolean(roll);
    cards.forEach(({ card, previous, next, select, lock, lockText, use, display }, part) => {
      const locked = draft.locked[part];
      select.value = String(draft.indices[part]);
      previous.disabled = next.disabled = select.disabled = locked || Boolean(roll);
      lock.disabled = Boolean(roll);
      card.dataset.locked = String(locked);
      lockText.textContent = locked ? '已鎖定' : '未鎖定';
      use.setAttribute('href', '/assets/icons.svg#' + (locked ? 'lock' : 'unlock'));
      lock.setAttribute('aria-pressed', String(locked));
      showWord(display, NICKNAME_PARTS[part].words[draft.indices[part]]);
    });
    const allLocked = draft.locked.every(Boolean);
    shuffle.disabled = Boolean(roll) || allLocked;
    lockNote.hidden = !allLocked;
    unlock.disabled = Boolean(roll) || !draft.locked.some(Boolean);
  }

  function showWord(display, word) {
    const line = document.createElement('span');
    line.textContent = word;
    display.replaceChildren(line);
  }

  function update(next, cue) {
    if (roll || next === draft) return;
    const oldName = getNickname(draft);
    draft = next;
    render();
    if (cue) audio.play(cue);
    if (oldName !== getNickname(draft)) onChange();
  }

  async function spin() {
    if (roll || shuffle.disabled) return;
    const next = shuffleNickname(draft);
    const mode = getEffectMode();
    audio.play('skin');
    if (mode === 'reduced') {
      update(next);
      return;
    }

    const current = { animations: [] };
    roll = current;
    render();
    onChange();
    const stops = [];
    let order = 0;
    for (const [part, { display, card }] of cards.entries()) {
      if (draft.locked[part]) continue;
      const words = NICKNAME_PARTS[part].words;
      const steps = mode === 'simple' ? 4 : 8;
      for (let offset = 1; offset <= steps; offset += 1) {
        const line = document.createElement('span');
        line.textContent = offset === steps ? words[next.indices[part]] :
          words[(draft.indices[part] + offset) % words.length];
        display.append(line);
      }
      card.dataset.rolling = 'true';
      const animation = display.animate([
        { transform: 'translateY(0)' },
        { transform: `translateY(-${steps / (steps + 1) * 100}%)` },
      ], { duration: mode === 'simple' ? 180 + order * 45 : 430 + order * 90, easing: 'cubic-bezier(.18,.62,.36,1)', fill: 'forwards' });
      order += 1;
      current.animations.push(animation);
      stops.push(animation.finished.then(() => {
        if (roll !== current) return;
        showWord(display, words[next.indices[part]]);
        delete card.dataset.rolling;
        animation.cancel();
      }, () => {}));
    }
    await Promise.all(stops);
    if (roll !== current) return;
    roll = null;
    update(next);
  }

  function close() {
    const current = roll;
    roll = null;
    for (const animation of current?.animations ?? []) animation.cancel();
    for (const { card } of cards) delete card.dataset.rolling;
    if (current) render();
  }

  shuffle.addEventListener('click', spin);
  unlock.addEventListener('click', () => update(unlockNickname(draft), 'skill'));
  preset.addEventListener('change', () => {
    update({ ...draft, legacyName: preset.value || null });
  });

  return {
    open(name) {
      close();
      draft = createNicknameDraft(name);
      render();
    },
    close,
    isRolling: () => Boolean(roll),
    value: () => getNickname(draft),
  };
}
