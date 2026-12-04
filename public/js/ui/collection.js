import { createNotice } from './components.js';

import { makeText, skillContents } from './skill-card.js';

export function createCollection(view, onRetry) {
  const grid = view.querySelector('.collection-grid');
  const filters = view.querySelector('.collection-filters');
  const unit = view.querySelector('[data-unit-filter]');
  const filterButtons = [...filters.querySelectorAll('[data-filter]')];
  const stats = [...view.querySelectorAll('[data-count]')];
  const result = view.querySelector('.collection-results');
  const status = view.querySelector('.collection-status');
  const detail = view.querySelector('.skill-detail');
  const detailBody = detail.querySelector('[data-skill-detail]');
  let questions = [];
  let difficulty = 'all';
  let selectedCard;

  function clearDetail() {
    selectedCard?.removeAttribute('data-selected');
    selectedCard = null;
    detailBody.replaceChildren();
  }

  function showDetail(question, card) {
    selectedCard = card;
    card.dataset.selected = 'true';
    detail.dataset.difficulty = question.difficulty;
    detailBody.replaceChildren(skillContents(question));
    detail.showModal();
  }

  function renderCards() {
    const visible = questions.filter((item) =>
      (difficulty === 'all' || String(item.difficulty) === difficulty) &&
      (!unit.value || item.unit === unit.value));
    result.textContent = `顯示 ${visible.length} / ${questions.length} 道技能`;
    grid.replaceChildren(...visible.map((question) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'button skill-collectible';
      card.dataset.difficulty = question.difficulty;
      card.setAttribute('aria-haspopup', 'dialog');
      card.append(skillContents(question), makeText('span', 'skill-open', '查看技能 ›'));
      card.addEventListener('click', () => showDetail(question, card));
      return card;
    }));
    status.replaceChildren();
    if (!visible.length) status.append(createNotice('這個分類還沒有技能，試試其他篩選條件吧！'));
  }

  for (const button of filterButtons) {
    button.addEventListener('click', () => {
      difficulty = button.dataset.filter;
      for (const option of filterButtons) option.setAttribute('aria-pressed', String(option === button));
      renderCards();
    });
  }
  unit.addEventListener('change', renderCards);
  detail.addEventListener('close', clearDetail);

  return {
    render(data, state) {
      questions = data ?? [];
      filters.hidden = !questions.length;
      for (const count of stats) {
        const key = count.dataset.count;
        count.textContent = !data ? '—' : key === 'all' ? questions.length
          : questions.filter((question) => String(question.difficulty) === key).length;
      }
      grid.replaceChildren();
      status.replaceChildren();
      result.textContent = '';
      if (!questions.length) {
        if (state === 'error') {
          const retry = document.createElement('button');
          retry.type = 'button';
          retry.className = 'button button-secondary';
          retry.textContent = '再試一次';
          retry.addEventListener('click', onRetry);
          status.append(createNotice('技能暫時讀取失敗，請再試一次。', { error: true }), retry);
        } else if (state === 'loading') {
          const notice = createNotice('正在讀取你的技能…');
          notice.classList.add('notice-loading');
          status.append(notice);
          view.querySelector('h1').focus({ preventScroll: true });
        } else {
          status.append(createNotice('收藏室還是空的。學會第一道題目，就能在這裡找到它！'));
        }
        return;
      }
      const units = [...new Set(questions.map((item) => item.unit).filter(Boolean))].sort();
      const previousUnit = unit.value;
      unit.replaceChildren(new Option('全部單元', ''), ...units.map((value) => new Option(value, value)));
      unit.value = units.includes(previousUnit) ? previousUnit : '';
      renderCards();
    },
    close() {
      if (detail.open) detail.close();
      clearDetail();
    },
  };
}
