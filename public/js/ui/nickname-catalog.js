import { ROBOT_NAMES } from '../mock-data.js';

export const NICKNAME_PARTS = Object.freeze([
  { label: '形容詞', words: '閃亮 酷炫 可愛 活潑 勇敢 機靈 俏皮 溫柔 開朗 帥氣 元氣 神采 靈巧 夢幻 清爽 甜甜 笑咪 亮晶 圓滾 蓬鬆 輕巧 迅捷 沉穩 從容 堅毅 認真 好奇 瀟灑 快樂 俐落 風趣 悠悠 繽紛 酥脆 暖暖 清亮 靜謐 軟萌 飛躍 彩漾' },
  { label: '特色詞', words: '星光 月牙 晨曦 流星 彗星 星河 雲朵 彩虹 微風 浪花 極光 晴空 海風 山嵐 露珠 雪花 棉糖 布丁 果凍 麻糬 橘子 草莓 檸檬 蜜桃 葡萄 芒果 餅乾 奶酪 松果 花火 齒輪 晶片 電波 量子 光束 磁鐵 風車 火箭 飛船 萬花筒' },
  { label: '稱號', words: '隊長 領航員 工程師 發明家 探索家 小博士 導遊 觀星者 研究員 小老師 巡航員 魔術師 音樂家 畫家 廚師 造夢師 旅行家 駕駛員 騎士 守護者 小英雄 冒險家 運動員 先鋒 園丁 氣象員 記錄員 繪圖員 設計師 建築師 測試員 航海家 收藏家 解謎師 補給員 技師 故事家 節奏手 小嚮導 旅人' },
].map(({ label, words }) => Object.freeze({ label, words: Object.freeze(words.split(' ')) })));

const legacySeparator = '・';

function parseNickname(name) {
  if (name.includes(legacySeparator)) {
    const tokens = name.split(legacySeparator);
    const indices = NICKNAME_PARTS.map(({ words }, part) => words.indexOf(tokens[part]));
    return tokens.length === NICKNAME_PARTS.length && indices.every((index) => index >= 0) ? indices : null;
  }

  // 依詞庫比對前綴，讓不同字數的詞也能正確拆回三段。
  const [first, second, title] = NICKNAME_PARTS.map(({ words }) => words);
  for (const [i, adjective] of first.entries()) {
    if (!name.startsWith(adjective)) continue;
    const rest = name.slice(adjective.length);
    for (const [j, feature] of second.entries()) {
      if (!rest.startsWith(feature)) continue;
      const k = title.indexOf(rest.slice(feature.length));
      if (k >= 0) return [i, j, k];
    }
  }
  return null;
}

export function formatRobotNickname(name) {
  if (typeof name !== 'string' || !name) return '我的機器人';
  const indices = name.includes(legacySeparator) ? parseNickname(name) : null;
  return indices ? getNickname({ indices }) : name;
}

export function createNicknameDraft(robotName) {
  const name = typeof robotName === 'string' ? robotName : '';
  const parsed = parseNickname(name);
  return {
    indices: parsed ?? NICKNAME_PARTS.map(() => 0),
    locked: NICKNAME_PARTS.map(() => false),
    legacyName: parsed ? null : ROBOT_NAMES.find((option) => option === name) ?? ROBOT_NAMES[0],
  };
}

export function getNickname(draft) {
  return draft.legacyName ?? NICKNAME_PARTS.map(({ words }, part) => words[draft.indices[part]]).join('');
}

export function chooseNicknameWord(draft, part, index) {
  if (!Number.isInteger(part) || !NICKNAME_PARTS[part] || draft.locked[part]) return draft;
  if (!Number.isInteger(index) || !NICKNAME_PARTS[part].words[index]) return draft;
  return { ...draft, legacyName: null, indices: draft.indices.map((old, i) => i === part ? index : old) };
}

export function stepNicknameWord(draft, part, direction) {
  if (!Number.isInteger(part) || !NICKNAME_PARTS[part] || ![-1, 1].includes(direction)) return draft;
  const count = NICKNAME_PARTS[part].words.length;
  return chooseNicknameWord(draft, part, (draft.indices[part] + direction + count) % count);
}

export function toggleNicknameLock(draft, part) {
  if (!Number.isInteger(part) || !NICKNAME_PARTS[part]) return draft;
  return { ...draft, locked: draft.locked.map((locked, i) => i === part ? !locked : locked) };
}

export function unlockNickname(draft) {
  return { ...draft, locked: NICKNAME_PARTS.map(() => false) };
}

export function shuffleNickname(draft, random = Math.random) {
  if (draft.locked.every(Boolean)) return draft;
  const indices = NICKNAME_PARTS.map(({ words }, part) => {
    const original = draft.indices[part];
    if (draft.locked[part]) return original;
    const value = random();
    const pick = value >= 0 && value < 1 ? Math.floor(value * (words.length - 1)) : 0;
    return pick >= original ? pick + 1 : pick;
  });
  return { ...draft, legacyName: null, indices };
}
