// 笨笨機器人的後端（負責人：張○誠）
// 前端透過 public/js/api.js 的 dumbbotChallenge()、dumbbotJudge() 呼叫，格式見 docs/合作分工表.md 7-4。
//
//   POST /api/dumbbot  { action: 'challenge', draftId }
//     → { text, options: { A, B } }          笨笨的兩種解法（一對一錯，錯的隨機放在 A 或 B）
//   POST /api/dumbbot  { action: 'judge', draftId, choice: 'A', explanation: '…' }
//     → { pass, feedback, questionId }        通過時由後端收錄進題庫，questionId 是新題目的編號
//   AI 次數用完時回傳 { limited: true }
//
// 對錯怎麼判斷：
//   - 選 A 或 B：由程式比對（產生解法時就記下哪一個是錯的），不呼叫 AI。
//   - 說明原因：由 AI 依 prompts/dumbbot-judge.md 的評分標準判斷。
//
// 草稿 drafts/{draftId} 由呂○蓁的 api/problem.js 建立（7-2）。這支程式會在草稿裡另外寫入：
//   wrongOption、misconception（7-2 已有的欄位）
//   dumbbotOptions、judgeAttempts（暫定新增，第 3 天會議確認）
// 通過後一次完成：寫入 questions、寫入 answers、刪除草稿。
//
// 同一份草稿同時收到兩個請求（例如學生連按兩次）時：
//   - 寫草稿一律用 runTransaction()，說明次數不會少算，A／B 也不會被另一組蓋掉。
//   - 收錄前先確認題目還沒收錄，不會覆寫已收錄的題目。

import { createHandler, readJson, json, HttpError } from './_lib/http.js';
import { verifyUser, getDoc, runTransaction, SERVER_TIME } from './_lib/firebase.js';
import { generate, loadPrompt, wrapTag } from './_lib/gemini.js';
import { useAiQuota, LIMITED_RESPONSE } from './_lib/usage.js';
import { parseAnswer, rationalEquals, normalizeText, evaluateExpression } from './_lib/answer.js';
import { toPlainMath } from './_lib/plain-math.js';

/** 每一輪挑戰最多可以說明幾次（README：最多三次） */
export const MAX_ATTEMPTS = 3;

const MAX_EXPLANATION_LENGTH = 300;
const MAX_FEEDBACK_LENGTH = 200;
// AI 產生的解法沒通過程式檢查時，最多試幾次（同一次挑戰只算 1 次 AI 次數）。
// 每次呼叫 Gemini 最多等 30 秒，次數越多學生可能等越久；
// 算式驗算變嚴格後，若真的 Gemini 試跑常常 2 次都不合格，再考慮改成 3。
const CHALLENGE_TRIES = 2;

const CHALLENGE_SCHEMA = {
  type: 'object',
  properties: {
    correctSolution: { type: 'string' },
    correctFinalAnswer: { type: 'string' },
    wrongSolution: { type: 'string' },
    wrongFinalAnswer: { type: 'string' },
    misconception: { type: 'string' },
  },
  required: ['correctSolution', 'correctFinalAnswer', 'wrongSolution', 'wrongFinalAnswer', 'misconception'],
};

const JUDGE_SCHEMA = {
  type: 'object',
  properties: {
    pass: { type: 'boolean' },
    feedback: { type: 'string' },
  },
  required: ['pass', 'feedback'],
};

export default createHandler(async (request) => {
  const user = await verifyUser(request);
  const body = await readJson(request, { maxBytes: 10_000 });

  switch (body.action) {
    case 'challenge':
      return json(await challenge(user, body.draftId));
    case 'judge':
      return json(await judge(user, body.draftId, body.choice, body.explanation));
    default:
      throw new HttpError(400, '不認得的動作');
  }
});

// ===== 產生兩種解法 =====

