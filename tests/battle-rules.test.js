// public/js/battle-rules.js 的自動測試，執行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RULES,
  COMPUTER,
  DRAW,
  PHASE,
  END_REASON,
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
    usedQuestionIdsBy: { [ME]: [], [COMPUTER]: [] },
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
  assert.deepEqual(state.usedQuestionIdsBy, { [ME]: ['q_01'], [COMPUTER]: [] });
  // 不會修改原本的狀態
  assert.equal(start.phase, PHASE.CHOOSING);
  assert.deepEqual(start.usedQuestionIds, []);
  assert.deepEqual(start.usedQuestionIdsBy, { [ME]: [], [COMPUTER]: [] });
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
  assert.equal(state.endReason, END_REASON.KNOCKOUT);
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
  assert.equal(state.endReason, END_REASON.MAX_ROUNDS);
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

// ===== 題目用完：提前結算（會議第 6 項，2026-12-09 定案） =====

/** 用指定的學生題庫打一場：學生出題時依序挑還沒用過的題目，電腦出題用 cpu_ 編號 */
function playWithBank(bankIds, answerFor = () => true) {
  const bank = bankIds.map((id) => q(id));
  let state = createBattle(ME, { now: NOW, questionIds: bankIds });
  let cpu = 0;
  while (state.phase !== PHASE.FINISHED) {
    if (state.attacker === ME) {
      const [next] = unusedQuestions(state, bank);
      assert.ok(next, '輪到學生出題時一定還有題目可以出');
      state = attack(state, next, answerFor(state));
    } else {
      cpu += 1;
      state = attack(state, q(`cpu_${cpu}`), answerFor(state));
    }
  }
  return state;
}

test('createBattle：給 questionIds 時記錄學生題庫，去掉重複', () => {
  const state = createBattle(ME, { now: NOW, questionIds: ['q_01', 'q_02', 'q_02', 'q_03'] });
  assert.deepEqual(state.playerQuestionIds, ['q_01', 'q_02', 'q_03']);
  // 沒給就維持原本格式
  assert.equal('playerQuestionIds' in createBattle(ME), false);
});

test('createBattle：questionIds 格式不對或少於開戰門檻時丟出錯誤', () => {
  assert.throws(() => createBattle(ME, { questionIds: 'q_01' }), /陣列/);
  assert.throws(() => createBattle(ME, { questionIds: ['q_01', '', 'q_03'] }), /空的/);
  assert.throws(() => createBattle(ME, { questionIds: ['q_01', '   ', 'q_03'] }), /空的/);
  assert.throws(() => createBattle(ME, { questionIds: ['q_01', 'q_02'] }), /至少/);
  assert.throws(() => createBattle(ME, { questionIds: ['q_01', 'q_01', 'q_01'] }), /至少/);
});

test('chooseQuestion：給了題庫時，學生不能出題庫以外的題目；電腦不受限制', () => {
  const state = createBattle(ME, { questionIds: ['q_01', 'q_02', 'q_03'] });
  assert.throws(() => chooseQuestion(state, q('q_99')), /不在學生/);
  const computerTurn = attack(state, q('q_01'), true);
  assert.doesNotThrow(() => chooseQuestion(computerTurn, q('cpu_01')));
});

test('題庫 3 題：學生出完 3 題、電腦也攻擊 3 次後提前比血量結算', () => {
  const state = playWithBank(['q_01', 'q_02', 'q_03']);
  assert.equal(state.phase, PHASE.FINISHED);
  assert.equal(state.endReason, END_REASON.OUT_OF_QUESTIONS);
  assert.equal(state.round, 6);
  assert.equal(state.winner, DRAW);
  assert.equal(state.deadline, null);
});

test('題庫 4 題：第 8 回合後提前結算，血多的一方獲勝', () => {
  // 學生第一次作答答錯，其餘全部答對
  let studentAnswers = 0;
  const state = playWithBank(['q_01', 'q_02', 'q_03', 'q_04'], (s) => {
    if (s.attacker !== COMPUTER) return true;
    studentAnswers += 1;
    return studentAnswers !== 1;
  });
  assert.equal(state.endReason, END_REASON.OUT_OF_QUESTIONS);
  assert.equal(state.round, 8);
  assert.deepEqual(state.hp, { [ME]: 4, [COMPUTER]: 5 });
  assert.equal(state.winner, COMPUTER);
});

