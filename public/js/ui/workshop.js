import { ROBOT_NAMES, ROBOT_SKINS } from '../mock-data.js';
import { audio } from './audio-manager.js';
import { setRobotArt } from './art.js';

const skinNames = { blue: '科技藍', red: '烈焰紅', green: '極光綠' };

export function createWorkshop(view, onEquip) {
  const options = view.querySelector('.skin-options');
  const stage = view.querySelector('.workshop-preview');
  const scan = view.querySelector('.workshop-scan');
  const image = stage.querySelector('.robot');
  const name = view.querySelector('[data-workshop-name]');
  const skinLabel = view.querySelector('[data-preview-skin]');
  const nameLabel = view.querySelector('[data-preview-name]');
  const status = view.querySelector('.workshop-status');
  const equip = view.querySelector('[data-equip]');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  let draftSkin;
  let equippedSkin;
  let transitionId = 0;

  const cards = ROBOT_SKINS.map((skin) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button skin-option';
    button.dataset.skin = skin;
    button.dataset.audioCue = 'none';
    const thumbnail = document.createElement('img');
    thumbnail.alt = '';
    thumbnail.width = 112;
    thumbnail.height = 122;
    thumbnail.loading = 'lazy';
    setRobotArt(thumbnail, skin);
    const label = document.createElement('strong');
    label.textContent = skinNames[skin];
    const state = document.createElement('span');
    state.className = 'skin-state';
    button.append(thumbnail, label, state);
    button.addEventListener('click', () => void selectSkin(skin));
    return { button, thumbnail, state, skin };
  });
  options.replaceChildren(...cards.map(({ button }) => button));
  for (const robotName of ROBOT_NAMES) name.add(new Option(robotName, robotName));

  function renderSelection() {
    for (const { button, state, skin } of cards) {
      button.setAttribute('aria-pressed', String(draftSkin === skin));
      button.dataset.equipped = String(equippedSkin === skin);
      state.textContent = equippedSkin === skin ? '已裝備' : draftSkin === skin ? '已選取' : '';
    }
    nameLabel.textContent = name.value;
    skinLabel.textContent = skinNames[draftSkin];
  }

  function cancelTransition() {
    transitionId += 1;
    for (const animation of animations) animation.cancel();
    animations.clear();
    delete stage.dataset.switching;
    equip.disabled = false;
  }

  function animate(element, frames, options) {
    const animation = element.animate(frames, options);
    animations.add(animation);
    return animation;
  }

  async function selectSkin(skin) {
    if (draftSkin === skin) return;
    audio.play('skin');
    cancelTransition();
    const current = transitionId;
    draftSkin = skin;
    status.hidden = true;
    renderSelection();
    if (reducedMotion.matches || image.dataset.skin === skin) {
      setRobotArt(image, skin);
      stage.dataset.skin = skin;
      return;
    }

    equip.disabled = true;
    const thumbnail = cards.find((card) => card.skin === skin).thumbnail;
    await thumbnail.decode().catch(() => {});
    if (current !== transitionId) return;

    stage.dataset.switching = 'true';
    stage.dataset.skin = skin;
    animate(scan, [{ opacity: 0, translate: '0 -100%' }, { opacity: 1, offset: 0.38 }, { opacity: 0, translate: '0 100%' }],
      { duration: 480, easing: 'ease-in-out' });
    const fadeOut = animate(image, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
    await fadeOut.finished.catch(() => {});
    if (current !== transitionId) return;

    setRobotArt(image, skin);
    fadeOut.cancel();
    animations.delete(fadeOut);
    const fadeIn = animate(image, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
    await fadeIn.finished.catch(() => {});
    if (current === transitionId) cancelTransition();
  }

  name.addEventListener('change', () => {
    status.hidden = true;
    renderSelection();
  });
  equip.addEventListener('click', () => {
    equippedSkin = draftSkin;
    onEquip({ robotName: name.value, robotSkin: equippedSkin });
    audio.play('equip');
    renderSelection();
    status.hidden = false;
    status.textContent = `已裝備 ${skinNames[equippedSkin]}！返回基地查看本次預覽。`;
  });

  return {
    open(profile) {
      cancelTransition();
      equippedSkin = ROBOT_SKINS.includes(profile.robotSkin) ? profile.robotSkin : ROBOT_SKINS[0];
      draftSkin = equippedSkin;
      name.value = ROBOT_NAMES.includes(profile.robotName) ? profile.robotName : ROBOT_NAMES[0];
      stage.dataset.skin = draftSkin;
      setRobotArt(image, draftSkin);
      status.hidden = true;
      renderSelection();
    },
    close: cancelTransition,
  };
}