async function challenge(user, draftId) {
  const draft = await loadOwnDraft(user, draftId);

  // 已經產生過、而且還有說明機會：直接回傳同一組，重新整理頁面不會換題，也不會多用 AI 次數
  if (hasOpenRound(draft)) return challengeResponse(draft);

  // 第一次挑戰，或三次機會用完後「再挑戰一次」：產生新的一組解法
  const quota = await useAiQuota(user.uid);
  if (quota.limited) return LIMITED_RESPONSE;

  const solutions = await generateSolutions(draft);
  const wrongOption = randomOption();
  const correctOption = wrongOption === 'A' ? 'B' : 'A';
  const options = { A: '', B: '', [wrongOption]: solutions.wrongSolution, [correctOption]: solutions.correctSolution };

  // 寫入前在交易裡再讀一次：同一時間如果另一個請求已經存好新的一組，就回傳那一組、不覆蓋，
  // 這樣兩個請求拿到的 A／B 一定和草稿裡記的一樣
  return runTransaction(async (tx) => {
    const current = checkOwnDraft(user, await tx.get('drafts', draftId));
    if (!sameRound(current, draft) && hasOpenRound(current)) return challengeResponse(current);
    tx.update('drafts', draftId, {
      dumbbotOptions: options,
      wrongOption,
      misconception: solutions.misconception,
      judgeAttempts: 0,
    });
    return { text: current.text, options: { A: options.A, B: options.B } };
  });
}

/** 草稿裡已經有一組解法，而且還有說明機會 */
function hasOpenRound(draft) {
  return Boolean(draft.dumbbotOptions && draft.wrongOption) && Number(draft.judgeAttempts ?? 0) < MAX_ATTEMPTS;
}

function challengeResponse(draft) {
  return { text: draft.text, options: { A: draft.dumbbotOptions.A, B: draft.dumbbotOptions.B } };
}

/** 兩次讀到的草稿是不是同一組解法（中間沒有被「再挑戰一次」換掉） */
function sameRound(a, b) {
  return (
    a.wrongOption === b.wrongOption &&
    a.dumbbotOptions?.A === b.dumbbotOptions?.A &&
    a.dumbbotOptions?.B === b.dumbbotOptions?.B
  );
}

/** 請 AI 寫出一對一錯的解法，再用程式檢查答案；不合格就重試 */
async function generateSolutions(draft) {
  const system = await loadPrompt('dumbbot-challenge.md');
  const prompt = [
    wrapTag('題目', draft.text),
    wrapTag('年級', draft.grade),
    wrapTag('單元', draft.unit),
    wrapTag('正確答案', draft.answer),
    wrapTag('算式', draft.expression),
  ].join('\n');

  let retryHint = '';
  for (let i = 0; i < CHALLENGE_TRIES; i += 1) {
    // 提示詞規定不要用 LaTeX；萬一 AI 還是寫了 \frac{1}{4}，先轉成 1/4 再交給程式檢查
    const result = plainChallenge(await generate({
      system,
      prompt: prompt + retryHint,
      json: true,
      schema: CHALLENGE_SCHEMA,
      temperature: 0.8,
    }));
    const problem = challengeProblem(result, draft.answer);
    if (!problem) {
      return {
        correctSolution: result.correctSolution.trim(),
        wrongSolution: result.wrongSolution.trim(),
        misconception: result.misconception.trim().slice(0, 100),
      };
    }
    console.warn(`[dumbbot] AI 產生的解法沒有通過程式檢查（${problem}），重試`);
    // 重試時告訴 AI 上一次哪裡不合格，避免它又寫出同一種解法
    retryHint = `\n上一次寫的解法沒有通過檢查：${problem}。請照規定重新寫，必要時換一種迷思概念。`;
  }
  throw new HttpError(502, '笨笨想不出來，請再按一次試試看');
}

