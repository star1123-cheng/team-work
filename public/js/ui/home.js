import { ApiError, api, MOCK_MODE } from '../api.js';
import { audio } from './audio-manager.js';
import { clearRobotGreetings } from './robot-stage.js';
import { createNotice, showDialog, withBusyButton } from './components.js';
import { setRobotArt } from './art.js';
import { getRobotCharacter } from './robot-catalog.js';
import { formatRobotNickname } from './nickname-catalog.js';
import { createCollection } from './collection.js';
import { createWorkshop } from './workshop.js';
import { getBattleQuestions } from './battle-questions.js';

import { RULES, canStartBattle } from '../battle-rules.js';

const ARENA_REQUIRED = RULES.MIN_QUESTIONS;
const byId = (id) => document.getElementById(id);
const loginView = byId('login-view');
const baseView = byId('base-view');
const battleView = byId('battle-view');
const workshopView = byId('workshop-view');
const collectionView = byId('collection-view');
const learningView = byId('learning-view');
const learningStatus = learningView.querySelector('[data-learning-status]');
const playerBar = byId('player-bar');
const appStatus = byId('app-status');
const form = byId('login-form');
const code = byId('code');
const password = byId('password');
const passwordToggle = byId('password-toggle');
const loginError = byId('login-error');
const arena = byId('arena');
const progress = byId('arena-progress');
const energyCores = byId('arena-cores');
const dialog = byId('game-dialog');

let user = null;
let loginSession = null;
let questions = null;
let questionStatus = 'loading';
let questionRequest = 0;
let arenaRequest = 0;
let robotPreview = null;
let closeBattle = null;
let knownUnlocked = false;
let activeScene = null;
let sceneOpener = null;
let learning;

const workshop = createWorkshop(workshopView, {
  // 目前只確認本次登入可套用的裝備，正式存檔由後續 API 介面提供。
  async saveSelection() {},
  getSession: () => loginSession,
  onEquip(selection) {
    robotPreview = selection;
    renderRobot();
  },
  onReturn: () => closeScene({ returnToBase: true }),
});
const collection = createCollection(collectionView, loadQuestions);

function errorMessage(error, fallback) {
  return error instanceof ApiError ? error.message : fallback;
}

function clearLoginError() {
  loginError.hidden = true;
  for (const field of [code, password]) {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }
}

function showLoginError(message, field) {
  loginError.textContent = message;
  loginError.hidden = false;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', 'login-error');
    field.focus();
  }
}

function setPasswordVisibility(visible) {
  password.type = visible ? 'text' : 'password';
  passwordToggle.textContent = visible ? '隱藏' : '顯示';
  passwordToggle.setAttribute('aria-label', visible ? '隱藏密碼' : '顯示密碼');
}

function showLogin({ focus = false } = {}) {
  loginSession = null;
  arenaRequest += 1;
  closeScene();
  closeBattle?.();
  clearRobotGreetings(baseView);
  closeBattle = null;
  user = null;
  robotPreview = null;
  questions = null;
  knownUnlocked = false;
  questionRequest += 1;
  baseView.hidden = true;
  playerBar.hidden = true;
  loginView.hidden = false;
  audio.setScene('login');
  form.reset();
  setPasswordVisibility(false);
  clearLoginError();
  if (focus) code.focus();
}

function showBase(profile, { focus = false } = {}) {
  clearRobotGreetings(loginView);
  user = profile;
  loginSession = Symbol();
  appStatus.hidden = true;
  loginView.hidden = true;
  baseView.hidden = false;
  playerBar.hidden = false;
  audio.setScene('base');
  for (const image of baseView.querySelectorAll('img[data-mission-src]')) {
    image.src = image.dataset.missionSrc;
    delete image.dataset.missionSrc;
  }
  byId('student-code').textContent = `代號 ${profile.studentCode}`;
  renderRobot();
  if (focus) byId('base-heading').focus();
  void loadQuestions();
}

function renderProgress() {
  const count = questions === null ? undefined : getBattleQuestions(questions).length;
  const remaining = count === undefined ? undefined : Math.max(0, ARENA_REQUIRED - count);
  const unlocked = remaining === 0;
  if (count !== undefined) {
    if (unlocked && !knownUnlocked) audio.play('unlock');
    knownUnlocked = unlocked;
  }
  const failed = questionStatus === 'error';
  const unknownLabel = failed ? '題庫讀取失敗' : '題庫讀取中';
  energyCores.hidden = failed;
  energyCores.closest('.progress-card').dataset.unlocked = String(unlocked);
  for (const [index, core] of Array.from(energyCores.children).entries()) {
    core.classList.toggle('is-charged', index < (count ?? 0));
  }

  byId('learned-count').textContent = count === undefined ? unknownLabel : `題庫已載入 ${questions.length} 題`;
  byId('progress-count').textContent = count === undefined
    ? `— / ${ARENA_REQUIRED}`
    : `${Math.min(count, ARENA_REQUIRED)} / ${ARENA_REQUIRED}`;
  if (count === undefined) {
    progress.removeAttribute('value');
    progress.hidden = failed;
  } else {
    progress.value = Math.min(count, ARENA_REQUIRED);
    progress.hidden = false;
  }
  arena.dataset.locked = String(!unlocked);
  byId('arena-lock').hidden = unlocked;
  byId('arena-arrow').hidden = !unlocked;
  byId('arena-caption').textContent = unlocked ? (MOCK_MODE ? '進入假資料對戰' : '挑戰電腦機器人') : (
    remaining === undefined ? unknownLabel : `還差 ${remaining} 題解鎖`
  );
  byId('progress-message').textContent = unlocked ? '競技場已解鎖！' : (
    remaining === undefined ? unknownLabel : `再學會 ${remaining} 題，就能解鎖競技場！`
  );
  byId('retry-questions').hidden = !failed;
}

