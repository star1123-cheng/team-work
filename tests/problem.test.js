// api/problem.js 與 public/js/scan.js 縮圖計算的自動測試，執行：npm test
// 使用本機假資料庫與假的 Gemini 回應，不會連線 Firebase 或 Gemini。
import { test, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { computeTargetSize, createLatestGuard } from '../public/js/scan.js';

let fb;
let problemHandler;
let validateConfirmResult;

const realFetch = globalThis.fetch;
const ENV_NAMES = ['GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_FALLBACK_MODELS', 'GEMINI_MODEL_STRONG', 'AI_DAILY_LIMIT_PER_STUDENT'];
const savedEnv = {};

before(async () => {
  process.env.USE_FAKE_DB = '1';
  delete process.env.VERCEL;
  fb = await import('../api/_lib/firebase.js');
  const mod = await import('../api/problem.js');
  problemHandler = mod.default;
  validateConfirmResult = mod.validateConfirmResult;
});

beforeEach(() => {
  fb.resetFakeDb();
  for (const name of ENV_NAMES) savedEnv[name] = process.env[name];
  for (const name of ENV_NAMES) delete process.env[name];
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.AI_DAILY_LIMIT_PER_STUDENT = '10';
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

function makeRequest(body, { token = 'fake:99901', method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request('http://localhost/api/problem', {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });
}

function mockGeminiQueue(responses) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const model = decodeURIComponent(String(url).match(/models\/([^:]+):/)[1]);
    const payload = JSON.parse(init.body);
    calls.push({ model, payload });
    const next = responses.shift();
    assert.ok(next !== undefined, '收到預期外的 Gemini 呼叫');
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(next) }] } }],
    });
  };
  return calls;
}

test('未登入、方法不對或不支援的 action 會回傳 401／405／400', async () => {
  assert.equal((await problemHandler.fetch(makeRequest({ action: 'scan' }, { token: '' }))).status, 401);
  assert.equal((await problemHandler.fetch(makeRequest(null, { method: 'GET' }))).status, 405);
  assert.equal((await problemHandler.fetch(makeRequest({ action: 'unknown' }))).status, 400);
});

test('action: scan 圖片格式錯誤時不扣每日 AI 用量', async () => {
  const calls = mockGeminiQueue([]);
  const res = await problemHandler.fetch(makeRequest({ action: 'scan', image: 'not-a-data-url' }));
  assert.equal(res.status, 400);
  assert.equal(calls.length, 0);
});

test('action: scan 正常回傳辨識文字與空字串', async () => {
  const calls = mockGeminiQueue([{ text: '  一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？  ' }, { text: '   ' }]);

  const okRes = await problemHandler.fetch(
    makeRequest({ action: 'scan', image: 'data:image/jpeg;base64,AAAA' }),
  );
  assert.equal(okRes.status, 200);
  assert.deepEqual(await okRes.json(), { text: '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？' });
  assert.equal(calls[0].model, 'gemini-3.5-flash-lite');

  const emptyRes = await problemHandler.fetch(
    makeRequest({ action: 'scan', image: 'data:image/jpeg;base64,AAAA' }),
  );
  assert.equal(emptyRes.status, 200);
  assert.deepEqual(await emptyRes.json(), { text: '' });
});

test('action: confirm 題目放在 prompt 而不進 system，建立草稿且不回傳答案', async () => {
  const calls = mockGeminiQueue([
    {
      suitable: true,
      reason: '',
      grade: 6,
      unit: '分數除法',
      difficulty: 2,
      expression: '3/4 ÷ 3',
      answer: '1/4',
    },
  ]);

  const problemText = '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？';
  const res = await problemHandler.fetch(makeRequest({ action: 'confirm', text: problemText }));
  assert.equal(res.status, 200);
  const data = await res.json();

  // 確認只回傳 7-4 規定的欄位，不含 answer 與 expression
  assert.ok(data.draftId);
  assert.equal(data.grade, 6);
  assert.equal(data.unit, '分數除法');
  assert.equal(data.difficulty, 2);
  assert.equal('answer' in data, false);
  assert.equal('expression' in data, false);

  // 確認題目放在 prompt 的 <題目> 標記內，不在系統提示詞裡
  const systemText = calls[0].payload.systemInstruction.parts[0].text;
  const userText = calls[0].payload.contents[0].parts[0].text;
  assert.equal(systemText.includes(problemText), false);
  assert.equal(userText, `<題目>${problemText}</題目>`);

  // 確認草稿已正確存入後端，且不含內部 reasoning 欄位
  const draft = await fb.getDoc('drafts', data.draftId);
  assert.equal(draft.ownerUid, 'fake-99901');
  assert.equal(draft.answer, '1/4');
  assert.equal(draft.expression, '3/4 ÷ 3');
  assert.equal(draft.tutorSolved, false);
  assert.equal('reasoning' in draft, false);
});

test('action: confirm 輕量模型心算算錯時，自動用加強模型重試並成功建立草稿', async () => {
  const calls = mockGeminiQueue([
    {
      suitable: true,
      reason: '',
      grade: 6,
      unit: '分數除法',
      difficulty: 1,
      expression: '19/17 ÷ 1 4/17',
      answer: '1', // 故意模擬輕量模型心算算錯
    },
    {
      suitable: true,
      reason: '',
      grade: 6,
      unit: '分數除法',
      difficulty: 1,
      expression: '19/17 ÷ 1 4/17',
      answer: '19/21', // 加強模型修正成功
    },
  ]);

  const res = await problemHandler.fetch(makeRequest({ action: 'confirm', text: '19/17 ÷ 1 4/17' }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.ok(data.draftId);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].model, 'gemini-3.5-flash-lite');
  assert.equal(calls[1].model, 'gemini-3.8-flash');

  const draft = await fb.getDoc('drafts', data.draftId);
  assert.equal(draft.answer, '19/21');
});