/** 把 AI 回傳的解法欄位轉成純文字（不是字串的欄位保持原樣，交給 challengeProblem 判斷） */
export function plainChallenge(result) {
  if (!result || typeof result !== 'object') return result;
  const plain = { ...result };
  for (const key of ['correctSolution', 'wrongSolution', 'misconception', 'correctFinalAnswer', 'wrongFinalAnswer']) {
    if (typeof plain[key] === 'string') plain[key] = toPlainMath(plain[key]);
  }
  return plain;
}

// 會洩漏「這個解法是錯的」的字眼（提示詞也有規定，這裡由程式再擋一次）
const GIVEAWAY_WORDS = /不對|錯|怪怪|好像|[?？]/;

/** AI 寫的解法是否合格（給測試與試跑腳本使用） */
export function isGoodChallenge(result, answer) {
  return challengeProblem(result, answer) === null;
}

/**
 * 由程式檢查 AI 寫的解法，不相信 AI 自己說的；合格回傳 null，不合格回傳原因（會寫進重試的提示）：
 *   1. 正確解法的終值要等於草稿的答案；錯誤解法的終值要看得懂，而且不等於答案。
 *   2. 解法文字最後寫出的數字要等於它的終值，避免畫面上的解法和終值對不起來
 *      （例如終值填 1/4，解法文字卻寫「每人分到 1/3 公升」）。
 *   3. 解法裡的每個「算式 = 結果」都由程式驗算（solutionMath）：
 *      正確解法的算式全部要對；錯誤解法最多只能錯一步（就是迷思概念那一步），
 *      而且不能用近似值（準確值四捨五入或捨去後寫出來的數，例如 3 ÷ 9 = 0.33，見 isApproximation）。
 *      避免錯誤解法除了迷思概念以外還有別的錯誤，學生會被那些錯誤搞混，找不到真正要教的迷思概念。
 *      不要求「最後一個算式的結果等於終值」：迷思概念常把分子和分母、整數和分數分開算，
 *      再用文字組合成答案，這樣寫是合理的（2026-12-10 用真的 Gemini 試跑時發現被誤擋）。
 */
export function challengeProblem(result, answer) {
  const texts = [result?.correctSolution, result?.wrongSolution, result?.misconception];
  if (!texts.every((t) => typeof t === 'string' && t.trim().length > 0 && t.length <= 400)) {
    return '有欄位是空的或太長';
  }
  if (result.correctSolution.trim() === result.wrongSolution.trim()) return '兩種解法一模一樣';
  // AI 有時會在錯誤解法裡自己更正（例如「算出 1/4？不對，是 3」），學生一看就知道哪個錯了
  if (GIVEAWAY_WORDS.test(result.correctSolution) || GIVEAWAY_WORDS.test(result.wrongSolution)) {
    return '解法裡不能出現「不對」「錯」「好像」或問號這類會洩漏哪個是錯的字';
  }

  const correct = parseAnswer(answer);
  const correctFinal = parseAnswer(String(result.correctFinalAnswer ?? ''));
  const wrongFinal = parseAnswer(String(result.wrongFinalAnswer ?? ''));
  // 終值看不懂（空字串、1/(4/3) 這類算式）就不採用
  if (!correct) return '題目答案的格式看不懂';
  if (!correctFinal || !wrongFinal) return '答案要只寫一個整數、小數、分數或帶分數';
  if (!rationalEquals(correctFinal, correct)) return '正確解法算出的答案不是正確答案';
  if (rationalEquals(wrongFinal, correct)) return '錯誤解法算出的答案剛好等於正確答案，學生會找不出錯誤';

  if (!endsWithValue(result.correctSolution, correctFinal)) return '正確解法最後寫的數字和答案不一致';
  if (!endsWithValue(result.wrongSolution, wrongFinal)) return '錯誤解法最後寫的數字和答案不一致';

  // 題目本身要求概數時（正確解法也用了 ≈、四捨五入），近似值是合理的；否則錯誤解法不能用近似值
  if (APPROXIMATE.test(result.wrongSolution) && !APPROXIMATE.test(result.correctSolution)) {
    return '錯誤解法不能用近似值或「大約」，每一步都要算出準確的數（除不盡時改用分數）';
  }
  const right = solutionMath(result.correctSolution);
  const wrong = solutionMath(result.wrongSolution);
  if (right.unreadable > 0 || wrong.unreadable > 0) {
    return '有算式看不懂：算式中間不要夾單位或文字，要寫成「12 × 3 = 36」這樣';
  }
  if (right.equations === 0 || wrong.equations === 0) return '兩種解法都要把每一步計算寫成「算式 = 結果」';
  if (right.wrongSteps > 0) return '正確解法裡有算式算錯了';
  if (wrong.approximations > 0) {
    return '錯誤解法裡有近似值（例如 3 ÷ 9 = 0.33）；除了迷思概念那一步，其他算式都要算出準確的數，除不盡時用分數';
  }
  if (wrong.wrongSteps > 1) return '錯誤解法只能錯在迷思概念那一步，其他每個算式都要算對';
  return null;
}

