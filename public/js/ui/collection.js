import { createNotice } from './components.js';
import { createSkillMotion } from './skill-motion.js';
import { applySkillFrame, classifySkillUnit, createSkillIcon, makeText, SKILL_VISUALS, skillContents } from './skill-card.js';

const collectionLimit = 50;
const dateFormat = new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium' });

function collectionDate(value) {
  if (typeof value !== 'string') return null;
  const date = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!date) return null;
  // 單獨核對日曆日期，避免 2 月 30 日進位，也避免整個時間戳記的時區偏移干擾。
  const calendarDay = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== date) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function compareDates(first, second, oldest) {
  if (first.date === second.date) return first.index - second.index;
  // 無日期的題目放在最後，並保留題庫原本的順序。
  if (first.date === null) return 1;
  if (second.date === null) return -1;
  return oldest ? first.date - second.date : second.date - first.date;
}

export function createCollection(view, onRetry) {
  const find = (selector) => view.querySelector(selector);
  const grid = find('.collection-grid');
  const categories = find('[data-skill-categories]');
  const filters = [...view.querySelectorAll('[data-filter]')];
  const sort = find('[data-skill-sort]');
  const stats = [...view.querySelectorAll('[data-count]')];
  const result = find('.collection-results');
  const status = find('.collection-status');
  const inspector = find('.collection-inspector');
  const detailHeading = inspector.querySelector('h2');
  const closeInline = find('[data-collection-detail-close]');
  const inlineContent = find('[data-collection-detail]');
  const placeholder = find('.collection-detail-placeholder');
  const dialog = find('.skill-detail');
  const modalContent = find('[data-skill-detail]');
  const desktop = matchMedia('(min-width: 1180px)');
  const motion = createSkillMotion('skill-collection');

  let entries = [];
  let category = 'all';
  let difficulty = 'all';
  let selectedCard;
  const categoryControls = [['all', '全部技能'], ...Object.entries(SKILL_VISUALS)].map(([key, name]) => {
    const button = makeText('button', 'button button-secondary collection-category', '');
    button.type = 'button';
    button.dataset.category = key;
    const count = makeText('span', 'collection-category-count', '—');
    if (key !== 'all') button.append(createSkillIcon(key));
    button.append(makeText('span', 'collection-category-label', name), count);
    button.addEventListener('click', () => {
      category = key;
      syncFilters();
      renderCards();
    });
    categories.append(button);
    return { button, count, key };
  });

  function syncFilters() {
    for (const { button, key } of categoryControls) button.setAttribute('aria-pressed', String(key === category));
    for (const button of filters) button.setAttribute('aria-pressed', String(button.dataset.filter === difficulty));
  }

  function clearDetail() {
    motion.clear();
    if (dialog.open) dialog.close();
    selectedCard?.removeAttribute('data-selected');
    selectedCard?.setAttribute('aria-pressed', 'false');
    selectedCard = null;
    inlineContent.replaceChildren();
    modalContent.replaceChildren();
    placeholder.hidden = false;
    closeInline.hidden = true;
    delete inspector.dataset.difficulty;
    delete dialog.dataset.difficulty;
  }

  function restoreFocus(card) {
    if (view.hidden) return;
    if (card && grid.contains(card)) card.focus();
    else if (!sort.disabled) sort.focus();
    else find('h1').focus();
  }

  function focusedDetailCard() {
    const active = document.activeElement;
    if (inspector.contains(active) || dialog.contains(active)) return selectedCard;
    return grid.contains(active) ? active.closest('.skill-collectible') : null;
  }

  function dismissInlineDetail() {
    const card = selectedCard;
    clearDetail();
    restoreFocus(card);
  }

  function showDetail(entry, card, keyboard) {
    if (selectedCard === card) {
      if (keyboard && desktop.matches) detailHeading.focus();
      return;
    }
    clearDetail();
    selectedCard = card;
    card.dataset.selected = 'true';
    card.setAttribute('aria-pressed', 'true');
    const panel = desktop.matches ? inspector : dialog;
    const body = desktop.matches ? inlineContent : modalContent;
    applySkillFrame(panel, entry.question.difficulty);
    body.append(skillContents(entry.question));
    if (entry.date !== null) {
      const date = makeText('time', 'collection-date', '收錄日期 ' + dateFormat.format(entry.date));
      date.dateTime = new Date(entry.date).toISOString();
      body.append(date);
    }
    if (desktop.matches) {
      placeholder.hidden = true;
      closeInline.hidden = false;
      if (keyboard) detailHeading.focus();
      motion.play(card, 'select');
    } else {
      dialog.showModal();
      motion.play(dialog, 'select');
    }
  }

  function createEntry(row, index) {
    const question = {
      ...row,
      grade: Number.isInteger(row.grade) ? row.grade : null,
      difficulty: [1, 2, 3].includes(row.difficulty) ? row.difficulty : null,
    };
    const entry = { question, index, key: classifySkillUnit(question.unit), date: collectionDate(question.createdAt) };
    const card = makeText('button', 'button skill-collectible', '');
    card.type = 'button';
    card.dataset.audioCue = 'none';
    applySkillFrame(card, question.difficulty);
    card.setAttribute('aria-pressed', 'false');
    card.append(skillContents(question), makeText('span', 'skill-open', '查看完整題目 ›'));
    card.addEventListener('click', (event) => showDetail(entry, card, event.detail === 0));
    return { ...entry, card };
  }

  function syncDetailControls() {
    for (const { card } of entries) {
      card.setAttribute('aria-controls', desktop.matches ? inspector.id : dialog.id);
      if (desktop.matches) card.removeAttribute('aria-haspopup');
      else card.setAttribute('aria-haspopup', 'dialog');
    }
  }

  function renderCards(focusCard = focusedDetailCard()) {
    clearDetail();
    const visible = entries.filter(({ key, question }) =>
      (category === 'all' || key === category) &&
      (difficulty === 'all' || String(question.difficulty) === difficulty));
    visible.sort((a, b) => {
      const stars = sort.value === 'stars'
        ? (Number(b.question.difficulty) || 0) - (Number(a.question.difficulty) || 0)
        : 0;
      return stars || compareDates(a, b, sort.value === 'oldest');
    });
    result.textContent = `顯示 ${visible.length} ／ 已載入 ${entries.length} 道技能`;
    grid.replaceChildren(...visible.map(({ card }) => card));
    status.replaceChildren();
    if (!visible.length) {
      const emptyCategory = category !== 'all' && !entries.some(({ key }) => key === category);
      status.append(createNotice(emptyCategory ? '這個分類還沒有收錄技能。' : '沒有符合目前篩選條件的技能。試試其他星級吧！'));
    }
    if (focusCard) restoreFocus(focusCard);
  }

  for (const button of filters) {
    button.addEventListener('click', () => {
      difficulty = button.dataset.filter;
      syncFilters();
      renderCards();
    });
  }
  sort.addEventListener('change', () => renderCards());
  closeInline.addEventListener('click', dismissInlineDetail);
  view.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || view.hidden || !desktop.matches ||
      !selectedCard || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    dismissInlineDetail();
  });
  dialog.addEventListener('close', () => { if (!dialog.open && !desktop.matches) clearDetail(); });
  desktop.addEventListener('change', () => {
    const focusCard = focusedDetailCard() ??
      (document.activeElement === document.body ? selectedCard : null);
    clearDetail();
    syncDetailControls();
    if (focusCard) restoreFocus(focusCard);
  });
  syncFilters();

  return {
    render(data, state) {
      const focusCard = focusedDetailCard();
      clearDetail();
      const ready = Array.isArray(data);
      entries = ready ? data.filter((row) => row && typeof row === 'object' && !Array.isArray(row) &&
        typeof row.text === 'string')
        .slice(0, collectionLimit).map(createEntry) : [];
      const canFilter = entries.length > 0;
      for (const count of stats) {
        const key = count.dataset.count;
        count.textContent = !ready ? '—' : key === 'all' ? entries.length
          : entries.filter(({ question }) => String(question.difficulty) === key).length;
      }
      for (const { button, count, key } of categoryControls) {
        button.disabled = !canFilter;
        count.textContent = !ready ? '—' : key === 'all' ? entries.length
          : entries.filter((entry) => entry.key === key).length;
      }
      sort.disabled = !canFilter;
      for (const button of filters) button.disabled = !canFilter;
      if (canFilter) {
        syncDetailControls();
        renderCards(focusCard);
        return;
      }
      grid.replaceChildren();
      status.replaceChildren();
      result.textContent = '';
      if (state === 'error') {
        const retry = makeText('button', 'button button-secondary', '再試一次');
        retry.type = 'button';
        retry.addEventListener('click', onRetry);
        status.append(createNotice('技能暫時讀取失敗，請再試一次。', { error: true }), retry);
      } else if (state === 'loading') {
        const notice = createNotice('正在讀取你的技能…');
        notice.classList.add('notice-loading');
        status.append(notice);
      } else {
        status.append(createNotice('收藏室還是空的。學會第一道題目，就能在這裡找到它！'));
      }
      if (focusCard) restoreFocus(focusCard);
    },
    close() {
      clearDetail();
      entries = [];
      grid.replaceChildren();
      status.replaceChildren();
      result.textContent = '';
      for (const count of stats) count.textContent = '—';
      for (const { count } of categoryControls) count.textContent = '—';
      category = difficulty = 'all';
      sort.value = 'newest';
      syncFilters();
    },
  };
}
