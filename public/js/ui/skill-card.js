const difficultyLabels = { 1: '基礎', 2: '進階', 3: '挑戰' };

export function makeText(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export const SKILL_VISUALS = Object.freeze({
  lightning: '雷光衝擊',
  fire: '烈焰爆破',
  ice: '寒冰裂解',
  dimension: '次元裂隙',
  quantum: '量子脈衝',
  matrix: '幻域矩陣',
  time: '時空領域',
  star: '星核裁決',
});

export function classifySkillUnit(unit) {
  if (typeof unit !== 'string' || /百分率|百分比|植樹/.test(unit)) return 'star';
  if (/分數|約分|通分|分母|分子/.test(unit)) return 'dimension';
  if (/小數/.test(unit)) return 'quantum';
  if (/時間|時刻|速率|度量衡|單位換算|單位轉換|長度|重量|容量|容積|測量/.test(unit)) return 'time';
  if (/幾何|面積|體積|角度|三角|圖形|圓|周長|對稱/.test(unit)) return 'matrix';
  if (/四則|混合運算|[加減].*[乘除]|[乘除].*[加減]|乘.*除|除.*乘/.test(unit)) return 'star';
  if (/乘/.test(unit)) return 'fire';
  if (/除/.test(unit)) return 'ice';
  if (/加|減/.test(unit)) return 'lightning';
  return 'star';
}

export function applySkillFrame(element, difficulty) {
  element.classList.add('skill-frame');
  if ([1, 2, 3].includes(difficulty)) element.dataset.difficulty = String(difficulty);
  else delete element.dataset.difficulty;
}

export function createSkillIcon(skill) {
  const icon = document.createElement('img');
  icon.className = 'skill-totem';
  icon.src = `/assets/skills/skill-${skill}.webp`;
  icon.alt = '';
  icon.width = icon.height = 384;
  icon.loading = 'lazy';
  icon.decoding = 'async';
  return icon;
}

export function skillContents(question) {
  const fragment = document.createDocumentFragment();
  const unit = typeof question.unit === 'string' ? question.unit.trim() : '';
  const skill = classifySkillUnit(unit);
  const header = document.createElement('span');
  header.className = 'skill-card-header';
  const labels = makeText('span', 'skill-labels', '');
  labels.append(makeText('strong', 'skill-title', SKILL_VISUALS[skill]),
    makeText('span', 'skill-unit', unit || '未標示單元'));
  if (question.grade) labels.append(makeText('span', 'skill-grade', `${question.grade} 年級`));
  if (difficultyLabels[question.difficulty]) {
    const stars = makeText('span', 'skill-stars', '★'.repeat(question.difficulty));
    stars.setAttribute('aria-label', `${question.difficulty} 星難度・${difficultyLabels[question.difficulty]}`);
    labels.append(stars);
  }
  header.append(createSkillIcon(skill), labels);
  fragment.append(header, makeText('span', 'skill-question', question.text));
  return fragment;
}
