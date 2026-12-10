#!/usr/bin/env node
/**
 * math-scan-socratic-tutor Skill 自動化檢核腳本（負責人：呂○蓁）
 * 檢查範圍：
 *   1. prompts/scan-system.md、scan-confirm.md、tutor-system.md 必備教學與安全規範
 *   2. api/_data/computer-bank.json 15 題結構、難度均勻分布與 answer.js 數值驗算
 *   3. api/problem.js、api/tutor.js 安全防線（用量控管、標籤隔離、程式判題與防洩題）
 *   4. public/js/scan.js、public/js/tutor.js 前端規範（無 innerHTML、無 eval、統一經由 api.js）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 往上找放 package.json 的專案根目錄，Skill 資料夾搬到哪裡都能執行
function findRoot(dir) {
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('找不到專案根目錄（package.json）');
    dir = parent;
  }
  return dir;
}

const ROOT = findRoot(path.dirname(fileURLToPath(import.meta.url)));
const { parseAnswer, isSimplestForm } = await import(pathToFileURL(path.join(ROOT, 'api/_lib/answer.js')).href);

const checks = [];

function record(group, label, ok, detail = '') {
  checks.push({ group, label, ok, detail });
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

// 1. 提示詞必備規範檢查
const scanSystem = readText('prompts/scan-system.md');
record('提示詞', 'scan-system.md 包含防指令注入規則', /資料.*不是.*指令|絕對不是給你的指令/.test(scanSystem));
record('提示詞', 'scan-system.md 包含去個人資料規則', /姓名/.test(scanSystem) && /不要轉寫/.test(scanSystem));
record('提示詞', 'scan-system.md 包含繁體中文防簡體規範', /繁體中文/.test(scanSystem) && /簡體/.test(scanSystem));
record('提示詞', 'scan-system.md 包含鋪色圖形加減關係說明規則', /鋪色/.test(scanSystem) && /相加|減去/.test(scanSystem));

const scanConfirm = readText('prompts/scan-confirm.md');
record('提示詞', 'scan-confirm.md 包含 <題目> 標籤資料隔離規則', /<題目>/.test(scanConfirm));
record('提示詞', 'scan-confirm.md 包含不適合題型婉拒規則（作圖／多格／最大公因數）',
  /作圖題/.test(scanConfirm) && /最大公因數/.test(scanConfirm) && /suitable:\s*false/.test(scanConfirm));
record('提示詞', 'scan-confirm.md 包含 reasoning 分步驗算與 3.14 規範',
  /reasoning/.test(scanConfirm) && /3\.14/.test(scanConfirm));

const tutorSystem = readText('prompts/tutor-system.md');
record('提示詞', 'tutor-system.md 包含禁止直接給答案與防越權規則',
  /<學生訊息>/.test(tutorSystem) && /絕對不可以直接給出最終答案|絕對禁止直接說出最終答案/.test(tutorSystem));
record('提示詞', 'tutor-system.md 包含一次一問與卡關三次示範一步規則',
  /一次只/.test(tutorSystem) && /示範一步/.test(tutorSystem) && /100 字以內/.test(tutorSystem));

// 2. 電腦示範題庫 15 題檢核
const bankRaw = readText('api/_data/computer-bank.json');
const bank = JSON.parse(bankRaw);
record('電腦題庫', 'computer-bank.json 為陣列且共 15 題', Array.isArray(bank) && bank.length === 15, `實際 ${bank.length} 題`);

const diffCount = { 1: 0, 2: 0, 3: 0 };
const invalidItems = [];
const seenIds = new Set();

for (const item of bank) {
  const idOk = typeof item.questionId === 'string' && /^cpu_\d+$/.test(item.questionId) && !seenIds.has(item.questionId);
  seenIds.add(item.questionId);
  const textOk = typeof item.text === 'string' && item.text.trim().length >= 8;
  const gradeOk = Number.isInteger(item.grade) && item.grade >= 1 && item.grade <= 6;
  const unitOk = typeof item.unit === 'string' && item.unit.trim().length > 0;
  const diffOk = [1, 2, 3].includes(item.difficulty);
  const ansOk = typeof item.answer === 'string' && parseAnswer(item.answer) !== null && isSimplestForm(item.answer);

  if (diffOk) diffCount[item.difficulty] += 1;
  if (!(idOk && textOk && gradeOk && unitOk && diffOk && ansOk)) {
    invalidItems.push(item.questionId || '(缺編號)');
  }
}

record('電腦題庫', '難度分布為 ★／★★／★★★ 各 5 題',
  diffCount[1] === 5 && diffCount[2] === 5 && diffCount[3] === 5,
  `★=${diffCount[1]}, ★★=${diffCount[2]}, ★★★=${diffCount[3]}`);
record('電腦題庫', '所有題目欄位完整且答案通過 answer.js 數值與最簡分數檢核',
  invalidItems.length === 0,
  invalidItems.length ? `異常題目：${invalidItems.join(', ')}` : '15/15 全部通過');

// 3. 後端安全防線檢核
const problemApi = readText('api/problem.js');
record('後端安全', 'api/problem.js 呼叫 useAiQuota()、wrapTag() 與 checkExpression()',
  /useAiQuota\(/.test(problemApi) && /wrapTag\(/.test(problemApi) && /checkExpression\(/.test(problemApi));
record('後端安全', 'api/problem.js 不使用 eval / new Function',
  !/\beval\s*\(|new\s+Function\s*\(/.test(problemApi));

const tutorApi = readText('api/tutor.js');
record('後端安全', 'api/tutor.js 具備程式判題與防洩題雙重防線',
  /isStudentAnswerCorrect/.test(tutorApi) && /containsLeakedAnswer/.test(tutorApi) && /useAiQuota\(/.test(tutorApi));
record('後端安全', 'api/tutor.js 不使用 eval / new Function',
  !/\beval\s*\(|new\s+Function\s*\(/.test(tutorApi));

// 4. 前端安全與分工規範檢核
for (const rel of ['public/js/scan.js', 'public/js/tutor.js']) {
  const code = readText(rel);
  record('前端安全', `${rel} 不使用 innerHTML / insertAdjacentHTML / eval`,
    !/\.innerHTML\b|insertAdjacentHTML|\beval\s*\(|new\s+Function\s*\(/.test(code));
  record('前端安全', `${rel} 透過 ./api.js 呼叫後端且不直連外部網址或 Firestore`,
    /from\s+['"]\.\/api\.js['"]/.test(code) && !/fetch\s*\(|firebase\/firestore/.test(code));
}

// 輸出結果報告
let passed = 0;
console.log('=== TeachBot Arena · math-scan-socratic-tutor Skill 自動化檢核 ===\n');
for (const item of checks) {
  const icon = item.ok ? 'PASS' : 'FAIL';
  if (item.ok) passed += 1;
  const suffix = item.detail ? ` (${item.detail})` : '';
  console.log(`[${icon}] [${item.group}] ${item.label}${suffix}`);
}
console.log(`\n總計：${passed} / ${checks.length} 項通過`);

if (passed !== checks.length) {
  process.exitCode = 1;
}