// 近似值的寫法：錯誤解法用近似值時，除了迷思概念之外又多了一個錯誤
const APPROXIMATE = /≈|≒|約等於|大約|四捨五入/;

/**
 * 寫出來的數 part 是不是準確值 exact 的近似值：
 * part 是整數或小數，而且和準確值相差不到 part 最後一位的 1 個單位
 * （準確值四捨五入、無條件捨去或進位到 part 的位數，就會得到 part）。
 * 例如 3 ÷ 9 = 0.33、36 × 0.33 = 12、22 ÷ 7 = 3.14、100 ÷ 3 = 33。
 * 這是「取概數」的定義，不是看試跑結果調出來的門檻；迷思概念造成的錯
 * （0.24 和 2.4、48 和 8、6 1/3 和 7）都不符合這個關係，不會被誤判。
 */
function isApproximation(exact, part) {
  const cleaned = stripUnpairedParens(part);
  const m = normalizeText(cleaned).match(/^-?\d+(?:\.(\d+))?$/);
  if (!m) return false;
  const places = BigInt(m[1]?.length ?? 0);
  const written = parseAnswer(cleaned);
  if (!written) return false;
  // |準確值 − 寫出來的數| < 最後一位的 1 個單位（例如寫到小數第二位，就是差不到 0.01）
  const diff = { n: (exact.n * written.d - written.n * exact.d) * 10n ** places, d: exact.d * written.d };
  const absN = diff.n < 0n ? -diff.n : diff.n;
  return absN < diff.d;
}

// 解法文字裡的算式，依出現順序找出兩種：
//   有餘數的除法「967 ÷ 30 = 32 餘 7」（也接受「32 ... 7」「32……7」）
//   一般算式「算式 = 結果」：由數字、運算符號、括號、百分比與空格組成，中間至少有一個等號
const MATH_IN_TEXT = new RegExp(
  [
    String.raw`(?<dividend>\d+)\s*÷\s*(?<divisor>\d+)\s*=\s*(?<quotient>\d+)\s*(?:餘數?是?|\.{2,}|…+)\s*(?<remainder>\d+)`,
    String.raw`(?<equation>[\d.\/()+\-×÷%= ]*=[\d.\/()+\-×÷%= ]*)`,
  ].join('|'),
  'g',
);

/**
 * 找出解法文字裡的算式並由程式驗算（不使用 eval，交給 answer.js 的 evaluateExpression）。
 * 回傳：
 *   equations   看得懂的算式有幾個
 *   unreadable  看不懂的算式有幾個（例如「36 片 ÷ 9 = 4」中間夾了單位）
 *   wrongSteps  有幾個等號兩邊不相等（「3/4 ÷ 3 = 3/4 × 3 = 9/4」算 1 個）
 *   approximations  其中有幾個是近似值（例如 3 ÷ 9 = 0.33，見 isApproximation）
 */
