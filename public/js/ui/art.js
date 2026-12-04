import { ROBOT_SKINS } from '../mock-data.js';

export const ART_PATH = '/assets/teachbot-art/';

export function setRobotArt(image, skin) {
  const selected = ROBOT_SKINS.includes(skin) ? skin : 'blue';
  image.src = `${ART_PATH}robot-${selected}.webp`;
  image.dataset.skin = selected;
}
