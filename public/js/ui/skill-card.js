const difficultyLabels = { 1: '基礎', 2: '進階', 3: '挑戰' };

export function makeText(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function unitMark(unit) {
  if (/分數|約分|通分/.test(unit)) return '分';
  if (/小數/.test(unit)) return '0.1';
  if (/幾何|面積|體積|角|圖形|圓|周長/.test(unit)) return '△';
  if (/乘/.test(unit)) return '×';
  if (/除/.test(unit)) return '÷';
  if (/減/.test(unit)) return '−';
  if (/加/.test(unit)) return '＋';
  return '＝';
}

export function skillContents(question) {
  const fragment = document.createDocumentFragment();
  const unit = question.unit || '數學技能';
  const header = document.createElement('span');
  header.className = 'skill-card-header';
  const mark = makeText('span', 'skill-unit-mark', unitMark(unit));
  mark.setAttribute('aria-hidden', 'true');
  const labels = document.createElement('span');
  labels.append(makeText('strong', 'skill-unit', unit));
  if (question.grade) labels.append(makeText('span', 'skill-grade', `${question.grade} 年級`));
  header.append(mark, labels);
  fragment.append(header, makeText('span', 'skill-question', question.text));
  if (difficultyLabels[question.difficulty]) {
    const stars = makeText('span', 'skill-stars', '★'.repeat(question.difficulty));
    stars.setAttribute('aria-label', `${question.difficulty} 星難度・${difficultyLabels[question.difficulty]}`);
    fragment.append(stars);
  }
  return fragment;
}
