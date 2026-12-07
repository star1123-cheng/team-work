// 前端假資料（負責人：張○誠）
// 用途：後端還沒完成、或網址加上 ?mock=1 時，api.js 會回傳這裡的資料，
// 讓呂○蓁、余○靜不用等後端就能先做畫面。
// 注意：
// - 這些全部是示範用的假資料，學生代號一律用不存在的 999 班，不可放真實姓名。
// - 欄位格式依照 docs/合作分工表.md 第七節，改格式前要先三人討論。

// 機器人的預設清單（依余○靜的機器人工坊 public/js/ui/robot-catalog.js）。
// 這裡改了，firestore.rules 的 validRobot() 也要一起改。
// ROBOT_NAMES：舊版的固定名字，暱稱製造所會把它當成預設值；新的暱稱由三段詞組成，只檢查是不是 2～10 個中文字。
export const ROBOT_NAMES = ['閃電號', '火箭號', '星光號', '鋼鐵號', '旋風號', '彩虹號'];
// 閃電型（classic）可以選三種顏色，其他造型只有專屬配色 original
export const CLASSIC_ROBOT_ID = 'classic';
export const CLASSIC_SKINS = ['blue', 'red', 'green'];
export const OTHER_ROBOT_IDS = ['dragon', 'rabbit', 'shadow', 'angel', 'titan', 'cat', 'cosmic'];
export const ROBOT_IDS = [CLASSIC_ROBOT_ID, ...OTHER_ROBOT_IDS];
export const ROBOT_SKINS = [...CLASSIC_SKINS, 'original'];
export const ROBOT_NAME_PATTERN = /^[一-龥]{2,10}$/;

// 登入後的使用者資料（7-2 users/{uid}，另外附上 uid）
export const mockUser = {
  uid: 'mock-99901',
  studentCode: '99901',
  classId: '999',
  robotId: 'classic',
  robotName: '閃電號',
  robotSkin: 'blue',
};

// ① 題目掃描：api.scan() 的回傳
export const mockScanResult = {
  text: '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？',
};

// ① 確認題目：api.confirmProblem() 的回傳
export const mockConfirmResult = {
  draftId: 'draft_mock_01',
  grade: 6,
  unit: '分數除法',
  difficulty: 2,
};

// 題目不適合時的回傳範例（例如不是數學題）
export const mockRejectedResult = {
  rejected: true,
  reason: '這張照片看起來不是數學題，請換一張試試看。',
};

// ② 引導機器人：依序回覆的台詞，學生答出 mockTutorAnswer 時 solved 變成 true
export const mockTutorAnswer = '1/4';
export const mockTutorReplies = [
  '我們先看看題目：一桶油有多少公升？要分給幾個人？',
  '很好！「平分給 3 人」要用什麼算法呢？',
  '對，用除法。那 3/4 ÷ 3 可以怎麼想？可以先想成 3 個 1/4 分給 3 個人。',
  '每個人分到幾個 1/4 呢？算出答案後告訴我。',
];
export const mockTutorSolvedReply = '答對了！你已經會了，接下來去教教笨笨機器人吧！';

// ③ 笨笨機器人挑戰：api.dumbbotChallenge() 的回傳（一對一錯）
export const mockDumbbotChallenge = {
  text: '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？',
  options: {
    A: '3/4 ÷ 3 = 3/4 × 1/3 = 3/12 = 1/4，每人分到 1/4 公升。',
    B: '3/4 ÷ 3 = (3÷3)/(4÷3)，分子分母都除以 3，所以每人分到 1/(4/3) 公升。',
  },
};
// 假資料裡錯的是 B（真的後端會隨機放在 A 或 B，前端拿不到答案）
export const mockDumbbotWrongOption = 'B';

// ③ 評判結果：api.dumbbotJudge() 的回傳範例
export const mockJudgePass = {
  pass: true,
  feedback: '哇！原來除以 3 不能把分子和分母都除以 3，笨笨懂了，謝謝你！',
  questionId: 'q_mock_new',
};
export const mockJudgeFail = {
  pass: false,
  feedback: '嗯……笨笨還是不太懂，你可以說說 B 哪一步做錯了嗎？',
  questionId: null,
};

