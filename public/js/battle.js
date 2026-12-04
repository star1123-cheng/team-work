import { api, MOCK_MODE } from './api.js';
import { mockBattleState, mockComputerQuestions } from './mock-data.js';
import { ART_PATH, setRobotArt } from './ui/art.js';
import { formatRobotNickname } from './ui/nickname-catalog.js';
import { audio } from './ui/audio-manager.js';
import { withBusyButton } from './ui/components.js';
import { createBattleEffects, prepareBattleEffects } from './ui/battle-effects.js';
import { createBattleResult } from './ui/battle-result.js';
import { makeText, skillContents } from './ui/skill-card.js';

const phaseLabels = {
  choose: '輪到你出題',
  perform: '戰鬥演出',
  handoff: '換電腦出題',
  answer: '輪到你作答',
  resolved: '作答結果',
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

function createHealthDisplay(bar, value) {
  const segments = Array.from({ length: 5 }, () => makeText('span', 'health-segment', ''));
  bar.replaceChildren(...segments);
  return (health) => {
    value.textContent = `${health} / 5`;
    value.setAttribute('aria-label', `血量 ${health} / 5`);
    bar.parentElement.dataset.low = String(health <= 2);
    segments.forEach((segment, index) => {
      segment.dataset.full = String(index < health);
    });
  };
}

/** 僅供畫面驗收。使用既有假資料及固定展示狀態，正式對戰規則接在此入口。 */
export function openBattlePreview(view, { profile, robot, questions, canReplay, onBack }) {
  if (!MOCK_MODE) throw new Error('對戰展示只在假資料模式開放');
  const [mockPlayer, computer] = mockBattleState.players;
  const player = profile.uid;
  const template = document.getElementById('battle-template');
  view.replaceChildren(template.content.cloneNode(true));
  view.hidden = false;
  document.body.classList.add('in-arena');

  const el = (name) => view.querySelector(`[data-${name}]`);
  const arena = view.querySelector('.battle-grid');
  const effects = createBattleEffects(arena, {
    select: el('effect-setting'),
    note: view.querySelector('#battle-motion-note'),
  });
  const skills = view.querySelector('.battle-skills');
  const questionPanel = view.querySelector('.battle-center');
  const form = view.querySelector('.answer-form');
  const skillDialog = view.querySelector('.battle-skill-detail');
  const result = createBattleResult(document.getElementById('battle-result-view'), {
    canReplay,
    onReplay: restart,
    onBack,
  });
  const playerHealth = createHealthDisplay(el('player-hp'), el('player-value'));
  const computerHealth = createHealthDisplay(el('computer-hp'), el('computer-value'));
  const playerName = formatRobotNickname(robot.robotName);
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let session = 0;
  let disposed = false;
  let clockTimer;
  let state;
  let visibleHp;
  let resultReady = false;
  let selectedQuestion;
  let previewResult;
  const records = [];

  el('player-name').textContent = playerName;
  setRobotArt(el('player-art'), robot);
  setRobotArt(el('computer-art'), 'red');
  const skillCards = questions.map((question) => {
    const card = document.createElement('article');
    card.className = 'battle-skill';
    card.dataset.difficulty = question.difficulty;
    const face = document.createElement('div');
    face.className = 'battle-skill-face';
    face.append(skillContents(question));
    const status = makeText('span', 'battle-skill-status', '');
    const actions = document.createElement('div');
    actions.className = 'battle-skill-actions';
    const details = makeText('button', 'button button-secondary', '詳情');
    details.type = 'button';
    details.setAttribute('aria-haspopup', 'dialog');
    details.addEventListener('click', () => {
      skillDialog.dataset.difficulty = question.difficulty;
      el('battle-skill-detail').replaceChildren(skillContents(question));
      skillDialog.showModal();
    });
    const use = makeText('button', 'button button-primary', '出題');
    use.type = 'button';
    use.dataset.audioCue = 'none';
    use.addEventListener('click', () => displayPlayerAttack(question));
    actions.append(details, use);
    card.append(face, status, actions);
    return { card, question, status, use };
  });
  el('skills').replaceChildren(...skillCards.map(({ card }) => card));

  // 樣本快照只用來展示介面，答題後不計算正式回合、勝負或血量。
  const sample = { ...mockBattleState, players: [player, computer] };
  const initialHp = { [player]: mockBattleState.hp[mockPlayer], [computer]: 4 };
  const attackedHp = { [player]: mockBattleState.hp[mockPlayer], [computer]: mockBattleState.hp[computer] };

  function showHealth() {
    playerHealth(visibleHp[player]);
    computerHealth(visibleHp[computer]);
  }

  function updateClock() {
    const clock = el('clock');
    const seconds = state.deadline === null ? null : Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
    const value = state.deadline === null ? '—'
      : `${seconds} 秒`;
    if (clock.textContent !== value) clock.textContent = value;
    if (seconds !== null) audio.countdown(state.deadline, seconds);
  }

  function render(message, phase) {
    showHealth();
    view.dataset.attacker = state.attacker === player ? 'player' : 'computer';
    view.dataset.phase = phase;
    el('round').textContent = `第 ${state.round} 回合`;
    const phaseLabel = el('phase-label');
    if (phaseLabel.textContent !== phaseLabels[phase]) {
      if (phase === 'choose' || phase === 'handoff' || phase === 'answer') audio.play('turn', 'battle');
      phaseLabel.textContent = phaseLabels[phase];
      if (!reducedMotion.matches) {
        phaseLabel.animate([{ opacity: .45, translate: '0 3px' }, { opacity: 1, translate: '0 0' }],
          { duration: 240, easing: 'ease-out' });
      }
    }
    el('question').textContent = phase === 'answer' ? state.currentQuestion.text : '';
    el('action').textContent = message;
    audio.setAnswering(phase === 'answer');
    questionPanel.hidden = phase !== 'answer';
    form.hidden = questionPanel.hidden;
    skills.hidden = phase !== 'choose' && phase !== 'handoff';
    el('next-turn').hidden = phase !== 'handoff';
    el('finish').hidden = phase !== 'resolved' || !resultReady;
    updateClock();
    for (const { card, question, status, use } of skillCards) {
      const used = state.usedQuestionIds.includes(question.questionId);
      const selected = question.questionId === selectedQuestion;
      card.dataset.used = String(used);
      card.dataset.selected = String(selected);
      use.disabled = used || phase !== 'choose';
      status.textContent = selected ? '本回合已選・已使用' : used ? '已使用'
        : phase === 'choose' ? '可使用' : '等待下次選題';
    }
  }

  function restart() {
    session += 1;
    clearInterval(clockTimer);
    effects.clear();
    result.close();
    if (skillDialog.open) skillDialog.close();
    selectedQuestion = undefined;
    previewResult = undefined;
    resultReady = false;
    records.length = 0;
    view.querySelector('.preview-tools').open = false;
    form.reset();
    state = { ...sample, phase: 'choosing', attacker: player, hp: initialHp, currentQuestion: null, deadline: null };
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

  function displayPlayerAttack(question) {
    if (state.phase !== 'choosing' || state.usedQuestionIds.includes(question.questionId)) return;
    audio.play('skill');
    selectedQuestion = question.questionId;
    state = { ...state, phase: 'answering', currentQuestion: question,
      usedQuestionIds: [...state.usedQuestionIds, question.questionId], hp: attackedHp };
    // 假資料結果先成立，命中特效只同步顯示已知的血量快照。
    render('你的機器人向電腦出題。', 'perform');
    effects.attack('lightning', {
      from: 'player',
      to: 'computer',
      landed: true,
      onImpact: () => {
        visibleHp = state.hp;
        showHealth();
        el('action').textContent = '雷電命中！電腦答錯，少了一格血量。';
      },
      onComplete: () => {
        render('電腦答錯，受到攻擊！接著換電腦出題。', 'handoff');
        effects.announce('換電腦出題');
        el('next-turn').focus({ preventScroll: true });
      },
    });
  }

  el('next-turn').addEventListener('click', async (event) => {
    const currentSession = session;
    const button = event.currentTarget;
    if (button.disabled || view.dataset.phase !== 'handoff') return;
    effects.announce('對手出題中');
    try {
      const question = await withBusyButton(button, '正在出題…', () => api.computerAttack(state.usedQuestionIds));
      if (disposed || session !== currentSession) return;
      // 90 秒是既有假資料的展示時間。歸零只更新顯示，等待正式裁決介面。
      state = { ...state, attacker: computer, currentQuestion: question, deadline: Date.now() + 90_000 };
      render('電腦向你出題。讀完題目後，輸入你的答案。', 'answer');
      effects.attack('lightning', {
        from: 'computer',
        to: 'player',
        onComplete: () => effects.announce('準備作答！'),
      });
      form.elements.answer.focus();
    } catch {
      if (!disposed && session === currentSession) el('action').textContent = '目前無法取得展示題目，請再試一次。';
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const answer = form.elements.answer.value.trim();
    const button = form.querySelector('button');
    if (!answer || button.disabled || form.hidden || !state.currentQuestion) return;
    const question = state.currentQuestion;
    const currentSession = session;
    try {
      const { correct } = await withBusyButton(button, '確認答案中…', () => api.checkAnswer(question.questionId, answer));
      if (disposed || session !== currentSession) return;
      records.push({ question, answer, status: correct ? 'correct' : 'incorrect' });
      state = { ...state, deadline: null };
      previewResult = correct ? 'victory' : 'defeat';
      const onComplete = () => {
        resultReady = true;
        el('finish').hidden = false;
        el('finish').focus({ preventScroll: true });
      };
      if (correct) {
        render('答對了！護盾擋下了電腦的攻擊。', 'resolved');
        effects.defend('player', { onComplete });
      } else {
        state = { ...state, hp: { [player]: 4, [computer]: attackedHp[computer] } };
        render('這題答錯了。找找是哪一步需要再想一想。', 'resolved');
        effects.attack('impact', {
          from: 'computer',
          to: 'player',
          landed: true,
          onImpact: () => {
            visibleHp = state.hp;
            showHealth();
          },
          onComplete,
        });
        audio.play('wrong', 'battle');
      }
    } catch {
      if (!disposed && session === currentSession) el('action').textContent = '答案暫時無法確認，請再試一次。';
    }
  });

  function showResult(outcome, { example = false, history = [] } = {}) {
    if (view.hidden || (!example && !resultReady)) return;
    session += 1;
    clearInterval(clockTimer);
    effects.clear();
    view.hidden = true;
    document.body.classList.remove('in-arena');
    result.open({
      outcome,
      robot,
      example,
      records: example ? history : records,
      round: example ? undefined : state.round,
      motion: effects.getMode(),
    });
  }

  for (const button of view.querySelectorAll('button[data-result]')) {
    button.addEventListener('click', () => showResult(button.dataset.result, { example: true }));
  }
  el('timeout-example').addEventListener('click', () => showResult('defeat', {
    example: true,
    history: [{ question: mockComputerQuestions[0], status: 'timeout' }],
  }));
  for (const button of view.querySelectorAll('[data-back]')) button.addEventListener('click', onBack);
  el('finish').addEventListener('click', () => showResult(previewResult));

  restart();
  return () => {
    disposed = true;
    session += 1;
    clearInterval(clockTimer);
    effects.dispose();
    result.dispose();
    records.length = 0;
    if (skillDialog.open) skillDialog.close();
    view.hidden = true;
    view.replaceChildren();
    document.body.classList.remove('in-arena');
  };
}
