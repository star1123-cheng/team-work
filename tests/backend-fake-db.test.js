// 後端共用程式在「本機假資料庫模式」下的自動測試，執行：npm test
// 不會連線 Firebase 或 Gemini。
import { test, before } from 'node:test';
import assert from 'node:assert/strict';

let fb;
let usage;
let health;

before(async () => {
  process.env.USE_FAKE_DB = '1';
  delete process.env.VERCEL;
  process.env.AI_DAILY_LIMIT_PER_STUDENT = '3';
  fb = await import('../api/_lib/firebase.js');
  usage = await import('../api/_lib/usage.js');
  health = (await import('../api/health.js')).default;
});

const requestWith = (token) =>
  new Request('http://localhost/api/x', { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {} });

test('假資料庫模式：驗證 fake:代號 憑證', async () => {
  assert.equal(fb.FAKE_DB, true);
  assert.deepEqual(await fb.verifyUser(requestWith('fake:99901')), {
    uid: 'fake-99901',
    studentCode: '99901',
    classId: '999',
  });
  await assert.rejects(fb.verifyUser(requestWith()), { status: 401 });
  await assert.rejects(fb.verifyUser(requestWith('fake:abc')), { status: 401 });
});

test('假資料庫模式：新增、讀取、更新、查詢、刪除', async () => {
  fb.resetFakeDb();
  const id = await fb.addDoc('drafts', { ownerUid: 'fake-99901', text: '題目', createdAt: fb.SERVER_TIME });
  const draft = await fb.getDoc('drafts', id);
  assert.equal(draft.text, '題目');
  assert.match(draft.createdAt, /^\d{4}-\d{2}-\d{2}T/);

  await fb.updateDoc('drafts', id, { tutorSolved: true });
  assert.equal((await fb.getDoc('drafts', id)).tutorSolved, true);
  await assert.rejects(fb.updateDoc('drafts', 'not_exist', { a: 1 }), { status: 404 });

  assert.equal((await fb.listDocs('drafts', { where: { ownerUid: 'fake-99901' }, limit: 10 })).length, 1);
  assert.equal((await fb.listDocs('drafts', { where: { ownerUid: 'someone' }, limit: 10 })).length, 0);
  await assert.rejects(fb.listDocs('drafts', {}), /limit/);

  await fb.runBatch([
    { type: 'set', collection: 'questions', id: 'q1', data: { ownerUid: 'fake-99901' } },
    { type: 'set', collection: 'answers', id: 'q1', data: { answer: '1/4' } },
    { type: 'delete', collection: 'drafts', id },
  ]);
  assert.equal(await fb.getDoc('drafts', id), null);
  assert.equal((await fb.getDoc('answers', 'q1')).answer, '1/4');
});

