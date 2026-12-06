// public/js/battle-rules.js 的自動測試，執行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES,
  COMPUTER,
  DRAW,
  PHASE,
  createBattle,
  chooseQuestion,
  applyResult,
  computerAnswers,
  timeLimit,
  isTimeUp,
  secondsLeft,
  defenderOf,
  canStartBattle,
  unusedQuestions,
} from '../public/js/battle-rules.js';

const ME = 'test-99901';
const NOW = 1_000_000;
const q = (id, difficulty = 1) => ({ questionId: id, text: `題目 ${id}`, difficulty });

/** 打完一次攻擊：出題 → 作答 */
function attack(state, question, correct, now = NOW) {
  return applyResult(chooseQuestion(state, question, { now }), correct, { now });
}

test('createBattle：建立 7-5 格式的對戰狀態，學生先攻', () => {
  const state = createBattle(ME, { now: NOW });
  assert.deepEqual(state, {
    mode: 'computer',
    players: [ME, COMPUTER],
    hp: { [ME]: 5, [COMPUTER]: 5 },
    attacker: ME,
    phase: PHASE.CHOOSING,
    currentQuestion: null,
    deadline: NOW + 30_000,
    usedQuestionIds: [],
    round: 1,
    winner: null,
  });
});

test('createBattle：沒有 uid 或 uid 是 computer 時丟出錯誤', () => {
  assert.throws(() => createBattle(''));
  assert.throws(() => createBattle(undefined));
  assert.throws(() => createBattle(COMPUTER));
});

test('chooseQuestion：進入解題階段，依難度設定倒數，記錄用過的題目', () => {
  const start = createBattle(ME, { now: NOW });
  const state = chooseQuestion(start, q('q_01', 2), { now: NOW });
  assert.equal(state.phase, PHASE.ANSWERING);
  assert.deepEqual(state.currentQuestion, { questionId: 'q_01', text: '題目 q_01', difficulty: 2 });
  assert.equal(state.deadline, NOW + 90_000);
  assert.deepEqual(state.usedQuestionIds, ['q_01']);
  // 不會修改原本的狀態
  assert.equal(start.phase, PHASE.CHOOSING);
  assert.deepEqual(start.usedQuestionIds, []);
});

test('chooseQuestion：題目不會帶出答案等其他欄位', () => {
  const state = chooseQuestion(createBattle(ME), { ...q('q_01'), answer: '1/4' });
  assert.equal('answer' in state.currentQuestion, false);
});

test('chooseQuestion：同一題不能用兩次、階段不對或難度錯誤都會丟出錯誤', () => {
  let state = createBattle(ME, { now: NOW });
  state = attack(state, q('q_01'), true);
  state = attack(state, q('cpu_01'), true);
  assert.throws(() => chooseQuestion(state, q('q_01')), /只能用一次/);

  const answering = chooseQuestion(createBattle(ME), q('q_02'));
  assert.throws(() => chooseQuestion(answering, q('q_03')), /choosing/);

  assert.throws(() => chooseQuestion(createBattle(ME), q('q_04', 4)), /難度/);
  assert.throws(() => chooseQuestion(createBattle(ME), { text: '沒有編號', difficulty: 1 }), /questionId/);
});

test('applyResult：答錯扣作答方 1 滴血，換對方出題，回合加 1', () => {
  const state = attack(createBattle(ME, { now: NOW }), q('q_01', 3), false, NOW + 5000);
  assert.equal(state.hp[COMPUTER], 4);
  assert.equal(state.hp[ME], 5);
  assert.equal(state.attacker, COMPUTER);
  assert.equal(state.phase, PHASE.CHOOSING);
  assert.equal(state.currentQuestion, null);
  assert.equal(state.round, 2);
  assert.equal(state.deadline, NOW + 5000 + 30_000);
});

test('applyResult：答對不扣血，但一樣換回合', () => {
  const state = attack(createBattle(ME), q('q_01'), true);
  assert.deepEqual(state.hp, { [ME]: 5, [COMPUTER]: 5 });
  assert.equal(state.attacker, COMPUTER);
  assert.equal(defenderOf(state), ME);
});

test('applyResult：correct 不是 true／false、或不在解題階段時丟出錯誤', () => {
  const answering = chooseQuestion(createBattle(ME), q('q_01'));
  assert.throws(() => applyResult(answering, 'false'), /true 或 false/);
  assert.throws(() => applyResult(createBattle(ME), true), /answering/);
});

