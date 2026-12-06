// ③ 笨笨機器人挑戰畫面（負責人：張○誠）
// 學生從笨笨的 A、B 兩種解法中選出錯的那一種，並說明錯在哪裡；說明通過就收錄進「我的題庫」。
//
// 規則：
//   - 所有後端呼叫一律透過 public/js/api.js（api.dumbbotChallenge、api.dumbbotJudge）。
//   - 對錯由後端判斷（選項由程式比對、說明由 AI 依評分標準判斷），前端拿不到哪一個是錯的。
//   - 不使用 innerHTML，所有文字一律使用 textContent 與 DOM 建立。
//   - 顏色、字型、間距一律引用 public/css/variables.css。
//
// 使用方式（和 scan.js、tutor.js 相同）：
//   import { createDumbbotView } from './dumbbot.js';
//   const dumbbot = createDumbbotView(container, {
//     onCollected: ({ questionId, draftId }) => { /* 收錄成功：更新題庫、回基地 */ },
//     onBack: () => { /* 返回 */ },
//   });
//   dumbbot.open(draft);   // draft 來自 tutor.js 的 onSolved({ draft })，至少要有 draftId 與 text
//   dumbbot.close();  dumbbot.reset();  dumbbot.dispose();

import { api, ApiError } from './api.js';
import { createNotice, createAiLimitNotice, withBusyButton } from './ui/components.js';
import { createQuestionCard } from './ui/question-card.js';

/** 每一輪最多可以說明幾次（和 api/dumbbot.js 相同） */
export const MAX_ATTEMPTS = 3;
/** 說明最多幾個字（和 api/dumbbot.js 相同） */
export const MAX_EXPLANATION_LENGTH = 300;

const OPTIONS = ['A', 'B'];

/**
 * 檢查學生的選擇與說明，沒問題回傳空字串，否則回傳要顯示給學生的提醒。
 * @param {string} choice 'A' 或 'B'
 * @param {string} explanation 學生的說明
 */
export function checkJudgeInput(choice, explanation) {
  if (!OPTIONS.includes(choice)) return '請先選出笨笨做錯的是解法 A 還是解法 B。';
  const clean = String(explanation ?? '').trim();
  if (!clean) return '請說說笨笨哪裡做錯了。';
  if (clean.length > MAX_EXPLANATION_LENGTH) return `說明太長了，請在 ${MAX_EXPLANATION_LENGTH} 個字以內。`;
  return '';
}

