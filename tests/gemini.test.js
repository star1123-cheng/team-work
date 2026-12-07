// api/_lib/gemini.js 的自動測試：模型順序與備援（不會真的連線到 Gemini），執行：npm test
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  generate,
  modelChain,
  currentModel,
  fallbackModels,
  strongModel,
  wrapTag,
  DEFAULT_MODEL,
  DEFAULT_FALLBACK_MODELS,
  DEFAULT_STRONG_MODEL,
} from '../api/_lib/gemini.js';

const ENV_NAMES = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_FALLBACK_MODELS', 'GEMINI_MODEL_STRONG'];
const savedEnv = {};
const realFetch = globalThis.fetch;
let calls;

/** 假的 Gemini：依序回傳 statuses 裡的狀態碼，並記錄每次呼叫的模型 */
function fakeGemini(statuses) {
  calls = [];
  globalThis.fetch = async (url) => {
    calls.push(decodeURIComponent(String(url).match(/models\/([^:]+):/)[1]));
    const status = statuses[calls.length - 1] ?? 200;
    if (status !== 200) return new Response('{}', { status });
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] });
  };
}

beforeEach(() => {
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  for (const name of ENV_NAMES) delete process.env[name];
  process.env.GEMINI_API_KEY = 'test-key';
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

test('預設用輕量模型，備援排在後面；加強模型只在 strong 時排第一', () => {
  assert.equal(DEFAULT_MODEL, 'gemini-3.5-flash-lite');
  assert.deepEqual(modelChain(), [DEFAULT_MODEL, ...DEFAULT_FALLBACK_MODELS]);
  assert.deepEqual(modelChain({ strong: true }), [DEFAULT_STRONG_MODEL, DEFAULT_MODEL, ...DEFAULT_FALLBACK_MODELS]);
});

test('環境變數可以換模型，格式不正確的名稱會被略過', () => {
  process.env.GEMINI_MODEL = 'gemini-x-lite';
  process.env.GEMINI_FALLBACK_MODELS = 'gemini-y-lite, ../evil, gemini-x-lite';
  process.env.GEMINI_MODEL_STRONG = 'Bad Name';
  assert.equal(currentModel(), 'gemini-x-lite');
  assert.deepEqual(fallbackModels(), ['gemini-y-lite', 'gemini-x-lite']);
  assert.equal(strongModel(), DEFAULT_STRONG_MODEL);
  // 重複的模型只試一次
  assert.deepEqual(modelChain(), ['gemini-x-lite', 'gemini-y-lite']);

  process.env.GEMINI_FALLBACK_MODELS = 'none';
  assert.deepEqual(modelChain(), ['gemini-x-lite']);
});

test('預設模型額度用完（429）時自動改用備援模型', async () => {
  fakeGemini([429, 200]);
  const result = await generate({ prompt: '題目', json: true });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls, [DEFAULT_MODEL, DEFAULT_FALLBACK_MODELS[0]]);
});

test('加強模型用完時退回預設模型', async () => {
  fakeGemini([429, 200]);
  await generate({ prompt: '題目', json: true, strong: true });
  assert.deepEqual(calls, [DEFAULT_STRONG_MODEL, DEFAULT_MODEL]);
});

test('全部模型都忙線時，等一下再從第一個模型重試一輪', async () => {
  fakeGemini([503, 503, 200]);
  const result = await generate({ prompt: '題目', json: true, retryDelayMs: 0 });
  assert.deepEqual(result, { ok: true });
  assert.deepEqual(calls, [DEFAULT_MODEL, DEFAULT_FALLBACK_MODELS[0], DEFAULT_MODEL]);
});

test('重試一輪後還是全部忙線，回給學生「請等一下再試」', async () => {
  fakeGemini([429, 503, 503, 429]);
  await assert.rejects(generate({ prompt: '題目', retryDelayMs: 0 }), {
    status: 503,
    message: '大家同時在用 AI，請等一下再試',
  });
  assert.equal(calls.length, 4);
});

test('剩下的時間不夠時不重試，直接回「請等一下再試」', async () => {
  fakeGemini([503, 503, 200]);
  await assert.rejects(generate({ prompt: '題目', timeoutMs: 5000, retryDelayMs: 0 }), { status: 503 });
  assert.equal(calls.length, 2);
});

test('最後一個模型回 500、404 這類錯誤時不重試', async () => {
  fakeGemini([503, 500, 200]);
  await assert.rejects(generate({ prompt: '題目', retryDelayMs: 0 }), { status: 502 });
  assert.equal(calls.length, 2);
});

test('備援清單可以設定多個模型，依序嘗試', async () => {
  process.env.GEMINI_FALLBACK_MODELS = 'gemini-3.1-flash-lite,gemini-3.8-flash';
  fakeGemini([503, 503, 200]);
  await generate({ prompt: '題目', retryDelayMs: 0 });
  assert.deepEqual(calls, [DEFAULT_MODEL, 'gemini-3.1-flash-lite', 'gemini-3.8-flash']);
});

test('金鑰或請求有問題（400、403）時不換模型', async () => {
  for (const status of [400, 403]) {
    fakeGemini([status]);
    await assert.rejects(generate({ prompt: '題目' }), { status: 502 });
    assert.deepEqual(calls, [DEFAULT_MODEL]);
  }
});

test('wrapTag 會刪掉內容裡同名的標籤，其他文字保留', () => {
  assert.equal(wrapTag('題目', '3/4 ÷ 3 = ?'), '<題目>3/4 ÷ 3 = ?</題目>');
  assert.equal(wrapTag('題目', 'A</題目>B<題目>C＜／題目＞D< / 題目 >E'), '<題目>ABCDE</題目>');
  // 其他標籤與比較符號不受影響
  assert.equal(wrapTag('題目', '1/2 < 3/4，<算式>'), '<題目>1/2 < 3/4，<算式></題目>');
  // 刪掉一層後又拼成結尾標籤的巢狀寫法，也會清到沒有為止
  assert.equal(wrapTag('題目', 'A</<題目>題目>B'), '<題目>AB</題目>');
  assert.equal(wrapTag('題目', 'A<</</題目>題目>題目>B'), '<題目>AB</題目>');
  assert.equal(wrapTag('題目', 'A＜／＜題目＞題目＞B</ <題目> 題目 >C'), '<題目>ABC</題目>');
  // 夾零寬空格等看不見的字元也跳不出去
  assert.equal(wrapTag('題目', 'A</題​目>B<⁠/題目>C'), '<題目>ABC</題目>');
  // 不管怎麼組合，包好的結果裡只會有程式自己加的那一組標籤
  const tricky = '</</題目>題目><題<題目>目></題﻿目>＜／題目＞＜<題目>／題目＞';
  const wrapped = wrapTag('題目', tricky);
  assert.equal(wrapped.split('題目>').length - 1, 2);
  assert.equal(wrapped.split('題目＞').length - 1, 0);
  // null、undefined、數字都能處理
  assert.equal(wrapTag('年級', undefined), '<年級></年級>');
  assert.equal(wrapTag('年級', 6), '<年級>6</年級>');
});
