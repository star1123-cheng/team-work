// 對戰規則（負責人：張○誠）
// 只負責「計算」：扣血、換回合、倒數時間、勝負。不碰畫面、不呼叫後端，方便測試；
// 未來同班連線時，同一份規則可以搬到後端當裁判。
// 規則依照 README.md 第 5 節（暫定）與 docs/合作分工表.md 7-5。
//
// 重要：每個函式都「回傳新的對戰狀態」，不會修改傳進來的狀態。
//   正確：state = applyResult(state, false);
//   錯誤：applyResult(state, false);   // state 不會變
//
// 對電腦對戰的流程（給 public/js/battle.js 參考）：
//   import { api } from './api.js';
//   import * as rules from './battle-rules.js';
//
//   // 把學生這一場可用的題目編號傳進來，題目用完時規則會自動比血量結算
//   let state = rules.createBattle(user.uid, { questionIds: myQuestions.map((q) => q.questionId) });
//   // 學生先攻，phase = 'choosing'
//
//   // 輪到學生出題（state.attacker === user.uid）：
//   //   畫面列出 rules.unusedQuestions(state, myQuestions)，學生在 30 秒內選一題
//   state = rules.chooseQuestion(state, question);       // phase = 'answering'
//   const correct = rules.computerAnswers(question.difficulty);   // 電腦用機率決定答對與否
//   state = rules.applyResult(state, correct);           // 扣血、換回合
//
//   // 輪到電腦出題（state.attacker === rules.COMPUTER）：
//   const q = await api.computerAttack(state.usedQuestionIds);
//   state = rules.chooseQuestion(state, q);              // 開始倒數 rules.timeLimit(q.difficulty) 秒
//   const { correct } = await api.checkAnswer(q.questionId, 學生的答案);
//   state = rules.applyResult(state, correct);
//   // 倒數結束還沒作答：rules.isTimeUp(state) 為 true 時，呼叫 rules.applyResult(state, false)
//
//   // state.phase === 'finished' 時，看 state.winner：學生的 uid、rules.COMPUTER 或 rules.DRAW（平手）
//   // state.endReason 是結束原因：rules.END_REASON 的 KNOCKOUT、MAX_ROUNDS 或 OUT_OF_QUESTIONS

// ===== 規則數字（會議決定後，改這裡就好） =====

export const RULES = Object.freeze({
  /** 開場血量 */
  MAX_HP: 5,
  /** 答錯或超時扣幾滴血（不論難度都一樣） */
  DAMAGE: 1,
  /**
   * 最多幾回合，到了還沒分出勝負就比血量。
   * 暫定「一次攻擊算一回合」（學生攻擊是第 1 回合、電腦攻擊是第 2 回合……），
   * 所以 10 回合 = 雙方各攻擊 5 次。會議若決定「雙方各攻擊一次才算一回合」，改成 20 即可。
   */
  MAX_ROUNDS: 10,
  /** 學生出題（選題目）的秒數 */
  CHOOSE_SECONDS: 30,
  /** 開戰條件：題庫至少幾題 */
  MIN_QUESTIONS: 3,
  /** 學生解題秒數：★ 60、★★ 90、★★★ 120 */
  TIME_LIMIT_SECONDS: Object.freeze({ 1: 60, 2: 90, 3: 120 }),
  /** 電腦答對的機率：★ 70%、★★ 50%、★★★ 30% */
  COMPUTER_CORRECT_RATE: Object.freeze({ 1: 0.7, 2: 0.5, 3: 0.3 }),
});

/** 電腦機器人在對戰狀態裡的代號 */
export const COMPUTER = 'computer';

/**
 * 學生題庫的題目編號格式：q_ 開頭，後面是英數字、底線或連字號。
 * 收錄的題目是 q_{draftId}（api/dumbbot.js），電腦題庫是 cpu_ 開頭，兩邊不會重疊。
 */
export const PLAYER_QUESTION_ID_PATTERN = /^q_[A-Za-z0-9_-]{1,100}$/;

/** 平手時 winner 的值（7-5 沒有規定，暫定，第 3 天會議確認） */
export const DRAW = 'draw';

