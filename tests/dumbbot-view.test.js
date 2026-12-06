// public/js/dumbbot.js（笨笨挑戰畫面）的自動測試，執行：npm test
// 只測不需要瀏覽器的檢查函式；畫面本身請用 ?mock=1 的假資料模式在瀏覽器試玩。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkJudgeInput, attemptsText, MAX_ATTEMPTS, MAX_EXPLANATION_LENGTH } from '../public/js/dumbbot.js';

test('次數與字數上限和後端 api/dumbbot.js 一致（README：最多三次、說明 300 字）', () => {
  assert.equal(MAX_ATTEMPTS, 3);
  assert.equal(MAX_EXPLANATION_LENGTH, 300);
});

test('送出前檢查：要選 A 或 B、要寫說明、不能太長', () => {
  assert.match(checkJudgeInput('', '分子分母不能同除'), /選出/);
  assert.match(checkJudgeInput('C', '分子分母不能同除'), /選出/);
  assert.match(checkJudgeInput('a', '分子分母不能同除'), /選出/); // 前端的值固定是大寫
  assert.match(checkJudgeInput('A', '   '), /哪裡做錯/);
  assert.match(checkJudgeInput('B', undefined), /哪裡做錯/);
  assert.match(checkJudgeInput('A', '長'.repeat(MAX_EXPLANATION_LENGTH + 1)), /太長/);
  assert.equal(checkJudgeInput('A', '長'.repeat(MAX_EXPLANATION_LENGTH)), '');
  assert.equal(checkJudgeInput('B', '  除以 3 要乘以 1/3  '), '');
});

test('剩餘次數的提示文字', () => {
  assert.equal(attemptsText(0), '每一輪有 3 次說明機會。');
  assert.equal(attemptsText(1), '這一輪還有 2 次機會。');
  assert.equal(attemptsText(2), '這一輪還有 1 次機會。');
  assert.match(attemptsText(3), /再挑戰一次/);
  assert.match(attemptsText(5), /再挑戰一次/);
});
