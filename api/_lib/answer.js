// 答案格式換算與比對、算式驗算（負責人：張○誠）
// 不使用 eval：自己寫一個只認得數字、+ − × ÷ 與括號的小型計算器，
// 而且全部用「分數」精確計算（BigInt），不會有 0.1 + 0.2 ≠ 0.3 的小數誤差。
//
// 答案格式（docs/合作分工表.md 7-3）：
//   整數 12、小數 0.25、分數 3/4、帶分數 1 1/2（整數 空格 分子/分母）
//
// 常用函式：
//   compareAnswer('2/4', '1/2')            → true（數值相等就算對）
//   compareAnswer('2/4', '1/2', { requireSimplest: true }) → false（要求最簡分數時）
//   evaluateExpression('3/4 ÷ 3')          → { n: 1n, d: 4n }
//   checkExpression('3/4 ÷ 3', '1/4')      → true（AI 給的算式和答案是否一致）
//   formatRational(evaluateExpression('1 1/2 + 1/4')) → '7/4'

const MAX_INPUT_LENGTH = 200;
const MAX_DIGITS = 15;

// ===== 分數（有理數）基本運算：{ n: 分子, d: 分母 }，分母永遠是正數且已約分 =====

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function rational(n, d = 1n) {
  if (d === 0n) throw new Error('分母不能是 0');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

const add = (a, b) => rational(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => rational(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => rational(a.n * b.n, a.d * b.d);
const div = (a, b) => {
  if (b.n === 0n) throw new Error('不能除以 0');
  return rational(a.n * b.d, a.d * b.n);
};

/** 兩個分數是否相等 */
export function rationalEquals(a, b) {
  return a.n * b.d === b.n * a.d;
}

/** 分數轉成文字：整數 → '12'，其他 → '7/4'（假分數） */
export function formatRational(r) {
  return r.d === 1n ? r.n.toString() : `${r.n}/${r.d}`;
}

// ===== 文字正規化：全形轉半形、各種乘除號統一 =====

export function normalizeText(input) {
  return String(input ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／]/g, '/')
    .replace(/[．。]/g, '.')
    .replace(/[＋]/g, '+')
    .replace(/[－−–—]/g, '-')
    .replace(/[＊✕✖·]/g, '×')
    .replace(/\*/g, '×')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/又/g, ' ')
    .replace(/[　\s]+/g, ' ')
    .trim();
}

function digitsToRational(text) {
  // text 已確認是 123 或 1.25 這種格式
  const [intPart, fracPart = ''] = text.split('.');
  if (intPart.length + fracPart.length > MAX_DIGITS) throw new Error('數字太長');
  return rational(BigInt((intPart || '0') + fracPart), 10n ** BigInt(fracPart.length));
}

// ===== 答案解析 =====

/**
 * 把學生或題庫的答案換成分數；看不懂的格式回傳 null。
 * 接受：12、-3、0.25、.5、3/4、1 1/2、1又1/2、全形數字。
 */
export function parseAnswer(input) {
  const s = normalizeText(input);
  if (!s || s.length > MAX_INPUT_LENGTH) return null;
  let m;
  try {
    if ((m = s.match(/^(-?)(\d+) (\d+) ?\/ ?(\d+)$/))) {
      // 帶分數：1 1/2
      const whole = digitsToRational(m[2]);
      const frac = rational(BigInt(m[3]), BigInt(m[4]));
      const value = add(whole, frac);
      return m[1] ? rational(-value.n, value.d) : value;
    }
    if ((m = s.match(/^(-?)(\d+) ?\/ ?(\d+)$/))) {
      // 分數：3/4
      if (m[2].length > MAX_DIGITS || m[3].length > MAX_DIGITS) return null;
      const value = rational(BigInt(m[2]), BigInt(m[3]));
      return m[1] ? rational(-value.n, value.d) : value;
    }
    if ((m = s.match(/^(-?)(\d+\.?\d*|\.\d+)$/))) {
      // 整數或小數：12、0.25
      const value = digitsToRational(m[2].endsWith('.') ? m[2].slice(0, -1) : m[2]);
      return m[1] ? rational(-value.n, value.d) : value;
    }
  } catch {
    return null; // 分母是 0、數字太長
  }
  return null;
}

/** 答案是否已經是最簡（分數已約分；整數與小數一律算最簡） */
export function isSimplestForm(input) {
  const s = normalizeText(input);
  const m = s.match(/(\d+) ?\/ ?(\d+)$/);
  if (!m) return parseAnswer(s) !== null;
  return parseAnswer(s) !== null && gcd(BigInt(m[1]), BigInt(m[2])) === 1n;
}

/**
 * 比對學生答案與正確答案。數值相等就算對（1/2、2/4、0.5 都對）。
 * options.requireSimplest = true 時，分數必須約分到最簡才算對（7-3 第一週討論後決定）。
 */
export function compareAnswer(studentAnswer, correctAnswer, { requireSimplest = false } = {}) {
  const student = parseAnswer(studentAnswer);
  const correct = parseAnswer(correctAnswer);
  if (!student || !correct) return false;
  if (!rationalEquals(student, correct)) return false;
  return requireSimplest ? isSimplestForm(studentAnswer) : true;
}

// ===== 算式計算（不用 eval） =====

/**
 * 計算算式，回傳分數 { n, d }；算式看不懂或除以 0 時丟出 Error。
 * 支援：整數、小數、分數、帶分數、+ - × ÷ * /、括號。
 * 「3/4」這種「整數/整數」當作一個分數（比 × ÷ 優先），符合國小寫法：
 *   1 ÷ 3/4 = 1 ÷ (3/4) = 4/3
 */
export function evaluateExpression(input) {
  const s = normalizeText(input).replace(/[=＝]\s*[?？]?\s*$/, '').trim();
  if (!s) throw new Error('算式是空的');
  if (s.length > MAX_INPUT_LENGTH) throw new Error('算式太長');
  const tokens = tokenize(s);
  let pos = 0;
  let depth = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseExpr() {
    let value = parseTerm();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = next().value;
      const right = parseTerm();
      value = op === '+' ? add(value, right) : sub(value, right);
    }
    return value;
  }

  function parseTerm() {
    let value = parseFactor();
    while (peek()?.type === 'op' && (peek().value === '×' || peek().value === '÷' || peek().value === '/')) {
      const op = next().value;
      const right = parseFactor();
      value = op === '×' ? mul(value, right) : div(value, right);
    }
    return value;
  }

  function parseFactor() {
    const token = next();
    if (!token) throw new Error('算式不完整');
    if (token.type === 'num') return token.value;
    if (token.type === 'op' && token.value === '-') {
      const value = parseFactor();
      return rational(-value.n, value.d);
    }
    if (token.type === 'op' && token.value === '+') return parseFactor();
    if (token.type === 'lparen') {
      depth += 1;
      if (depth > 20) throw new Error('括號太多層');
      const value = parseExpr();
      if (next()?.type !== 'rparen') throw new Error('括號沒有成對');
      depth -= 1;
      return value;
    }
    throw new Error('算式看不懂');
  }

  const result = parseExpr();
  if (pos !== tokens.length) throw new Error('算式看不懂');
  return result;
}

