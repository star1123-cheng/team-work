import { resolveRobotArt } from './robot-catalog.js';

export const ART_PATH = '/assets/teachbot-art/';

function applyRobotArt(image, { id, skin, src }) {
  image.src = src;
  image.dataset.robotId = id;
  image.dataset.skin = skin;
}

export function setRobotArt(image, selection) {
  applyRobotArt(image, resolveRobotArt(selection));
}

export function setBattleRobotArt(image, selection, facing) {
  const art = resolveRobotArt(selection);
  applyRobotArt(image, art);
  // 正面立繪以左側為原圖，右側使用鏡像。
  const originalFacing = art.battleFacing === 'front' ? 'right' : art.battleFacing;
  image.dataset.facing = facing;
  image.dataset.mirrored = String(originalFacing !== facing);
}
