// public/js/api.js 在「假資料模式」下的自動測試，執行：npm test
// 在 Node.js 裡沒有網址列，api.js 會自動進入假資料模式，不會連網路。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ApiError, MOCK_MODE } from '../public/js/api.js';

test('沒有瀏覽器時自動使用假資料模式', async () => {
  assert.equal(MOCK_MODE, true);
  assert.equal(await api.getMode(), 'mock');
});

test('登入：代號格式檢查與回傳使用者資料', async () => {
  await assert.rejects(api.login('123', ''), ApiError);
  const user = await api.login('99901', '');
  assert.equal(user.studentCode, '99901');
  assert.equal(user.classId, '999');
  assert.ok(user.robotName);
});

test('① 掃描與確認題目', async () => {
  await assert.rejects(api.scan('not-an-image'), ApiError);
  assert.ok((await api.scan('data:image/jpeg;base64,AAAA')).text);
  assert.ok((await api.confirmProblem('3/4 ÷ 3')).draftId);
  assert.equal((await api.confirmProblem('今天天氣很好')).rejected, true);
});

test('② 引導機器人：答對時 solved 為 true', async () => {
  assert.equal((await api.tutor('draft_mock_01', '我不會')).solved, false);
  assert.equal((await api.tutor('draft_mock_01', '2/8')).solved, true);
});

test('③ 笨笨機器人：挑戰與評判', async () => {
  const challenge = await api.dumbbotChallenge('draft_mock_01');
  assert.ok(challenge.options.A && challenge.options.B);
  assert.equal((await api.dumbbotJudge('draft_mock_01', 'b', '分子分母不能同時除以 3')).pass, true);
  assert.equal((await api.dumbbotJudge('draft_mock_01', 'A', '分子分母不能同時除以 3')).pass, false);
  await assert.rejects(api.dumbbotJudge('draft_mock_01', 'C', '說明'), ApiError);
});

test('④ 我的題庫不含答案', async () => {
  const list = await api.listMyQuestions();
  assert.ok(list.length > 0);
  for (const q of list) {
    assert.ok(q.questionId && q.text);
    assert.equal('answer' in q, false);
  }
});

test('⑤ 電腦出題不重複、比對答案', async () => {
  const first = await api.computerAttack([]);
  assert.equal('answer' in first, false);
  const second = await api.computerAttack([first.questionId]);
  assert.notEqual(second.questionId, first.questionId);
  assert.equal((await api.checkAnswer('cpu_mock_01', '2.4')).correct, true);
  assert.equal((await api.checkAnswer('cpu_mock_01', '12/5')).correct, true);
  assert.equal((await api.checkAnswer('cpu_mock_01', '2')).correct, false);
});