/** 對戰階段：出題中、解題中、結束 */
export const PHASE = Object.freeze({
  CHOOSING: 'choosing',
  ANSWERING: 'answering',
  FINISHED: 'finished',
});

/**
 * 對戰結束的原因（state.endReason）：
 * - KNOCKOUT：有一方血量歸零
 * - MAX_ROUNDS：打滿 RULES.MAX_ROUNDS 回合，比血量
 * - OUT_OF_QUESTIONS：輪到學生出題，但題庫裡的題目這一場都用過了，提前比血量
 *   （開戰門檻 3 題，但打滿 10 回合學生要出 5 題；用完就提前結算，2026-12-09 會議第 6 項定案）
 */
export const END_REASON = Object.freeze({
  KNOCKOUT: 'knockout',
  MAX_ROUNDS: 'max-rounds',
  OUT_OF_QUESTIONS: 'out-of-questions',
});

// ===== 7-5 的五個函式 =====

/**
 * 建立新的對電腦對戰。學生先攻。
 * @param {string} myUid 學生的 uid（api.getCurrentUser() 的 uid）
 * @param {{ now?: number, questionIds?: string[] }} [options]
 *   now 是目前時間（毫秒），測試時才需要給。
 *   questionIds 是學生這一場可以出的題目編號（格式見 PLAYER_QUESTION_ID_PATTERN）；
 *   有給的話，學生只能出這些題目，而且題目用完時會自動提前結算。
 *   沒給就維持舊行為（題目用完由畫面自行處理）。
 */
export function createBattle(myUid, { now = Date.now(), questionIds } = {}) {
  const uid = String(myUid ?? '').trim();
  if (!uid) throw new Error('createBattle：缺少學生的 uid');
  if (uid === COMPUTER) throw new Error(`createBattle：學生的 uid 不能是 "${COMPUTER}"`);

  const bank = {};
  if (questionIds !== undefined) {
    if (!Array.isArray(questionIds)) throw new Error('createBattle：questionIds 必須是陣列');
    // 先檢查型別與格式，不把數字、物件硬轉成字串，再去掉重複、檢查開戰門檻
    questionIds.forEach((id, i) => checkPlayerQuestionId(id, i));
    const ids = [...new Set(questionIds)];
    if (!canStartBattle(ids.length)) {
      throw new Error(`createBattle：題庫至少要 ${RULES.MIN_QUESTIONS} 題才能開戰`);
    }
    bank.playerQuestionIds = ids;
  }

  return {
    mode: 'computer',
    players: [uid, COMPUTER],
    hp: { [uid]: RULES.MAX_HP, [COMPUTER]: RULES.MAX_HP },
    attacker: uid,
    phase: PHASE.CHOOSING,
    currentQuestion: null,
    deadline: now + RULES.CHOOSE_SECONDS * 1000,
    usedQuestionIds: [],
    // 雙方各自出過的題目（「同一題只能用一次」和「題目用完」都只看出題那一方自己的紀錄，
    // 避免電腦題目編號剛好和學生題目一樣時，學生的題目被誤算成用過）
    usedQuestionIdsBy: { [uid]: [], [COMPUTER]: [] },
    round: 1,
    winner: null,
    ...bank,
  };
}

/**
 * 出題：攻擊方選好題目，進入解題階段並設定解題倒數。
 * @param {object} state 目前的對戰狀態（phase 必須是 'choosing'）
 * @param {{ questionId: string, text: string, difficulty: number }} question 題目（不含答案）
 * @param {{ now?: number }} [options]
 */
