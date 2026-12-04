// 笨笨機器人的後端（負責人：張○誠）
// 前端透過 public/js/api.js 的 dumbbotChallenge()、dumbbotJudge() 呼叫，格式見 docs/合作分工表.md 7-4。
//
//   POST /api/dumbbot  { action: 'challenge', draftId }
//     → { text, options: { A, B } }          笨笨的兩種解法（一對一錯，錯的隨機放在 A 或 B）
//   POST /api/dumbbot  { action: 'judge', draftId, choice: 'A', explanation: '…' }
//     → { pass, feedback, questionId }        通過時由後端收錄進題庫，questionId 是新題目的編號
//   AI 次數用完時回傳 { limited: true }
//
// 對錯怎麼判斷：
//   - 選 A 或 B：由程式比對（產生解法時就記下哪一個是錯的），不呼叫 AI。
//   - 說明原因：由 AI 依 prompts/dumbbot-judge.md 的評分標準判斷。
//
// 草稿 drafts/{draftId} 由呂○蓁的 api/problem.js 建立（7-2）。這支程式會在草稿裡另外寫入：
//   wrongOption、misconception（7-2 已有的欄位）
//   dumbbotOptions、judgeAttempts（暫定新增，第 3 天會議確認）
// 通過後一次完成：寫入 questions、寫入 answers、刪除草稿。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser, getDoc, updateDoc, runBatch, SERVER_TIME } from './_lib/firebase.js';
import { generate, loadPrompt } from './_lib/gemini.js';
import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';
import { compareAnswer } from './_lib/answer.js';

/** 每一輪挑戰最多可以說明幾次（README：最多三次） */
export const MAX_ATTEMPTS = 3;

const MAX_EXPLANATION_LENGTH = 300;
const MAX_FEEDBACK_LENGTH = 200;
// AI 產生的解法沒通過程式檢查時，最多重試幾次（同一次挑戰只算 1 次 AI 次數）
const CHALLENGE_TRIES = 2;

const CHALLENGE_SCHEMA = {
  type: 'object',
  properties: {
    correctSolution: { type: 'string' },
    correctFinalAnswer: { type: 'string' },
    wrongSolution: { type: 'string' },
    wrongFinalAnswer: { type: 'string' },
    misconception: { type: 'string' },
  },
  required: ['correctSolution', 'correctFinalAnswer', 'wrongSolution', 'wrongFinalAnswer', 'misconception'],
};

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    pass: { type: 'boolean' },
    feedback: { type: 'string' },
  },
  required: ['pass', 'feedback'],
};

export default createHandler(async (request) => {
  const user = await verifyUser(request);
  const body = await readJson(request, { maxBytes: 10_000 });

  switch (body.action) {
    case 'challenge':
      return json(await challenge(user, body.draftId));
    case 'judge':
      return json(await judge(user, body.draftId, body.choice, body.explanation));
    default:
      throw new HttpError(400, '不認得的動作');
  }
});

// ===== 產生兩種解法 =====

async function challenge(user, draftId) {
  const draft = await loadOwnDraft(user, draftId);

  // 已經產生過、而且還有說明機會：直接回傳同一組，重新整理頁面不會換題，也不會多用 AI 次數
  if (draft.dumbbotOptions && Number(draft.judgeAttempts ?? 0) < MAX_ATTEMPTS) {
    return { text: draft.text, options: { ...draft.dumbbotOptions } };
  }

  // 第一次挑戰，或三次機會用完後「再挑戰一次」：產生新的一組解法
  const quota = await useAiQuota(user.uid);
  if (quota.limited) return LIMITED_RESPONSE;

  const solutions = await generateSolutions(draft);
  const wrongOption = randomOption();
  const correctOption = wrongOption === 'A' ? 'B' : 'A';
  const options = { [wrongOption]: solutions.wrongSolution, [correctOption]: solutions.correctSolution };

  await updateDoc('drafts', draftId, {
    dumbbotOptions: options,
    wrongOption,
    misconception: solutions.misconception,
    judgeAttempts: 0,
  });
  return { text: draft.text, options: { A: options.A, B: options.B } };
}

/** 請 AI 寫出一對一錯的解法，再用程式檢查答案；不合格就重試 */
async function generateSolutions(draft) {
  const system = await loadPrompt('dumbbot-challenge.md');
  const prompt = [
    `<題目>${draft.text}</題目>`,
    `<年級>${draft.grade ?? ''}</年級>`,
    `<單元>${draft.unit ?? ''}</單元>`,
    `<正確答案>${draft.answer}</正確答案>`,
    `<算式>${draft.expression ?? ''}</算式>`,
  ].join('\n');

  for (let i = 0; i < CHALLENGE_TRIES; i += 1) {
    const result = await generate({ system, prompt, json: true, schema: CHALLENGE_SCHEMA, temperature: 0.8 });
    if (isGoodChallenge(result, draft.answer)) {
      return {
        correctSolution: result.correctSolution.trim(),
        wrongSolution: result.wrongSolution.trim(),
        misconception: result.misconception.trim().slice(0, 100),
      };
    }
    console.warn('[dumbbot] AI 產生的解法沒有通過程式檢查，重試');
  }
  throw new HttpError(502, '笨笨想不出來，請再按一次試試看');
}

