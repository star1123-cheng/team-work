import { resolveRobotArt } from './robot-catalog.js';

export const ART_PATH = '/assets/teachbot-art/';

export function setRobotArt(image, selection) {
  const { id, skin, src } = resolveRobotArt(selection);
  image.src = src;
  image.dataset.robotId = id;
  image.dataset.skin = skin;
}
