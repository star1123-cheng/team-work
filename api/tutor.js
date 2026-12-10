// ② 引導機器人後端（負責人：呂○蓁）
// 對應介面約定（docs/合作分工表.md 7-4）：
//   - POST /api/tutor { draftId, message } → { reply, solved } 或 { limited: true }
// 規則：
//   - 學生答案對錯一律由 api/_lib/answer.js 程式比對，不交給 AI 判斷。
//   - 每次呼叫 Gemini 前必須先經過 useAiQuota() 檢查每日用量。
//   - 連續卡關 3 次時觸發「示範一步」，並重置卡關計數；絕不把最終答案送進 AI 提示詞或前端回應。
//   - AI 回覆送回前端前，先用 toPlainMath() 將 LaTeX 轉成純文字，再由程式檢查是否包含與正解相等的數值，若有則攔截改回安全引導語。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser, getDoc, updateDoc } from './_lib/firebase.js';
import { generate, loadPrompt, wrapTag } from './_lib/gemini.js';
import { compareAnswer, parseAnswer } from './_lib/answer.js';
import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';
import { toPlainMath } from './_lib/plain-math.js';

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_TURNS = 12;
const STUCK_DEMO_THRESHOLD = 3;
const SOLVED_REPLY = '答對了！你靠自己想通了這一題，好厲害！按下「我學會了」，去挑戰笨笨機器人吧！';
export const SAFE_HINT_REPLY =
  '我們一步一步來想喔！先看看題目給了哪些條件，想想看這一步應該用加、減、乘還是除來算呢？';
export const SAFE_DEMO_FALLBACK_REPLY =
  '沒關係，我們先把注意力放在第一步要怎麼列算式，不用急著算出結果！先想想看要用哪兩個數字開始算呢？';

const TUTOR_SCHEMA = {
  type: 'object',
  properties: {
    stepCorrect: { type: 'boolean' },
    reply: { type: 'string' },
  },
  required: ['stepCorrect', 'reply'],
};

// 學生明確表達不會、卡住或要求提示的常見語句（不含數字，避免把「我不知道對不對，是 5 嗎？」誤判為純求助）
const HELP_REQUEST_PATTERN = /不會|不懂|不知道|看不懂|想不出|卡住|提示|教我|幫我|沒頭緒/;
const HAS_DIGIT_PATTERN = /[\d０-９]/;

export function isHelpRequest(message) {
  const text = String(message ?? '');
  // 訊息含數字時（例如「我不知道對不對，是 5 嗎？」、「幫我看看 5 對不對」），
  // 可能是學生正在嘗試作答中間步驟，改交給 AI 判斷 stepCorrect，不強制視為求助
  if (HAS_DIGIT_PATTERN.test(text)) return false;
  return HELP_REQUEST_PATTERN.test(text);
}

const LEADING_ANSWER_PREFIX = /^(?:答案(?:是|為)?|答[:：]?|我覺得(?:是|為)?|應該是|是|＝|=)\s*/;
const TRAILING_UNIT_SUFFIX =
  /\s*(?:平方公分|平方公尺|平方公里|立方公分|立方公尺|公分|公尺|公里|公升|毫升|公斤|公克|分鐘|小時|秒鐘|公畝|公頃|元|塊|包|人|位|個|瓶|盒|條|本|顆|枝|棵|倍|度|袋|張|頁|次|天|時|分|秒|cm2|m2|cm|km|kg|ml|m|g|l)?[。！!？?]*$/i;

/**
 * 檢查 AI 回覆裡是否出現與正確答案數值相等的數字（整數、小數、分數、帶分數與全形寫法），
 * 防止引導機器人無意間洩漏答案。
 */