async function loadQuestions({ canApply } = {}) {
  const request = ++questionRequest;
  if (!canApply) {
    questions = null;
    questionStatus = 'loading';
    renderProgress();
    if (activeScene === collectionView) collection.render(questions, questionStatus);
  }
  const isCurrent = () => request === questionRequest && (!canApply || canApply());
  try {
    const result = await api.listMyQuestions();
    if (!isCurrent()) return;
    if (!Array.isArray(result)) throw new Error('題庫格式不正確');
    questions = result;
    questionStatus = 'ready';
  } catch {
    if (!isCurrent() || canApply) return;
    questionStatus = 'error';
  }
  renderProgress();
  if (activeScene === collectionView) collection.render(questions, questionStatus);
  return questions;
}

function openDialog(view, title, content) {
  dialog.dataset.view = view;
  showDialog(dialog, title, content);
}

function openScene(view, opener) {
  arenaRequest += 1;
  activeScene = view;
  sceneOpener = opener;
  clearRobotGreetings(baseView);
  baseView.hidden = true;
  view.hidden = false;
  audio.setScene(view === workshopView ? 'workshop' : 'collection');
  window.scrollTo({ top: 0, behavior: 'instant' });
  view.querySelector('h1').focus({ preventScroll: true });
}

function closeScene({ returnToBase = false } = {}) {
  if (!activeScene) return;
  if (activeScene === workshopView) workshop.close();
  else if (activeScene === learningView) {
    learning?.close();
    learningStatus.replaceChildren();
  }
  else collection.close();
  clearRobotGreetings(activeScene);
  activeScene.hidden = true;
  activeScene = null;
  if (returnToBase) {
    baseView.hidden = false;
    audio.setScene('base');
    audio.play('back');
    sceneOpener?.focus();
  }
  sceneOpener = null;
}

function openQuestions(event) {
  openScene(collectionView, event.currentTarget);
  collection.render(questions, questionStatus);
}

async function openArena() {
  if (arena.disabled || baseView.hidden || !user) return;
  if (!questions) {
    const failed = questionStatus === 'error';
    const message = failed ? '題庫讀取失敗。請關閉視窗，再按「再試一次」。' : '請等題庫讀取完成，再查看解鎖進度。';
    openDialog('arena', '競技場', createNotice(message, { error: failed }));
    return;
  }
  const count = getBattleQuestions(questions).length;
  const remaining = ARENA_REQUIRED - count;
  if (!canStartBattle(count)) {
    const message = `再學會 ${remaining} 題就能解鎖！可以先從「開始學習」出發。`;
    openDialog('arena', '競技場', createNotice(message));
    return;
  }
  const profile = user;
  const request = ++arenaRequest;
  try {
    await withBusyButton(arena, '競技場載入中…', async () => {
      const { openBattle, createBattleResult, prepareBattleArt } = await import('../battle.js');
      await prepareBattleArt();
      if (request !== arenaRequest || user !== profile || baseView.hidden) return;
      clearRobotGreetings(baseView);
      baseView.hidden = true;
      try {
        mountBattle(openBattle, createBattleResult, profile, questions);
      } catch (error) {
        baseView.hidden = false;
        audio.setScene('base');
        throw error;
      }
    });
  } catch {
    if (request === arenaRequest && !baseView.hidden) {
      openDialog('arena', '競技場', createNotice('競技場暫時無法載入，請再試一次。', { error: true }));
    }
  }
}

function mountBattle(openBattle, createBattleResult, profile, items) {
  const returnToBase = () => {
    arenaRequest += 1;
    closeBattle?.();
    closeBattle = null;
    baseView.hidden = false;
    audio.setScene('base');
    audio.play('back');
    arena.focus();
  };
  let closeArena;
  const result = createBattleResult(byId('battle-result-view'), {
    onBack: returnToBase,
    onLearn() {
      returnToBase();
      void openLearning();
    },
    async onReplay() {
      const request = ++arenaRequest;
      const session = loginSession;
      const canApply = () => request === arenaRequest && loginSession === session && user === profile;
      const refreshed = await loadQuestions({ canApply });
      if (!canApply()) return;
      if (!Array.isArray(refreshed)) return '目前無法更新題庫。請再試一次，或返回基地。';
      const count = getBattleQuestions(refreshed).length;
      if (!canStartBattle(count)) {
        return `還需要 ${ARENA_REQUIRED - count} 題才能開戰。可以先繼續學習！`;
      }
      closeArena?.();
      closeArena = null;
      try {
        closeArena = startArena(refreshed);
      } catch (error) {
        audio.setScene('result');
        throw error;
      }
      result.close();
    },
  });
  const startArena = (bank) => openBattle(battleView, {
    profile,
    robot: robotPreview || profile,
    questions: bank,
    result,
    onBack: returnToBase,
  });
  try {
    closeArena = startArena(items);
  } catch (error) {
    result.dispose();
    throw error;
  }
  closeBattle = () => {
    closeArena?.();
    result.dispose();
  };
}