test('交易：先讀後寫、同時很多個也不會算錯、失敗時全部不寫', async () => {
  fb.resetFakeDb();
  await fb.setDoc('drafts', 'd1', { judgeAttempts: 0 });

  // 同時 10 個交易各加 1，結果一定是 10
  const addOne = () =>
    fb.runTransaction(async (tx) => {
      const draft = await tx.get('drafts', 'd1');
      tx.update('drafts', 'd1', { judgeAttempts: draft.judgeAttempts + 1 });
      return draft.judgeAttempts + 1;
    });
  const results = await Promise.all(Array.from({ length: 10 }, addOne));
  assert.deepEqual(results.sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal((await fb.getDoc('drafts', 'd1')).judgeAttempts, 10);

  // 其中一個寫入失敗（更新不存在的文件）時，前面的寫入也不會生效
  await assert.rejects(
    fb.runTransaction(async (tx) => {
      tx.set('questions', 'q1', { text: '題目' });
      tx.update('drafts', 'nope', { judgeAttempts: 1 });
    }),
    { status: 404 },
  );
  assert.equal(await fb.getDoc('questions', 'q1'), null);

  // 函式自己丟出錯誤時也不寫
  await assert.rejects(
    fb.runTransaction(async (tx) => {
      tx.delete('drafts', 'd1');
      throw new Error('中途放棄');
    }),
    /中途放棄/,
  );
  assert.notEqual(await fb.getDoc('drafts', 'd1'), null);

  // 和 Firestore 一樣，tx.get 要寫在寫入前面
  await assert.rejects(
    fb.runTransaction(async (tx) => {
      tx.set('drafts', 'd2', {});
      await tx.get('drafts', 'd1');
    }),
    /tx\.get 要寫在所有寫入前面/,
  );
  assert.equal(await fb.getDoc('drafts', 'd2'), null);

  // 失敗的交易不會卡住後面的交易
  assert.equal(await addOne(), 11);
});

test('交易：寫入前會依前面的寫入推算文件在不在；失敗時不動到其他資料', async () => {
  fb.resetFakeDb();
  await fb.setDoc('usage', 'u1', { count: 1 });

  // 同一個交易裡先 set 再 update：可以
  await fb.runTransaction(async (tx) => {
    tx.set('drafts', 'd3', { judgeAttempts: 0 });
    tx.update('drafts', 'd3', { judgeAttempts: 1 });
  });
  assert.deepEqual(await fb.getDoc('drafts', 'd3'), { judgeAttempts: 1 });

  // 先 delete 再 update：update 的文件已經不在，整個交易都不寫
  await assert.rejects(
    fb.runTransaction(async (tx) => {
      tx.set('questions', 'q2', { text: '題目' });
      tx.delete('drafts', 'd3');
      tx.update('drafts', 'd3', { judgeAttempts: 2 });
    }),
    { status: 404 },
  );
  assert.equal(await fb.getDoc('questions', 'q2'), null);
  assert.deepEqual(await fb.getDoc('drafts', 'd3'), { judgeAttempts: 1 });

  // 交易失敗時只是不寫，不會把整個假資料庫還原，其他資料（例如 AI 用量）都還在
  await Promise.all([
    assert.rejects(
      fb.runTransaction(async (tx) => {
        tx.update('drafts', 'nope', { judgeAttempts: 1 });
      }),
      { status: 404 },
    ),
    fb.incrementWithLimit('usage', 'u1', 'count', 10),
  ]);
  assert.deepEqual(await fb.getDoc('usage', 'u1'), { count: 2 });
});

test('不認得的集合名稱、奇怪的文件編號會被擋下', async () => {
  await assert.rejects(fb.getDoc('secrets', 'a'), /不認得的集合名稱/);
  await assert.rejects(fb.getDoc('drafts', '../users/x'), { status: 400 });
});

test('私密金鑰的 \\n 會還原成換行', () => {
  assert.equal(fb.normalizePrivateKey('a\\nb\\nc'), 'a\nb\nc');
});

test('每日 AI 次數：到上限就停止，隔天重新計算', async () => {
  fb.resetFakeDb();
  const day1 = new Date('2026-11-29T15:00:00Z'); // 台灣時間 11/29 23:00
  const day2 = new Date('2026-11-29T16:00:00Z'); // 台灣時間 11/30 00:00
  assert.equal(usage.taipeiDateKey(day1), '20261129');
  assert.equal(usage.taipeiDateKey(day2), '20261130');

  const results = [];
  for (let i = 0; i < 4; i += 1) results.push(await usage.useAiQuota('fake-99901', day1));
  assert.deepEqual(
    results.map((r) => r.limited),
    [false, false, false, true],
  );
  assert.equal((await usage.useAiQuota('fake-99901', day2)).limited, false);
  assert.equal((await usage.useAiQuota('fake-99902', day1)).limited, false);
});

test('健康檢查只回傳 true／false，不回傳任何值', async () => {
  process.env.GEMINI_API_KEY = 'test-value-should-not-appear';
  const res = await health.fetch(new Request('http://localhost/api/health'));
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.equal(text.includes('test-value-should-not-appear'), false);
  const data = JSON.parse(text);
  assert.equal(data.env.GEMINI_API_KEY, true);
  assert.equal(data.fakeDb, true);

  const post = await health.fetch(new Request('http://localhost/api/health', { method: 'POST' }));
  assert.equal(post.status, 405);
});
