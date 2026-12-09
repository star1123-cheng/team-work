const DEFAULT_ROBOT_ID = 'classic';

const originalArt = '/assets/teachbot-art/';
const newArt = '/assets/robots/';

const greetings = {
  classic: ['能量滿格！一起出發吧！', '小老師，今天來解哪一題？', '叮！我想到一個新做法！', '準備好了！先從第一步開始。', '亮起來吧！每個想法都值得一試。'],
  dragon: ['勇氣點火！這題我們一起闖！', '難題來了？我正想練習呢！', '先看清題目，再勇敢出發！', '卡住就換條路，我陪你試。', '用你的解法，點亮我的火焰！'],
  rabbit: ['蹦！小老師，今天有新點子嗎？', '我的長耳朵準備好聽解法囉！', '慢慢跳，一小步也是進步。', '我找到一個線索，快來看看！', '解題前，先跟我數一、二、三！'],
  shadow: ['安靜看看，線索就藏在題目裡。', '我看見兩條路，你想試哪一條？', '不急，讓想法慢慢清楚。', '換個角度，也許就看見答案。', '今天的謎題，留給你我一起想。'],
  angel: ['每一次願意嘗試，都值得鼓掌。', '先深呼吸，我會陪著你。', '你想到哪一步了？我們接著走。', '一步一步來，想清楚就好。', '把你學會的教我，我想聽。'],
  titan: ['基礎打穩，再往上加一層！', '這次卡住，下次就知道從哪裡開始。', '需要幫手嗎？我在這裡。', '把大題拆成小題，我們一起搬！', '再試一次，就是練習的力量！'],
  cat: ['咦？這個數字為什麼在這裡？', '我聞到線索了！一起找找看。', '好奇心出動！你猜下一步是什麼？', '換個方法試試，看看會發生什麼！', '收集到一個新想法，太好了！'],
  cosmic: ['星際任務啟動！一起探索吧。', '我的雷達找到一道新題目！', '每個夥伴都值得時間想一想。', '就算繞遠一點，也能找到新路。', '把學會的方法分享給夥伴吧！'],
};

const characters = [
  {
    id: DEFAULT_ROBOT_ID,
    battleFacing: 'right',
    label: '雷霆裁決者',
    englishName: 'Thunder Judicator',
    description: '充滿活力的冒險夥伴，隨時準備迎接挑戰！',
    variants: [
      { skin: 'blue', label: '科技藍', src: originalArt + 'robot-blue.webp' },
      { skin: 'red', label: '烈焰紅', src: originalArt + 'robot-red.webp' },
      { skin: 'green', label: '極光綠', src: originalArt + 'robot-green.webp' },
    ],
  },
  ...[
    ['dragon', '焚天赤龍', 'Inferno Dragon', '擁有火焰般的勇氣，越困難越不退縮。', 'ember', .42, .58, 'left'],
    ['rabbit', '幻月星兔', 'Lunar Phantom', '看起來可愛，卻藏著驚人的智慧。', 'moon', .48, .64, 'left'],
    ['shadow', '暗夜弒神者', 'Shadow Reaper', '冷靜而神秘，擅長觀察與思考。', 'violet', .49, .53, 'left'],
    ['angel', '六翼神諭者', 'Divine Seraph', '溫柔的守護者，陪伴夥伴一起成長。', 'gold', .50, .56, 'front'],
    ['titan', '泰坦破滅者', 'Titan Destroyer', '堅定可靠，每一次失敗都讓它更加強大。', 'ember', .50, .56, 'front'],
    ['cat', '幻影靈貓', 'Phantom Lynx', '好奇心旺盛，喜歡探索未知的知識。', 'mint', .46, .58, 'left'],
    ['cosmic', '星穹守望者', 'Cosmic Guardian', '來自遙遠星際，夢想探索無限可能。', 'violet', .50, .50, 'front'],
  ].map(([id, label, englishName, description, tone, x, y, battleFacing]) => ({
    id,
    label,
    englishName,
    description,
    tone,
    battleFacing,
    effectAnchor: Object.freeze({ x, y }),
    variants: [{ skin: 'original', label: '專屬配色', src: newArt + `robot-${id}.webp` }],
  })),
];

export const ROBOT_CATALOG = Object.freeze(characters.map((character) => Object.freeze({
  ...character,
  greetings: Object.freeze(greetings[character.id]),
  variants: Object.freeze(character.variants.map((variant) => Object.freeze(variant))),
})));

export function getRobotCharacter(robotId) {
  return ROBOT_CATALOG.find(({ id }) => id === robotId) ?? ROBOT_CATALOG[0];
}

// 舊帳號可能只有 robotSkin。暱稱由使用者設定獨立管理。
export function resolveRobotArt(selection) {
  const selectionSkin = typeof selection === 'string' ? selection : selection?.robotSkin;
  const character = getRobotCharacter(selection?.robotId);
  const variant = character.variants.find(({ skin }) => skin === selectionSkin) ?? character.variants[0];
  return { id: character.id, battleFacing: character.battleFacing, ...variant };
}

// 特效定位使用立繪內的相對座標，從左上角起算。
const defaultEffectAnchor = Object.freeze({ x: .5, y: .52 });

export function getRobotEffectAnchor(robotId) {
  return ROBOT_CATALOG.find(({ id }) => id === robotId)?.effectAnchor ?? defaultEffectAnchor;
}

export function getRobotGreetings(robotId) {
  return getRobotCharacter(robotId).greetings;
}
