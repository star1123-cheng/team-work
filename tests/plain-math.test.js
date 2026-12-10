// api/_lib/plain-math.js 的自動測試，執行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPlainMath } from '../api/_lib/plain-math.js';
import { containsLeakedAnswer } from '../api/tutor.js';

test('toPlainMath：正式網站實際出現的回覆，分數轉成 3/5', () => {
  assert.equal(
    toPlainMath('拿出來後有「$\\frac{3}{5}$ 根是乾的」，那濕掉的部分占這根棍子的幾分之幾呢？'),
    '拿出來後有「3/5 根是乾的」，那濕掉的部分占這根棍子的幾分之幾呢？',
  );
});

test('toPlainMath：各種包裝符號與分數寫法', () => {
  assert.equal(toPlainMath('$$\\dfrac{1}{4}$$'), '1/4');
  assert.equal(toPlainMath('\\(\\tfrac{2}{3}\\)'), '2/3');
  assert.equal(toPlainMath('\\[ \\frac{5}{6} \\]'), '5/6');
  assert.equal(toPlainMath('$\\frac35$'), '3/5');
  assert.equal(toPlainMath('沒有包起來的 \\frac{7}{8} 也要轉'), '沒有包起來的 7/8 也要轉');
});

test('toPlainMath：帶分數、算式分子與巢狀分數', () => {
  assert.equal(toPlainMath('$2\\frac{4}{5}$'), '2 4/5');
  assert.equal(toPlainMath('$1 \\frac{1}{2}$'), '1 1/2');
  assert.equal(toPlainMath('$\\frac{3+1}{5}$'), '(3+1)/5');
  assert.equal(toPlainMath('$\\frac{\\frac{1}{2}}{3}$'), '(1/2)/3');
});

test('toPlainMath：分子分母頭尾是括號但不是同一組時，外面要再加括號', () => {
  // 呂○蓁審查 #49 時發現：以前會轉成 (1+2)+(3+4)/5，意思變成只有 (3+4) 除以 5
  assert.equal(toPlainMath('$\\frac{(1+2)+(3+4)}{5}$'), '((1+2)+(3+4))/5');
  assert.equal(toPlainMath('$\\frac{5}{(1+2)(3+4)}$'), '5/((1+2)(3+4))');
  assert.equal(toPlainMath('$\\frac{(1+2)\\times(3+4)}{7}$'), '((1+2)×(3+4))/7');
  // 本來就被同一組括號包住：不重複加
  assert.equal(toPlainMath('$\\frac{(1+2)}{3}$'), '(1+2)/3');
  assert.equal(toPlainMath('$\\frac{((1+2)+3)}{4}$'), '((1+2)+3)/4');
  // 括號不成對：當成算式加括號
  assert.equal(toPlainMath('$\\frac{(1+2))+(3}{4}$'), '((1+2))+(3)/4');
});

test('toPlainMath：運算符號、單位與度數', () => {
  assert.equal(toPlainMath('$\\frac{3}{4} \\div 3 = \\frac{3}{4} \\times \\frac{1}{3}$'), '3/4 ÷ 3 = 3/4 × 1/3');
  assert.equal(toPlainMath('$3\\times4$'), '3×4');
  assert.equal(toPlainMath('$2 \\cdot 5$'), '2 × 5');
  assert.equal(toPlainMath('$40 \\text{公分}$'), '40 公分');
  assert.equal(toPlainMath('$90^{\\circ}$ 和 $45^\\circ$'), '90° 和 45°');
  assert.equal(toPlainMath('$75\\%$'), '75%');
  assert.equal(toPlainMath('$\\left(1 + 2\\right) \\le 3$'), '(1 + 2) ≤ 3');
  assert.equal(toPlainMath('$3.14 \\times r$'), '3.14 × r');
});

test('toPlainMath：Markdown 粗體只留文字', () => {
  assert.equal(toPlainMath('先想想**除以分數**要怎麼算'), '先想想除以分數要怎麼算');
});

test('toPlainMath：一般文字保持原樣', () => {
  const plain = '把 3/4 公升平分給 3 人，每人 1~2 杯，{不是數學}。';
  assert.equal(toPlainMath(plain), plain);
  assert.equal(toPlainMath('花了 $100 和 $200 元'), '花了 $100 和 $200 元');
  assert.equal(toPlainMath(''), '');
  assert.equal(toPlainMath(null), '');
  assert.equal(toPlainMath(undefined), '');
});

test('toPlainMath：轉換後，答案洩漏檢查抓得到 LaTeX 寫法的答案', () => {
  // 轉換前：LaTeX 寫法會躲過 containsLeakedAnswer
  assert.equal(containsLeakedAnswer('答案是 $\\frac{1}{8}$ 喔', '1/8'), false);
  // 轉換後就抓得到
  assert.equal(containsLeakedAnswer(toPlainMath('答案是 $\\frac{1}{8}$ 喔'), '1/8'), true);
  assert.equal(containsLeakedAnswer(toPlainMath('答案是 $2\\frac{4}{5}$'), '2 4/5'), true);
});

test('plainChallenge：笨笨的解法用 LaTeX 寫時，轉成純文字後能通過程式檢查', async () => {
  const { plainChallenge, challengeProblem } = await import('../api/dumbbot.js');
  const latex = {
    correctSolution: '$\\frac{3}{4} \\div 3 = \\frac{3}{4} \\times \\frac{1}{3} = \\frac{1}{4}$，每人分到 $\\frac{1}{4}$ 公升。',
    wrongSolution: '$\\frac{3}{4} \\div 3 = \\frac{3}{4} \\times 3 = \\frac{9}{4}$，每人分到 $\\frac{9}{4}$ 公升。',
    misconception: '把除以整數當成乘以那個整數',
    correctFinalAnswer: '\\frac{1}{4}',
    wrongFinalAnswer: '$\\frac{9}{4}$',
  };
  // 沒轉換：終值看不懂，會被退回重寫
  assert.notEqual(challengeProblem(latex, '1/4'), null);
  const plain = plainChallenge(latex);
  assert.equal(plain.correctSolution, '3/4 ÷ 3 = 3/4 × 1/3 = 1/4，每人分到 1/4 公升。');
  assert.equal(plain.correctFinalAnswer, '1/4');
  assert.equal(challengeProblem(plain, '1/4'), null);
  // 不是物件或欄位不是字串時保持原樣
  assert.equal(plainChallenge(null), null);
  assert.equal(plainChallenge({ correctSolution: 3 }).correctSolution, 3);
});
