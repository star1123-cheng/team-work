// api/battle.js 與 api/_lib/computer-bank.js 的自動測試，執行：npm test
// 使用本機假資料庫與 tests/fixtures/computer-bank.json 測試題庫，不會連線 Firebase。
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

let battle;
let bankLib;

before(async () => {
  process.env.USE_FAKE_DB = '1';
  delete process.env.VERCEL;
  process.env.COMPUTER_BANK_FILE = fileURLToPath(new URL('./fixtures/computer-bank.json', import.meta.url));
  battle = (await import('../api/battle.js')).default;
  bankLib = await import('../api/_lib/computer-bank.js');
});

function call(body, { token = 'fake:99901', method = 'POST' } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return battle.fetch(
    new Request('http://localhost/api/battle', {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    }),
  );
}

test('沒有登入不能使用', async () => {
  const res = await call({ action: 'computerAttack' }, { token: null });
  assert.equal(res.status, 401);
});

test('只接受 POST，不認得的動作回 400', async () => {
  assert.equal((await call(null, { method: 'GET' })).status, 405);
  assert.equal((await call({ action: 'hack' })).status, 400);
});

test('題庫檢查：格式錯誤的題目會被略過', () => {
  const bank = bankLib.parseComputerBank([
    { questionId: 'a1', text: '題目', difficulty: 1, answer: '3' },
    { questionId: 'a1', text: '重複的編號', difficulty: 1, answer: '3' },
    { questionId: 'a2', text: '', difficulty: 1, answer: '3' },
    { questionId: 'a3', text: '題目', difficulty: '2', answer: '3' },
    { questionId: 'a 4', text: '題目', difficulty: 1, answer: '3' },
    { questionId: 'a5', text: '題目', difficulty: 3, answer: '1 1/2' },
  ]);
  assert.deepEqual(
    bank.map((q) => q.questionId),
    ['a1', 'a5'],
  );
  assert.throws(() => bankLib.parseComputerBank({}), /陣列/);
});

test('電腦出題：不含答案，只回傳 questionId、text、difficulty', async () => {
  const res = await call({ action: 'computerAttack', usedIds: [] });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(Object.keys(data).sort(), ['difficulty', 'questionId', 'text']);
  assert.ok(['cpu_t01', 'cpu_t02', 'cpu_t03'].includes(data.questionId));
});

test('電腦出題：不會出這一場用過的題目；全部用過就從頭再出', async () => {
  for (let i = 0; i < 20; i += 1) {
    const data = await (await call({ action: 'computerAttack', usedIds: ['cpu_t01', 'cpu_t02'] })).json();
    assert.equal(data.questionId, 'cpu_t03');
  }
  const all = await (await call({ action: 'computerAttack', usedIds: ['cpu_t01', 'cpu_t02', 'cpu_t03'] })).json();
  assert.ok(['cpu_t01', 'cpu_t02', 'cpu_t03'].includes(all.questionId));
  assert.equal((await call({ action: 'computerAttack', usedIds: 'cpu_t01' })).status, 400);
});

test('比對答案：數值相等就算對，用程式比對', async () => {
  const check = async (questionId, answer) => (await (await call({ action: 'answer', questionId, answer })).json()).correct;
  assert.equal(await check('cpu_t01', '7.2'), true);
  assert.equal(await check('cpu_t01', '７.２'), true);
  assert.equal(await check('cpu_t01', '72'), false);
  assert.equal(await check('cpu_t02', '1/4'), true);
  assert.equal(await check('cpu_t02', '2/8'), true);
  assert.equal(await check('cpu_t02', '0.25'), true);
  assert.equal(await check('cpu_t03', '7/4'), true);
  assert.equal(await check('cpu_t03', '1又3/4'), true);
  assert.equal(await check('cpu_t03', '不知道'), false);
});

test('比對答案：找不到題目、沒有答案、答案太長都會被擋下', async () => {
  assert.equal((await call({ action: 'answer', questionId: 'cpu_nope', answer: '1' })).status, 404);
  assert.equal((await call({ action: 'answer', questionId: 'cpu_bad_answer', answer: '1' })).status, 404);
  assert.equal((await call({ action: 'answer', questionId: 'cpu_t01', answer: '' })).status, 400);
  assert.equal((await call({ action: 'answer', questionId: 'cpu_t01', answer: '1'.repeat(31) })).status, 400);
});
