// 把 AI 回覆裡的 LaTeX 數學寫法轉成國小學生看得懂的純文字（負責人：張○誠）
// 畫面一律用 textContent 顯示純文字，Gemini 偶爾會寫出 $\frac{3}{5}$ 這種寫法，學生只會看到一串符號。
// 提示詞要求「不要用 LaTeX」，這裡由程式再保險一次。
//
// 使用範例：
//   import { toPlainMath } from './_lib/plain-math.js';
//   reply = toPlainMath(reply);   // 「$\frac{3}{5}$ 根」→「3/5 根」
//
// 重要：檢查答案有沒有洩漏（例如 api/tutor.js 的 containsLeakedAnswer）之前要先轉換，
// 否則「$\frac{1}{8}$」這種寫法會躲過檢查。
//
// 只處理國小數學常見的寫法；看不懂的指令保留原文，不會刪掉內容。

// 數學區塊的包裝符號：$$…$$、$…$、\[…\]、\(…\)（不跨行，避免誤吃一般的金額符號）
const MATH_BLOCKS = [
  /\$\$([^$\n]{1,300})\$\$/g,
  /\$([^$\n]{1,300})\$/g,
  /\\\[([^\n]{1,300}?)\\\]/g,
  /\\\(([^\n]{1,300}?)\\\)/g,
];

// 直接換成符號的指令；(?![A-Za-z]) 確保 \le 不會吃到 \left 的開頭，\times3 也能轉換
const SYMBOLS = [
  [/\\times(?![A-Za-z])/g, '×'],
  [/\\cdot(?![A-Za-z])/g, '×'],
  [/\\div(?![A-Za-z])/g, '÷'],
  [/\\pm(?![A-Za-z])/g, '±'],
  [/\\leq?(?![A-Za-z])/g, '≤'],
  [/\\geq?(?![A-Za-z])/g, '≥'],
  [/\\neq?(?![A-Za-z])/g, '≠'],
  [/\\approx(?![A-Za-z])/g, '≈'],
  [/\\pi(?![A-Za-z])/g, 'π'],
  [/\^\s*\{\s*\\circ\s*\}|\^\s*\\circ(?![A-Za-z])/g, '°'],
  [/\\circ(?![A-Za-z])/g, '°'],
  [/\\%/g, '%'],
  [/\\left(?![A-Za-z])\s*|\\right(?![A-Za-z])\s*/g, ''],
  [/\\[,;:!]|\\ /g, ' '],
];

// 只留內容的指令：\text{公分}、\mathrm{cm}、\textbf{…}…
const KEEP_CONTENT = /\\(?:text|textbf|textrm|mathrm|mathbf|operatorname)\s*\{([^{}]*)\}/g;

// 最內層的分數：\frac{3}{5}、\dfrac{3}{5}、\tfrac{3}{5}，也接受 \frac35 這種省略大括號的寫法
const FRACTION = /\\[dt]?frac\s*(?:\{([^{}]*)\}|(\d))\s*(?:\{([^{}]*)\}|(\d))/;

/** 把文字裡的 LaTeX 數學寫法轉成純文字；不是字串時回傳空字串 */
export function toPlainMath(text) {
  if (typeof text !== 'string') return '';
  let out = text;
  if (/[\\$]/.test(out)) {
    for (const block of MATH_BLOCKS) {
      // 中間有中文（\text{…} 以外）就不是數學區塊，例如「$100 和 $200」，保留原文
      out = out.replace(block, (whole, inner) =>
        /\p{Script=Han}/u.test(inner.replace(KEEP_CONTENT, '')) ? whole : convertMath(inner, true));
    }
    // 沒有包在 $ 裡的 \frac、\times 也一起轉（區塊外不動 ~ 和大括號，避免改到一般文字）
    out = convertMath(out, false);
  }
  // Markdown 粗體 **重點** 只留文字
  return out.replace(/\*\*(.+?)\*\*/g, '$1');
}

function convertMath(text, inBlock) {
  let out = text;
  for (let i = 0; i < 20 && out.search(KEEP_CONTENT) !== -1; i += 1) {
    out = out.replace(KEEP_CONTENT, '$1');
  }
  // 由內往外轉分數（巢狀分數最多處理 10 層，避免異常輸入卡住）
  for (let i = 0; i < 10; i += 1) {
    const match = out.match(FRACTION);
    if (!match) break;
    const numerator = wrapIfNeeded((match[1] ?? match[2]).trim());
    const denominator = wrapIfNeeded((match[3] ?? match[4]).trim());
    const before = out.slice(0, match.index);
    // 帶分數：2\frac{4}{5} → 2 4/5（整數和分數之間補一個空格）
    const gap = /\d$/.test(before) ? ' ' : '';
    out = `${before}${gap}${numerator}/${denominator}${out.slice(match.index + match[0].length)}`;
  }
  for (const [pattern, symbol] of SYMBOLS) out = out.replace(pattern, symbol);
  if (!inBlock) return out;
  // 數學區塊裡：~ 是空格、單獨剩下的大括號（例如 {3}）拿掉
  return out.replace(/~/g, ' ').replace(/\{([^{}]*)\}/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
}

/** 分子或分母是算式（例如 3+1）時加括號，避免 3+1/5 被看成 3 + 1/5 */
function wrapIfNeeded(part) {
  if (/^-?[\d.]+$/.test(part) || isWrappedInParens(part)) return part;
  return `(${part})`;
}

/**
 * 整段是不是被「同一組」括號包住。
 * (1+2)、((1+2)+3) 是；(1+2)+(3+4) 頭尾雖然是括號，但不是同一組，所以不是。
 */
function isWrappedInParens(part) {
  if (!part.startsWith('(') || !part.endsWith(')')) return false;
  let depth = 0;
  for (let i = 0; i < part.length; i += 1) {
    if (part[i] === '(') depth += 1;
    else if (part[i] === ')') depth -= 1;
    // 還沒到最後一個字，最外層的括號就關上了（或右括號比左括號多）
    if (depth <= 0 && i < part.length - 1) return false;
  }
  return depth === 0;
}