function tokenize(s) {
  const tokens = [];
  let i = 0;
  const readNumber = () => {
    const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
    if (!m) return null;
    i += m[0].length;
    return m[0];
  };
  const skipSpaces = () => {
    while (s[i] === ' ') i += 1;
  };

  while (i < s.length) {
    const c = s[i];
    if (c === ' ') {
      i += 1;
      continue;
    }
    if (/[\d.]/.test(c)) {
      const first = readNumber();
      if (first === null) throw new Error('算式看不懂');
      const isInteger = !first.includes('.');
      const save = i;

      // 帶分數：整數 空格 整數/整數（例如 1 1/2）
      if (isInteger && s[i] === ' ') {
        skipSpaces();
        const m = s.slice(i).match(/^(\d+) ?\/ ?(\d+)/);
        if (m) {
          i += m[0].length;
          const value = add(digitsToRational(first), rational(BigInt(checkLen(m[1])), BigInt(checkLen(m[2]))));
          tokens.push({ type: 'num', value });
          continue;
        }
        i = save;
      }

      // 分數：整數/整數（例如 3/4），當作一個數字
      if (isInteger) {
        const m = s.slice(i).match(/^ ?\/ ?(\d+)(?![\d.])/);
        if (m) {
          i += m[0].length;
          const d = BigInt(checkLen(m[1]));
          if (d === 0n) throw new Error('分母不能是 0');
          tokens.push({ type: 'num', value: rational(BigInt(checkLen(first)), d) });
          continue;
        }
      }

      tokens.push({ type: 'num', value: digitsToRational(first) });
      continue;
    }
    if ('+-×÷/'.includes(c)) {
      tokens.push({ type: 'op', value: c });
      i += 1;
      continue;
    }
    if (c === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (c === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    throw new Error(`算式裡有看不懂的符號「${c}」`);
  }
  return tokens;
}

function checkLen(digits) {
  if (digits.length > MAX_DIGITS) throw new Error('數字太長');
  return digits;
}

/**
 * 驗算：算式算出來的值是否等於答案。看不懂的算式或答案一律回傳 false。
 * 用途：AI 列出的算式與答案不一致時，不建立題目草稿。
 */
export function checkExpression(expression, answer) {
  const expected = parseAnswer(answer);
  if (!expected) return false;
  try {
    return rationalEquals(evaluateExpression(expression), expected);
  } catch {
    return false;
  }
}