export function chooseQuestion(state, question, { now = Date.now() } = {}) {
  requirePhase(state, PHASE.CHOOSING, 'chooseQuestion');
  const questionId = String(question?.questionId ?? '').trim();
  if (!questionId) throw new Error('chooseQuestion：題目缺少 questionId');
  if (usedBy(state, state.attacker).includes(questionId)) {
    throw new Error(`chooseQuestion：這一場已經出過 ${questionId}，同一題只能用一次`);
  }
  if (state.playerQuestionIds && state.attacker !== COMPUTER && !state.playerQuestionIds.includes(questionId)) {
    throw new Error(`chooseQuestion：${questionId} 不在學生這一場的題庫裡`);
  }
  const difficulty = checkDifficulty(question.difficulty, 'chooseQuestion');

  const next = {
    ...copyState(state),
    phase: PHASE.ANSWERING,
    currentQuestion: { questionId, text: String(question.text ?? ''), difficulty },
    deadline: now + timeLimit(difficulty) * 1000,
    usedQuestionIds: [...state.usedQuestionIds, questionId],
  };
  if (next.usedQuestionIdsBy) {
    next.usedQuestionIdsBy[state.attacker] = [...usedBy(state, state.attacker), questionId];
  }
  return next;
}

/**
 * 依作答結果扣血、換回合、判定勝負。
 * 答錯或超時：作答方扣 RULES.DAMAGE 滴血；答對不扣血。
 * 勝負：先歸零的一方輸；到了 RULES.MAX_ROUNDS 回合還沒分出勝負，血多的一方贏，同血平手。
 * 有給 questionIds 時：下一個輪到學生出題、但題目都用過了，也會提前比血量結算。
 *   （這時雙方攻擊次數一樣多，比血量是公平的。）
 * @param {object} state 目前的對戰狀態（phase 必須是 'answering'）
 * @param {boolean} correct 作答方是否答對（超時請傳 false）
 * @param {{ now?: number }} [options]
 */
export function applyResult(state, correct, { now = Date.now() } = {}) {
  requirePhase(state, PHASE.ANSWERING, 'applyResult');
  if (typeof correct !== 'boolean') {
    throw new Error('applyResult：correct 必須是 true 或 false');
  }

  const next = copyState(state);
  const defender = defenderOf(state);
  if (!correct) {
    next.hp[defender] = Math.max(0, next.hp[defender] - RULES.DAMAGE);
  }

  // 有人血量歸零：攻擊方獲勝
  if (next.hp[defender] === 0) {
    return finish(next, state.attacker, END_REASON.KNOCKOUT);
  }
  // 回合用完：比血量
  if (state.round >= RULES.MAX_ROUNDS) {
    return finish(next, winnerByHp(next), END_REASON.MAX_ROUNDS);
  }
  // 下一個輪到學生出題，但題目都用完了：提前比血量
  if (defender !== COMPUTER && isOutOfQuestions(next)) {
    return finish(next, winnerByHp(next), END_REASON.OUT_OF_QUESTIONS);
  }
  // 換對方出題
  return {
    ...next,
    attacker: defender,
    phase: PHASE.CHOOSING,
    currentQuestion: null,
    deadline: now + RULES.CHOOSE_SECONDS * 1000,
    round: state.round + 1,
  };
}

/**
 * 電腦依題目難度用機率決定答對與否（★ 70%、★★ 50%、★★★ 30%）。
 * @param {number} difficulty 1、2、3
 * @param {() => number} [random] 產生 0～1 亂數的函式，測試時才需要給
 * @returns {boolean} true 代表電腦答對
 */
export function computerAnswers(difficulty, random = Math.random) {
  const level = checkDifficulty(difficulty, 'computerAnswers');
  return random() < RULES.COMPUTER_CORRECT_RATE[level];
}

/**
 * 回傳解題秒數（★ 60、★★ 90、★★★ 120）。
 * @param {number} difficulty 1、2、3
 */
export function timeLimit(difficulty) {
  const level = checkDifficulty(difficulty, 'timeLimit');
  return RULES.TIME_LIMIT_SECONDS[level];
}

// ===== 畫面會用到的小工具 =====

/** 是否已經超過倒數時間（出題或解題階段都適用；結束後一律回傳 false） */
export function isTimeUp(state, now = Date.now()) {
  if (!state || state.phase === PHASE.FINISHED || typeof state.deadline !== 'number') return false;
  return now >= state.deadline;
}

/** 剩下幾秒（無條件進位，最少 0），給倒數計時條顯示用 */
export function secondsLeft(state, now = Date.now()) {
  if (!state || state.phase === PHASE.FINISHED || typeof state.deadline !== 'number') return 0;
  return Math.max(0, Math.ceil((state.deadline - now) / 1000));
}

