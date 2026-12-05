import { ART_PATH, setRobotArt } from './art.js';
import { formatRobotNickname } from './nickname-catalog.js';
import { audio } from './audio-manager.js';
import { makeText } from './skill-card.js';

const outcomes = {
  victory: {
    word: 'VICTORY',
    title: '挑戰成功！',
    copy: '太厲害了！你和笨笨又變強了！',
    art: 'result-victory.webp',
  },
  defeat: {
    word: 'RECHARGE',
    title: '重新充能',
    copy: '每一次挑戰，都讓我們更強大！',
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

function renderRecord({ question, status, answer }) {
  const item = document.createElement('li');
  item.className = 'result-record';
  item.dataset.status = status;
  item.tabIndex = -1;
  const classification = [
    question.unit,
    [1, 2, 3].includes(question.difficulty) ? `難度 ${'★'.repeat(question.difficulty)}` : '',
  ].filter(Boolean).join('・');
  const label = makeText('span', 'result-record-status', statusLabels[status]);
  const heading = document.createElement('div');
  heading.className = 'result-record-meta';
  heading.append(label);
  if (classification) heading.append(makeText('span', '', classification));
  item.append(heading, makeText('p', 'result-record-question', question.text));
  if (answer) item.append(makeText('p', 'result-record-answer', `你的作答：${answer}`));
  return item;
}

/** 只呈現已結算的玩家作答，不從題庫或對戰介面另取答案。 */
export function createBattleResult(view, { canReplay, onReplay, onBack }) {
  const find = (selector) => view.querySelector(selector);
  const events = new AbortController();
  const details = find('.result-records');
  const replay = find('[data-result-replay]');
  const back = find('[data-result-back]');
  const lock = find('[data-result-lock]');
  const review = find('[data-result-review]');
  const list = find('[data-result-records]');

  function checkReplay() {
    const allowed = canReplay();
    replay.disabled = !allowed;
    lock.hidden = allowed;
    lock.textContent = allowed ? '' : '題庫至少需要 3 題。請返回基地確認解鎖進度。';
    return allowed;
  }

  replay.addEventListener('click', () => {
    if (view.hidden || !checkReplay()) return;
    replay.disabled = true;
    onReplay();
  }, { signal: events.signal });

  back.addEventListener('click', onBack, { signal: events.signal });
  review.addEventListener('click', () => {
    details.open = true;
    const item = list.querySelector('[data-status="incorrect"]') || list.querySelector('[data-status="timeout"]');
    item?.focus();
  }, { signal: events.signal });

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
    open({ outcome, robot, records, round, motion, example }) {
      const theme = outcomes[outcome];
      view.dataset.outcome = outcome;
      view.dataset.motion = motion;
      find('[data-result-mode]').textContent = example ? '假資料展示・情境範例' : '假資料展示';
      find('[data-result-word]').textContent = theme.word;
      find('#result-title').textContent = theme.title;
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

      const correct = records.filter((entry) => entry.status === 'correct').length;
      const answered = records.filter((entry) => entry.status === 'correct' || entry.status === 'incorrect').length;
      const incorrect = records.some((entry) => entry.status === 'incorrect');
      const timedOut = records.some((entry) => entry.status === 'timeout');
      const stat = (key) => find(`[data-result-stat="${key}"]`);
      stat('correct').textContent = answered ? `${correct} 題` : '尚無紀錄';
      stat('answered').textContent = answered ? `${answered} 題` : '尚無紀錄';
      stat('accuracy').textContent = answered ? `${Math.round(correct / answered * 100)}%` : '尚無紀錄';
      stat('round').textContent = Number.isInteger(round) ? `第 ${round} 回合` : '尚無紀錄';
      find('[data-result-round-label]').textContent = Number.isInteger(round) ? '展示回合' : '對戰回合';
      details.open = false;
      review.hidden = !incorrect && !timedOut;
      review.textContent = incorrect ? '查看錯題' : '查看超時紀錄';
      find('[data-record-count]').textContent = records.length ? `${records.length} 則` : '';
      find('[data-record-note]').textContent = !records.length ? '這場尚無作答紀錄。'
        : !incorrect && !timedOut && answered > 0 ? '這場沒有答錯的題目。'
          : '可以回顧題目與作答狀態。';
      list.replaceChildren(...records.map(renderRecord));
      checkReplay();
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
