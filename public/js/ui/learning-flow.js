import { createAiLimitNotice, createNotice } from './components.js';
import { getEffectMode } from './effect-preferences.js';
import { setRobotArt } from './art.js';
import { formatRobotNickname } from './nickname-catalog.js';
import { createSkillReward } from './skill-reward.js';

export function createLearningFlow(view, { onBack, onCollection, refreshQuestions, mockMode } = {}) {
  const status = view.querySelector('[data-learning-status]');
  const container = view.querySelector('[data-learning-module]');
  const steps = [...view.querySelectorAll('.learning-steps li')];
  let current;

  // Enter 或 requestSubmit() 仍可能送出表單，即使送出按鈕已停用。
  function blockWhileBusy(event) {
    if (current?.step !== 0 || !container.querySelector('[aria-busy="true"]')) return;
    if (event.type === 'click' && !event.target.closest('button, label, input[type="file"]')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  container.addEventListener('submit', blockWhileBusy, true);
  container.addEventListener('click', blockWhileBusy, true);

  function showStatus(kind, message) {
    status.replaceChildren();
    if (kind === 'clear') return;
    const notice = kind === 'limited' ? createAiLimitNotice() : createNotice(message, { error: kind === 'error' });
    if (kind === 'loading') notice.classList.add('notice-loading');
    status.append(notice);
  }

  function close() {
    const previous = current;
    current = null;
    previous?.module?.dispose();
    container.replaceChildren();
    showStatus('clear');
  }

  // 靠場景身分忽略舊回呼；離場不代表取消已送出的請求。
  async function mount(step, load, onComplete) {
    if ((!steps[step] && step !== steps.length) || current?.step === step || view.hidden) return;
    close();
    const session = { step, completed: false };
    current = session;
    view.dataset.motion = getEffectMode();
    view.dataset.learningStep = String(step);
    steps.forEach((item, index) => {
      item.toggleAttribute('data-complete', index < step);
      if (index === step) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    showStatus('loading', '學習任務載入中…');
    const isCurrent = () => current === session && !view.hidden;
    try {
      const createView = await load();
      if (!isCurrent()) return;
      showStatus('clear');
      session.module = createView(container, {
        onComplete(payload) {
          if (!isCurrent() || session.completed) return;
          session.completed = true;
          if (onComplete?.(payload, session.module) === false) session.completed = false;
        },
        onBack() {
          if (isCurrent()) onBack?.();
        },
        showStatus(kind, message) {
          if (isCurrent()) showStatus(kind, message);
        },
      });
      session.module.open();
    } catch {
      if (!isCurrent()) return;
      close();
      showStatus('error', '學習任務暫時無法載入。請返回基地後再試一次。');
    }
  }

  function open(robot, ownerUid) {
    return mount(0, async () => {
        const { createScanView } = await import('../scan.js');
        return (host, { onComplete, onBack }) => createScanView(host, { onConfirmed: onComplete, onBack });
      }, (payload, scan) => {
        const draft = readPublicDraft(payload);
        if (!draft) {
          scan.reset();
          showStatus('error', '題目資料不完整。請重新選圖或輸入題目後再試一次。');
          return false;
        }
        void mount(1, async () => {
          const { createTutorView } = await import('../tutor.js');
          return (host, callbacks) => createTutorStage(host, createTutorView, draft, robot, callbacks);
        }, (result) => {
          const solvedDraft = readPublicDraft(result?.draft);
          if (result?.draftId !== draft.draftId || solvedDraft?.draftId !== draft.draftId) {
            showStatus('error', '找不到這一題的學習資料。請返回基地後再試一次。');
            return false;
          }
          void mount(2, async () => {
            const { createDumbbotView } = await import('../dumbbot.js');
            return (host, callbacks) => createDumbbotStage(host, createDumbbotView, draft, robot, callbacks);
          }, (collection) => {
            const questionId = collection?.questionId;
            if (collection?.draftId !== draft.draftId || typeof questionId !== 'string' || !questionId.trim()) {
              showStatus('error', '找不到有效的收錄編號。請返回基地查看題庫。');
              return false;
            }
            void mount(steps.length, () => (host) => createSkillReward(host, {
              questionId, robot, ownerUid, onBack, onCollection, refreshQuestions, mockMode,
              onNext: () => open(robot, ownerUid),
            }));
            return true;
          });
          return true;
        });
        return true;
      });
  }

  return { open, mount, close };
}

function readPublicDraft(payload) {
  if (!payload) return null;
  const { draftId, text, grade, unit, difficulty } = payload;
  if (typeof draftId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(draftId) ||
      typeof text !== 'string' || !text.trim() || typeof unit !== 'string' || !unit.trim() ||
      !Number.isInteger(grade) || grade < 1 || grade > 6 ||
      !Number.isInteger(difficulty) || difficulty < 1 || difficulty > 3) return null;
  return { draftId, text: text.trim(), grade, unit: unit.trim(), difficulty };
}

function createTutorStage(container, createTutorView, draft, robot, { onComplete, onBack }) {
  const partner = document.createElement('aside');
  partner.className = 'learning-partner';
  const art = document.createElement('img');
  art.alt = '';
  setRobotArt(art, robot);
  const identity = document.createElement('div');
  const label = document.createElement('span');
  label.textContent = '學習夥伴';
  const name = document.createElement('strong');
  name.textContent = formatRobotNickname(robot?.robotName);
  identity.append(label, name);
  partner.append(art, identity);

  const tutorHost = document.createElement('div');
  tutorHost.className = 'learning-tutor';
  const waiting = createNotice('引導機器人思考中…');
  waiting.classList.add('learning-thinking', 'notice-loading');
  container.replaceChildren(partner, waiting, tutorHost);
  const tutor = createTutorView(tutorHost, { onSolved: onComplete, onBack });
  return {
    open: () => tutor.open(draft),
    dispose: () => tutor.dispose(),
  };
}

function createDumbbotStage(container, createDumbbotView, draft, robot, { onComplete, onBack }) {
  const partner = document.createElement('aside');
  partner.className = 'learning-partner dumbbot-partner';
  const art = document.createElement('img');
  art.alt = '';
  setRobotArt(art, robot);
  const identity = document.createElement('div');
  const label = document.createElement('span');
  label.textContent = '小老師挑戰';
  const heading = document.createElement('strong');
  heading.textContent = '教會笨笨';
  const name = document.createElement('p');
  name.textContent = `陪你學習的夥伴：${formatRobotNickname(robot?.robotName)}`;
  identity.append(label, heading, name);
  partner.append(art, identity);
  const host = document.createElement('div');
  host.className = 'learning-dumbbot';
  container.replaceChildren(partner, host);
  const dumbbot = createDumbbotView(host, { onCollected: onComplete, onBack });
  return {
    open: () => dumbbot.open(draft),
    dispose: () => dumbbot.dispose(),
  };
}
