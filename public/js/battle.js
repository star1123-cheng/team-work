import { api, MOCK_MODE } from './api.js';
import { mockComputerQuestions } from './mock-data.js';
import { ART_PATH, setBattleRobotArt, setRobotArt } from './ui/art.js';
import { getRobotCharacter } from './ui/robot-catalog.js';
import { formatRobotNickname } from './ui/nickname-catalog.js';
import { audio } from './ui/audio-manager.js';
import { withBusyButton } from './ui/components.js';
import { createBattleEffects, prepareBattleEffects } from './ui/battle-effects.js';
import { applySkillFrame, makeText, skillContents } from './ui/skill-card.js';
import { createSkillMotion } from './ui/skill-motion.js';
import { getBattleQuestions } from './ui/battle-questions.js';
import * as rules from './battle-rules.js';

const phaseLabels = {
  choose: '輪到你出題',
  perform: '戰鬥演出',
  handoff: '換電腦出題',
  answer: '輪到你作答',
  loading: '電腦出題中',
  stopped: '對戰暫停',
};

let battleArt;

export function prepareBattleArt() {
  if (!battleArt) {
    const backdrop = new Image();
    backdrop.src = ART_PATH + 'arena-neon.webp';
    const opponent = new Image();
    setRobotArt(opponent, 'red');
    battleArt = Promise.allSettled([backdrop, opponent, ...prepareBattleEffects()].map((image) => image.decode()));
  }
  return battleArt;
}

export { createBattleResult } from './ui/battle-result.js';

function createHealthDisplay(bar, value) {
  const segments = Array.from({ length: rules.RULES.MAX_HP }, () => makeText('span', 'health-segment', ''));
  bar.replaceChildren(...segments);
  return (health) => {
    value.textContent = `${health} / ${segments.length}`;
    value.setAttribute('aria-label', `血量 ${health} / ${segments.length}`);
    bar.parentElement.dataset.low = String(health <= 2);
    segments.forEach((segment, index) => {
      segment.dataset.full = String(index < health);
    });
  };
}

export function openBattle(view, options) {
  let dispose;
  try {
    initializeBattle(view, options, (cleanup) => { dispose = cleanup; });
    return dispose;
  } catch (error) {
    dispose?.();
    throw error;
  }
}