export function solutionMath(solution) {
  const text = normalizeText(
    String(solution ?? '')
      .replace(/。/g, '，') // normalizeText 會把「。」當成小數點
      .replace(/[\r\n]+/g, '，') // 換行會被 normalizeText 變成空格，把上下兩行的算式黏在一起
      .replace(/(\d),(?=\d{3}(?!\d))/g, '$1') // 千分位逗號：1,085 → 1085
      .replace(/等於|＝/g, '=')
      .replace(/乘以/g, '×')
      .replace(/除以/g, '÷')
      .replace(/加上/g, '+')
      .replace(/減去/g, '-'),
  );

  let equations = 0;
  let unreadable = 0;
  let wrongSteps = 0;
  let approximations = 0;
  for (const { groups } of text.matchAll(MATH_IN_TEXT)) {
    if (groups.remainder !== undefined) {
      // 有餘數的除法：被除數 = 除數 × 商 + 餘數，而且餘數要比除數小
      const [dividend, divisor, quotient, remainder] = [groups.dividend, groups.divisor, groups.quotient, groups.remainder].map(BigInt);
      equations += 1;
      if (divisor === 0n || remainder >= divisor || dividend !== divisor * quotient + remainder) wrongSteps += 1;
      continue;
    }
    const parts = groups.equation.split('=').map((part) => part.trim());
    // 「答案 = 4」這類等號左邊沒有算式的寫法，不是要驗算的算式
    if (!parts[0]) continue;
    const values = parts.map(evaluatePart);
    if (values.some((value) => value === null)) {
      unreadable += 1;
      continue;
    }
    equations += 1;
    for (let i = 1; i < values.length; i += 1) {
      if (rationalEquals(values[i - 1], values[i])) continue;
      wrongSteps += 1;
      if (isApproximation(values[i - 1], parts[i]) || isApproximation(values[i], parts[i - 1])) approximations += 1;
    }
  }
  return { equations, unreadable, wrongSteps, approximations };
}

/** 去掉步驟編號「1. 」，以及算式被文字的括號切開時（「（12 × 3 = 36）」）多出來、沒有成對的括號 */
function stripUnpairedParens(part) {
  let expr = part.replace(/^\d+[.)、]\s+/, '');
  for (;;) {
    const open = (expr.match(/\(/g) ?? []).length;
    const close = (expr.match(/\)/g) ?? []).length;
    if (open > close && expr.startsWith('(')) expr = expr.slice(1).trim();
    else if (close > open && expr.endsWith(')')) expr = expr.slice(0, -1).trim();
    else break;
  }
  return expr;
}

/** 算出等號一邊的值；看不懂回傳 null */
function evaluatePart(part) {
  let expr = stripUnpairedParens(part);
  expr = expr.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)'); // 20% → (20/100)
  if (!expr) return null;
  try {
    return evaluateExpression(expr);
  } catch {
    return null;
  }
}

// 解法文字裡的數字：帶分數 1 1/2、分數 3/4、小數 0.25 或 .5、整數 12（依序比對，先比長的寫法）。
// 負號：「-」緊貼在數字前、而且前面不是數字或右括號時才算負號，
// 所以「-1/4」是負數，「3/4 - 1/2」「1-3/4」裡的「-」仍然是減號。
const NUMBER_IN_TEXT = /(?:(?<![\d)])-)?(?:\d+ \d+ ?\/ ?\d+|\d+ ?\/ ?\d+|\d*\.\d+|\d+)/g;

/** 解法文字裡最後出現的數字是否等於 value（提示詞要求最後一句寫答案，答案後面不再寫數字） */
export function endsWithValue(solution, value) {
  // 句號先換成逗號：normalizeText 會把「。」當成小數點，「÷ 3。1/4」會被誤讀成「3.1/4」；
  // 換成空格也不行，「3 1/4」會被當成帶分數
  const text = normalizeText(String(solution ?? '').replace(/。/g, '，'));
  const numbers = text.match(NUMBER_IN_TEXT);
  const last = numbers ? parseAnswer(numbers.at(-1)) : null;
  return last !== null && rationalEquals(last, value);
}

