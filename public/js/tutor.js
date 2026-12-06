// ② 引導機器人對話前端模組（負責人：呂○蓁）
// 規則：
//   - 所有後端呼叫一律透過 public/js/api.js（api.tutor）。
//   - 不使用 innerHTML，所有文字一律使用 textContent 與 DOM 建立。
//   - 顏色、字型、間距一律沿用 public/css/variables.css 與 public/css/ui.css。
//   - 學生答對後解鎖「我學會了」按鈕，把 draftId 交接給 ③ 笨笨機器人挑戰。

import { api, ApiError } from './api.js';
import { createNotice, createAiLimitNotice, withBusyButton } from './ui/components.js';
import { createQuestionCard } from './ui/question-card.js';

const INITIAL_GREETING =
  '嗨！我是你的引導機器人。我們一起把這題拆開來想吧！你覺得這題給了我們哪些重要數字，或是第一步該怎麼做呢？';

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** 建立單一對話泡泡元件（左：引導機器人；右：學生） */
export function createChatBubble(role, text) {
  const isUser = role === 'user';
  const row = makeEl('div');
  row.dataset.role = isUser ? 'user' : 'bot';
  row.style.display = 'flex';
  row.style.flexDirection = 'column';
  row.style.alignItems = isUser ? 'flex-end' : 'flex-start';
  row.style.gap = 'var(--space-1)';

  const sender = makeEl('span', '', isUser ? '我' : '引導機器人');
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
 * 建立「② 引導機器人」對話畫面，掛載到指定的容器元素。
 *
 * @param {HTMLElement} container  掛載容器
 * @param {object} [options]
 * @param {(payload: { draftId: string, draft: object }) => void} [options.onSolved]
 *   學生按下「我學會了」後的回呼（交給 ③ 笨笨機器人）
 * @param {() => void} [options.onBack]  按下「換一題／返回」的回呼
 */
export function createTutorView(container, { onSolved, onBack } = {}) {
  const events = new AbortController();
  const { signal } = events;
  let activeDraft = null;
  let isSolved = false;
  let isSending = false;
  let sessionSeq = 0;

  const root = makeEl('section', 'game-card view');
  root.hidden = true;
  root.style.padding = 'var(--space-6)';
  root.style.display = 'grid';
  root.style.gap = 'var(--space-4)';

  // 標題列
  const header = makeEl('div', 'info-bar');
  const title = makeEl('h2', '', '引導機器人：一起想通這一題');
  title.tabIndex = -1;
  header.append(title);
  if (typeof onBack === 'function') {
    const backBtn = makeEl('button', 'button button-secondary back-base', '返回');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => onBack(), { signal });
    header.append(backBtn);
  }

  // 目前題目卡區
  const problemSlot = makeEl('div');

  // 對話紀錄區
  const chatLog = makeEl('div');
  chatLog.setAttribute('role', 'log');
  chatLog.setAttribute('aria-live', 'polite');
  chatLog.setAttribute('aria-label', '引導機器人對話紀錄');
  chatLog.style.display = 'grid';
  chatLog.style.gap = 'var(--space-3)';
  chatLog.style.maxHeight = '22rem';
  chatLog.style.overflowY = 'auto';
  chatLog.style.padding = 'var(--space-4)';
  chatLog.style.borderRadius = 'var(--radius)';
  chatLog.style.border = '1px solid var(--line)';
  chatLog.style.background = 'var(--deep)';

  // 狀態提示區（錯誤／AI 次數用完）
  const statusBox = makeEl('div');
  statusBox.style.display = 'grid';
  statusBox.style.gap = 'var(--space-2)';

  // 輸入表單區
  const form = document.createElement('form');
  form.noValidate = true;
  form.style.display = 'grid';
  form.style.gap = 'var(--space-3)';

  const inputId = `tutor-msg-${Math.random().toString(36).slice(2, 8)}`;
  const inputLabel = makeEl('label', 'field', '輸入你的想法或算出的答案（分數寫法如 3/4、帶分數寫法如 1 1/2）');
  inputLabel.htmlFor = inputId;

  const inputRow = makeEl('div');
  inputRow.style.display = 'flex';
  inputRow.style.flexWrap = 'wrap';
  inputRow.style.gap = 'var(--space-2)';

  const input = document.createElement('input');
  input.id = inputId;
  input.className = 'input';
  input.type = 'text';
  input.maxLength = 500;
  input.placeholder = '例如：我覺得要用除法，或直接輸入答案 1/4';
  input.style.flex = '1 1 14rem';

  const sendBtn = makeEl('button', 'button button-primary', '送出');
  sendBtn.type = 'submit';
  sendBtn.disabled = true;

  const hintBtn = makeEl('button', 'button button-secondary', '我不會，給我提示');
  hintBtn.type = 'button';

  inputRow.append(input, sendBtn, hintBtn);
  form.append(inputLabel, inputRow);

  // 過關後出現「我學會了」交接區
  const solvedBox = makeEl('div');
  solvedBox.hidden = true;
  solvedBox.style.display = 'grid';
  solvedBox.style.gap = 'var(--space-3)';

  const learnedBtn = makeEl('button', 'button button-primary', '我學會了！去教笨笨機器人');
  learnedBtn.type = 'button';
  solvedBox.append(createNotice('太棒了！你已經自己算出正確答案，可以進入下一關教教笨笨機器人了！'), learnedBtn);

  root.append(header, problemSlot, chatLog, statusBox, form, solvedBox);
  container.replaceChildren(root);

  function appendMessage(role, text) {
    const bubble = createChatBubble(role, text);
    chatLog.append(bubble);
    chatLog.scrollTop = chatLog.scrollHeight;
    return bubble;
  }

  function showStatus(node) {
    statusBox.replaceChildren(node);
  }

  function clearStatus() {
    statusBox.replaceChildren();
  }

  function syncSendState() {
    sendBtn.disabled = isSending || isSolved || !activeDraft || !input.value.trim();
  }

  function setControlsLocked(locked) {
    input.disabled = locked || isSolved;
    hintBtn.disabled = locked || isSolved;
    sendBtn.disabled = locked || isSolved || !activeDraft || !input.value.trim();
  }

  async function sendMessage(text, triggerBtn, { fromInput = false } = {}) {
    const clean = String(text ?? '').trim();
    if (isSending || !clean || !activeDraft || isSolved) return;
    const seq = sessionSeq;
    const draftId = activeDraft.draftId;
    isSending = true;
    clearStatus();
    const userBubble = appendMessage('user', clean);
    setControlsLocked(true);

    try {
      const res = await withBusyButton(triggerBtn, '思考中…', () => api.tutor(draftId, clean));
      if (seq !== sessionSeq) return;
      if (res?.limited) {
        // 未送出成功：撤回暫時顯示的泡泡，保留輸入框內容方便學生之後再試
        userBubble.remove();
        showStatus(createAiLimitNotice());
        return;
      }
      if (fromInput) input.value = '';
      const replyText = String(res?.reply ?? '').trim() || '我們再一起看看題目喔！';
      appendMessage('bot', replyText);

      if (res?.solved === true) {
        isSolved = true;
        solvedBox.hidden = false;
        learnedBtn.focus();
      }
    } catch (err) {
      if (seq !== sessionSeq) return;
      // 請求失敗時撤回未送出的泡泡並保留原本輸入的文字，學生直接再按送出即可重試
      userBubble.remove();
      const msg = err instanceof ApiError ? err.message : '引導機器人暫時沒有回應，請再按一次送出重試。';
      showStatus(createNotice(msg, { error: true }));
    } finally {
      if (seq === sessionSeq) {
        isSending = false;
        setControlsLocked(false);
        if (!isSolved) input.focus();
      } else {
        // 避免舊請求的 withBusyButton 還原舊停用狀態時卡住新回合按鈕
        setControlsLocked(isSending);
      }
    }
  }

  input.addEventListener('input', syncSendState, { signal });

  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      sendMessage(input.value, sendBtn, { fromInput: true });
    },
    { signal },
  );

  hintBtn.addEventListener(
    'click',
    () => {
      sendMessage('我不太會，請給我一點提示', hintBtn, { fromInput: false });
    },
    { signal },
  );

  learnedBtn.addEventListener(
    'click',
    () => {
      if (!activeDraft || !isSolved) return;
      if (typeof onSolved === 'function') {
        onSolved({ draftId: activeDraft.draftId, draft: { ...activeDraft } });
      }
    },
    { signal },
  );

  function reset() {
    sessionSeq += 1;
    activeDraft = null;
    isSolved = false;
    isSending = false;
    problemSlot.replaceChildren();
    chatLog.replaceChildren();
    clearStatus();
    input.value = '';
    setControlsLocked(false);
    solvedBox.hidden = true;
  }

  return {
    open(draft) {
      reset();
      if (!draft?.draftId) {
        showStatus(createNotice('找不到這一題的草稿，請先拍照上傳題目。', { error: true }));
        root.hidden = false;
        return;
      }
      activeDraft = { ...draft };
      problemSlot.replaceChildren(createQuestionCard(activeDraft));
      appendMessage('bot', INITIAL_GREETING);
      root.hidden = false;
      title.focus({ preventScroll: true });
      syncSendState();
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