test('題庫 5 題以上：照原本規則打滿 10 回合', () => {
  for (const size of [5, 6, 12]) {
    const ids = Array.from({ length: size }, (_, i) => `q_${i + 1}`);
    const state = playWithBank(ids);
    assert.equal(state.endReason, END_REASON.MAX_ROUNDS, `題庫 ${size} 題`);
    assert.equal(state.round, RULES.MAX_ROUNDS);
  }
});

test('題目用完前有人血量歸零：一樣算擊倒，不算題目用完', () => {
  // 電腦每次都答錯，學生每次都答對 → 學生需要 5 題才能擊倒，3 題時只能提前比血量
  const three = playWithBank(['q_01', 'q_02', 'q_03'], (s) => s.attacker === ME ? false : true);
  assert.equal(three.endReason, END_REASON.OUT_OF_QUESTIONS);
  assert.deepEqual(three.hp, { [ME]: 5, [COMPUTER]: 2 });
  assert.equal(three.winner, ME);

  const five = playWithBank(['q_01', 'q_02', 'q_03', 'q_04', 'q_05'], (s) => s.attacker === ME ? false : true);
  assert.equal(five.endReason, END_REASON.KNOCKOUT);
  assert.equal(five.winner, ME);
});

test('隨機對戰：給了 3～6 題的題庫，每場都能結算，不會卡在題目用完', () => {
  for (let game = 0; game < 400; game += 1) {
    const size = 3 + (game % 4);
    const ids = Array.from({ length: size }, (_, i) => `q_g${game}_${i}`);
    const state = playWithBank(ids, () => Math.random() < 0.5);
    assert.equal(state.phase, PHASE.FINISHED);
    assert.ok(Object.values(END_REASON).includes(state.endReason));
    assert.ok([ME, COMPUTER, DRAW].includes(state.winner));
  }
});

// ===== #47 審查補強：題號型別與格式、雙方分開追蹤 =====

test('createBattle：questionIds 只收 q_ 開頭的文字題號，不把數字、物件轉成字串', () => {
  const bad = [
    [['q_01', 'q_02', 3], /第 3 個必須是文字/],
    [['q_01', 'q_02', { id: 'q_03' }], /第 3 個必須是文字/],
    [['q_01', null, 'q_03'], /第 2 個必須是文字.*null/],
    [[undefined, 'q_02', 'q_03'], /第 1 個必須是文字/],
    [['q_01', 'q_02', ['q_03']], /第 3 個必須是文字/],
    [['q_01', 'q_02', 'cpu_01'], /不是學生題庫的題目編號/],
    [['q_01', 'q_02', ' q_03'], /不是學生題庫的題目編號/],
    [['q_01', 'q_02', 'q_'], /不是學生題庫的題目編號/],
    [['q_01', 'q_02', 'q_a/b'], /不是學生題庫的題目編號/],
    [['1', '2', '3'], /不是學生題庫的題目編號/],
  ];
  for (const [questionIds, message] of bad) {
    assert.throws(() => createBattle(ME, { questionIds }), message, JSON.stringify(questionIds));
  }
  // 以前 [1, '1', 2, 3] 會被轉成 ['1', '2', '3'] 湊滿 3 題開戰，現在直接擋下
  assert.throws(() => createBattle(ME, { questionIds: [1, '1', 2, 3] }), /必須是文字/);
  // 正常的題號：收錄題目 q_{draftId}、mock 的 q_mock_01 都可以
  const ok = createBattle(ME, { questionIds: ['q_AbC123xyz', 'q_mock_01', 'q_x-1'] });
  assert.deepEqual(ok.playerQuestionIds, ['q_AbC123xyz', 'q_mock_01', 'q_x-1']);
});

test('createBattle：先檢查格式再去重，重複的合法題號不夠 3 題一樣不能開戰', () => {
  assert.throws(() => createBattle(ME, { questionIds: ['q_01', 'q_01', 'q_02'] }), /至少/);
  assert.deepEqual(
    createBattle(ME, { questionIds: ['q_01', 'q_02', 'q_01', 'q_03'] }).playerQuestionIds,
    ['q_01', 'q_02', 'q_03'],
  );
});

