import { setRobotArt } from './art.js';
import { createNotice } from './components.js';
import { applySkillFrame, makeText, skillContents } from './skill-card.js';
import { createSkillMotion } from './skill-motion.js';

export function createSkillReward(container, {
  questionId, ownerUid, robot, onBack, onCollection, onNext, refreshQuestions, mockMode,
}) {
  const events = new AbortController();
  const { signal } = events;
  let refreshing = false;
  let revealed = false;
  const motion = createSkillMotion('skill-reward');
  const view = document.createElement('section');
  view.className = 'scene-panel skill-reward';
  const heading = makeText('h2', '', '教學判定已通過');
  heading.tabIndex = -1;
  const status = document.createElement('div');
  status.setAttribute('aria-live', 'polite');
  const content = document.createElement('div');
  content.className = 'skill-reward-content';
  const actions = document.createElement('div');
  actions.className = 'skill-reward-actions';

  function button(label, action, primary = false) {
    const control = makeText('button', `button button-${primary ? 'primary' : 'secondary'}`, label);
    control.type = 'button';
    control.addEventListener('click', action, { signal });
    return control;
  }

  const retry = button('重新讀取題庫', refresh);
  retry.hidden = true;
  actions.append(retry, button('返回基地', onBack), button('前往技能收藏室', onCollection),
    button('繼續學習下一題', onNext, true));
  view.append(heading);
  if (mockMode) view.append(makeText('p', 'scene-subtitle', '假資料預覽'));
  view.append(status, content, actions);

  async function refresh() {
    if (refreshing || revealed || signal.aborted) return;
    refreshing = true;
    retry.hidden = true;
    const loading = createNotice('正在更新技能題庫…');
    loading.classList.add('notice-loading');
    status.replaceChildren(loading);
    let items;
    try {
      items = await refreshQuestions();
    } catch {
      items = null;
    } finally {
      refreshing = false;
    }
    if (signal.aborted) return;
    if (!Array.isArray(items)) {
      status.replaceChildren(createNotice('評判已通過，目前無法更新題庫。請重新讀取題庫。', { error: true }));
      retry.hidden = false;
      return;
    }
    const question = items.find((item) => item.questionId === questionId &&
      item.ownerUid === ownerUid && typeof item.text === 'string' && item.text.trim());
    if (!question) {
      status.replaceChildren(createNotice(mockMode
        ? '固定假資料題庫不會新增題目，因此沒有可顯示的新技能卡。'
        : '這一題目前未出現在題庫清單。你可以重新讀取題庫，無須再送出教學說明。'));
      retry.hidden = false;
      return;
    }
    heading.textContent = '獲得新技能';
    status.replaceChildren(createNotice('任務完成！新技能已出現在你的收藏室。'));
    const art = document.createElement('img');
    art.className = 'skill-reward-robot';
    art.alt = '';
    setRobotArt(art, robot);
    const card = document.createElement('article');
    card.className = 'skill-collectible';
    applySkillFrame(card, question.difficulty);
    card.append(skillContents(question));
    content.replaceChildren(art, card);
    revealed = true;
    motion.play(card, 'reward');
  }

  return {
    open() {
      container.replaceChildren(view);
      heading.focus({ preventScroll: true });
      void refresh();
    },
    dispose() {
      events.abort();
      motion.clear();
      container.replaceChildren();
    },
  };
}
