// 對電腦對戰的後端（負責人：張○誠）
// 前端透過 public/js/api.js 的 computerAttack()、checkAnswer() 呼叫，格式見 docs/合作分工表.md 7-4。
//
//   POST /api/battle  { action: 'computerAttack', usedIds: ['cpu_01', ...] }
//     → { questionId, text, difficulty }    電腦出題（不含答案）
//   POST /api/battle  { action: 'answer', questionId: 'cpu_01', answer: '1/4' }
//     → { correct }                          由程式比對答案，不交給 AI
//
// 這支程式不呼叫 AI，所以不需要經過 usage.js 的每日次數檢查。
// 扣血、換回合、勝負由前端的 public/js/battle-rules.js 計算。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser } from './_lib/firebase.js';
import { compareAnswer } from './_lib/answer.js';
import { getComputerBank, publicQuestion } from './_lib/computer-bank.js';

// 未約分的答案（例如 2/4）算不算對：暫定算對，第 3 天會議依 7-3 定案後再改
const REQUIRE_SIMPLEST = false;

const MAX_USED_IDS = 50;
const MAX_ANSWER_LENGTH = 30;

export default createHandler(async (request) => {
  await verifyUser(request);
  const body = await readJson(request, { maxBytes: 10_000 });

  switch (body.action) {
    case 'computerAttack':
      return json(await computerAttack(body.usedIds));
    case 'answer':
      return json(await checkAnswer(body.questionId, body.answer));
    default:
      throw new HttpError(400, '不認得的動作');
  }
});

/** 從電腦題庫隨機挑一題這一場還沒出過的；全部出過就從頭再挑 */
async function computerAttack(usedIds) {
  if (usedIds !== undefined && !Array.isArray(usedIds)) throw new HttpError(400, 'usedIds 必須是陣列');
  const used = new Set((usedIds ?? []).slice(0, MAX_USED_IDS).map(String));

  const bank = await getComputerBank();
  const unused = bank.filter((q) => !used.has(q.questionId));
  const pool = unused.length > 0 ? unused : bank;
  const picked = pool[Math.floor(Math.random() * pool.length)];
  return publicQuestion(picked);
}

/** 比對學生對電腦題目的答案 */
async function checkAnswer(questionId, answer) {
  if (typeof questionId !== 'string' || !questionId) throw new HttpError(400, '找不到這一題');
  if (typeof answer !== 'string' || !answer.trim()) throw new HttpError(400, '請先輸入答案');
  if (answer.length > MAX_ANSWER_LENGTH) throw new HttpError(400, '答案太長了');

  const bank = await getComputerBank();
  const question = bank.find((q) => q.questionId === questionId);
  if (!question) throw new HttpError(404, '找不到這一題');

  return { correct: compareAnswer(answer, question.answer, { requireSimplest: REQUIRE_SIMPLEST }) };
}
