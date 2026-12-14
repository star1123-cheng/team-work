import { ART_PATH, setRobotArt } from './art.js';
import { getRobotCharacter } from './robot-catalog.js';
import { formatRobotNickname } from './nickname-catalog.js';
import { audio } from './audio-manager.js';
import { applySkillFrame, makeText, skillContents } from './skill-card.js';
import { END_REASON } from '../battle-rules.js';

const outcomes = {
  victory: {
    word: 'VICTORY',
    title: '挑戰成功！',
    copy: '太厲害了！你和笨笨又變強了！',
    art: 'result-victory.webp',
  },
  defeat: {
    word: 'RECHARGE',
    title: '能量補充中',
    copy: '休息一下，看看哪一題值得再練習。',
    art: 'result-defeat.webp',
  },
  draw: {
    word: 'DRAW',
    title: '勢均力敵！',
    copy: '實力不相上下！下次再一決勝負！',
  },
};
const statusLabels = {
  correct: '答對了',
  incorrect: '答錯・待複習',
  timeout: '作答超時',
  unanswered: '尚未作答',
};

const resultReasons = new Map([
  [END_REASON.KNOCKOUT, {
    victory: '成功擊敗對手機器人！',
    defeat: '你的機器人能量已耗盡！',
  }],
  [END_REASON.OUT_OF_QUESTIONS, {
    victory: '技能使用完畢，你的剩餘血量較高！',
    defeat: '技能使用完畢，對手的剩餘血量較高。',
    draw: '技能使用完畢，雙方剩餘血量相同。',
  }],
  [END_REASON.MAX_ROUNDS, {
    victory: '對戰回合結束，你的剩餘血量較高！',
    defeat: '對戰回合結束，對手的剩餘血量較高。',
    draw: '對戰回合結束，雙方剩餘血量相同。',
  }],
]);

function renderRecord({ question, status, answer }) {
  const item = document.createElement('li');
  item.className = 'result-record';
  item.dataset.status = status;
  item.tabIndex = -1;
  applySkillFrame(item, question.difficulty);
  const label = makeText('span', 'result-record-status', statusLabels[status]);
  const heading = document.createElement('div');
  heading.className = 'result-record-meta';
  heading.append(label);
  const contents = skillContents(question);
  contents.querySelector('.skill-question').classList.add('result-record-question');
  item.append(heading, contents);
  if (answer) item.append(makeText('p', 'result-record-answer', `你的作答：${answer}`));
  return item;
}

/** 只呈現已結算的玩家作答，不從題庫或對戰介面另取答案。 */
export function createBattleResult(view, { onReplay, onBack, onLearn }) {
  const find = (selector) => view.querySelector(selector);
  const events = new AbortController();
  const details = find('.result-records');
  const replay = find('[data-result-replay]');
  const back = find('[data-result-back]');
  const lock = find('[data-result-lock]');
  const review = find('[data-result-review]');
  const list = find('[data-result-records]');

  function showReplayNotice(message) {
    lock.hidden = !message;
    lock.textContent = message;
  }

  async function replayBattle() {
    if (view.hidden || replay.disabled) return;
    replay.disabled = true;
    showReplayNotice('正在更新題庫…');
    let message;
    try {
      message = await onReplay();
    } catch {
      message = '目前無法開始下一場。請再試一次，或返回基地。';
    }
    if (events.signal.aborted || view.hidden) return;
    showReplayNotice(message ?? '');
    replay.disabled = false;
  }

  function reviewBattle() {
    details.open = true;
    const item = list.querySelector('[data-status="incorrect"]') || list.querySelector('[data-status="timeout"]');
    item?.focus();
  }

  const { signal } = events;
  try {
    replay.addEventListener('click', replayBattle, { signal });
    back.addEventListener('click', onBack, { signal });
    find('[data-result-learn]').addEventListener('click', onLearn, { signal });
    review.addEventListener('click', reviewBattle, { signal });
  } catch (error) {
    events.abort();
    throw error;
  }

  function close() {
    view.hidden = true;
    document.body.classList.remove('in-result');
    details.open = false;
    list.replaceChildren();
    for (const field of view.querySelectorAll('[data-result-stat], [data-record-count], [data-record-note]')) {
      field.textContent = '';
    }
  }

  return {
    open({ outcome, endReason, robot, records, round, motion, example, mockMode, health }) {
      const theme = outcomes[outcome];
      view.dataset.outcome = outcome;
      view.dataset.motion = motion;
      find('[data-result-mode]').textContent = example ? '假資料展示・情境範例'
        : mockMode ? '假資料對戰' : '對電腦挑戰';
      find('[data-result-word]').textContent = theme.word;
      find('#result-title').textContent = theme.title;
      find('[data-result-reason]').textContent = resultReasons.get(endReason)?.[outcome] ?? '對戰結束';
      find('[data-result-copy]').textContent = theme.copy;
      const art = find('[data-result-art]');
      art.hidden = !theme.art;
      if (theme.art) art.src = ART_PATH + theme.art;
      else art.removeAttribute('src');
      const opponent = find('[data-result-opponent]');
      opponent.hidden = outcome !== 'draw';
      if (!opponent.hidden) setRobotArt(opponent, 'red');
      setRobotArt(find('[data-result-robot]'), robot);
      find('[data-result-name]').textContent = formatRobotNickname(robot.robotName);
      find('[data-result-character]').textContent = getRobotCharacter(robot.robotId).label;

      const correct = records.filter((entry) => entry.status === 'correct').length;
      const incorrect = records.filter((entry) => entry.status === 'incorrect').length;
      const timedOut = records.filter((entry) => entry.status === 'timeout').length;
      const answered = correct + incorrect;
      const stat = (key) => find(`[data-result-stat="${key}"]`);
      stat('correct').textContent = `${correct} 題`;
      stat('incorrect').textContent = `${incorrect} 題`;
      stat('timeout').textContent = `${timedOut} 次`;
      stat('answered').textContent = `${answered} 題`;
      stat('accuracy').textContent = answered ? `${Math.round(correct / answered * 100)}%` : '尚無紀錄';
      stat('round').textContent = Number.isInteger(round) ? `第 ${round} 回合` : '尚無紀錄';
      for (const card of view.querySelectorAll('[data-result-health]')) card.hidden = !health;
      if (health) {
        stat('player-health').textContent = `${health.player} / ${health.max}`;
        stat('computer-health').textContent = `${health.computer} / ${health.max}`;
      }
      details.open = false;
      review.hidden = !incorrect && !timedOut;
      review.textContent = incorrect ? '查看錯題' : '查看超時紀錄';
      find('[data-record-count]').textContent = records.length ? `${records.length} 則` : '';
      find('[data-record-note]').textContent = !records.length ? '這場尚無作答紀錄。'
        : !incorrect && !timedOut && answered > 0 ? '這場沒有答錯的題目。'
          : '可以回顧題目與作答狀態。';
      list.replaceChildren(...records.map(renderRecord));
      showReplayNotice('');
      replay.disabled = false;
      view.hidden = false;
      document.body.classList.add('in-result');
      audio.setScene('result', outcome);
      window.scrollTo({ top: 0, behavior: 'instant' });
      find('#result-title').focus({ preventScroll: true });
    },
    close,
    dispose() {
      close();
      events.abort();
    },
  };
}
