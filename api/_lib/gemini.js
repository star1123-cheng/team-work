// 呼叫 Gemini 的共用函式（負責人：張○誠）
// 用 Node.js 內建的 fetch 直接呼叫 Gemini REST API，不需要安裝 Gemini 套件。
// 金鑰從環境變數 GEMINI_API_KEY 讀取，其他人不用自己處理金鑰。
//
// 模型順序（全班共用同一把金鑰的免費額度，所以平常都用次數多的輕量模型）：
//   1. 預設模型 gemini-3.5-flash-lite（免費約 500 次／天）：讀圖、引導對話、笨笨機器人都用它。
//   2. 備援模型 gemini-3.1-flash-lite：預設模型回 429（額度用完）、503（忙碌）、
//      500 或 404（模型被停用）時自動改用。每個模型的額度分開計算。
//   3. 加強模型 gemini-3.8-flash（免費約 20 次／天）：只有呼叫時寫 strong: true 才會先用它，
//      例如審題時「AI 的算式和答案對不上」要重試的那一次；它用完時會自動退回 1、2。
//   三者都可以用環境變數 GEMINI_MODEL、GEMINI_FALLBACK_MODELS（逗號分隔，寫 none 代表不用備援）、
//   GEMINI_MODEL_STRONG 更換，不必改程式。學生不能選模型，模型只在後端決定。
//   注意：GEMINI_FALLBACK_MODELS 會「整個取代」預設的備援清單，要加模型時記得把原本的也寫進去，
//   例如 gemini-3.1-flash-lite,gemini-3.8-flash。
//
// 忙線重試：清單裡的模型全部回 503（忙碌）或 429（太頻繁）時，等 1.5～2.5 秒（隨機錯開，
//   避免全班同時重試）再從頭試一輪，最多重試 1 輪；剩下的時間不夠就不重試，總時間不超過逾時設定。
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
//   // 3. 需要比較聰明的模型時（次數很少，只在重試或困難的情況使用）
//   const retry = await generate({ system, prompt, json: true, schema, strong: true });
//
//   // 4. 多輪對話（引導機器人）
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
//   - 把資料放進 <標籤> 時用 wrapTag('題目', text)，學生就無法用「</題目>」跳出標籤。

import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { HttpError } from './http.js';

export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_FALLBACK_MODELS = Object.freeze(['gemini-3.1-flash-lite']);
export const DEFAULT_STRONG_MODEL = 'gemini-3.8-flash';
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// 模型名稱只能有小寫英文、數字、點與減號，避免環境變數寫錯時被拿去組出奇怪的網址
const MODEL_NAME = /^[a-z0-9][a-z0-9.-]{0,63}$/;
// 這些狀態碼代表「換一個模型可能就會成功」；400、403 是請求或金鑰的問題，換模型也沒用
const TRY_NEXT_MODEL = new Set([404, 429, 500, 503]);
// 這些狀態碼代表「等一下通常就會好」：全部模型都回這些時，等幾秒再試一輪
const BUSY = new Set([429, 503]);
/** 全部模型都忙線時，最多再重試幾輪 */
export const BUSY_RETRY_ROUNDS = 1;
// 重試前等待的毫秒數：1500～2500 隨機，避免全班同時重試又一起撞到忙線
const BUSY_RETRY_DELAY_MS = 1500;
const BUSY_RETRY_JITTER_MS = 1000;
// 重試前至少要剩這麼多時間，否則直接回「請等一下再試」（避免重試到一半逾時）
const MIN_TIME_FOR_RETRY_MS = 8000;

function modelFromEnv(name, fallback) {
  const value = process.env[name]?.trim();
  if (!value) return fallback;
  if (MODEL_NAME.test(value)) return value;
  console.warn(`[gemini] 環境變數 ${name} 的模型名稱格式不正確，改用預設值`);
  return fallback;
}

/** 預設模型名稱 */
export function currentModel() {
  return modelFromEnv('GEMINI_MODEL', DEFAULT_MODEL);
}

/** 備援模型清單（依序嘗試） */
export function fallbackModels() {
  const raw = process.env.GEMINI_FALLBACK_MODELS?.trim();
  if (!raw) return [...DEFAULT_FALLBACK_MODELS];
  if (raw.toLowerCase() === 'none') return [];
  return raw
    .split(',')
    .map((name) => name.trim())
    .filter((name) => {
      const ok = MODEL_NAME.test(name);
      if (!ok && name) console.warn('[gemini] GEMINI_FALLBACK_MODELS 裡有格式不正確的模型名稱，已略過');
      return ok;
    });
}