/** 這一輪還剩幾次機會的提示文字 */
export function attemptsText(used) {
  const left = Math.max(0, MAX_ATTEMPTS - Number(used || 0));
  if (left === MAX_ATTEMPTS) return `每一輪有 ${MAX_ATTEMPTS} 次說明機會。`;
  if (left === 0) return '這一輪的機會用完了，按「再挑戰一次」，笨笨會換一組新的解法。';
  return `這一輪還有 ${left} 次機會。`;
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** 對話泡泡：左邊是笨笨機器人，右邊是學生 */
function createBubble(role, text) {
  const isUser = role === 'user';
  const row = makeEl('div');
  row.dataset.role = isUser ? 'user' : 'dumbbot';
  row.style.display = 'flex';
  row.style.flexDirection = 'column';
  row.style.alignItems = isUser ? 'flex-end' : 'flex-start';
  row.style.gap = 'var(--space-1)';

  const sender = makeEl('span', '', isUser ? '我' : '笨笨機器人');
  sender.style.fontSize = '0.85rem';
  sender.style.fontWeight = '700';
  sender.style.color = isUser ? 'var(--sky)' : 'var(--muted)';

  const bubble = makeEl('p', '', text);
  bubble.style.maxWidth = '85%';
  bubble.style.padding = 'var(--space-3) var(--space-4)';
  bubble.style.borderRadius = 'var(--radius)';
  bubble.style.border = `1px solid ${isUser ? 'var(--sky)' : 'var(--line)'}`;
  bubble.style.background = isUser ? 'var(--blue-text-bg)' : 'var(--panel)';
  bubble.style.color = 'var(--text)';
  bubble.style.lineHeight = '1.6';
  bubble.style.whiteSpace = 'pre-wrap';
  bubble.style.wordBreak = 'break-word';

  row.append(sender, bubble);
  return row;
}

/**
 * 建立「③ 笨笨機器人」挑戰畫面，掛載到指定的容器元素。
 *
 * @param {HTMLElement} container 掛載容器
 * @param {object} [options]
 * @param {(payload: { questionId: string, draftId: string }) => void} [options.onCollected]
 *   說明通過、題目收錄進題庫後，學生按「完成」時的回呼
 * @param {() => void} [options.onBack] 按下「返回」的回呼
 */
export function createDumbbotView(container, { onCollected, onBack } = {}) {
  const events = new AbortController();
  const { signal } = events;
  const uid = Math.random().toString(36).slice(2, 8);

  let activeDraft = null;
  let hasOptions = false; // 已經拿到這一輪的 A、B
  let attemptsUsed = 0;
  let isBusy = false; // 等後端回覆中，避免連按
  let isPassed = false;
  let isRoundOver = false; // 機會用完或後端要求重新挑戰
  let collectedId = null;
  let openRequest = 0; // 換題或關閉後，忽略舊請求的回覆

  const root = makeEl('section', 'game-card view');
  root.hidden = true;
  root.style.padding = 'var(--space-6)';
  root.style.display = 'grid';
  root.style.gap = 'var(--space-4)';

  // 標題列
  const header = makeEl('div', 'info-bar');
  const title = makeEl('h2', '', '教教笨笨機器人：找出錯的解法');
  title.tabIndex = -1;
  header.append(title);
  if (typeof onBack === 'function') {
    const backBtn = makeEl('button', 'button button-secondary back-base', '返回');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => onBack(), { signal });
    header.append(backBtn);
  }

  const problemSlot = makeEl('div');
  const intro = makeEl(
    'p',
    '',
    '笨笨用兩種方法算這一題，其中一種藏著錯誤。請選出錯的那一種，再說說它錯在哪裡，教會笨笨！',
  );
  intro.style.lineHeight = '1.6';

  // 兩種解法
  const form = document.createElement('form');
  form.noValidate = true;
  form.hidden = true;
  form.style.display = 'grid';
  form.style.gap = 'var(--space-3)';

  const fieldset = document.createElement('fieldset');
  fieldset.style.display = 'grid';
  fieldset.style.gap = 'var(--space-3)';
  fieldset.style.border = '0';
  fieldset.style.padding = '0';
  fieldset.style.margin = '0';
  const legend = makeEl('legend', 'field', '笨笨做錯的是哪一種解法？');
  fieldset.append(legend);

  const optionParts = {};
  for (const key of OPTIONS) {
    const label = document.createElement('label');
    label.style.display = 'grid';
    label.style.gridTemplateColumns = 'auto 1fr';
    label.style.alignItems = 'start';
    label.style.gap = 'var(--space-3)';
    label.style.padding = 'var(--space-4)';
    label.style.borderRadius = 'var(--radius)';
    label.style.border = '2px solid var(--line)';
    label.style.background = 'var(--panel)';
    label.style.cursor = 'pointer';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = `dumbbot-choice-${uid}`;
    radio.value = key;
    radio.style.marginTop = 'var(--space-1)';
    radio.style.inlineSize = '1.25rem';
    radio.style.blockSize = '1.25rem';

    const body = makeEl('span');
    body.style.display = 'grid';
    body.style.gap = 'var(--space-1)';
    const name = makeEl('strong', '', `解法 ${key}`);
    const text = makeEl('span');
    text.style.lineHeight = '1.6';
    text.style.whiteSpace = 'pre-wrap';
    text.style.wordBreak = 'break-word';
    body.append(name, text);

    label.append(radio, body);
    fieldset.append(label);
    optionParts[key] = { label, radio, text };
  }

  const explainId = `dumbbot-explain-${uid}`;
  const explainLabel = makeEl('label', 'field', '笨笨錯在哪裡？說說看要怎麼算才對');
  explainLabel.htmlFor = explainId;
  const explain = document.createElement('textarea');
  explain.id = explainId;
  explain.className = 'input';
  explain.rows = 4;
  explain.maxLength = MAX_EXPLANATION_LENGTH;
  explain.placeholder = '例如：除以 3 不能把分子和分母都除以 3，應該要乘以 1/3。';
  explain.style.resize = 'vertical';
  explain.style.lineHeight = '1.6';
  const counter = makeEl('span');
  counter.style.justifySelf = 'end';
  counter.style.fontSize = '0.85rem';
  counter.style.color = 'var(--muted)';
  counter.setAttribute('aria-live', 'off');

  const attemptsLine = makeEl('p');
  attemptsLine.style.color = 'var(--muted)';
  attemptsLine.setAttribute('aria-live', 'polite');

  const submitBtn = makeEl('button', 'button button-primary', '教笨笨');
  submitBtn.type = 'submit';

  form.append(fieldset, explainLabel, explain, counter, attemptsLine, submitBtn);

  // 笨笨的回饋
  const chatLog = makeEl('div');
  chatLog.hidden = true;
  chatLog.setAttribute('role', 'log');
  chatLog.setAttribute('aria-live', 'polite');
  chatLog.setAttribute('aria-label', '笨笨機器人的回饋');
  chatLog.style.display = 'grid';
  chatLog.style.gap = 'var(--space-3)';
  chatLog.style.maxHeight = '22rem';
  chatLog.style.overflowY = 'auto';
  chatLog.style.padding = 'var(--space-4)';
  chatLog.style.borderRadius = 'var(--radius)';
  chatLog.style.border = '1px solid var(--line)';
  chatLog.style.background = 'var(--deep)';

  // 狀態提示（讀取中、錯誤、AI 次數用完）
  const statusBox = makeEl('div');
  statusBox.style.display = 'grid';
  statusBox.style.gap = 'var(--space-2)';

  // 再挑戰一次（機會用完、或後端要求重新開始時出現）
  const retryBtn = makeEl('button', 'button button-secondary', '再挑戰一次');
  retryBtn.type = 'button';
  retryBtn.hidden = true;

  // 收錄成功
  const doneBox = makeEl('div');
  doneBox.hidden = true;
  doneBox.style.display = 'grid';
  doneBox.style.gap = 'var(--space-3)';
  const doneBtn = makeEl('button', 'button button-primary', '完成，回到基地');
  doneBtn.type = 'button';
  doneBox.append(createNotice('你教會笨笨了！這一題已經收錄到「我的題庫」，可以帶去競技場對戰囉！'), doneBtn);

  root.append(header, problemSlot, intro, form, chatLog, statusBox, retryBtn, doneBox);
  container.replaceChildren(root);

  // ===== 小工具 =====

  function showStatus(node) {
    statusBox.replaceChildren(node);
  }

  function clearStatus() {
    statusBox.replaceChildren();
  }

  function selectedChoice() {
    return OPTIONS.find((key) => optionParts[key].radio.checked) ?? '';
  }

  function appendBubble(role, text) {
    chatLog.hidden = false;
    chatLog.append(createBubble(role, text));
    chatLog.scrollTop = chatLog.scrollHeight;
  }

  /** 依照目前狀態，更新按鈕能不能按、選項外框、字數與剩餘次數 */
  function sync() {
    const locked = isBusy || isPassed || isRoundOver || !hasOptions;
    for (const key of OPTIONS) {
      const { label, radio } = optionParts[key];
      radio.disabled = locked;
      label.style.borderColor = radio.checked ? 'var(--sky)' : 'var(--line)';
      label.style.cursor = locked ? 'default' : 'pointer';
    }
    explain.disabled = locked;
    submitBtn.disabled = locked || checkJudgeInput(selectedChoice(), explain.value) !== '';
    counter.textContent = `${explain.value.length} / ${MAX_EXPLANATION_LENGTH}`;
    attemptsLine.textContent = attemptsText(attemptsUsed);
    // 收錄成功後不再顯示剩餘次數與送出按鈕
    attemptsLine.hidden = isPassed;
    submitBtn.hidden = isPassed;
    retryBtn.hidden = !isRoundOver || isPassed;
    retryBtn.disabled = isBusy;
    doneBox.hidden = !isPassed;
  }

  function clearRound() {
    hasOptions = false;
    attemptsUsed = 0;
    isRoundOver = false;
    for (const key of OPTIONS) {
      optionParts[key].radio.checked = false;
      optionParts[key].text.textContent = '';
    }
    explain.value = '';
    chatLog.replaceChildren();
    chatLog.hidden = true;
    form.hidden = true;
  }

  // ===== 向後端要 A、B 兩種解法 =====

  async function loadChallenge(triggerBtn) {
    if (!activeDraft || isBusy) return;
    const request = ++openRequest;
    isBusy = true;
    clearRound();
    showStatus(createNotice('笨笨正在想兩種解法……'));
    sync();

    const run = () => api.dumbbotChallenge(activeDraft.draftId);
    try {
      const res = triggerBtn ? await withBusyButton(triggerBtn, '笨笨想解法中…', run) : await run();
      if (request !== openRequest) return;
      if (res?.limited) {
        isRoundOver = true; // 讓「再挑戰一次」出現，明天可以直接重試
        showStatus(createAiLimitNotice());
        return;
      }
      for (const key of OPTIONS) optionParts[key].text.textContent = String(res?.options?.[key] ?? '');
      hasOptions = true;
      form.hidden = false;
      clearStatus();
    } catch (err) {
      if (request !== openRequest) return;
      isRoundOver = true;
      const msg = err instanceof ApiError ? err.message : '笨笨暫時沒有回應，請按「再挑戰一次」。';
      showStatus(createNotice(msg, { error: true }));
    } finally {
      if (request === openRequest) {
        isBusy = false;
        sync();
        if (hasOptions) optionParts.A.radio.focus();
        else if (!retryBtn.hidden) retryBtn.focus();
      }
    }
  }

  // ===== 送出選擇與說明 =====

  async function submit() {
    if (!activeDraft || isBusy || isPassed || isRoundOver || !hasOptions) return;
    const choice = selectedChoice();
    const problem = checkJudgeInput(choice, explain.value);
    if (problem) {
      showStatus(createNotice(problem, { error: true }));
      return;
    }

    const request = openRequest;
    const clean = explain.value.trim();
    isBusy = true;
    clearStatus();
    appendBubble('user', `錯的是解法 ${choice}：${clean}`);
    sync();

    try {
      const res = await withBusyButton(submitBtn, '笨笨思考中…', () =>
        api.dumbbotJudge(activeDraft.draftId, choice, clean),
      );
      if (request !== openRequest) return;
      if (res?.limited) {
        showStatus(createAiLimitNotice());
        return;
      }
      appendBubble('dumbbot', String(res?.feedback ?? '').trim() || '笨笨想了一下……');
      if (res?.pass === true) {
        isPassed = true;
        collectedId = res.questionId ?? null;
        return;
      }
      attemptsUsed += 1;
      if (attemptsUsed >= MAX_ATTEMPTS) isRoundOver = true;
      else explain.value = '';
    } catch (err) {
      if (request !== openRequest) return;
      // 409：這一輪不能再說明了（機會用完、或笨笨已換了新的解法），請學生重新開始這一輪
      if (err instanceof ApiError && err.status === 409) isRoundOver = true;
      const msg = err instanceof ApiError ? err.message : '笨笨暫時沒有回應，請再試一次。';
      showStatus(createNotice(msg, { error: true }));
    } finally {
      if (request === openRequest) {
        isBusy = false;
        sync();
        if (isPassed) doneBtn.focus();
        else if (isRoundOver) retryBtn.focus();
        else explain.focus();
      }
    }
  }

  // ===== 事件 =====

  for (const key of OPTIONS) optionParts[key].radio.addEventListener('change', sync, { signal });
  explain.addEventListener('input', sync, { signal });
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      submit();
    },
    { signal },
  );
  retryBtn.addEventListener('click', () => loadChallenge(retryBtn), { signal });
  doneBtn.addEventListener(
    'click',
    () => {
      if (!isPassed || !activeDraft) return;
      if (typeof onCollected === 'function') {
        onCollected({ questionId: collectedId, draftId: activeDraft.draftId });
      }
    },
    { signal },
  );

  function reset() {
    openRequest += 1;
    activeDraft = null;
    isBusy = false;
    isPassed = false;
    collectedId = null;
    clearRound();
    problemSlot.replaceChildren();
    clearStatus();
    sync();
  }

  return {
    /** 開始挑戰；draft 至少要有 draftId 與 text（grade、unit、difficulty 用來顯示題目卡） */
    open(draft) {
      reset();
      root.hidden = false;
      title.focus({ preventScroll: true });
      if (!draft?.draftId) {
        showStatus(createNotice('找不到這一題的草稿，請先拍照上傳題目。', { error: true }));
        return;
      }
      activeDraft = { ...draft };
      problemSlot.replaceChildren(createQuestionCard(activeDraft));
      loadChallenge();
    },
    reset,
    close() {
      root.hidden = true;
    },
    dispose() {
      events.abort();
      reset();
      container.replaceChildren();
    },
  };
}
