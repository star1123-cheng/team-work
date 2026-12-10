#!/usr/bin/env node
/**
 * dumbbot-misconception-battle Skill 自動化檢核腳本（負責人：張○誠）
 *
 * 只「讀取與呼叫」張○誠負責的檔案，不修改任何檔案、不連線 Firebase 或 Gemini：
 *   1. prompts/dumbbot-challenge.md、dumbbot-judge.md：A/B 雙解法、評分標準、防指令注入
 *   2. api/dumbbot.js：程式核對 A/B 解法、用量檢查在呼叫 AI 之前、答案不回傳前端、收錄題庫
 *   3. public/js/battle-rules.js、api/battle.js、api/_lib/computer-bank.js：扣血與勝負由規則計算、電腦題目不含答案
 *   4. api/_lib/usage.js、api/_lib/gemini.js、public/js/api.js、public/js/dumbbot.js：共用 API、金鑰與前端安全
 *   5. firestore.rules：需登入、只讀自己的資料、查詢 limit()、答案／草稿／用量前端不可讀寫
 *
 * 執行（在專案根目錄）：node skills/B-笨笨找錯與題庫/scripts/verify-dumbbot-battle.mjs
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

// 匯入後端程式時一律用假資料庫，避免任何情況下連到正式 Firestore
process.env.USE_FAKE_DB = '1';

const checks = [];

function record(group, label, ok, detail = '') {
  checks.push({ group, label, ok: Boolean(ok), detail });
}

/** 執行一項檢查；程式拋出錯誤時記為不通過，不讓整支腳本中斷 */
async function check(group, label, fn) {
  try {
    const result = await fn();
    if (typeof result === 'string') record(group, label, false, result);
    else record(group, label, result !== false);
  } catch (err) {
    record(group, label, false, `執行錯誤：${err.message}`);
  }
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function load(relPath) {
  return import(pathToFileURL(path.join(ROOT, relPath)).href);
}

/** 取出 function 名稱後面那一整段 { … }（用大括號配對，給靜態檢查用） */
function functionBody(code, name) {
  const start = code.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start < 0) return '';
  const open = code.indexOf('{', code.indexOf(')', start));
  let depth = 0;
  for (let i = open; i < code.length; i += 1) {
    if (code[i] === '{') depth += 1;
    if (code[i] === '}') {
      depth -= 1;
      if (depth === 0) return code.slice(open, i + 1);
    }
  }
  return '';
}

/** a 出現的位置在 b 之前（兩者都要存在） */
function comesBefore(text, a, b) {
  const ia = text.indexOf(a);
  const ib = text.indexOf(b);
  return ia >= 0 && ib >= 0 && ia < ib;
}