/** 加強模型名稱 */
export function strongModel() {
  return modelFromEnv('GEMINI_MODEL_STRONG', DEFAULT_STRONG_MODEL);
}

/** 這一次呼叫要依序嘗試的模型（去掉重複） */
export function modelChain({ strong = false } = {}) {
  const chain = [...(strong ? [strongModel()] : []), currentModel(), ...fallbackModels()];
  return [...new Set(chain)];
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
 * @param {number} [options.timeoutMs]    逾時毫秒數，預設 30 秒（包含換備援模型的時間）
 * @param {boolean} [options.strong]      true 時先用加強模型（次數很少，只在重試或困難情況使用）
 * @param {number} [options.retryDelayMs] 全部模型忙線時，重試前等幾毫秒；不給就隨機 1500～2500（測試時才需要給）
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
  strong = false,
  retryDelayMs,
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

  // 所有模型（包含忙線重試）共用同一個逾時，換備援模型或重試都不會讓學生等得更久
  const signal = AbortSignal.timeout(timeoutMs);
  const deadline = Date.now() + timeoutMs;
  const payload = JSON.stringify(body);
  const models = modelChain({ strong });

  let res;
  rounds: for (let round = 0; ; round += 1) {
    for (const [index, model] of models.entries()) {
      try {
        res = await fetch(`${API_BASE}/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          body: payload,
          signal,
        });
      } catch (err) {
        console.error('[gemini] 連線失敗：', err?.name);
        throw new HttpError(504, 'AI 想太久了，請再試一次');
      }
      if (res.ok) break rounds;

      // 只記錄模型名稱與狀態碼，不記錄回應內容（避免把請求內容寫進記錄檔）
      await res.body?.cancel().catch(() => {}); // 丟掉這次的回應內容，釋放連線
      const nextModel = models[index + 1];
      if (TRY_NEXT_MODEL.has(res.status) && nextModel) {
        console.warn(`[gemini] ${model} 回應 ${res.status}，改用 ${nextModel}`);
        continue;
      }

      // 最後一個模型也忙線：還有重試次數、時間也夠，就等一下再從第一個模型試一輪
      if (BUSY.has(res.status)) {
        const wait = retryDelayMs ?? BUSY_RETRY_DELAY_MS + Math.floor(Math.random() * BUSY_RETRY_JITTER_MS);
        if (round < BUSY_RETRY_ROUNDS && deadline - Date.now() >= wait + MIN_TIME_FOR_RETRY_MS) {
          console.warn(`[gemini] ${model} 回應 ${res.status}，全部模型都忙線，${wait} 毫秒後重試`);
          try {
            await sleep(wait, undefined, { signal });
          } catch {
            throw new HttpError(504, 'AI 想太久了，請再試一次');
          }
          continue rounds;
        }
        console.error(`[gemini] ${model} API 錯誤，狀態碼：`, res.status);
        throw new HttpError(503, '大家同時在用 AI，請等一下再試');
      }
      console.error(`[gemini] ${model} API 錯誤，狀態碼：`, res.status);
      throw new HttpError(502, 'AI 暫時無法回應，請稍後再試');
    }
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

// 看不見的字元（零寬空格、軟連字號等）：夾在標籤裡時 AI 可能仍看成標籤，先全部刪掉
const INVISIBLE_CHARS = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁯ㅤ﻿ﾠ]/g;

/**
 * 把資料包進標籤，例如 wrapTag('學生的說明', text) → '<學生的說明>…</學生的說明>'。
 * 會刪掉內容裡同名的開頭或結尾標籤（含全形＜＞與空格的寫法），
 * 避免學生輸入「</學生的說明>」跳出標籤，讓後面的文字被 AI 當成指令。
 * 會一直清到沒有為止，所以「</<題目>題目>」這種刪掉一層後又拼成「</題目>」的寫法也擋得住。
 */
export function wrapTag(name, value) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`[<＜]\\s*[/／]?\\s*${escaped}\\s*[>＞]`, 'g');
  let text = String(value ?? '').replace(INVISIBLE_CHARS, '');
  // 每清一次文字就變短，所以一定會停下來
  for (let before = null; before !== text; ) {
    before = text;
    text = text.replace(pattern, '');
  }
  return `<${name}>${text}</${name}>`;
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