// ④ 我的題庫：api.listMyQuestions() 的回傳（7-2 questions，另外附上 questionId，不含答案）
export const mockMyQuestions = [
  {
    questionId: 'q_mock_01',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？',
    grade: 6,
    unit: '分數除法',
    difficulty: 2,
    misconception: '除以整數時，分子和分母同時除',
    createdAt: '2026-11-20T08:30:00.000Z',
  },
  {
    questionId: 'q_mock_02',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '一條緞帶長 2.4 公尺，剪成 3 段一樣長，每段長幾公尺？',
    grade: 5,
    unit: '小數除法',
    difficulty: 1,
    misconception: '商的小數點沒有對齊被除數的小數點',
    createdAt: '2026-11-21T08:30:00.000Z',
  },
  {
    questionId: 'q_mock_03',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '小明有 1 1/2 盒餅乾，吃掉 3/4 盒，還剩幾盒？',
    grade: 5,
    unit: '異分母分數減法',
    difficulty: 2,
    misconception: '分子減分子、分母減分母',
    createdAt: '2026-11-22T08:30:00.000Z',
  },
  {
    questionId: 'q_mock_04',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '0.6 × 0.4 是多少？',
    grade: 5,
    unit: '小數乘法',
    difficulty: 1,
    misconception: '積的小數位數只看其中一個因數',
    createdAt: '2026-11-23T08:30:00.000Z',
  },
  {
    questionId: 'q_mock_05',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '2/3 ÷ 4/5 是多少？',
    grade: 6,
    unit: '分數除法',
    difficulty: 2,
    misconception: '除數沒有顛倒，直接分子除分子、分母除分母',
    createdAt: '2026-11-24T08:30:00.000Z',
  },
  {
    questionId: 'q_mock_06',
    ownerUid: 'mock-99901',
    classId: '999',
    text: '一個長方形面積是 7.2 平方公分，長是 4.5 公分，寬是幾公分？',
    grade: 6,
    unit: '小數除法',
    difficulty: 3,
    misconception: '除數是小數時，只移動除數的小數點',
    createdAt: '2026-11-25T08:30:00.000Z',
  },
];

// ⑤ 電腦題庫：api.computerAttack() 從這裡挑題（前端看得到的部分，不含答案）
export const mockComputerQuestions = [
  { questionId: 'cpu_mock_01', text: '1.2 × 2 是多少？', difficulty: 1 },
  { questionId: 'cpu_mock_02', text: '3/5 + 1/5 是多少？', difficulty: 1 },
  { questionId: 'cpu_mock_03', text: '2/3 × 3/4 是多少？', difficulty: 2 },
  { questionId: 'cpu_mock_04', text: '4.5 ÷ 0.9 是多少？', difficulty: 2 },
  { questionId: 'cpu_mock_05', text: '2 1/2 ÷ 5/6 是多少？', difficulty: 3 },
  { questionId: 'cpu_mock_06', text: '(1/2 + 1/3) × 6 是多少？', difficulty: 3 },
];

// 假資料專用的電腦題答案，只給假資料模式的 api.checkAnswer() 使用。
// 真正的電腦題庫答案只放在後端（api/_data/computer-bank.json），不會傳到前端。
export const mockComputerAnswers = {
  cpu_mock_01: '2.4',
  cpu_mock_02: '4/5',
  cpu_mock_03: '1/2',
  cpu_mock_04: '5',
  cpu_mock_05: '3',
  cpu_mock_06: '5',
};

// ⑤ 對戰狀態物件範例（7-5），讓余○靜先用來排版對戰畫面。
// 正式對戰請用 battle-rules.js 的 createBattle() 建立（第 1 週第 5 天提供）。
export const mockBattleState = {
  mode: 'computer',
  players: ['mock-99901', 'computer'],
  hp: { 'mock-99901': 5, computer: 3 },
  attacker: 'mock-99901',
  phase: 'answering',
  currentQuestion: { questionId: 'q_mock_01', text: '一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？', difficulty: 2 },
  deadline: Date.now() + 90 * 1000,
  usedQuestionIds: ['q_mock_04', 'cpu_mock_02'],
  round: 3,
  winner: null,
};

// 假資料模式用的簡單答案比對：把整數、小數、分數、帶分數換成數值再比較。
// 正式的比對由後端 api/_lib/answer.js 負責（用分數精確計算，不用 eval）。
export function mockAnswerEquals(studentAnswer, correctAnswer) {
  const a = toNumber(studentAnswer);
  const b = toNumber(correctAnswer);
  return a !== null && b !== null && Math.abs(a - b) < 1e-9;
}

function toNumber(value) {
  const s = String(value ?? '').trim().replace(/\s+/g, ' ');
  let m;
  if ((m = s.match(/^(-?)(\d+) (\d+)\/(\d+)$/))) {
    const sign = m[1] ? -1 : 1;
    return Number(m[4]) === 0 ? null : sign * (Number(m[2]) + Number(m[3]) / Number(m[4]));
  }
  if ((m = s.match(/^(-?\d+)\/(\d+)$/))) {
    return Number(m[2]) === 0 ? null : Number(m[1]) / Number(m[2]);
  }
  if (/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return Number(s);
  return null;
}