export function containsLeakedAnswer(reply, correctAnswer) {
  if (!reply || !correctAnswer || parseAnswer(correctAnswer) === null) return false;

  const normalized = String(reply)
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／]/g, '/')
    .replace(/[．]/g, '.')
    .replace(/[－−–—]/g, '-')
    .replace(/(\d+)\s*又\s*(\d+\s*\/\s*\d+)/g, '$1 $2');

  // 最長優先：先抓帶分數，再抓分數，最後抓小數與整數
  const candidates = normalized.match(/-?\d+\s+\d+\s*\/\s*\d+|-?\d+\s*\/\s*\d+|-?\d+(?:\.\d+)?/g) ?? [];
  return candidates.some((token) => compareAnswer(token, correctAnswer));
}

/**
 * 程式比對學生輸入是否等於正確答案（不使用 eval，不交給 AI 判斷）。
 * 支援直接輸入數字／分數／帶分數，以及常見簡短作答語句（如「答案是 1/4 公升」）。
 */
export function isStudentAnswerCorrect(message, correctAnswer) {
  const raw = String(message ?? '').trim();
  if (!raw || !correctAnswer) return false;

  if (compareAnswer(raw, correctAnswer)) return true;

  // 僅在去掉簡短前綴與單位後仍為單一合法數字時才比對，避免誤判含多個數字的提問句子
  const stripped = raw.replace(LEADING_ANSWER_PREFIX, '').replace(TRAILING_UNIT_SUFFIX, '').trim();
  if (!stripped || stripped === raw) return false;
  if (parseAnswer(stripped) === null) return false;
  return compareAnswer(stripped, correctAnswer);
}

function buildContextHistory(draft, prevHistory) {
  const safeGrade = Number.isInteger(draft.grade) ? `國小 ${draft.grade} 年級` : '國小數學';
  const safeUnit = typeof draft.unit === 'string' && draft.unit.trim() ? draft.unit.trim() : '數學應用';
  const safeExpr = typeof draft.expression === 'string' && draft.expression.trim() ? draft.expression.trim() : '';

  // 只提供題目與參考算式，不把最終答案寫入提示詞，降低洩題風險
  const contextLines = [
    `題目：${draft.text}`,
    `年級：${safeGrade}`,
    `單元：${safeUnit}`,
  ];
  if (safeExpr) {
    contextLines.push(`參考算式（僅供規劃引導步驟，絕不可直接算出並說出最終答案）：${safeExpr}`);
  }

  const base = [
    { role: 'user', text: wrapTag('題目資訊', contextLines.join('\n')) },
    { role: 'model', text: '好的，我會一次只問一個問題引導學生思考，絕不直接給出最終答案。' },
  ];

  const cleanPrev = Array.isArray(prevHistory)
    ? prevHistory
        .filter((turn) => turn && (turn.role === 'user' || turn.role === 'model') && typeof turn.text === 'string')
        .slice(-MAX_HISTORY_TURNS)
    : [];

  return [...base, ...cleanPrev];
}

