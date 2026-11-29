// api/_lib/answer.js 的自動測試，執行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAnswer,
  compareAnswer,
  evaluateExpression,
  checkExpression,
  formatRational,
  isSimplestForm,
} from '../api/_lib/answer.js';

const value = (r) => (r ? formatRational(r) : null);

test('解析 7-3 的四種答案格式', () => {
  assert.equal(value(parseAnswer('12')), '12');
  assert.equal(value(parseAnswer('0.25')), '1/4');
  assert.equal(value(parseAnswer('3/4')), '3/4');
  assert.equal(value(parseAnswer('1 1/2')), '3/2');
});

test('解析各種寫法：全形、又、空白、負數', () => {
  assert.equal(value(parseAnswer('１／２')), '1/2');
  assert.equal(value(parseAnswer('1又1/2')), '3/2');
  assert.equal(value(parseAnswer(' 3 / 4 ')), '3/4');
  assert.equal(value(parseAnswer('.5')), '1/2');
  assert.equal(value(parseAnswer('-2')), '-2');
  assert.equal(value(parseAnswer('-1 1/2')), '-3/2');
});

test('看不懂的答案回傳 null', () => {
  for (const bad of ['', 'abc', '1/0', '1 1/0', '1/2/3', '2..5', '1.2.3', '3 公升', '9'.repeat(30)]) {
    assert.equal(parseAnswer(bad), null, bad);
  }
});

test('數值相等就算對：1/2、2/4、0.5', () => {
  assert.equal(compareAnswer('2/4', '1/2'), true);
  assert.equal(compareAnswer('0.5', '1/2'), true);
  assert.equal(compareAnswer('1 1/2', '1.5'), true);
  assert.equal(compareAnswer('3/2', '1 1/2'), true);
  assert.equal(compareAnswer('1/3', '0.33'), false);
  assert.equal(compareAnswer('', '1/2'), false);
});

test('要求最簡分數時，未約分算錯', () => {
  assert.equal(compareAnswer('2/4', '1/2', { requireSimplest: true }), false);
  assert.equal(compareAnswer('1/2', '1/2', { requireSimplest: true }), true);
  assert.equal(compareAnswer('0.5', '1/2', { requireSimplest: true }), true);
  assert.equal(isSimplestForm('1 2/4'), false);
});

test('算式計算：四則運算、括號、先乘除後加減', () => {
  assert.equal(value(evaluateExpression('3/4 ÷ 3')), '1/4');
  assert.equal(value(evaluateExpression('2.4 ÷ 3')), '4/5');
  assert.equal(value(evaluateExpression('1 1/2 - 3/4')), '3/4');
  assert.equal(value(evaluateExpression('(1/2 + 1/3) × 6')), '5');
  assert.equal(value(evaluateExpression('2 + 3 × 4')), '14');
  assert.equal(value(evaluateExpression('2 1/2 ÷ 5/6')), '3');
  assert.equal(value(evaluateExpression('0.1 + 0.2')), '3/10');
  assert.equal(value(evaluateExpression('0.6 * 0.4')), '6/25');
  assert.equal(value(evaluateExpression('-2 × 3')), '-6');
  assert.equal(value(evaluateExpression('3/4 ÷ 3 =')), '1/4');
});

test('「整數/整數」當作一個分數，比 ÷ 優先', () => {
  assert.equal(value(evaluateExpression('1 ÷ 3/4')), '4/3');
  assert.equal(value(evaluateExpression('(1 + 2) / 3')), '1');
  assert.equal(value(evaluateExpression('4.5 / 0.9')), '5');
});

test('錯誤的算式要丟出錯誤，而不是亂算', () => {
  for (const bad of ['', '1 +', '(1 + 2', '1 2', '2 ÷ 0', '3/0', 'alert(1)', 'process.exit()', '1 + x']) {
    assert.throws(() => evaluateExpression(bad), undefined, bad);
  }
});

test('驗算：算式和答案是否一致', () => {
  assert.equal(checkExpression('3/4 ÷ 3', '1/4'), true);
  assert.equal(checkExpression('3/4 ÷ 3', '1'), false);
  assert.equal(checkExpression('看不懂', '1'), false);
  assert.equal(checkExpression('1 + 1', '看不懂'), false);
});