/** 現在要作答的一方（攻擊方以外的那一位） */
export function defenderOf(state) {
  return state.players.find((p) => p !== state.attacker);
}

/** 題庫題數夠不夠開戰（至少 RULES.MIN_QUESTIONS 題） */
export function canStartBattle(questionCount) {
  return Number.isInteger(questionCount) && questionCount >= RULES.MIN_QUESTIONS;
}

/**
 * 從題目清單中挑出這一場還沒用過的題目（給學生選題畫面用）。
 * 開戰門檻 3 題，但學生最多要攻擊 5 次，題目可能會用完。
 * createBattle 有給 questionIds 時，用完會由 applyResult 自動提前結算，
 * 所以輪到學生出題時這裡不會回傳空陣列；沒給 questionIds 才可能回傳空陣列。
 * 只看學生自己出過的題目，電腦出過的題目不影響。
 */
export function unusedQuestions(state, questions) {
  const used = new Set(usedBy(state, playerOf(state)));
  return (Array.isArray(questions) ? questions : []).filter((q) => !used.has(String(q?.questionId)));
}

// ===== 內部工具 =====

function copyState(state) {
  const copy = {
    ...state,
    players: [...state.players],
    hp: { ...state.hp },
    currentQuestion: state.currentQuestion ? { ...state.currentQuestion } : null,
    usedQuestionIds: [...state.usedQuestionIds],
  };
  if (state.usedQuestionIdsBy) {
    copy.usedQuestionIdsBy = Object.fromEntries(
      state.players.map((p) => [p, [...(state.usedQuestionIdsBy[p] ?? [])]]),
    );
  }
  if (state.playerQuestionIds) copy.playerQuestionIds = [...state.playerQuestionIds];
  return copy;
}

/** 學生（不是電腦的那一位） */
function playerOf(state) {
  return state.players.find((p) => p !== COMPUTER);
}

/**
 * 某一方這一場出過的題目。
 * 舊格式的狀態（沒有 usedQuestionIdsBy，例如 mock-data 的範例）退回用雙方共用的 usedQuestionIds。
 */
function usedBy(state, side) {
  return state.usedQuestionIdsBy?.[side] ?? state.usedQuestionIds;
}

/** 有給學生題庫，而且裡面的題目學生這一場都出過了 */
function isOutOfQuestions(state) {
  if (!state.playerQuestionIds) return false;
  const used = usedBy(state, playerOf(state));
  return state.playerQuestionIds.every((id) => used.includes(id));
}

/** 檢查學生題庫的一個題目編號：必須是字串，而且符合 q_ 開頭的格式 */
function checkPlayerQuestionId(id, index) {
  const where = `questionIds 第 ${index + 1} 個`;
  if (typeof id !== 'string') {
    throw new Error(`createBattle：${where}必須是文字題目編號，收到 ${id === null ? 'null' : typeof id}`);
  }
  if (!id.trim()) throw new Error(`createBattle：${where}是空的題目編號`);
  if (!PLAYER_QUESTION_ID_PATTERN.test(id)) {
    throw new Error(`createBattle：${where}「${id}」不是學生題庫的題目編號（要是 q_ 開頭）`);
  }
}

function finish(state, winner, endReason) {
  return { ...state, phase: PHASE.FINISHED, currentQuestion: null, deadline: null, winner, endReason };
}

function winnerByHp(state) {
  const [a, b] = state.players;
  if (state.hp[a] === state.hp[b]) return DRAW;
  return state.hp[a] > state.hp[b] ? a : b;
}

function requirePhase(state, phase, fnName) {
  if (!state || typeof state !== 'object') throw new Error(`${fnName}：缺少對戰狀態`);
  if (state.phase !== phase) {
    throw new Error(`${fnName}：目前是 ${state.phase} 階段，只有 ${phase} 階段才能呼叫`);
  }
}

function checkDifficulty(difficulty, fnName) {
  const level = Number(difficulty);
  if (![1, 2, 3].includes(level)) {
    throw new Error(`${fnName}：難度只能是 1、2、3，收到 ${difficulty}`);
  }
  return level;
}