export default createHandler(async (request) => {
  const user = await verifyUser(request);
  const body = await readJson(request);

  const draftId = String(body.draftId ?? '').trim();
  const message = String(body.message ?? '').trim();
  if (!draftId || !/^[A-Za-z0-9_-]{1,128}$/.test(draftId)) {
    throw new HttpError(400, '找不到這一題，請重新上傳題目');
  }
  if (!message) {
    throw new HttpError(400, '請先輸入想說的話或答案');
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    throw new HttpError(400, '訊息太長了，請簡短說明你的想法喔！');
  }

  const draft = await getDoc('drafts', draftId);
  if (!draft) throw new HttpError(404, '找不到這一題，請重新上傳題目');
  if (draft.ownerUid !== user.uid) throw new HttpError(403, '這不是你的題目草稿');
  if (typeof draft.text !== 'string' || typeof draft.answer !== 'string') {
    throw new HttpError(400, '題目草稿資料不完整，請重新上傳題目');
  }

  const prevHistory = Array.isArray(draft.tutorHistory) ? draft.tutorHistory : [];

  // 1. 先由程式比對學生是否已經算出正確答案（不交給 AI 判斷）
  if (isStudentAnswerCorrect(message, draft.answer)) {
    const nextHistory = [
      ...prevHistory,
      { role: 'user', text: message },
      { role: 'model', text: SOLVED_REPLY },
    ].slice(-MAX_HISTORY_TURNS);

    await updateDoc('drafts', draftId, {
      tutorSolved: true,
      tutorStuckCount: 0,
      tutorHistory: nextHistory,
    });

    return json({ reply: SOLVED_REPLY, solved: true });
  }

  // 2. 未答對最終答案時，先檢查每日 AI 用量，再請引導機器人核對中間步驟並提問
  const quota = await useAiQuota(user.uid);
  if (quota.limited) return json(LIMITED_RESPONSE);

  const prevStuck = Number.isInteger(draft.tutorStuckCount) && draft.tutorStuckCount > 0 ? draft.tutorStuckCount : 0;
  const askingHelp = isHelpRequest(message);
  // 只有先前已連續卡關滿 2 次且這次再卡關／求助時，才進入「示範一步」；避免把答對中間步驟誤當成卡關
  const atDemoThreshold = prevStuck >= STUCK_DEMO_THRESHOLD - 1;
  const forceDemoStep = atDemoThreshold && askingHelp;

  const statusInstruction = forceDemoStep
    ? `先前已連續卡關 ${prevStuck} 次，學生這次再次求助；示範一步模式：開啟（請設 stepCorrect 為 false，先溫柔安撫學生並只示範當前卡住的一小步，仍不可說出最終答案）`
    : atDemoThreshold
      ? `先前已連續卡關 ${prevStuck} 次；請先仔細核對學生這次的訊息是否已經答對你剛剛問的那一小步：若答對請設 stepCorrect 為 true、立刻肯定並推進下一步（不要說他卡住）；只有確實答錯時，才設 stepCorrect 為 false 並啟動「示範一步」（先安撫再示範關鍵一小步，仍不可說出最終答案）`
      : '請先仔細核對學生是否已經答對你剛剛問的那一小步：若答對請設 stepCorrect 為 true、肯定並推進下一步；若答錯或表示不會，請設 stepCorrect 為 false，一次只問一個簡短引導問題（示範一步模式：關閉）';

  const system = await loadPrompt('tutor-system.md');
  const history = buildContextHistory(draft, prevHistory);
  const prompt = [
    `<引導狀態>${statusInstruction}</引導狀態>`,
    wrapTag('學生訊息', message),
  ].join('\n');

  const rawResult = await generate({
    system,
    history,
    prompt,
    json: true,
    schema: TUTOR_SCHEMA,
    temperature: 0.3,
  });

  // 學生明確求助時一律視為未完成當前步驟，避免模型誤標 stepCorrect: true
  const stepCorrect = !askingHelp && rawResult?.stepCorrect === true;
  const demoStep = !stepCorrect && atDemoThreshold;
  let reply = typeof rawResult?.reply === 'string' ? toPlainMath(rawResult.reply).trim() : '';

  // 3. 送回前端前先將 LaTeX 轉成純文字，再由程式檢查有沒有洩漏答案；若洩漏則攔截改回安全引導語
  if (!reply || containsLeakedAnswer(reply, draft.answer)) {
    reply = demoStep ? SAFE_DEMO_FALLBACK_REPLY : SAFE_HINT_REPLY;
  }

  const nextStuck = stepCorrect ? 0 : demoStep ? 0 : prevStuck + 1;
  const nextHistory = [
    ...prevHistory,
    { role: 'user', text: message },
    { role: 'model', text: reply },
  ].slice(-MAX_HISTORY_TURNS);

  await updateDoc('drafts', draftId, {
    tutorStuckCount: nextStuck,
    tutorHistory: nextHistory,
  });

  return json({ reply, solved: false });
});