/** 正確解法的答案要等於草稿的答案，錯誤解法的答案要不一樣（由程式比對，不相信 AI 自己說的） */
function isGoodChallenge(result, answer) {
  const texts = [result?.correctSolution, result?.wrongSolution, result?.misconception];
  if (!texts.every((t) => typeof t === 'string' && t.trim().length > 0 && t.length <= 400)) return false;
  if (result.correctSolution.trim() === result.wrongSolution.trim()) return false;
  if (!compareAnswer(String(result.correctFinalAnswer ?? ''), answer)) return false;
  // 錯誤解法的答案看不懂（例如 1/(4/3)）也算「不一樣」，只要不等於正確答案就可以
  return !compareAnswer(String(result.wrongFinalAnswer ?? ''), answer);
}

// ===== 評判學生的說明 =====

async function judge(user, draftId, choice, explanation) {
  const pick = String(choice ?? '').trim().toUpperCase();
  if (pick !== 'A' && pick !== 'B') throw new HttpError(400, '請選擇 A 或 B');
  const clean = String(explanation ?? '').trim();
  if (!clean) throw new HttpError(400, '請說明笨笨哪裡做錯了');
  if (clean.length > MAX_EXPLANATION_LENGTH) {
    throw new HttpError(400, `說明太長了，請在 ${MAX_EXPLANATION_LENGTH} 個字以內`);
  }

  const draft = await loadOwnDraft(user, draftId);
  if (!draft.dumbbotOptions || !draft.wrongOption) throw new HttpError(409, '請先開始笨笨挑戰');
  const attempts = Number(draft.judgeAttempts ?? 0);
  if (attempts >= MAX_ATTEMPTS) {
    throw new HttpError(409, '這一輪的三次機會用完了，請按「再挑戰一次」');
  }
  const attemptNo = attempts + 1;

  // 第一關：選錯了（選到正確的解法），由程式判斷，不用 AI
  if (pick !== draft.wrongOption) {
    await updateDoc('drafts', draftId, { judgeAttempts: attemptNo });
    return { pass: false, feedback: wrongPickFeedback(pick, attemptNo), questionId: null };
  }

  // 第二關：說明原因，由 AI 依評分標準判斷
  const quota = await useAiQuota(user.uid);
  if (quota.limited) return LIMITED_RESPONSE;

  const system = await loadPrompt('dumbbot-judge.md');
  const prompt = [
    `<題目>${draft.text}</題目>`,
    `<錯誤解法>${draft.dumbbotOptions[draft.wrongOption]}</錯誤解法>`,
    `<迷思概念>${draft.misconception ?? ''}</迷思概念>`,
    `<學生的說明>${clean}</學生的說明>`,
    `這是第 ${attemptNo} 次說明，最多 ${MAX_ATTEMPTS} 次${attemptNo >= MAX_ATTEMPTS ? '（最後一次）' : ''}。`,
  ].join('\n');
  const result = await generate({ system, prompt, json: true, schema: JUDGE_SCHEMA, temperature: 0.2 });
  if (typeof result?.pass !== 'boolean' || typeof result?.feedback !== 'string' || !result.feedback.trim()) {
    throw new HttpError(502, 'AI 回覆的格式不正確，請再試一次');
  }
  const feedback = result.feedback.trim().slice(0, MAX_FEEDBACK_LENGTH);

  if (!result.pass) {
    await updateDoc('drafts', draftId, { judgeAttempts: attemptNo });
    return { pass: false, feedback, questionId: null };
  }

  // 通過：收錄進題庫。題目編號由草稿編號決定，學生連按兩次也只會收錄一題。
  const questionId = `q_${draftId}`;
  await runBatch([
    {
      type: 'set',
      collection: 'questions',
      id: questionId,
      data: {
        ownerUid: user.uid,
        classId: user.classId,
        text: draft.text,
        grade: draft.grade,
        unit: draft.unit,
        difficulty: draft.difficulty,
        misconception: draft.misconception ?? '',
        createdAt: SERVER_TIME,
      },
    },
    {
      type: 'set',
      collection: 'answers',
      id: questionId,
      data: { answer: draft.answer, expression: draft.expression ?? '' },
    },
    { type: 'delete', collection: 'drafts', id: draftId },
  ]);
  return { pass: true, feedback, questionId };
}

function wrongPickFeedback(pick, attemptNo) {
  if (attemptNo >= MAX_ATTEMPTS) {
    return `笨笨覺得 ${pick} 是對的耶！錯的是另一個解法，你可以按「再挑戰一次」，仔細比比看兩種做法哪裡不一樣喔。`;
  }
  return `咦？笨笨覺得 ${pick} 好像是對的耶……你要不要再看看另一種解法？`;
}

// ===== 共用小工具 =====

/** 讀取草稿，並確認是這位學生自己的、而且已經跟引導機器人學會了 */
async function loadOwnDraft(user, draftId) {
  if (typeof draftId !== 'string' || !draftId) throw new HttpError(400, '找不到這一題，請重新上傳題目');
  const draft = await getDoc('drafts', draftId);
  // 別人的草稿也回「找不到」，不透露它存在
  if (!draft || draft.ownerUid !== user.uid) throw new HttpError(404, '找不到這一題，請重新上傳題目');
  if (draft.tutorSolved !== true) throw new HttpError(409, '要先跟引導機器人把這一題學會，才能教笨笨喔');
  if (!draft.text || draft.answer === undefined || draft.answer === null) {
    throw new HttpError(409, '這一題的資料不完整，請重新上傳題目');
  }
  return draft;
}

function randomOption() {
  const [byte] = crypto.getRandomValues(new Uint8Array(1));
  return byte % 2 === 0 ? 'A' : 'B';
}
