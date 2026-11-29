// 讀取電腦題庫（負責人：張○誠）
// 題庫檔案 api/_data/computer-bank.json 由呂○蓁準備（格式見 docs/合作分工表.md 7-2），
// 這支程式只負責「讀取與檢查」，不會修改題庫。
// 題目含答案，只能在後端使用；回給前端時一律用 publicQuestion() 拿掉答案。

import { readFile } from 'node:fs/promises';
import { HttpError } from './http.js';
import { parseAnswer } from './answer.js';

const DEFAULT_FILE = new URL('../_data/computer-bank.json', import.meta.url);

// 測試時可以用環境變數換成測試題庫；在 Vercel 上一律使用正式檔案
const BANK_FILE =
  process.env.COMPUTER_BANK_FILE && !process.env.VERCEL ? process.env.COMPUTER_BANK_FILE : DEFAULT_FILE;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

let cache = null;

/**
 * 檢查題庫內容，回傳格式正確的題目。格式不對的題目會被略過，並在伺服器記錄是第幾題。
 * @param {unknown} list 題庫 JSON 的內容（應該是陣列）
 */
export function parseComputerBank(list) {
  if (!Array.isArray(list)) throw new Error('電腦題庫必須是陣列');
  const seen = new Set();
  const result = [];
  list.forEach((item, index) => {
    const problem = checkItem(item, seen);
    if (problem) {
      console.warn(`[computer-bank] 第 ${index + 1} 題被略過：${problem}`);
      return;
    }
    seen.add(item.questionId);
    result.push({
      questionId: item.questionId,
      text: item.text.trim(),
      grade: item.grade,
      unit: item.unit,
      difficulty: item.difficulty,
      answer: String(item.answer).trim(),
    });
  });
  return result;
}

/** 讀取電腦題庫（讀過一次就記在記憶體裡）。題庫還沒準備好時丟出 503 的 HttpError。 */
export async function getComputerBank() {
  if (cache) return cache;
  let raw;
  try {
    raw = await readFile(BANK_FILE, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new HttpError(503, '電腦題庫還沒準備好，請通知老師');
    }
    throw err;
  }
  let list;
  try {
    list = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    console.error('[computer-bank] computer-bank.json 不是合法的 JSON');
    throw new HttpError(503, '電腦題庫格式有問題，請通知老師');
  }
  const bank = parseComputerBank(list);
  if (bank.length === 0) throw new HttpError(503, '電腦題庫沒有可以用的題目，請通知老師');
  cache = bank;
  return cache;
}

/** 拿掉答案，只留下可以給前端看的欄位（7-4：{ questionId, text, difficulty }） */
export function publicQuestion(item) {
  return { questionId: item.questionId, text: item.text, difficulty: item.difficulty };
}

/** 清除記憶體裡的題庫（測試用） */
export function resetComputerBankCache() {
  cache = null;
}

function checkItem(item, seen) {
  if (!item || typeof item !== 'object') return '不是物件';
  if (typeof item.questionId !== 'string' || !ID_PATTERN.test(item.questionId)) return 'questionId 格式不正確';
  if (seen.has(item.questionId)) return `questionId 重複（${item.questionId}）`;
  if (typeof item.text !== 'string' || !item.text.trim()) return '缺少題目文字 text';
  if (![1, 2, 3].includes(item.difficulty)) return 'difficulty 只能是 1、2、3';
  if (parseAnswer(String(item.answer ?? '')) === null) return '答案 answer 看不懂（格式見 7-3）';
  return null;
}