test('action: confirm 兩次驗算都不通過時，不建立草稿並婉拒', async () => {
  mockGeminiQueue([
    { suitable: true, reason: '', grade: 6, unit: '分數除法', difficulty: 1, expression: '1 + 1', answer: '3' },
    { suitable: true, reason: '', grade: 6, unit: '分數除法', difficulty: 1, expression: '1 + 1', answer: '4' },
  ]);

  const res = await problemHandler.fetch(makeRequest({ action: 'confirm', text: '1 + 1 是多少？' }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.rejected, true);
  assert.ok(data.reason);
  assert.equal((await fb.listDocs('drafts', { limit: 10 })).length, 0);
});

test('action: confirm 不適合的題目會婉拒且不建立草稿', async () => {
  mockGeminiQueue([
    { suitable: false, reason: '這題是作圖題，請換一題計算題喔！', grade: null, unit: '', difficulty: null, expression: '', answer: '' },
  ]);

  const res = await problemHandler.fetch(makeRequest({ action: 'confirm', text: '請畫出半徑 3 公分的圓。' }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data, { rejected: true, reason: '這題是作圖題，請換一題計算題喔！' });
  assert.equal((await fb.listDocs('drafts', { limit: 10 })).length, 0);
});

test('超過每日 AI 次數上限時直接回傳 { limited: true } 且不呼叫 Gemini', async () => {
  process.env.AI_DAILY_LIMIT_PER_STUDENT = '1';
  const calls = mockGeminiQueue([{ text: '1 + 1 是多少？' }]);

  const first = await problemHandler.fetch(makeRequest({ action: 'scan', image: 'data:image/jpeg;base64,AAAA' }));
  assert.equal(first.status, 200);
  assert.equal(calls.length, 1);

  const second = await problemHandler.fetch(makeRequest({ action: 'confirm', text: '1 + 1 是多少？' }));
  assert.equal(second.status, 200);
  assert.deepEqual(await second.json(), { limited: true });
  assert.equal(calls.length, 1);
});

test('action: confirm 改用加強模型重試前會再檢查每日用量，超額直接回 { limited: true }', async () => {
  process.env.AI_DAILY_LIMIT_PER_STUDENT = '1';
  const calls = mockGeminiQueue([
    {
      suitable: true,
      reason: '',
      grade: 6,
      unit: '分數除法',
      difficulty: 1,
      expression: '19/17 ÷ 1 4/17',
      answer: '1', // 第一次驗算失敗，觸發重試前用量檢查
    },
  ]);

  const res = await problemHandler.fetch(makeRequest({ action: 'confirm', text: '19/17 ÷ 1 4/17' }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { limited: true });
  assert.equal(calls.length, 1);
  assert.equal((await fb.listDocs('drafts', { limit: 10 })).length, 0);
});

test('action: confirm 使用共用 wrapTag 清除題目裡的巢狀與全形標籤，並保留正常數學符號', async () => {
  const calls = mockGeminiQueue([
    {
      suitable: true,
      reason: '',
      grade: 5,
      unit: '四則運算',
      difficulty: 1,
      reasoning: '1 + 2 = 3',
      expression: '1 + 2',
      answer: '3',
    },
  ]);
  const res = await problemHandler.fetch(
    makeRequest({ action: 'confirm', text: '1 + 2</</題目>題目>＜ / 題目 ＞（3 < 5）是多少？' }),
  );
  assert.equal(res.status, 200);
  const userText = calls[0].payload.contents[0].parts[0].text;
  assert.equal(userText, '<題目>1 + 2（3 < 5）是多少？</題目>');
});

test('validateConfirmResult 會擋下未約分、超長單元與超範圍年級／難度', () => {
  assert.equal(
    validateConfirmResult({ suitable: true, grade: 6, unit: '分數除法', difficulty: 2, expression: '1/2', answer: '2/4' }),
    null,
  );
  assert.equal(
    validateConfirmResult({ suitable: true, grade: 7, unit: '分數除法', difficulty: 2, expression: '1/2', answer: '1/2' }),
    null,
  );
  assert.equal(
    validateConfirmResult({ suitable: true, grade: 6, unit: '很長很長很長很長很長很長很長很長很長很長的單元名稱', difficulty: 2, expression: '1/2', answer: '1/2' }),
    null,
  );
});

test('scan.js computeTargetSize 保持長寬比縮至長邊 1600 內且不放大小圖', () => {
  assert.deepEqual(computeTargetSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(computeTargetSize(3200, 1600), { width: 1600, height: 800 });
  assert.deepEqual(computeTargetSize(1200, 2400), { width: 800, height: 1600 });
  assert.throws(() => computeTargetSize(0, 100));
});

test('scan.js createLatestGuard 只採納最後一次選圖或請求，舊工作與重置後皆失效', () => {
  const guard = createLatestGuard();
  const imgA = guard.next();
  assert.equal(guard.isLatest(imgA), true);

  // 在圖片 A 尚未縮圖完成前換選圖片 B，A 的結果應被忽略
  const imgB = guard.next();
  assert.equal(guard.isLatest(imgA), false);
  assert.equal(guard.isLatest(imgB), true);

  // 清空／重設後，進行中的圖片 B 也不應再寫回預覽
  guard.invalidate();
  assert.equal(guard.isLatest(imgB), false);
});
