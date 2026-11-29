// 後端共用的小工具（負責人：張○誠）
// 讓每支後端程式用同樣的方式讀取請求、回傳 JSON、處理錯誤。
//
// 使用範例（api/範例.js）：
//   import { createHandler, readJson, json } from './_lib/http.js';
//   export default createHandler(async (request) => {
//     const body = await readJson(request);
//     return json({ ok: true });
//   });

/** 想回給前端的錯誤；message 會直接顯示給學生，請寫白話中文 */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

/** 回傳 JSON（預設不讓瀏覽器或 CDN 快取） */
export function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * 讀取 JSON 請求內容。超過 maxBytes 或格式錯誤時丟出 HttpError。
 * Vercel 的請求上限是 4.5 MB，圖片請先在前端縮小。
 */
export async function readJson(request, { maxBytes = 4_000_000 } = {}) {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new HttpError(413, '資料太大了，請把圖片縮小一點再試');
  const text = await request.text();
  if (Buffer.byteLength(text) > maxBytes) throw new HttpError(413, '資料太大了，請把圖片縮小一點再試');
  try {
    const data = JSON.parse(text || '{}');
    if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('not object');
    return data;
  } catch {
    throw new HttpError(400, '請求格式不正確');
  }
}

/**
 * 包裝後端程式：限制 HTTP 方法、統一處理錯誤。
 * 沒預料到的錯誤只在伺服器記錄名稱與訊息，不把細節（可能含金鑰或個資）回給前端。
 */
export function createHandler(handler, { methods = ['POST'] } = {}) {
  return {
    async fetch(request) {
      if (!methods.includes(request.method)) {
        return json({ error: '不支援這種請求方式' }, 405);
      }
      try {
        return await handler(request);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message }, err.status);
        console.error('[api] 未預期的錯誤：', err?.name, err?.message);
        return json({ error: '伺服器發生錯誤，請稍後再試' }, 500);
      }
    },
  };
}
