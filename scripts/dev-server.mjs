// 本機測試伺服器（負責人：張○誠）
// 用 Node.js 內建功能模擬 Vercel：public/ 當成網站，api/ 當成後端。不需要安裝或登入 Vercel。
//
// 使用方式：
//   1. 在專案資料夾執行 npm run dev
//      （.env 設定 USE_FAKE_DB=1 時不需要 npm install；要連線真的 Firebase 才需要先 npm install）
//   2. 用瀏覽器打開 http://localhost:3000
//      只想看假資料畫面：http://localhost:3000/?mock=1
//      （打不開時改用 http://127.0.0.1:3000）
//
// 設定會從 .env 讀取（沒有 Firebase 金鑰的組員請在 .env 設定 USE_FAKE_DB=1）。
// 修改 api/ 底下的檔案後重新整理網頁就會生效；修改 api/_lib/ 的共用程式要重新啟動（Ctrl + C 再 npm run dev）。

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_DIR = path.join(ROOT, 'api');

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  console.log('沒有找到 .env，請複製 .env.example 並改名為 .env（先設定 USE_FAKE_DB=1 即可）');
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // 只讓自己的電腦連線，同一個網路的其他人連不進來

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.glb': 'model/gltf-binary',
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? `localhost:${PORT}`}`);
  try {
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await handleStatic(res, url);
    }
  } catch (err) {
    console.error('[dev-server] 錯誤：', err?.message);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('伺服器發生錯誤，請看終端機的訊息');
  }
});

async function handleApi(req, res, url) {
  const name = url.pathname.slice('/api/'.length);
  // 只允許 api/英文名稱.js；底線開頭（_lib、_data）不對外開放，和 Vercel 一樣
  if (!/^[a-z][a-z0-9-]*$/.test(name)) return sendJson(res, 404, { error: '找不到這個後端網址' });
  const file = path.join(API_DIR, `${name}.js`);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return sendJson(res, 404, { error: '找不到這個後端網址' });

  // 加上修改時間，讓檔案改過後重新載入
  const mod = await import(`${pathToFileURL(file).href}?t=${info.mtimeMs}`);
  const handler = mod.default;
  const fetchFn = typeof handler?.fetch === 'function' ? handler.fetch.bind(handler) : handler;
  if (typeof fetchFn !== 'function') {
    return sendJson(res, 500, { error: `api/${name}.js 要用 export default createHandler(...) 匯出` });
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const request = new Request(url, {
    method: req.method,
    headers: Object.entries(req.headers).flatMap(([key, value]) =>
      Array.isArray(value) ? value.map((v) => [key, v]) : value === undefined ? [] : [[key, value]],
    ),
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? 'half' : undefined,
  });

  const started = Date.now();
  const response = await fetchFn(request);
  const body = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(body);
  console.log(`${req.method} ${url.pathname} → ${response.status}（${Date.now() - started} ms）`);
}

async function handleStatic(res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return sendText(res, 400, '網址格式不正確');
  }
  let file = path.join(PUBLIC_DIR, pathname);
  // 不允許用 ../ 跑到 public 資料夾外面
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 403, '不允許');

  let info = await stat(file).catch(() => null);
  if (info?.isDirectory()) {
    file = path.join(file, 'index.html');
    info = await stat(file).catch(() => null);
  }
  if (!info?.isFile()) {
    if (pathname === '/' || pathname.endsWith('/')) {
      return sendText(
        res,
        200,
        'public/index.html 還沒建立（由余○靜負責）。\n' +
          '可以先在瀏覽器的開發人員工具 Console 輸入：\n' +
          "  const { api } = await import('/js/api.js');\n" +
          "  await api.login('99901', '');\n",
      );
    }
    return sendText(res, 404, '找不到這個檔案');
  }
  const type = CONTENT_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(await readFile(file));
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendText(res, status, text) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(text);
}

server.listen(PORT, HOST, () => {
  const fake = process.env.USE_FAKE_DB === '1' ? '開啟（本機假資料庫）' : '關閉（連線真的 Firebase）';
  console.log(`本機測試伺服器已啟動：http://localhost:${PORT}`);
  console.log(`假資料頁面：http://localhost:${PORT}/?mock=1`);
  console.log(`USE_FAKE_DB：${fake}`);
  console.log('按 Ctrl + C 停止');
});