// ===== 評判學生的說明 =====

async function judge(user, draftId, choice, explanation) {
  const pick = String(choice ?? '').trim().toUpperCase();
  if (pick !== 'A' && pick !== 'B') throw new HttpError(400, '請選擇 A 或 B');
  const clean = String(explanation ?? '').trim();
  if (!clean) throw new HttpError(400, '請說明笨笨哪裡做錯了');
  if (clean.length > MAX_EXPLANATION_LENGTH) {
    throw new HttpError(400, `說明太長了，請在 ${MAX_EXPLANATION_LENGTH} 個字以內`);
  }

  const draft = await loadOwnDraft(user, draftId);
  if (!draft.dumbbotOptions || !draft.wrongOption) throw new HttpError(409, '請先開始笨笨挑戰');
  if (Number(draft.judgeAttempts ?? 0) >= MAX_ATTEMPTS) throw new HttpError(409, OUT_OF_ATTEMPTS);

  // 先在交易裡扣一次說明機會，同時送出兩次也不會少算（AI 沒有回覆時再還回去）
  const attemptNo = await reserveAttempt(user, draftId, draft);

  // 第一關：選錯了（選到正確的解法），由程式判斷，不用 AI
  if (pick !== draft.wrongOption) {
    return { pass: false, feedback: wrongPickFeedback(pick, attemptNo), questionId: null };
  }

  // 第二關：說明原因，由 AI 依評分標準判斷
  let result;
  try {
    const quota = await useAiQuota(user.uid);
    if (quota.limited) {
      await refundAttempt(user, draftId, draft);
      return LIMITED_RESPONSE;
    }
    result = await askJudge(draft, clean, attemptNo);
  } catch (err) {
    // AI 沒有正常回覆，不是學生的錯，把這次機會還回去
    await refundAttempt(user, draftId, draft).catch(() => console.error('[dumbbot] 歸還說明機會失敗'));
    throw err;
  }

  if (!result.pass) return { pass: false, feedback: result.feedback, questionId: null };
  return { pass: true, feedback: result.feedback, questionId: await collectQuestion(user, draftId, draft) };
}

const OUT_OF_ATTEMPTS = '這一輪的三次機會用完了，請按「再挑戰一次」';
const ROUND_CHANGED = '笨笨已經換了一組新的解法，請重新看一次再說明';

/** 在交易裡把說明次數加 1，回傳這是第幾次 */
function reserveAttempt(user, draftId, draft) {
  return runTransaction(async (tx) => {
    const current = checkOwnDraft(user, await tx.get('drafts', draftId));
    if (!sameRound(current, draft)) throw new HttpError(409, ROUND_CHANGED);
    const attempts = Number(current.judgeAttempts ?? 0);
    if (attempts >= MAX_ATTEMPTS) throw new HttpError(409, OUT_OF_ATTEMPTS);
    tx.update('drafts', draftId, { judgeAttempts: attempts + 1 });
    return attempts + 1;
  });
}

/** 把 reserveAttempt 扣掉的那一次還回去（解法已經換掉或草稿已收錄就不用還） */
function refundAttempt(user, draftId, draft) {
  return runTransaction(async (tx) => {
    const current = await tx.get('drafts', draftId);
    if (!current || current.ownerUid !== user.uid || !sameRound(current, draft)) return;
    const attempts = Number(current.judgeAttempts ?? 0);
    if (attempts > 0) tx.update('drafts', draftId, { judgeAttempts: attempts - 1 });
  });
}

