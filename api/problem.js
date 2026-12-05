// ① 題目掃描與審題後端（負責人：呂○蓁）
// 對應介面約定（docs/合作分工表.md 7-4）：
//   - POST /api/problem { action: 'scan', image }    → { text } 或 { limited: true }
//   - POST /api/problem { action: 'confirm', text }  → { draftId, grade, unit, difficulty }、
//                                                       { rejected: true, reason } 或 { limited: true }
// 安全規則：
//   - 每次呼叫 AI 前必先通過 useAiQuota() 檢查每日用量。
//   - 學生確認後的題目文字只放在 prompt 的 <題目>...</題目> 裡，不放進系統提示詞。
//   - 答案與算式只存在 Firestore drafts/{draftId}，絕不回傳到前端。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser, addDoc, SERVER_TIME } from './_lib/firebase.js';
import { generate, loadPrompt, imageFromDataUrl } from './_lib/gemini.js';
import { parseAnswer, isSimplestForm, checkExpression } from './_lib/answer.js';
import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';

const MAX_PROBLEM_TEXT_LENGTH = 1000;
const MAX_UNIT_LENGTH = 20;
const DEFAULT_REJECT_REASON = '這一題目前不適合收錄，請換一題只有一個數字答案的計算題或應用題喔！';
const VERIFY_FAILED_REASON = '這一題的算式驗算沒有通過，請檢查題目文字有沒有漏字，或換一題試試看喔！';

const SCAN_SCHEMA = {
  type: 'object',
  properties: {
    text: { type: 'string' },
  },
  required: ['text'],
};

const CONFIRM_SCHEMA = {
  type: 'object',
  properties: {
    suitable: { type: 'boolean' },
    reason: { type: 'string' },
    grade: { type: ['integer', 'null'] },
    unit: { type: 'string' },
    difficulty: { type: ['integer', 'null'] },
    expression: { type: 'string' },
    answer: { type: 'string' },
  },
  required: ['suitable', 'reason', 'grade', 'unit', 'difficulty', 'expression', 'answer'],
};

/** 驗證 AI 審題回傳的欄位與算式驗算；不合法時回傳 null */
export function validateConfirmResult(result) {
  if (!result || typeof result !== 'object' || result.suitable !== true) return null;

  const grade = result.grade;
  const difficulty = result.difficulty;
  const unit = typeof result.unit === 'string' ? result.unit.trim() : '';
  const expression = typeof result.expression === 'string' ? result.expression.trim() : '';
  const answer = typeof result.answer === 'string' ? result.answer.trim() : '';

  if (!Number.isInteger(grade) || grade < 1 || grade > 6) return null;
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 3) return null;
  if (!unit || unit.length > MAX_UNIT_LENGTH) return null;
  if (!answer || parseAnswer(answer) === null || !isSimplestForm(answer)) return null;
  if (!expression || !checkExpression(expression, answer)) return null;

  return { grade, unit, difficulty, expression, answer };
}

function cleanReason(reason) {
  const text = typeof reason === 'string' ? reason.trim() : '';
  return text ? text.slice(0, 200) : DEFAULT_REJECT_REASON;
}

/**
 * 將使用者資料包進標籤前，反覆移除內容裡的同名開頭／結尾標籤（含全形＜＞、空白與巢狀寫法），
 * 防止輸入 </標籤> 跳出資料區。
 */
export function wrapSafeTag(tagName, content) {
  const escaped = String(tagName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`[＜<]\\s*\\/?\\s*${escaped}\\s*[＞>]`, 'gi');
  let cleaned = String(content ?? '');
  let prev;
  do {
    prev = cleaned;
    cleaned = cleaned.replace(pattern, '');
  } while (cleaned !== prev);
  return `<${tagName}>\n${cleaned}\n</${tagName}>`;
}

async function handleScan(user, body) {
  // 先檢查圖片格式與大小，格式錯誤時不扣每日 AI 次數
  const image = imageFromDataUrl(body.image);

  const quota = await useAiQuota(user.uid);
  if (quota.limited) return json(LIMITED_RESPONSE);

  const system = await loadPrompt('scan-system.md');
  const result = await generate({
    system,
    prompt: '請辨識這張圖片裡的數學題目',
    image,
    json: true,
    schema: SCAN_SCHEMA,
    temperature: 0,
  });

  const text = typeof result?.text === 'string' ? result.text.trim() : '';
  return json({ text });
}

async function handleConfirm(user, body) {
  const text = String(body.text ?? '').trim();
  if (!text) throw new HttpError(400, '請先輸入題目文字');
  if (text.length > MAX_PROBLEM_TEXT_LENGTH) {
    throw new HttpError(400, '題目文字太長了，請確認只保留單一題目');
  }

  const quota = await useAiQuota(user.uid);
  if (quota.limited) return json(LIMITED_RESPONSE);

  const system = await loadPrompt('scan-confirm.md');
  const prompt = wrapSafeTag('題目', text);

  let result = await generate({
    system,
    prompt,
    json: true,
    schema: CONFIRM_SCHEMA,
    temperature: 0,
  });

  if (result?.suitable === false) {
    return json({ rejected: true, reason: cleanReason(result.reason) });
  }

  let verified = validateConfirmResult(result);

  // 若輕量模型算式驗算沒過或欄位格式異常，重試前再檢查一次每日用量，再改用加強模型（strong: true）重試一次
  if (!verified) {
    const retryQuota = await useAiQuota(user.uid);
    if (retryQuota.limited) return json(LIMITED_RESPONSE);

    result = await generate({
      system,
      prompt,
      json: true,
      schema: CONFIRM_SCHEMA,
      temperature: 0,
      strong: true,
    });
    if (result?.suitable === false) {
      return json({ rejected: true, reason: cleanReason(result.reason) });
    }
    verified = validateConfirmResult(result);
  }

  if (!verified) {
    return json({ rejected: true, reason: VERIFY_FAILED_REASON });
  }

  const draftId = await addDoc('drafts', {
    ownerUid: user.uid,
    text,
    grade: verified.grade,
    unit: verified.unit,
    difficulty: verified.difficulty,
    answer: verified.answer,
    expression: verified.expression,
    tutorSolved: false,
    wrongOption: null,
    misconception: '',
    createdAt: SERVER_TIME,
  });

  // 答案與算式只留後端，只回傳前端需要的欄位（7-4）
  return json({
    draftId,
    grade: verified.grade,
    unit: verified.unit,
    difficulty: verified.difficulty,
  });
}

export default createHandler(async (request) => {
  const user = await verifyUser(request);
  const body = await readJson(request);

  if (body.action === 'scan') return handleScan(user, body);
  if (body.action === 'confirm') return handleConfirm(user, body);
  throw new HttpError(400, '不支援的操作類型');
});