test('血量歸零：攻擊方獲勝，對戰結束', () => {
  // 學生每次都讓電腦答錯，電腦每次都讓學生答對 → 學生攻擊第 5 次時電腦歸零
  let state = createBattle(ME, { now: NOW });
  for (let i = 1; i <= 5; i += 1) {
    state = attack(state, q(`q_0${i}`), false);
    if (state.phase === PHASE.FINISHED) break;
    state = attack(state, q(`cpu_0${i}`), true);
  }
  assert.equal(state.phase, PHASE.FINISHED);
  assert.equal(state.winner, ME);
  assert.equal(state.hp[COMPUTER], 0);
  assert.equal(state.round, 9);
  assert.equal(state.deadline, null);
  assert.throws(() => chooseQuestion(state, q('q_99')), /finished/);
});

test('回合用完：血多的一方獲勝', () => {
  // 只有學生答錯一次，其他全部答對
  let state = createBattle(ME, { now: NOW });
  for (let round = 1; round <= RULES.MAX_ROUNDS; round += 1) {
    const studentIsAnswering = state.attacker === COMPUTER;
    state = attack(state, q(`id_${round}`), !(studentIsAnswering && round === 2));
  }
  assert.equal(state.phase, PHASE.FINISHED);
  assert.equal(state.round, RULES.MAX_ROUNDS);
  assert.deepEqual(state.hp, { [ME]: 4, [COMPUTER]: 5 });
  assert.equal(state.winner, COMPUTER);
});

test('回合用完：同血平手', () => {
  let state = createBattle(ME, { now: NOW });
  for (let round = 1; round <= RULES.MAX_ROUNDS; round += 1) {
    state = attack(state, q(`id_${round}`), true);
  }
  assert.equal(state.phase, PHASE.FINISHED);
  assert.equal(state.winner, DRAW);
});

test('隨機對戰 200 場：每場都會在回合上限內結束，血量不會變成負數', () => {
  for (let game = 0; game < 200; game += 1) {
    let state = createBattle(ME, { now: NOW });
    let attacks = 0;
    while (state.phase !== PHASE.FINISHED) {
      attacks += 1;
      const difficulty = 1 + (attacks % 3);
      state = chooseQuestion(state, q(`g${game}_${attacks}`, difficulty), { now: NOW });
      state = applyResult(state, computerAnswers(difficulty), { now: NOW });
      assert.ok(state.hp[ME] >= 0 && state.hp[COMPUTER] >= 0);
    }
    assert.ok(attacks <= RULES.MAX_ROUNDS);
    assert.ok([ME, COMPUTER, DRAW].includes(state.winner));
  }
});

test('computerAnswers：依難度的機率決定答對與否', () => {
  assert.equal(computerAnswers(1, () => 0.69), true);
  assert.equal(computerAnswers(1, () => 0.7), false);
  assert.equal(computerAnswers(2, () => 0.49), true);
  assert.equal(computerAnswers(2, () => 0.5), false);
  assert.equal(computerAnswers(3, () => 0.29), true);
  assert.equal(computerAnswers(3, () => 0.3), false);
  assert.throws(() => computerAnswers(0));
});

test('timeLimit：★ 60 秒、★★ 90 秒、★★★ 120 秒', () => {
  assert.equal(timeLimit(1), 60);
  assert.equal(timeLimit(2), 90);
  assert.equal(timeLimit(3), 120);
  assert.throws(() => timeLimit(5), /難度/);
});

test('isTimeUp、secondsLeft：倒數計時', () => {
  const state = chooseQuestion(createBattle(ME, { now: NOW }), q('q_01', 1), { now: NOW });
  assert.equal(isTimeUp(state, NOW + 59_999), false);
  assert.equal(isTimeUp(state, NOW + 60_000), true);
  assert.equal(secondsLeft(state, NOW), 60);
  assert.equal(secondsLeft(state, NOW + 59_001), 1);
  assert.equal(secondsLeft(state, NOW + 99_000), 0);
});

test('canStartBattle：題庫至少 3 題才能開戰', () => {
  assert.equal(canStartBattle(2), false);
  assert.equal(canStartBattle(3), true);
  assert.equal(canStartBattle('3'), false);
});

test('unusedQuestions：只列出這一場還沒出過的題目', () => {
  const mine = [q('q_01'), q('q_02'), q('q_03')];
  const state = attack(createBattle(ME), q('q_02'), true);
  assert.deepEqual(
    unusedQuestions(state, mine).map((x) => x.questionId),
    ['q_01', 'q_03'],
  );
  assert.deepEqual(unusedQuestions(state, null), []);
});
