import { audio } from './audio-manager.js';
import { setRobotArt } from './art.js';
import { createNicknameEditor } from './nickname-editor.js';
import { getEffectMode } from './effect-preferences.js';
import { ROBOT_CATALOG, resolveRobotArt } from './robot-catalog.js';
import { clearRobotGreetings } from './robot-stage.js';

export function createWorkshop(view, onEquip, onReturn) {
  const characters = view.querySelector('.character-options');
  const colors = view.querySelector('.skin-options');
  const exclusive = view.querySelector('[data-exclusive-skin]');
  const stage = view.querySelector('.workshop-preview');
  const scan = view.querySelector('.workshop-scan');
  const energy = view.querySelector('.workshop-energy-ring');
  const controls = view.querySelector('.workshop-controls');
  const image = stage.querySelector('.robot');
  const characterLabel = view.querySelector('[data-preview-character]');
  const description = view.querySelector('[data-preview-description]');
  const skinLabel = view.querySelector('[data-preview-skin]');
  const nameLabel = view.querySelector('[data-preview-name]');
  const stageName = view.querySelector('[data-workshop-stage-name]');
  const stateLabel = view.querySelector('[data-workshop-state]');
  const status = view.querySelector('.workshop-status');
  const equip = view.querySelector('[data-equip]');
  const classic = ROBOT_CATALOG[0];
  const animations = new Set();
  let transition = 0;
  let equipped;
  let draftArt;
  let classicSkin;
  let equipTimer;

  const nickname = createNicknameEditor(view, () => {
    status.hidden = true;
    renderSelection();
  });

  function makeOption(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button ' + className;
    button.dataset.audioCue = 'none';
    button.setAttribute('aria-label', label);
    button.addEventListener('click', onClick);
    return button;
  }

  const cards = ROBOT_CATALOG.map((character) => {
    const button = makeOption(character.label, 'character-option', () => {
      selectArt({ robotId: character.id, robotSkin: character === classic ? classicSkin : undefined });
    });
    button.dataset.robotId = character.id;
    button.dataset.tone = character.tone ?? '';
    const thumbnail = document.createElement('img');
    thumbnail.alt = '';
    thumbnail.loading = 'lazy';
    const title = document.createElement('strong');
    title.textContent = character.label;
    const state = document.createElement('span');
    state.className = 'skin-state';
    button.append(thumbnail, title, state);
    characters.append(button);
    return { button, state, thumbnail, id: character.id };
  });

  const swatches = classic.variants.map(({ skin, label }) => {
    const button = makeOption(label, 'skin-option', () => selectArt({ robotId: classic.id, robotSkin: skin }));
    button.dataset.skin = skin;
    button.textContent = label;
    colors.append(button);
    return { button, skin };
  });

  function getSelection() {
    return { robotId: draftArt.id, robotSkin: draftArt.skin, robotName: nickname.value(), classicSkin };
  }

  function renderSelection() {
    const character = ROBOT_CATALOG.find(({ id }) => id === draftArt.id);
    const selection = getSelection();
    const unchanged = selection.robotId === equipped.robotId &&
      selection.robotSkin === equipped.robotSkin && selection.robotName === equipped.robotName;
    for (const { button, state, id } of cards) {
      const selected = id === character.id;
      const current = id === equipped.robotId;
      button.setAttribute('aria-pressed', String(selected));
      button.dataset.equipped = String(current);
      state.textContent = selected && !unchanged ? '預覽中' : current ? '已裝備' : '';
    }
    for (const { button, skin } of swatches) {
      button.setAttribute('aria-pressed', String(skin === draftArt.skin));
    }
    colors.hidden = character !== classic;
    exclusive.hidden = character === classic;
    view.dataset.tone = character.tone ?? '';
    stage.dataset.skin = draftArt.skin;
    stateLabel.textContent = unchanged ? '目前裝備' : '預覽中';
    stateLabel.dataset.preview = String(!unchanged);
    characterLabel.textContent = character.label;
    description.textContent = character.description;
    skinLabel.textContent = draftArt.label;
    nameLabel.textContent = selection.robotName;
    stageName.textContent = selection.robotName;
    equip.disabled = unchanged || nickname.isRolling() || equipTimer !== undefined;
  }

  function cancelTransition() {
    transition += 1;
    for (const animation of animations) animation.cancel();
    animations.clear();
    delete stage.dataset.switching;
  }

  function animate(element, frames, duration) {
    const animation = element.animate(frames, { duration, easing: 'ease-out' });
    animations.add(animation);
    const finish = () => {
      animations.delete(animation);
      if (!animations.size) delete stage.dataset.switching;
    };
    animation.finished.then(finish, finish);
  }

  async function selectArt(selection) {
    if (equipTimer !== undefined) return;
    const next = resolveRobotArt(selection);
    if (next.src === draftArt.src) return;
    cancelTransition();
    clearRobotGreetings(view);
    draftArt = next;
    if (next.id === classic.id) classicSkin = next.skin;
    status.hidden = true;
    setRobotArt(image, selection);
    renderSelection();
    audio.play('skin');
    const mode = getEffectMode();
    if (mode === 'reduced') return;
    const current = transition;
    const decoded = await image.decode().then(() => true, () => false);
    if (!decoded || current !== transition) return;
    stage.dataset.switching = 'true';
    animate(image, [{ opacity: .28 }, { opacity: 1 }], mode === 'simple' ? 160 : 340);
    if (mode === 'full') {
      animate(scan, [{ opacity: 0, translate: '0 -35%' }, { opacity: 1, offset: .33 }, { opacity: 0, translate: '0 40%' }], 420);
      pulseEnergy(470);
    }
  }

  function pulseEnergy(duration) {
    animate(energy, [
      { opacity: 0, transform: 'scale(.7)' },
      { opacity: .92, transform: 'scale(1)', offset: .34 },
      { opacity: 0, transform: 'scale(1.14)' },
    ], duration);
  }

  function close() {
    cancelTransition();
    nickname.close();
    clearTimeout(equipTimer);
    equipTimer = undefined;
    controls.inert = false;
    delete view.dataset.equipping;
  }

  equip.addEventListener('click', () => {
    if (equip.disabled) return;
    cancelTransition();
    equipped = getSelection();
    controls.inert = true;
    view.dataset.equipping = 'true';
    const mode = getEffectMode();
    if (mode === 'full') pulseEnergy(650);
    equipTimer = setTimeout(onReturn, mode === 'full' ? 950 : 680);
    renderSelection();
    onEquip(equipped);
    audio.play('equip');
    status.textContent = '裝備成功！即將返回基地';
    status.hidden = false;
  });

  return {
    open(profile) {
      close();
      for (const { thumbnail, id } of cards) {
        if (!thumbnail.hasAttribute('src')) setRobotArt(thumbnail, { robotId: id });
      }
      view.dataset.motion = getEffectMode();
      draftArt = resolveRobotArt(profile);
      classicSkin = draftArt.id === classic.id ? draftArt.skin : resolveRobotArt(profile.classicSkin).skin;
      nickname.open(profile.robotName);
      equipped = getSelection();
      setRobotArt(image, equipped);
      status.hidden = true;
      renderSelection();
    },
    close,
  };
}