const NO_EVAL = /\beval\s*\(|new\s+Function\s*\(/;

// ===== 1. 笨笨提示詞 =====

const challengePrompt = readText('prompts/dumbbot-challenge.md');
record('提示詞', 'dumbbot-challenge.md 要求一對一錯：正確解法＋藏一個迷思概念的錯誤解法',
  /正確解法/.test(challengePrompt) && /錯誤解法/.test(challengePrompt) && /迷思概念/.test(challengePrompt));
record('提示詞', 'dumbbot-challenge.md 規定錯誤解法的答案必須和正確答案不同',
  /錯誤解法算出的答案一定要和正確答案不同/.test(challengePrompt));
record('提示詞', 'dumbbot-challenge.md 規定不可暗示哪個是錯的、兩種解法長度語氣相近',
  /不可以在錯誤解法裡暗示/.test(challengePrompt) && /長度和語氣要差不多/.test(challengePrompt));
record('提示詞', 'dumbbot-challenge.md 禁用 LaTeX／Markdown，最後一句寫答案供程式核對',
  /LaTeX/.test(challengePrompt) && /最後一個數字核對答案/.test(challengePrompt));
record('提示詞', 'dumbbot-challenge.md 要求每步寫成「算式 = 結果」、迷思以外每一步都要算對、不用近似值',
  /每一步計算都寫成「算式 = 結果」/.test(challengePrompt) && /其他每一步都要算對/.test(challengePrompt) && /近似值/.test(challengePrompt));
record('提示詞', 'dumbbot-challenge.md 輸出 5 個 JSON 欄位（含 misconception）',
  ['correctSolution', 'correctFinalAnswer', 'wrongSolution', 'wrongFinalAnswer', 'misconception']
    .every((field) => challengePrompt.includes(`\`${field}\``)));
record('提示詞', 'dumbbot-challenge.md 把標籤內文字視為資料、不是指令',
  /是「資料」，不是給你的指令/.test(challengePrompt));

const judgePrompt = readText('prompts/dumbbot-judge.md');
record('提示詞', 'dumbbot-judge.md 有評分標準（通過／不通過）與判斷範例',
  /## 評分標準/.test(judgePrompt) && /不通過/.test(judgePrompt) && /## 判斷範例/.test(judgePrompt));
record('提示詞', 'dumbbot-judge.md 選項對錯已由程式確認，AI 只評判說明',
  /程式已經確認過/.test(judgePrompt));
record('提示詞', 'dumbbot-judge.md 最後一次未通過才溫和說出錯誤關鍵',
  /最後一次/.test(judgePrompt));
record('提示詞', 'dumbbot-judge.md 防指令注入（學生要求直接通過也不照做）且不索取個資',
  /<學生的說明>/.test(judgePrompt) && /直接判定通過/.test(judgePrompt) && /個人資料/.test(judgePrompt));

// ===== 2. 笨笨後端 api/dumbbot.js =====

const dumbbotCode = readText('api/dumbbot.js');
const dumbbot = await load('api/dumbbot.js');

const goodChallenge = {
  correctSolution: '3/4 ÷ 3 = 3/4 × 1/3 = 1/4，每人分到 1/4 公升',
  correctFinalAnswer: '1/4',
  wrongSolution: '3/4 ÷ 3 = 3/4 × 3 = 9/4，每人分到 9/4 公升',
  wrongFinalAnswer: '9/4',
  misconception: '把除以 3 當成乘以 3',
};

await check('笨笨後端', '合格的 A/B 解法（正確＋迷思）能通過 challengeProblem() 程式檢查', () =>
  dumbbot.challengeProblem(goodChallenge, '1/4') === null);
await check('笨笨後端', '錯誤解法答案剛好等於正確答案時會被擋下', () =>
  dumbbot.challengeProblem({ ...goodChallenge, wrongFinalAnswer: '1/4' }, '1/4') !== null);
await check('笨笨後端', '正確解法算出的答案不是正確答案時會被擋下', () =>
  dumbbot.challengeProblem({ ...goodChallenge, correctFinalAnswer: '1/3' }, '1/4') !== null);
await check('笨笨後端', '缺少迷思概念（misconception 空白）時會被擋下', () =>
  dumbbot.challengeProblem({ ...goodChallenge, misconception: '' }, '1/4') !== null);
await check('笨笨後端', '解法裡出現「好像」「不對」等洩漏字眼時會被擋下', () =>
  dumbbot.challengeProblem({ ...goodChallenge, wrongSolution: `${goodChallenge.wrongSolution}，好像怪怪的` }, '1/4') !== null);
await check('笨笨後端', '解法文字最後的數字和終值對不起來時會被擋下', () =>
  dumbbot.challengeProblem({ ...goodChallenge, correctSolution: '3/4 ÷ 3，每人分到 1/3 公升' }, '1/4') !== null);
await check('笨笨後端', '錯誤解法除了迷思概念又多算錯一步（例如用近似值 0.33）時會被擋下', () => {
  const cookies = {
    correctSolution: '12 × 3 = 36，36 ÷ 9 = 4，每位同學分到 4 片',
    correctFinalAnswer: '4',
    wrongSolution: '12 × 3 = 36，先算 3 ÷ 9 = 0.33，再算 36 × 0.33 = 12，每位同學分到 12 片',
    wrongFinalAnswer: '12',
    misconception: '先算後面的除法',
  };
  const fixed = { ...cookies, wrongSolution: '先算 3 ÷ 9 = 1/3，再算 12 × 1/3 = 4，4 × 3 = 12，每位同學分到 12 片' };
  return (dumbbot.challengeProblem(cookies, '4') !== null && dumbbot.challengeProblem(fixed, '4') === null)
    || '近似值的錯誤解法沒被擋下，或算式一致的錯誤解法被誤擋';
});
await check('笨笨後端', '整數、分數分開算再用文字組合的迷思解法可以採用', () =>
  dumbbot.challengeProblem({
    correctSolution: '2 1/3 = 7/3，7/3 × 3 = 7，答案是 7。',
    correctFinalAnswer: '7',
    wrongSolution: '整數部分 2 × 3 = 6，分數部分 1/3 不變，合起來是 6 1/3。',
    wrongFinalAnswer: '6 1/3',
    misconception: '帶分數乘以整數時，只把整數部分乘上去',
  }, '7') === null);
await check('笨笨後端', '錯誤解法用近似值時會被擋下（四捨五入、捨去、取整數）', () =>
  ['22 ÷ 7 = 3.14', '100 ÷ 3 = 33', '2 ÷ 3 = 0.67'].every((text) => dumbbot.solutionMath(text).approximations === 1)
  && ['0.6 × 4 = 0.24', '6 ÷ 0.5 = 3', '20 − 4 × 3 = 48'].every((text) => dumbbot.solutionMath(text).approximations === 0));
await check('笨笨後端', '有餘數的除法、百分率也能由程式驗算', () => {
  const ok = dumbbot.solutionMath('967 ÷ 30 = 32 餘 7，800 × 20% = 160');
  const bad = dumbbot.solutionMath('967 ÷ 30 = 31 餘 37');
  return (ok.equations === 2 && ok.wrongSteps === 0 && bad.wrongSteps === 1) || `ok=${JSON.stringify(ok)}`;
});
await check('笨笨後端', 'AI 寫的 LaTeX 會先轉成純文字再核對（plainChallenge）', () => {
  const plain = dumbbot.plainChallenge({ ...goodChallenge, correctFinalAnswer: '$\\frac{1}{4}$' });
  return plain.correctFinalAnswer.trim() === '1/4' || `轉換結果：${plain.correctFinalAnswer}`;
});

record('笨笨後端', 'CHALLENGE_SCHEMA 必填正確解法、錯誤解法與 misconception',
  /required:\s*\[[^\]]*'correctSolution'[^\]]*'wrongSolution'[^\]]*'misconception'[^\]]*\]/.test(dumbbotCode));
