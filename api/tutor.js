// ② 引導機器人後端（負責人：呂○蓁）
// 對應介面約定（docs/合作分工表.md 7-4）：
//   - POST /api/tutor { draftId, message } → { reply, solved } 或 { limited: true }
// 規則：
//   - 學生答案對錯一律由 api/_lib/answer.js 程式比對，不交給 AI 判斷。
//   - 每次呼叫 Gemini 前必須先經過 useAiQuota() 檢查每日用量。
//   - 連續卡關 3 次時觸發「示範一步」，並重置卡關計數；絕不把最終答案送進 AI 提示詞或前端回應。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser, getDoc, updateDoc } from './_lib/firebase.js';
import { generate, loadPrompt } from './_lib/gemini.js';
import { compareAnswer, parseAnswer } from './_lib/answer.js';
import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';

const MAX_MESSAGE_LENGTH = 500;
const MAX_HISTORY_TURNS = 12;
const STUCK_DEMO_THRESHOLD = 3;
const SOLVED_REPLY = '答對了！你靠自己想通了這一題，好厲害！按下「我學會了」，去挑戰笨笨機器人吧！';

const LEADING_ANSWER_PREFIX = /^(?:答案(?:是|為)?|答[:：]?|我覺得(?:是|為)?|應該是|是|＝|=)\s*/;
const TRAILING_UNIT_SUFFIX =
  /\s*(?:平方公分|平方公尺|平方公里|立方公分|立方公尺|公分|公尺|公里|公升|毫升|公斤|公克|分鐘|小時|秒鐘|公畝|公頃|元|塊|包|人|位|個|瓶|盒|條|本|顆|枝|棵|倍|度|袋|張|頁|次|天|時|分|秒|cm2|m2|cm|km|kg|ml|m|g|l)?[。！!？?]*$/i;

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
    '<題目資訊>',
    `題目：${draft.text}`,
    `年級：${safeGrade}`,
    `單元：${safeUnit}`,
  ];
  if (safeExpr) {
    contextLines.push(`參考算式（僅供規劃引導步驟，絕不可直接算出並說出最終答案）：${safeExpr}`);
  }
  contextLines.push('</題目資訊>');

  const base = [
    { role: 'user', text: contextLines.join('\n') },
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

  // 2. 未答對時，先檢查每日 AI 用量，再請引導機器人提問
  const quota = await useAiQuota(user.uid);
  if (quota.limited) return json(LIMITED_RESPONSE);

  const prevStuck = Number.isInteger(draft.tutorStuckCount) && draft.tutorStuckCount > 0 ? draft.tutorStuckCount : 0;
  const nextStuck = prevStuck + 1;
  const demoStep = nextStuck >= STUCK_DEMO_THRESHOLD;

  const system = await loadPrompt('tutor-system.md');
  const history = buildContextHistory(draft, prevHistory);
  const prompt = [
    `<引導狀態>連續卡關次數：${nextStuck}；示範一步模式：${
      demoStep ? '開啟（請先安撫學生並只示範第一步，仍不可說出最終答案）' : '關閉（一次只問一個簡短引導問題）'
    }</引導狀態>`,
    '<學生訊息>',
    message,
    '</學生訊息>',
  ].join('\n');

  const rawReply = await generate({
    system,
    history,
    prompt,
    temperature: 0.4,
  });
  const reply = String(rawReply ?? '').trim();

  const nextHistory = [
    ...prevHistory,
    { role: 'user', text: message },
    { role: 'model', text: reply },
  ].slice(-MAX_HISTORY_TURNS);

  await updateDoc('drafts', draftId, {
    tutorStuckCount: demoStep ? 0 : nextStuck,
    tutorHistory: nextHistory,
  });

  return json({ reply, solved: false });
});
