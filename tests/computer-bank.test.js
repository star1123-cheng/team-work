// api/_data/computer-bank.json 的自動測試，執行：npm test
// 檢查題目數量、欄位格式、難度分布（★／★★／★★★ 各 5 題）與答案驗算。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseAnswer, isSimplestForm, checkExpression } from '../api/_lib/answer.js';

const BANK_PATH = new URL('../api/_data/computer-bank.json', import.meta.url);

// 每一題對應的驗算算式，修改題庫時一併核對避免算錯
const EXPECTED_EXPRESSIONS = {
  cpu_01: '0.6 × 4',
  cpu_02: '1/4 + 1/2',
  cpu_03: '(35 + 15) × 4',
  cpu_04: '180 ÷ 3',
  cpu_05: '10 × 3.14',
  cpu_06: '5/6 - 1/4',
  cpu_07: '600 × 0.8',
  cpu_08: '12 × 7.5 ÷ 2',
  cpu_09: '3/4 ÷ 6',
  cpu_10: '135 ÷ 2.5',
  cpu_11: '2 1/2 - 3/4 + 1/2',
  cpu_12: '5 1/4 ÷ 3 1/2',
  cpu_13: '10 × 10 × 3.14 × 90 ÷ 360',
  cpu_14: '450 ÷ (16 - 1)',
  cpu_15: '240 × 15 ÷ 180',
};

test('電腦題庫共有 15 題，且難度 1、2、3 各有 5 題', async () => {
  const bank = JSON.parse(await readFile(BANK_PATH, 'utf8'));
  assert.equal(Array.isArray(bank), true);
  assert.equal(bank.length, 15);

  const ids = new Set();
  const counts = { 1: 0, 2: 0, 3: 0 };

  for (const item of bank) {
    assert.match(item.questionId, /^cpu_\d{2}$/);
    assert.equal(ids.has(item.questionId), false, `重複編號：${item.questionId}`);
    ids.add(item.questionId);

    assert.equal(typeof item.text, 'string');
    assert.ok(item.text.trim().length > 0, `題目文字不可為空：${item.questionId}`);
    assert.equal(Number.isInteger(item.grade) && item.grade >= 1 && item.grade <= 6, true, item.questionId);
    assert.equal(typeof item.unit, 'string');
    assert.ok(item.unit.trim().length > 0 && item.unit.trim().length <= 20, item.questionId);
    assert.ok([1, 2, 3].includes(item.difficulty), item.questionId);
    counts[item.difficulty] += 1;
  }

  assert.deepEqual(counts, { 1: 5, 2: 5, 3: 5 });
});

test('電腦題庫每一題的答案皆符合 7-3 格式、為最簡形式且算式驗算一致', async () => {
  const bank = JSON.parse(await readFile(BANK_PATH, 'utf8'));

  for (const item of bank) {
    assert.equal(typeof item.answer, 'string', item.questionId);
    assert.notEqual(parseAnswer(item.answer), null, `答案格式無法解析：${item.questionId} (${item.answer})`);
    assert.equal(isSimplestForm(item.answer), true, `答案不是最簡形式：${item.questionId} (${item.answer})`);

    const expr = EXPECTED_EXPRESSIONS[item.questionId];
    assert.ok(expr, `缺少驗算算式對照：${item.questionId}`);
    assert.equal(
      checkExpression(expr, item.answer),
      true,
      `算式與答案不一致：${item.questionId} (${expr} !== ${item.answer})`,
    );
  }
});
