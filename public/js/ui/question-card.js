/** 題目卡只顯示前端可讀的題目資料。 */
export function createQuestionCard(question, { action, used = false } = {}) {
  const card = document.createElement(action ? 'button' : 'article');
  card.className = action ? 'button question-card' : 'question-card';
  if (action) {
    card.type = 'button';
    card.disabled = used;
    card.addEventListener('click', action);
  }

  const details = document.createElement('span');
  details.className = 'question-details';
  const metadata = [question.grade ? `${question.grade} 年級` : '', question.unit].filter(Boolean);
  details.textContent = metadata.join('・');

  const body = document.createElement('span');
  body.className = 'question-text';
  body.textContent = question.text;

  const rating = document.createElement('span');
  rating.className = 'question-stars';
  if ([1, 2, 3].includes(question.difficulty)) {
    rating.textContent = '★'.repeat(question.difficulty) + '☆'.repeat(3 - question.difficulty);
    rating.setAttribute('aria-label', `難度 ${question.difficulty} 星`);
  }

  card.append(details, body, rating);
  if (used) {
    const status = document.createElement('span');
    status.className = 'question-details';
    status.textContent = '已使用';
    card.append(status);
  }
  return card;
}