function initializeBattle(view, { profile, robot, questions: bank, result, onBack }, registerDispose) {
  const { COMPUTER: computer, PHASE } = rules;
  const player = profile.uid;
  const questions = getBattleQuestions(bank);
  let state = rules.createBattle(player, { questionIds: questions.map(({ questionId }) => questionId) });
  // 學生先出題，每組包含學生與電腦各一回合。這個上限僅供 HUD 顯示。
  const roundLimit = Math.min(rules.RULES.MAX_ROUNDS, state.playerQuestionIds.length * 2);
  const listeners = new AbortController();
  const { signal } = listeners;
  let effects;
  let skillMotion;
  let skillDialog;
  let phaseAnimation;
  let disposed = false;
  let clockTimer;
  const records = [];
  registerDispose(() => {
    if (disposed) return;
    disposed = true;
    view.hidden = true;
    clearInterval(clockTimer);
    listeners.abort();
    phaseAnimation?.cancel();
    effects?.dispose();
    skillMotion?.clear();
    records.length = 0;
    if (skillDialog?.open) skillDialog.close();
    view.replaceChildren();
    delete view.dataset.phase;
    delete view.dataset.attacker;
    document.body.classList.remove('in-arena');
  });
  const template = document.getElementById('battle-template');
  view.replaceChildren(template.content.cloneNode(true));
  const previewTools = view.querySelector('.preview-tools');
  previewTools.hidden = !MOCK_MODE;
  view.querySelector('.preview-tag').textContent = MOCK_MODE ? '假資料對戰' : '對電腦挑戰';

  const el = (name) => view.querySelector(`[data-${name}]`);
  const roundLabel = el('round');
  const roundSegments = Array.from({ length: roundLimit }, () => document.createElement('span'));
  el('round-segments').replaceChildren(...roundSegments);
  const arena = view.querySelector('.battle-grid');
  effects = createBattleEffects(arena, {
    select: el('effect-setting'),
    note: view.querySelector('#battle-motion-note'),
  });
  const skills = view.querySelector('.battle-skills');
  const questionPanel = view.querySelector('.battle-center');
  const form = view.querySelector('.answer-form');
  form.elements.answer.maxLength = 30;
  skillDialog = view.querySelector('.battle-skill-detail');
  const playerHealth = createHealthDisplay(el('player-hp'), el('player-value'));
  const computerHealth = createHealthDisplay(el('computer-hp'), el('computer-value'));
  const playerName = formatRobotNickname(robot.robotName);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let visibleHp;
  let selectedQuestion;
  let previewCard;
  skillMotion = createSkillMotion('skill-battle');
  let pending = false;

  el('player-name').textContent = playerName;
  el('player-character').textContent = getRobotCharacter(robot.robotId).label;
  el('computer-character').textContent = getRobotCharacter().label;
  setBattleRobotArt(el('player-art'), robot, 'right');
  setBattleRobotArt(el('computer-art'), 'red', 'left');
  const skillCards = questions.map((question) => {
    const card = document.createElement('article');
    card.className = 'battle-skill';
    applySkillFrame(card, question.difficulty);
    const face = document.createElement('div');
    face.className = 'battle-skill-face';
    face.append(skillContents(question));
    const status = makeText('span', 'battle-skill-status', '');
    const actions = document.createElement('div');
    actions.className = 'battle-skill-actions';
    const details = makeText('button', 'button button-secondary', '詳情');
    details.type = 'button';
    details.dataset.audioCue = 'none';
    details.setAttribute('aria-haspopup', 'dialog');
    details.addEventListener('click', () => {
      if (skillDialog.open) return;
      clearSkillPreview();
      applySkillFrame(skillDialog, question.difficulty);
      el('battle-skill-detail').replaceChildren(skillContents(question));
      skillDialog.showModal();
      if (card.dataset.used !== 'true') {
        previewCard = card;
        card.dataset.preview = 'true';
        skillMotion.play(skillDialog, 'select');
      }
    }, { signal });
    const use = makeText('button', 'button button-primary', '出題');
    use.type = 'button';
    use.dataset.audioCue = 'none';
    use.addEventListener('click', () => displayPlayerAttack(question, card), { signal });
    actions.append(details, use);
    card.append(face, status, actions);
    return { card, question, status, use };
  });
  el('skills').replaceChildren(...skillCards.map(({ card }) => card));
  function clearSkillPreview() {
    if (!previewCard) return;
    delete previewCard.dataset.preview;
    previewCard = undefined;
    if (view.dataset.phase === 'choose') skillMotion.clear();
  }
  skillDialog.addEventListener('close', () => {
    if (!skillDialog.open) clearSkillPreview();
  }, { signal });

  function showHealth() {
    playerHealth(visibleHp[player]);
    computerHealth(visibleHp[computer]);
  }

  function updateClock() {
    const clock = el('clock');
    const phase = view.dataset.phase;
    const showClock = phase === 'choose' || phase === 'answer';
    const seconds = !showClock || state.deadline === null ? null : rules.secondsLeft(state);
    const value = seconds === null ? '—'
      : `${seconds} 秒`;
    if (clock.textContent !== value) clock.textContent = value;
    if (seconds !== null) audio.countdown(state.deadline, seconds);
    if (pending || seconds !== 0 || !rules.isTimeUp(state)) return;
    if (phase === 'answer') resolveTurn(false, { status: 'timeout' });
    if (phase === 'choose') stopBattle('選題時間到了。請返回基地，再開始一場挑戰。');
  }

  function render(message, phase, presentation = state) {
    showHealth();
    view.dataset.attacker = presentation.attacker === player ? 'player' : 'computer';
    view.dataset.phase = phase;
    const round = Math.min(presentation.round, roundLimit);
    roundLabel.textContent = `ROUND ${String(round).padStart(2, '0')} / ${String(roundLimit).padStart(2, '0')}`;
    roundSegments.forEach((segment, index) => {
      segment.dataset.progress = index + 1 === round ? 'current' : index < round ? 'complete' : 'upcoming';
    });
    const phaseLabel = el('phase-label');
    if (phaseLabel.textContent !== phaseLabels[phase]) {
      if (phase === 'choose' || phase === 'handoff' || phase === 'answer') audio.play('turn', 'battle');
      phaseLabel.textContent = phaseLabels[phase];
      if (!reducedMotion.matches) {
        phaseAnimation?.cancel();
        phaseAnimation = phaseLabel.animate([{ opacity: .45, translate: '0 3px' }, { opacity: 1, translate: '0 0' }],
          { duration: 240, easing: 'ease-out' });
      }
    }
    el('question').textContent = phase === 'answer' ? state.currentQuestion.text : '';
    el('action').textContent = message;
    audio.setAnswering(phase === 'answer');
    questionPanel.hidden = phase !== 'answer';
    form.hidden = questionPanel.hidden;
    skills.hidden = phase !== 'choose' && phase !== 'handoff' && phase !== 'perform';
    el('next-turn').hidden = phase !== 'handoff';
    updateClock();
    const available = new Set(rules.unusedQuestions(state, questions));
    for (const { card, question, status, use } of skillCards) {
      const used = !available.has(question);
      const selected = question.questionId === selectedQuestion;
      card.dataset.used = String(used);
      card.dataset.selected = String(selected);
      use.disabled = used || phase !== 'choose';
      status.textContent = selected ? '本回合已選・已使用' : used ? '已使用'
        : phase === 'choose' ? '可使用' : '等待下次選題';
    }
  }

  function start() {
    visibleHp = state.hp;
    view.hidden = false;
    document.body.classList.add('in-arena');
    audio.setScene('battle');
    render('從下方選擇一張還沒使用的技能卡。', 'choose');
    effects.announce('輪到你出題！');
    window.scrollTo({ top: 0, behavior: 'instant' });
    view.querySelector('h1').focus({ preventScroll: true });
    clockTimer = setInterval(updateClock, 250);
  }

  function displayPlayerAttack(question, card) {
    if (state.phase !== PHASE.CHOOSING || view.dataset.phase !== 'choose' ||
      pending || !rules.unusedQuestions(state, questions).includes(question)) return;
    if (rules.isTimeUp(state)) {
      updateClock();
      return;
    }
    selectedQuestion = question.questionId;
    state = rules.chooseQuestion(state, question);
    skillMotion.play(card, 'launch');
    resolveTurn(rules.computerAnswers(state.currentQuestion.difficulty));
  }

  el('next-turn').addEventListener('click', () => {
    if (view.dataset.phase === 'handoff') void loadComputerQuestion();
  }, { signal });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const answer = form.elements.answer.value.trim();
    const button = form.querySelector('button');
    if (answer && !button.disabled && !form.hidden) void submitAnswer(answer, button);
  }, { signal });

  function stopBattle(message) {
    clearInterval(clockTimer);
    skillMotion.clear();
    render(message, 'stopped');
  }

  async function loadComputerQuestion() {
    if (disposed || pending || state.attacker !== computer || state.phase !== PHASE.CHOOSING) return;
    const current = state;
    pending = true;
    render('正在取得電腦的題目…', 'loading');
    try {
      const usedByComputer = current.usedQuestionIdsBy[computer];
      const question = await api.computerAttack(usedByComputer);
      if (disposed || view.hidden || state !== current) return;
      // 共用 API 在本機遇到 404 會回傳展示題目，正式流程不得使用該備援。
      if (!MOCK_MODE && mockComputerQuestions.some(({ questionId }) => questionId === question?.questionId)) {
        throw new Error('本機對戰 API 未提供正式題目');
      }
      if (usedByComputer.includes(question?.questionId)) {
        stopBattle('電腦沒有未使用的題目。請返回基地。');
        return;
      }
      if (typeof question?.questionId !== 'string' || typeof question.text !== 'string' || !question.text.trim()) {
        throw new Error('題目資料不完整');
      }
      state = rules.chooseQuestion(current, question);
      form.reset();
      render('電腦向你出題。讀完題目後，輸入你的答案。', 'answer');
      effects.announce('準備作答！');
      form.elements.answer.focus();
    } catch {
      if (disposed || view.hidden || state !== current) return;
      render('暫時無法取得電腦題目，請再試一次。', 'handoff');
      el('next-turn').focus({ preventScroll: true });
    } finally {
      if (!disposed) pending = false;
    }
  }

  async function submitAnswer(answer, button) {
    if (pending || state.phase !== PHASE.ANSWERING || state.attacker !== computer) return;
    if (rules.isTimeUp(state)) {
      updateClock();
      return;
    }
    const current = state;
    pending = true;
    form.elements.answer.readOnly = true;
    try {
      const response = await withBusyButton(button, '確認答案中…',
        () => api.checkAnswer(current.currentQuestion.questionId, answer));
      if (disposed || view.hidden || state !== current) return;
      if (typeof response?.correct !== 'boolean') throw new Error('缺少答案判定');
      resolveTurn(response.correct, { answer, status: response.correct ? 'correct' : 'incorrect' });
    } catch {
      if (!disposed && !view.hidden && state === current) el('action').textContent = '暫時無法確認答案，請再試一次。';
    } finally {
      if (!disposed) {
        pending = false;
        form.elements.answer.readOnly = false;
        if (!view.hidden && state === current) updateClock();
      }
    }
  }

  function resolveTurn(correct, record) {
    const attackingPlayer = state.attacker === player;
    const from = attackingPlayer ? 'player' : 'computer';
    const to = attackingPlayer ? 'computer' : 'player';
    if (record) records.push({ ...record, question: state.currentQuestion });
    const previous = state;
    const next = rules.applyResult(previous, correct);
    state = next;
    render(record?.status === 'timeout' ? '時間到了，沒有送出答案。'
      : correct ? (attackingPlayer ? '電腦答對了，護盾擋住了攻擊。' : '答對了！護盾擋住了攻擊。')
        : attackingPlayer ? '電腦答錯了，攻擊命中！' : '這題答錯了，下次再試試。', 'perform', previous);
    const onComplete = () => {
      if (disposed || state !== next) return;
      visibleHp = next.hp;
      if (next.phase === PHASE.FINISHED) {
        const outcome = next.winner === player ? 'victory' : next.winner === rules.DRAW ? 'draw' : 'defeat';
        showResult(outcome);
      } else if (next.attacker === computer) {
        void loadComputerQuestion();
      } else if (!rules.unusedQuestions(next, questions).length) {
        stopBattle('這場可用的技能已用完。請返回基地。');
      } else {
        selectedQuestion = undefined;
        render('輪到你了，選一張還沒使用的技能卡。', 'choose');
        effects.announce('輪到你出題！');
        skillCards.find(({ use }) => !use.disabled)?.use.focus({ preventScroll: true });
      }
    };
    if (correct) {
      effects.defend(to, { onComplete, label: attackingPlayer ? '電腦答對了！' : '答對了！' });
    } else {
      if (record?.status === 'incorrect') audio.play('wrong', 'battle');
      effects.attack(attackingPlayer ? 'lightning' : 'impact', {
        from, to, landed: true,
        onImpact: () => {
          if (disposed || state !== next) return;
          visibleHp = next.hp;
          showHealth();
        },
        onComplete,
      });
    }
  }

  function showResult(outcome, { example = false, history = [] } = {}) {
    if (view.hidden || (example ? !MOCK_MODE : state.phase !== PHASE.FINISHED)) return;
    clearInterval(clockTimer);
    phaseAnimation?.cancel();
    effects.clear();
    skillMotion.clear();
    view.hidden = true;
    document.body.classList.remove('in-arena');
    result.open({
      outcome,
      endReason: example ? undefined : state.endReason,
      robot,
      example,
      mockMode: MOCK_MODE,
      health: example ? null : { player: state.hp[player], computer: state.hp[computer], max: rules.RULES.MAX_HP },
      records: example ? history : records,
      round: example ? undefined : state.round,
      motion: effects.getMode(),
    });
  }

  for (const button of view.querySelectorAll('button[data-result]')) {
    button.addEventListener('click', () => showResult(button.dataset.result, { example: true }), { signal });
  }
  el('timeout-example').addEventListener('click', () => showResult('defeat', {
    example: true,
    history: [{ question: mockComputerQuestions[0], status: 'timeout' }],
  }), { signal });
  for (const button of view.querySelectorAll('[data-back]')) button.addEventListener('click', onBack, { signal });

  start();
}