/** 請 AI 依評分標準判斷學生的說明 */
async function askJudge(draft, explanation, attemptNo) {
  const system = await loadPrompt('dumbbot-judge.md');
  const prompt = [
    wrapTag('題目', draft.text),
    wrapTag('錯誤解法', draft.dumbbotOptions[draft.wrongOption]),
    wrapTag('迷思概念', draft.misconception),
    wrapTag('學生的說明', explanation),
    `這是第 ${attemptNo} 次說明，最多 ${MAX_ATTEMPTS} 次${attemptNo >= MAX_ATTEMPTS ? '（最後一次）' : ''}。`,
  ].join('\n');
  const result = await generate({ system, prompt, json: true, schema: JUDGE_SCHEMA, temperature: 0.2 });
  if (typeof result?.pass !== 'boolean' || typeof result?.feedback !== 'string' || !result.feedback.trim()) {
    throw new HttpError(502, 'AI 回覆的格式不正確，請再試一次');
  }
  return { pass: result.pass, feedback: toPlainMath(result.feedback.trim()).slice(0, MAX_FEEDBACK_LENGTH) };
}

/**
 * 通過：收錄進題庫（寫 questions、寫 answers、刪草稿），回傳 questionId。
 * 題目編號由草稿編號決定；在交易裡先確認還沒收錄，同時送出兩次也只會收錄一次、不會覆寫。
 * 評判期間就算解法被換成新的一輪，通過的說明仍然算數。
 */
function collectQuestion(user, draftId, draft) {
  const questionId = `q_${draftId}`;
  return runTransaction(async (tx) => {
    const existing = await tx.get('questions', questionId);
    const current = await tx.get('drafts', draftId);
    if (existing) {
      if (existing.ownerUid !== user.uid) throw new HttpError(409, '這一題已經被收錄了');
      return questionId; // 另一個請求剛剛已經收錄好了
    }
    if (!current || current.ownerUid !== user.uid) throw new HttpError(404, '找不到這一題，請重新上傳題目');

    // 等 AI 評判時，另一個請求可能已經按了「再挑戰一次」換成新的一輪；
    // 學生確實教會了笨笨，所以照常收錄。題目與答案不會因為換一輪而改變，
    // 迷思概念則記錄學生實際說明的那一輪（draft 是評判前讀到的草稿）。
    tx.set('questions', questionId, {
      ownerUid: user.uid,
      classId: user.classId,
      text: current.text,
      grade: current.grade,
      unit: current.unit,
      difficulty: current.difficulty,
      misconception: draft.misconception ?? '',
      createdAt: SERVER_TIME,
    });
    tx.set('answers', questionId, { answer: current.answer, expression: current.expression ?? '' });
    tx.delete('drafts', draftId);
    return questionId;
  });
}

function wrongPickFeedback(pick, attemptNo) {
  if (attemptNo >= MAX_ATTEMPTS) {
    return `笨笨覺得 ${pick} 是對的耶！錯的是另一個解法，你可以按「再挑戰一次」，仔細比比看兩種做法哪裡不一樣喔。`;
  }
  return `咦？笨笨覺得 ${pick} 好像是對的耶……你要不要再看看另一種解法？`;
}

// ===== 共用小工具 =====

/** 讀取草稿，並確認是這位學生自己的、而且已經跟引導機器人學會了 */
async function loadOwnDraft(user, draftId) {
  if (typeof draftId !== 'string' || !draftId) throw new HttpError(400, '找不到這一題，請重新上傳題目');
  return checkOwnDraft(user, await getDoc('drafts', draftId));
}

function checkOwnDraft(user, draft) {
  // 別人的草稿也回「找不到」，不透露它存在
  if (!draft || draft.ownerUid !== user.uid) throw new HttpError(404, '找不到這一題，請重新上傳題目');
  if (draft.tutorSolved !== true) throw new HttpError(409, '要先跟引導機器人把這一題學會，才能教笨笨喔');
  if (!draft.text || draft.answer === undefined || draft.answer === null) {
    throw new HttpError(409, '這一題的資料不完整，請重新上傳題目');
  }
  return draft;
}

function randomOption() {
  const [byte] = crypto.getRandomValues(new Uint8Array(1));
  return byte % 2 === 0 ? 'A' : 'B';
}