record('笨笨後端', '錯誤選項用 crypto.getRandomValues() 隨機放在 A 或 B',
  /crypto\.getRandomValues/.test(functionBody(dumbbotCode, 'randomOption')));
record('笨笨後端', '學生選 A／B 的對錯由程式比對 wrongOption，不交給 AI',
  /pick\s*!==\s*draft\.wrongOption/.test(functionBody(dumbbotCode, 'judge')));
record('笨笨後端', '每輪最多說明 3 次（MAX_ATTEMPTS = 3），扣次數用 runTransaction()',
  /MAX_ATTEMPTS\s*=\s*3\b/.test(dumbbotCode) && /runTransaction\(/.test(functionBody(dumbbotCode, 'reserveAttempt')));

const challengeBody = functionBody(dumbbotCode, 'challenge');
const judgeBody = functionBody(dumbbotCode, 'judge');
record('用量控管', 'challenge：先 useAiQuota() 再產生解法，額度用完回傳 LIMITED_RESPONSE',
  comesBefore(challengeBody, 'useAiQuota(', 'generateSolutions(') && /LIMITED_RESPONSE/.test(challengeBody));
record('用量控管', 'judge：先 useAiQuota() 再請 AI 評判，額度用完歸還說明機會',
  comesBefore(judgeBody, 'useAiQuota(', 'askJudge(') && /refundAttempt\(/.test(judgeBody));
record('用量控管', 'api/dumbbot.js 只在 generateSolutions、askJudge 兩處呼叫 generate()',
  (dumbbotCode.match(/\bgenerate\(\{/g) ?? []).length === 2
    && /generate\(\{/.test(functionBody(dumbbotCode, 'generateSolutions'))
    && /generate\(\{/.test(functionBody(dumbbotCode, 'askJudge')));

const returnLines = dumbbotCode.split('\n').filter((line) => /^\s*return\s*\{/.test(line));
record('答案保護', 'api/dumbbot.js 回傳給前端的物件不含 answer、expression、wrongOption、misconception',
  returnLines.length > 0 && returnLines.every((line) => !/\b(answer|expression|wrongOption|misconception)\s*:/.test(line)));
const questionDoc = (dumbbotCode.match(/tx\.set\('questions'[\s\S]*?\}\);/) ?? [''])[0];
record('答案保護', '收錄時題目寫進 questions（不含答案）、答案另寫 answers、並刪除草稿',
  questionDoc !== '' && !/\banswer\s*:/.test(questionDoc)
    && /tx\.set\('answers'/.test(dumbbotCode) && /tx\.delete\('drafts'/.test(dumbbotCode));
record('答案保護', '題目、學生說明都用 wrapTag() 包裝後才送給 AI',
  /wrapTag\('題目'/.test(dumbbotCode) && /wrapTag\('學生的說明'/.test(dumbbotCode));
record('答案保護', 'api/dumbbot.js 不使用 eval / new Function', !NO_EVAL.test(dumbbotCode));

// ===== 3. 對戰規則與對戰後端 =====

const rulesCode = readText('public/js/battle-rules.js');
const rules = await load('public/js/battle-rules.js');

record('對戰規則', 'battle-rules.js 只做計算：不 import、不操作畫面、不呼叫後端',
  !/^\s*import\s/m.test(rulesCode) && !/\bdocument\.|\bwindow\.|\bfetch\s*\(|localStorage/.test(rulesCode));
await check('對戰規則', '答錯扣作答方 DAMAGE 滴血、換對方出題，且不修改原本的狀態', () => {
  const s0 = rules.createBattle('u1', { now: 0 });
  const s1 = rules.chooseQuestion(s0, { questionId: 'q1', text: '題目', difficulty: 2 }, { now: 0 });
  const s2 = rules.applyResult(s1, false, { now: 1 });
  return s2.hp[rules.COMPUTER] === rules.RULES.MAX_HP - rules.RULES.DAMAGE
    && s1.hp[rules.COMPUTER] === rules.RULES.MAX_HP
    && s2.attacker === rules.COMPUTER && s2.round === 2 && s2.phase === rules.PHASE.CHOOSING;
});
await check('對戰規則', '答對不扣血', () => {
  const s1 = rules.chooseQuestion(rules.createBattle('u1', { now: 0 }), { questionId: 'q1', text: '題目', difficulty: 1 }, { now: 0 });
  const s2 = rules.applyResult(s1, true, { now: 1 });
  return s2.hp[rules.COMPUTER] === rules.RULES.MAX_HP;
});
await check('對戰規則', '解題秒數 ★ 60／★★ 90／★★★ 120，倒數從出題時開始', () => {
  const s1 = rules.chooseQuestion(rules.createBattle('u1', { now: 0 }), { questionId: 'q1', text: '題目', difficulty: 3 }, { now: 1000 });
  return rules.timeLimit(1) === 60 && rules.timeLimit(2) === 90 && rules.timeLimit(3) === 120 && s1.deadline === 121000;
});
await check('對戰規則', '電腦答對機率 ★ 70%／★★ 50%／★★★ 30%', () =>
  rules.computerAnswers(1, () => 0.69) && !rules.computerAnswers(1, () => 0.7)
    && rules.computerAnswers(2, () => 0.49) && !rules.computerAnswers(2, () => 0.5)
    && rules.computerAnswers(3, () => 0.29) && !rules.computerAnswers(3, () => 0.3));
await check('對戰規則', '血量歸零時攻擊方獲勝、對戰結束', () => {
  const s1 = rules.chooseQuestion(rules.createBattle('u1', { now: 0 }), { questionId: 'q1', text: '題目', difficulty: 1 }, { now: 0 });
  const end = rules.applyResult({ ...s1, hp: { ...s1.hp, [rules.COMPUTER]: 1 } }, false, { now: 1 });
  return end.phase === rules.PHASE.FINISHED && end.winner === 'u1';
});
await check('對戰規則', '回合用完比血量，同血平手（DRAW）', () => {
  const s1 = rules.chooseQuestion(rules.createBattle('u1', { now: 0 }), { questionId: 'q1', text: '題目', difficulty: 1 }, { now: 0 });
  const end = rules.applyResult({ ...s1, round: rules.RULES.MAX_ROUNDS }, true, { now: 1 });
  return end.phase === rules.PHASE.FINISHED && end.winner === rules.DRAW;
});
// PR #47 定案（合作分工表 7-5）：「同一題只能用一次」只看出題那一方自己的紀錄
await check('對戰規則', '同一場同一方不能出同一題兩次（另一方出過的題目可以出）', () => {
  const q = (questionId) => ({ questionId, text: '題目', difficulty: 1 });
  const s1 = rules.applyResult(rules.chooseQuestion(rules.createBattle('u1', { now: 0 }), q('q1'), { now: 0 }), true, { now: 1 });
  // 電腦出學生出過的 q1：可以
  rules.chooseQuestion(s1, q('q1'), { now: 1 });
  // 輪回學生，再出自己出過的 q1：要擋下
  const s2 = rules.applyResult(rules.chooseQuestion(s1, q('q2'), { now: 1 }), true, { now: 2 });
  if (s2.attacker !== 'u1') return '回合沒有換回學生';
  try {
    rules.chooseQuestion(s2, q('q1'), { now: 2 });
    return '學生重複出同一題沒有被擋下';
  } catch {
    return true;
  }
});

const battleCode = readText('api/battle.js');
record('對戰後端', 'api/battle.js 需要登入，答案由 compareAnswer() 程式比對、只回傳 { correct }',
  /verifyUser\(/.test(battleCode) && /compareAnswer\(/.test(battleCode) && /return\s*\{\s*correct:/.test(battleCode));
record('對戰後端', 'api/battle.js 不呼叫 AI；若日後呼叫 AI 必須同時接上 useAiQuota()',
  !/from\s+'\.\/_lib\/gemini\.js'/.test(battleCode) || /useAiQuota\(/.test(battleCode));
record('對戰後端', 'api/battle.js 不使用 eval / new Function', !NO_EVAL.test(battleCode));
await check('對戰後端', '電腦出題 publicQuestion() 只回傳 questionId、text、difficulty（不含答案）', async () => {
  const { publicQuestion } = await load('api/_lib/computer-bank.js');
  const keys = Object.keys(publicQuestion({ questionId: 'cpu_01', text: '題目', grade: 5, unit: '小數乘法', difficulty: 1, answer: '2.4' }));
  return keys.sort().join(',') === 'difficulty,questionId,text' || `回傳欄位：${keys.join(', ')}`;
});

// ===== 4. 共用 API、用量與前端 =====

await check('共用 API', 'usage.js：超過上限回傳 { limited: true }，日期以台灣時間換日', async () => {
  const usage = await load('api/_lib/usage.js');
  return usage.LIMITED_RESPONSE.limited === true && Object.isFrozen(usage.LIMITED_RESPONSE)
    && usage.taipeiDateKey(new Date('2026-12-09T16:30:00Z')) === '20261210';
});
const geminiCode = readText('api/_lib/gemini.js');
record('共用 API', 'gemini.js 從環境變數讀 GEMINI_API_KEY，並提醒呼叫前先檢查用量',
  /process\.env\.GEMINI_API_KEY/.test(geminiCode) && /useAiQuota/.test(geminiCode));

const libFiles = fs.readdirSync(path.join(ROOT, 'api/_lib')).filter((f) => f.endsWith('.js')).map((f) => `api/_lib/${f}`);
const myFiles = [
  ...libFiles, 'api/dumbbot.js', 'api/battle.js', 'public/js/api.js', 'public/js/battle-rules.js',
  'public/js/dumbbot.js', 'prompts/dumbbot-challenge.md', 'prompts/dumbbot-judge.md', 'firestore.rules',
];
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY-----|"private_key"\s*:|AIza[0-9A-Za-z_-]{30,}|\bsk-[A-Za-z0-9]{20,}|\bntn_[A-Za-z0-9]{20,}/;
const leaked = myFiles.filter((f) => SECRET.test(readText(f)));
record('共用 API', '負責的檔案裡沒有寫死金鑰、私鑰或 Token', leaked.length === 0, leaked.join(', '));
const evalFiles = libFiles.filter((f) => NO_EVAL.test(readText(f)));
record('共用 API', 'api/_lib/ 不使用 eval / new Function（answer.js 自己解析算式）', evalFiles.length === 0, evalFiles.join(', '));

const apiCode = readText('public/js/api.js');
const myQuestionsLimit = Number((apiCode.match(/MY_QUESTIONS_LIMIT\s*=\s*(\d+)/) ?? [])[1]);
record('前端', 'api.js 讀題庫加 limit()，上限不超過 50', /limit\(MY_QUESTIONS_LIMIT\)/.test(apiCode) && myQuestionsLimit > 0 && myQuestionsLimit <= 50,
  `MY_QUESTIONS_LIMIT = ${myQuestionsLimit}`);
const externalUrls = (apiCode.match(/https?:\/\/[^\s'"`/]+/g) ?? []).filter((url) => url !== 'https://www.gstatic.com');
record('前端', 'api.js 只呼叫自己的 /api/ 後端（外部網址只有 Firebase SDK）', externalUrls.length === 0, externalUrls.join(', '));

const dumbbotView = readText('public/js/dumbbot.js');
record('前端', 'public/js/dumbbot.js 不使用 innerHTML / insertAdjacentHTML / eval',
  !/\.innerHTML\b|insertAdjacentHTML/.test(dumbbotView) && !NO_EVAL.test(dumbbotView));
record('前端', 'public/js/dumbbot.js 透過 ./api.js 呼叫後端，不直連網址或 Firestore',
  /from\s+['"]\.\/api\.js['"]/.test(dumbbotView) && !/\bfetch\s*\(|firebase\/firestore|firebasejs/.test(dumbbotView));

// ===== 5. Firestore 安全規則 =====

const firestoreRules = readText('firestore.rules');
const block = (name) => (firestoreRules.match(new RegExp(`match /${name}/\\{[^}]+\\}\\s*\\{[\\s\\S]*?\\n    \\}`)) ?? [''])[0];
record('Firestore 規則', '沒有任何 allow … if true', !/if\s+true\b/.test(firestoreRules));
record('Firestore 規則', '讀寫前都要登入（request.auth != null）', /request\.auth\s*!=\s*null/.test(firestoreRules));
record('Firestore 規則', 'users：只能讀寫自己，欄位用 hasOnly／hasAll 驗證，不能列出或刪除',
  /isSelf\(uid\)/.test(block('users')) && /hasOnly\(/.test(firestoreRules) && /hasAll\(/.test(firestoreRules)
    && /allow list, delete: if false/.test(block('users')));
const rulesLimit = Number((block('questions').match(/request\.query\.limit\s*<=\s*(\d+)/) ?? [])[1]);
record('Firestore 規則', 'questions：只能讀自己的、查詢必須 limit()，前端不能寫',
  /resource\.data\.ownerUid == request\.auth\.uid/.test(block('questions')) && rulesLimit > 0
    && /allow write: if false/.test(block('questions')), `limit <= ${rulesLimit}`);
record('Firestore 規則', 'api.js 的查詢上限不超過規則允許的 limit',
  myQuestionsLimit > 0 && rulesLimit > 0 && myQuestionsLimit <= rulesLimit, `api.js ${myQuestionsLimit}／規則 ${rulesLimit}`);
record('Firestore 規則', 'answers、drafts、usage：前端完全不能讀寫',
  ['answers', 'drafts', 'usage'].every((name) => /allow read, write: if false/.test(block(name))));
record('Firestore 規則', '其他沒列出的集合一律拒絕', /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false/.test(firestoreRules));

// ===== 輸出結果 =====

let passed = 0;
console.log('=== TeachBot Arena · dumbbot-misconception-battle Skill 自動化檢核 ===\n');
for (const item of checks) {
  if (item.ok) passed += 1;
  const suffix = item.detail ? ` (${item.detail})` : '';
  console.log(`[${item.ok ? 'PASS' : 'FAIL'}] [${item.group}] ${item.label}${suffix}`);
}
console.log(`\n總計：${passed} / ${checks.length} 項通過`);

if (passed !== checks.length) {
  process.exitCode = 1;
}
