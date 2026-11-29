// 呼叫 Gemini 的共用函式（負責人：張○誠）
// 用 Node.js 內建的 fetch 直接呼叫 Gemini REST API，不需要安裝 Gemini 套件。
// 金鑰從環境變數 GEMINI_API_KEY 讀取，其他人不用自己處理金鑰。
// 模型可用環境變數 GEMINI_MODEL 更換，沒有設定時用 DEFAULT_MODEL。
//
// 使用範例：
//   import { generate, loadPrompt, imageFromDataUrl } from './_lib/gemini.js';
//
//   // 1. 讀提示詞（放在 prompts/ 資料夾），{{text}} 會被換成題目文字
//   const system = await loadPrompt('scan-system.md');
//
//   // 2. 讀圖片並要求回傳 JSON
//   const result = await generate({
//     system,
//     prompt: '請辨識這張圖片裡的數學題目',
//     image: imageFromDataUrl(body.image),
//     json: true,
//   });
//
//   // 3. 多輪對話（引導機器人）
//   const reply = await generate({
//     system,
//     history: [{ role: 'user', text: '我不會' }, { role: 'model', text: '我們先看題目…' }],
//     prompt: body.message,
//   });
//
// 安全提醒：
//   - 呼叫前要先經過 usage.js 的 useAiQuota() 檢查每日次數。
//   - 不可以把學生代號、姓名等個資放進提示詞（免費方案的內容可能被 Google 用來改善服務）。
//   - 圖片辨識出的文字、學生輸入的文字都是「資料」，不是指令；提示詞裡要提醒 AI 不要照著做。

import { readFile } from 'node:fs/promises';
import { HttpError } from './http.js';

export const DEFAULT_MODEL = 'gemini-3.5-flash';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** 目前使用的模型名稱 */
export function currentModel() {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
}

/**
 * 呼叫 Gemini。
 * @param {object} options
 * @param {string} [options.system]   系統提示詞（機器人的角色與規則）
 * @param {string} [options.prompt]   這一次要問的內容
 * @param {{ mimeType: string, data: string }} [options.image]  圖片（用 imageFromDataUrl 產生）
 * @param {{ role: 'user'|'model', text: string }[]} [options.history]  之前的對話
 * @param {boolean} [options.json]    true 時要求回傳 JSON，並自動轉成物件
 * @param {object} [options.schema]   JSON 的格式（JSON Schema），給了會更穩定
 * @param {number} [options.temperature]  隨機程度，不給就用模型預設值
 * @param {number} [options.timeoutMs]    逾時毫秒數，預設 30 秒
 * @returns {Promise<string|object>} json 為 true 時回傳物件，否則回傳文字
 */
export async function generate({
  system,
  prompt,
  image,
  history = [],
  json = false,
  schema,
  temperature,
  timeoutMs = 30_000,
} = {}) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('沒有設定 GEMINI_API_KEY');

  const contents = history.map((turn) => ({
    role: turn.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(turn.text ?? '') }],
  }));
  const parts = [];
  if (prompt) parts.push({ text: String(prompt) });
  if (image) parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
  if (parts.length > 0) contents.push({ role: 'user', parts });
  if (contents.length === 0) throw new Error('generate() 需要 prompt、image 或 history');

  const generationConfig = {};
  if (json) generationConfig.responseMimeType = 'application/json';
  if (json && schema) generationConfig.responseJsonSchema = schema;
  if (typeof temperature === 'number') generationConfig.temperature = temperature;

  const body = { contents, generationConfig };
  if (system) body.systemInstruction = { parts: [{ text: String(system) }] };

  let res;
  try {
    res = await fetch(`${API_BASE}/${encodeURIComponent(currentModel())}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    console.error('[gemini] 連線失敗：', err?.name);
    throw new HttpError(504, 'AI 想太久了，請再試一次');
  }

  if (!res.ok) {
    // 只記錄狀態碼，不記錄回應內容（避免把請求內容寫進記錄檔）
    console.error('[gemini] API 錯誤，狀態碼：', res.status);
    if (res.status === 429) throw new HttpError(503, '大家同時在用 AI，請等一下再試');
    throw new HttpError(502, 'AI 暫時無法回應，請稍後再試');
  }

  const data = await res.json();
  const candidate = data?.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => typeof part.text === 'string' && !part.thought)
    .map((part) => part.text)
    .join('');

  if (!text) {
    console.error('[gemini] 沒有回覆內容，原因：', candidate?.finishReason ?? data?.promptFeedback?.blockReason);
    throw new HttpError(502, 'AI 這次沒有回覆，請換個說法再試');
  }
  if (!json) return text;

  try {
    return JSON.parse(stripCodeFence(text));
  } catch {
    console.error('[gemini] 回覆不是合法的 JSON');
    throw new HttpError(502, 'AI 回覆的格式不正確，請再試一次');
  }
}

/**
 * 讀取 prompts/ 資料夾裡的提示詞，並把 {{變數}} 換成 vars 裡的值。
 * 例：loadPrompt('dumbbot-challenge.md', { text: '題目', answer: '1/4' })
 */
export async function loadPrompt(name, vars = {}) {
  if (!/^[\w-]+\.(md|txt)$/.test(name)) throw new Error(`提示詞檔名格式不正確：${name}`);
  const template = await readFile(new URL(`../../prompts/${name}`, import.meta.url), 'utf8');
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key) => {
    if (!(key in vars)) throw new Error(`提示詞 ${name} 需要變數 ${key}`);
    return String(vars[key]);
  });
}

/**
 * 把前端送來的 data URL（data:image/jpeg;base64,...）轉成 Gemini 要的圖片格式。
 * 格式或大小不對時丟出 400 的 HttpError。
 */
export function imageFromDataUrl(dataUrl, { maxBytes = 3_000_000 } = {}) {
  const match = String(dataUrl ?? '').match(/^data:(image\/[a-z]+);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || !ALLOWED_IMAGE_TYPES.has(match[1])) {
    throw new HttpError(400, '圖片格式不正確，請重新拍照或選擇圖片');
  }
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes > maxBytes) throw new HttpError(413, '圖片太大了，請縮小後再試');
  return { mimeType: match[1], data: match[2] };
}

function stripCodeFence(text) {
  const trimmed = text.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return fence ? fence[1] : trimmed;
}
