// 每位學生每天的 AI 呼叫次數限制（負責人：張○誠）
// 全班共用同一個 Gemini 免費額度，所以每人每天最多呼叫 AI_DAILY_LIMIT_PER_STUDENT 次（預設 50）。
// 用量記在 Firestore 的 usage/{uid}_{YYYYMMDD}，日期以台灣時間計算，每天 0 點重新計算。
//
// 每支會呼叫 AI 的後端，都要在呼叫 Gemini「之前」先檢查：
//   import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';
//   const quota = await useAiQuota(user.uid);
//   if (quota.limited) return json(LIMITED_RESPONSE);

import { incrementWithLimit } from './firebase.js';

const DEFAULT_LIMIT = 50;

/** 次數用完時回傳給前端的內容（7-4 約定） */
export const LIMITED_RESPONSE = Object.freeze({ limited: true });

/** 每人每天的上限 */
export function dailyLimit() {
  const value = Number.parseInt(process.env.AI_DAILY_LIMIT_PER_STUDENT ?? '', 10);
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_LIMIT;
}

/** 台灣時間的日期，例如 20261129 */
export function taipeiDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date); // 2026-11-29
  return parts.replace(/-/g, '');
}

/**
 * 用掉一次 AI 次數。
 * 回傳 { limited, count, limit }：limited 為 true 代表今天已經用完，不可以再呼叫 AI。
 */
export async function useAiQuota(uid, now = new Date()) {
  if (!uid) throw new Error('useAiQuota 需要 uid');
  const limit = dailyLimit();
  const { allowed, count } = await incrementWithLimit('usage', `${uid}_${taipeiDateKey(now)}`, 'count', limit);
  return { limited: !allowed, count, limit };
}
