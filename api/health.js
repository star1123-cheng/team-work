// 健康檢查（負責人：張○誠）
// 打開 /api/health，可以確認 Vercel 後台的環境變數有沒有設定好。
// 只回報「有沒有設定」（true／false）與格式是否正確，絕對不回傳任何值。

import { createHandler, json } from './_lib/http.js';
import { FAKE_DB, normalizePrivateKey } from './_lib/firebase.js';
import { modelChain, strongModel } from './_lib/gemini.js';

const REQUIRED = [
  'GEMINI_API_KEY',
  'FIREBASE_PROJECT_ID',
  'FIREBASE_CLIENT_EMAIL',
  'FIREBASE_PRIVATE_KEY',
  'AI_DAILY_LIMIT_PER_STUDENT',
];

export default createHandler(
  async () => {
    const env = Object.fromEntries(REQUIRED.map((name) => [name, Boolean(process.env[name]?.trim())]));

    const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);
    const checks = {
      // 私密金鑰還原換行後，頭尾標記是否完整
      privateKeyFormat:
        privateKey.includes('-----BEGIN PRIVATE KEY-----\n') && privateKey.trim().endsWith('-----END PRIVATE KEY-----'),
      // 服務帳戶電子郵件的結尾格式
      clientEmailFormat: /\.iam\.gserviceaccount\.com$/.test(process.env.FIREBASE_CLIENT_EMAIL?.trim() ?? ''),
      // 每日上限是不是正整數
      dailyLimitIsNumber: /^[1-9]\d*$/.test(process.env.AI_DAILY_LIMIT_PER_STUDENT?.trim() ?? ''),
    };

    const ready = FAKE_DB
      ? env.GEMINI_API_KEY
      : Object.values(env).every(Boolean) && Object.values(checks).every(Boolean);

    return json({
      ok: ready,
      fakeDb: FAKE_DB,
      env,
      checks,
      // 平常依序嘗試的模型（第一個是預設模型，後面是備援），以及加強模型
      geminiModels: modelChain(),
      geminiStrongModel: strongModel(),
      runtime: {
        node: process.version,
        region: process.env.VERCEL_REGION ?? 'local',
        environment: process.env.VERCEL_ENV ?? 'local',
      },
    });
  },
  { methods: ['GET'] },
);