function renderRobot() {
  const robot = robotPreview || user;
  byId('robot-name').textContent = formatRobotNickname(robot.robotName);
  byId('robot-formal-name').textContent = getRobotCharacter(robot.robotId).label;
  setRobotArt(baseView.querySelector('.robot'), robot);
}

function openRobotSettings(event) {
  if (!loginSession || baseView.hidden) return;
  workshop.open(robotPreview || user);
  openScene(workshopView, event.currentTarget);
}

for (const button of document.querySelectorAll('[data-scene-back]')) {
  button.addEventListener('click', () => closeScene({ returnToBase: true }));
}

passwordToggle.addEventListener('click', () => setPasswordVisibility(password.type === 'password'));
form.addEventListener('input', clearLoginError);
if (MOCK_MODE) {
  password.required = false;
  password.placeholder = '假資料模式可留空';
  byId('login-hint').textContent = '假資料模式可省略密碼。忘記正式密碼請找老師。';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = byId('login-button');
  if (button.disabled) return;
  clearLoginError();
  if (!/^\d{5}$/.test(code.value.trim())) {
    audio.play('loginError');
    showLoginError('請輸入 5 位數學生代號。', code);
    return;
  }
  if (!MOCK_MODE && !password.value) {
    audio.play('loginError');
    showLoginError('請輸入老師給你的密碼。', password);
    return;
  }
  try {
    const profile = await withBusyButton(button, '登入中…', () => api.login(code.value, password.value));
    showBase(profile, { focus: true });
    audio.play('loginOk');
  } catch (error) {
    audio.play('loginError');
    showLoginError(errorMessage(error, '登入失敗，請稍後再試。'));
  } finally {
    password.value = '';
    setPasswordVisibility(false);
  }
});

byId('logout').addEventListener('click', async (event) => {
  if (event.currentTarget.disabled) return;
  loginSession = null;
  if (activeScene === workshopView) closeScene({ returnToBase: true });
  try {
    await withBusyButton(event.currentTarget, '登出中…', api.logout);
    showLogin({ focus: true });
  } catch (error) {
    if (user) loginSession = Symbol();
    openDialog('logout', '登出失敗', createNotice(errorMessage(error, '請稍後再試一次。'), { error: true }));
  }
});

async function openLearning() {
  if (baseView.hidden || !user) return;
  openScene(learningView, byId('learn'));
  const request = arenaRequest;
  const loading = createNotice('學習任務載入中…');
  loading.classList.add('notice-loading');
  learningStatus.replaceChildren(loading);
  try {
    const { createLearningFlow } = await import('./learning-flow.js');
    if (activeScene !== learningView || request !== arenaRequest) return;
    learning ??= createLearningFlow(learningView, {
      onBack: () => closeScene({ returnToBase: true }),
      onCollection() {
        closeScene();
        const opener = byId('questions');
        openScene(collectionView, opener);
        collection.render(questions, questionStatus);
      },
      async refreshQuestions() {
        const profile = user;
        const items = await loadQuestions();
        return user === profile ? items : null;
      },
      mockMode: MOCK_MODE,
    });
    await learning.open(robotPreview || user, user.uid);
  } catch {
    if (activeScene !== learningView || request !== arenaRequest) return;
    learningStatus.replaceChildren(createNotice('學習任務暫時無法載入。請返回基地後再試一次。', { error: true }));
  }
}
byId('learn').addEventListener('click', openLearning);
byId('questions').addEventListener('click', openQuestions);
function warmArena() {
  if (!user || baseView.hidden || !canStartBattle(getBattleQuestions(questions).length)) return;
  void import('../battle.js').then(({ prepareBattleArt }) => prepareBattleArt()).catch(() => {});
}

arena.addEventListener('focus', warmArena);
arena.addEventListener('pointerenter', warmArena);
arena.addEventListener('click', openArena);
byId('retry-questions').addEventListener('click', () => void loadQuestions());
for (const button of document.querySelectorAll('[data-robot-settings]')) {
  button.addEventListener('click', openRobotSettings);
}

async function restoreSession() {
  try {
    const profile = await api.getCurrentUser();
    if (profile) showBase(profile);
    else showLogin();
    appStatus.hidden = true;
  } catch (error) {
    showLogin();
    appStatus.classList.replace('notice-loading', 'notice-error');
    appStatus.textContent = errorMessage(error, '暫時無法恢復登入，請重新登入。');
  }
}

void restoreSession();