test('雙方題號碰撞：電腦出過和學生一樣的編號，不算學生用過，不會提前結算', () => {
  // 審查時發現的情境：學生題庫 3 題，電腦第 2 回合剛好出了 q_02
  let state = createBattle(ME, { now: NOW, questionIds: ['q_01', 'q_02', 'q_03'] });
  state = attack(state, q('q_01'), true);   // 第 1 回合：學生出 q_01
  state = attack(state, q('q_02'), true);   // 第 2 回合：電腦出了同編號 q_02
  assert.deepEqual(state.usedQuestionIdsBy, { [ME]: ['q_01'], [COMPUTER]: ['q_02'] });
  assert.deepEqual(state.usedQuestionIds, ['q_01', 'q_02']);
  state = attack(state, q('q_03'), true);   // 第 3 回合：學生出 q_03
  state = attack(state, q('cpu_01'), true); // 第 4 回合：電腦出題

  // 修正前：q_02 被算成學生用過，這裡就提前結算（學生只出了 2 題）
  assert.equal(state.phase, PHASE.CHOOSING);
  assert.equal(state.attacker, ME);
  assert.equal(state.round, 5);
  assert.deepEqual(
    unusedQuestions(state, [q('q_01'), q('q_02'), q('q_03')]).map((x) => x.questionId),
    ['q_02'],
  );

  // 學生還能出自己的 q_02，出完、電腦再攻擊一次後才提前結算，雙方各攻擊 3 次
  state = attack(state, q('q_02'), true);
  state = attack(state, q('cpu_02'), true);
  assert.equal(state.phase, PHASE.FINISHED);
  assert.equal(state.endReason, END_REASON.OUT_OF_QUESTIONS);
  assert.equal(state.round, 6);
  assert.deepEqual(state.usedQuestionIdsBy, {
    [ME]: ['q_01', 'q_03', 'q_02'],
    [COMPUTER]: ['q_02', 'cpu_01', 'cpu_02'],
  });
});

test('雙方題號碰撞：同一方仍不能重複出同一題', () => {
  let state = createBattle(ME, { questionIds: ['q_01', 'q_02', 'q_03', 'q_04'] });
  state = attack(state, q('q_01'), true);
  state = attack(state, q('q_01'), true);   // 電腦出同編號：允許（電腦自己沒出過）
  assert.throws(() => chooseQuestion(state, q('q_01')), /只能用一次/); // 學生自己出過
  state = attack(state, q('q_02'), true);
  assert.throws(() => chooseQuestion(state, q('q_01')), /只能用一次/); // 電腦自己出過
});

test('舊格式的對戰狀態（沒有 usedQuestionIdsBy）仍照共用的 usedQuestionIds 判斷', () => {
  const { usedQuestionIdsBy, ...legacy } = createBattle(ME, { now: NOW });
  let state = attack(legacy, q('q_01'), true);
  assert.equal('usedQuestionIdsBy' in state, false);
  assert.deepEqual(state.usedQuestionIds, ['q_01']);
  state = attack(state, q('cpu_01'), true);
  assert.throws(() => chooseQuestion(state, q('q_01')), /只能用一次/);
  assert.deepEqual(unusedQuestions(state, [q('q_01'), q('q_02')]).map((x) => x.questionId), ['q_02']);
});

test('隨機對戰：電腦常常出和學生一樣的編號，學生每題都出得到才結算', () => {
  for (let game = 0; game < 400; game += 1) {
    const size = 3 + (game % 4);
    const ids = Array.from({ length: size }, (_, i) => `q_${i + 1}`);
    const bank = ids.map((id) => q(id));
    let state = createBattle(ME, { now: NOW, questionIds: ids });
    let cpu = 0;
    while (state.phase !== PHASE.FINISHED) {
      if (state.attacker === ME) {
        const left = unusedQuestions(state, bank);
        assert.ok(left.length > 0, '輪到學生出題時一定還有題目可以出');
        state = attack(state, left[Math.floor(Math.random() * left.length)], Math.random() < 0.5);
      } else {
        cpu += 1;
        // 一半機率故意撞學生的題號
        const id = Math.random() < 0.5 ? `q_${cpu}` : `cpu_${cpu}`;
        state = attack(state, q(id), Math.random() < 0.5);
      }
    }
    if (state.endReason === END_REASON.OUT_OF_QUESTIONS) {
      assert.equal(state.usedQuestionIdsBy[ME].length, size, `題庫 ${size} 題要全部出完才算用完`);
      assert.equal(state.round, size * 2);
    }
  }
});
