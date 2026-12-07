// 前端呼叫後端的唯一入口（負責人：張○誠）
// 規則：其他前端檔案不要自己寫後端網址、也不要直接讀寫 Firestore，一律呼叫這裡的函式。
// 函式與回傳格式依照 docs/合作分工表.md 7-4，改格式前要先三人討論。
//
// 使用方式（在自己的 .js 檔最上面）：
//   import { api } from './api.js';
//   const user = await api.login('99901', '密碼');
//
// 三種模式：
//   1. 假資料模式（mock）：網址加 ?mock=1，或用檔案直接打開網頁（file://）。
//      完全不連網路，回傳 mock-data.js 的假資料，適合只做畫面時使用。
//      網址改成 ?mock=limited，可以測試「今天的 AI 次數用完了」的畫面。
//   2. 本機假資料庫模式（fake）：在自己電腦執行 npm run dev，且 .env 設定 USE_FAKE_DB=1。
//      會呼叫真的後端（例如真的 Gemini），但登入和資料庫都是假的，不需要 Firebase 金鑰。
//   3. 正式模式（live）：Vercel 網址，用 Firebase 帳號登入、讀寫真的資料庫。
//
// 錯誤處理：發生錯誤時函式會丟出 ApiError，error.message 是可以直接顯示給學生看的中文。
// AI 次數用完時不會丟錯誤，而是回傳 { limited: true }，請顯示「今天的 AI 次數用完了，明天再來」。

import { firebaseConfig, FIREBASE_SDK_VERSION, STUDENT_EMAIL_DOMAIN } from './firebase-config.js';
import * as mock from './mock-data.js';

// ===== 模式判斷 =====

const loc = globalThis.location ?? { protocol: 'file:', search: '', hostname: '' };
const params = new URLSearchParams(loc.search);
const mockParam = params.get('mock') ?? readStorage('localStorage', 'teachbot.mock');
const IS_LOCALHOST = ['localhost', '127.0.0.1', '[::1]'].includes(loc.hostname);

/** 是否為假資料模式（不連網路） */
export const MOCK_MODE = loc.protocol === 'file:' || mockParam === '1' || mockParam === 'limited';
const MOCK_LIMITED = mockParam === 'limited';
const MOCK_DELAY_MS = 300;

// 「我的題庫」一次最多讀幾題（firestore.rules 也限制查詢必須加上 limit，且不超過 50）
const MY_QUESTIONS_LIMIT = 50;

const SESSION_KEY = 'teachbot.fakeSession';

/** api.js 丟出的錯誤；message 是可以直接顯示給學生的中文 */
export class ApiError extends Error {
  constructor(message, { status = 0, cause } = {}) {
    super(message, { cause });
    this.name = 'ApiError';
    this.status = status;
  }
}

// ===== 登入 =====

let currentUser = null;

/**
 * 登入。code 是 5 位數代號（例如 99901），password 是老師發的密碼。
 * 回傳使用者資料 { uid, studentCode, classId, robotId, robotName, robotSkin }。
 * 還沒選機器人的學生，robotId、robotName、robotSkin 會是 null。
 */
export async function login(code, password) {
  const studentCode = String(code ?? '').trim();
  if (!/^\d{5}$/.test(studentCode)) {
    throw new ApiError('代號要是 5 位數字，例如 50101');
  }

  const mode = await getMode();
  if (mode !== 'live') {
    if (mode === 'mock') await delay();
    writeStorage('sessionStorage', SESSION_KEY, studentCode);
    currentUser = fakeUserFor(studentCode, mode);
    return { ...currentUser };
  }

  if (!password) throw new ApiError('請輸入密碼');
  const fb = await loadFirebase();
  let credential;
  try {
    credential = await fb.authMod.signInWithEmailAndPassword(
      fb.auth,
      `${studentCode}@${STUDENT_EMAIL_DOMAIN}`,
      password,
    );
  } catch (err) {
    throw new ApiError(loginErrorMessage(err?.code), { status: 401, cause: err });
  }
  currentUser = await loadUserProfile(fb, credential.user.uid, studentCode);
  return { ...currentUser };
}

/** 登出 */
export async function logout() {
  currentUser = null;
  removeStorage('sessionStorage', SESSION_KEY);
  if (firebasePromise) {
    const fb = await firebasePromise;
    await fb.authMod.signOut(fb.auth);
  }
}

/** 取得目前登入的使用者；沒有登入時回傳 null（重新整理頁面後也能取回） */
export async function getCurrentUser() {
  if (currentUser) return { ...currentUser };
  const mode = await getMode();
  if (mode !== 'live') {
    const code = readStorage('sessionStorage', SESSION_KEY);
    if (!code) return null;
    currentUser = fakeUserFor(code, mode);
    return { ...currentUser };
  }
  const fb = await loadFirebase();
  await fb.auth.authStateReady();
  const user = fb.auth.currentUser;
  if (!user) return null;
  const studentCode = String(user.email ?? '').split('@')[0];
  currentUser = await loadUserProfile(fb, user.uid, studentCode);
  return { ...currentUser };
}

/**
 * 儲存自己的機器人（機器人工坊按下「裝備」時呼叫）。
 * robotId：造型編號，例如 'classic'、'dragon'（清單見 mock-data.js 的 ROBOT_IDS）
 * robotSkin：閃電型 classic 是 'blue'、'red'、'green'，其他造型一律是 'original'
 * robotName：暱稱，2～10 個中文字
 * 回傳更新後的使用者資料（和 login() 相同格式）。
 */
export async function saveRobot({ robotId, robotSkin, robotName } = {}) {
  const robot = {
    robotId: String(robotId ?? ''),
    robotSkin: String(robotSkin ?? ''),
    robotName: String(robotName ?? '').trim(),
  };
  if (!isValidRobot(robot)) throw new ApiError('機器人的造型或暱稱不正確，請重新選擇');

  const user = await requireUser();
  const mode = await getMode();
  if (mode !== 'live') {
    if (mode === 'mock') await delay();
    // 假資料模式：存在瀏覽器裡，重新整理後還在
    writeStorage('localStorage', robotStorageKey(user.studentCode), JSON.stringify(robot));
    currentUser = { ...user, ...robot };
    return { ...currentUser };
  }

  const fb = await loadFirebase();
  // 欄位要和 firestore.rules 的 validUser() 完全一致，多一個或少一個都會被拒絕
  const data = { studentCode: user.studentCode, classId: user.classId, ...robot };
  try {
    await fb.fsMod.setDoc(fb.fsMod.doc(fb.db, 'users', user.uid), data);
  } catch (err) {
    throw new ApiError('儲存機器人失敗，請稍後再試', { cause: err });
  }
  currentUser = { ...user, ...robot };
  return { ...currentUser };
}

/** 目前的模式：'mock'（假資料）、'fake'（本機假資料庫）、'live'（正式） */
export async function getMode() {
  if (MOCK_MODE) return 'mock';
  const info = await getBackendInfo();
  return info.fakeDb === true ? 'fake' : 'live';
}

// ===== ① 題目掃描（後端：呂○蓁 api/problem.js） =====

/**
 * 送出題目照片。image 是 canvas.toDataURL('image/jpeg', 0.8) 產生的字串
 * （開頭是 data:image/...;base64,）。請先縮小到長邊 1600 像素以內再送。
 * 回傳 { text }；次數用完回傳 { limited: true }。
 */
export async function scan(image) {
  if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(image)) {
    throw new ApiError('圖片格式不正確，請重新拍照或選擇圖片');
  }
  const mockFn = () => ({ ...mock.mockScanResult });
  return runAi(mockFn, () => callBackend('/api/problem', { action: 'scan', image }, mockFn));
}

/**
 * 送出學生確認（或修正）後的題目文字。
 * 回傳 { draftId, grade, unit, difficulty }；不適合的題目回傳 { rejected: true, reason }。
 */
export async function confirmProblem(text) {
  const clean = String(text ?? '').trim();
  if (!clean) throw new ApiError('請先輸入題目');
  // 假資料模式：題目裡沒有數字就當作不適合，方便測試婉拒畫面
  const mockFn = () => (/\d/.test(clean) ? { ...mock.mockConfirmResult } : { ...mock.mockRejectedResult });
  return runAi(mockFn, () => callBackend('/api/problem', { action: 'confirm', text: clean }, mockFn));
}

// ===== ② 引導機器人（後端：呂○蓁 api/tutor.js） =====

const mockTutorSteps = new Map();

/**
 * 跟引導機器人說一句話（或回答答案）。
 * 回傳 { reply, solved }；solved 為 true 代表學生已經算出正確答案（由程式比對，不是 AI 判斷）。
 */
export async function tutor(draftId, message) {
  const clean = String(message ?? '').trim();
  if (!draftId) throw new ApiError('找不到這一題，請重新上傳題目');
  if (!clean) throw new ApiError('請先輸入想說的話');
  const mockFn = () => {
    if (mock.mockAnswerEquals(clean, mock.mockTutorAnswer)) {
      return { reply: mock.mockTutorSolvedReply, solved: true };
    }
    const step = mockTutorSteps.get(draftId) ?? 0;
    mockTutorSteps.set(draftId, step + 1);
    const replies = mock.mockTutorReplies;
    return { reply: replies[Math.min(step, replies.length - 1)], solved: false };
  };
  return runAi(mockFn, () => callBackend('/api/tutor', { draftId, message: clean }, mockFn));
}

// ===== ③ 笨笨機器人（後端：張○誠 api/dumbbot.js） =====

/** 取得笨笨的兩種解法（一對一錯）。回傳 { text, options: { A, B } } */
export async function dumbbotChallenge(draftId) {
  if (!draftId) throw new ApiError('找不到這一題，請重新上傳題目');
  const mockFn = () => structuredClone(mock.mockDumbbotChallenge);
  return runAi(mockFn, () => callBackend('/api/dumbbot', { action: 'challenge', draftId }, mockFn));
}

/**
 * 學生指出笨笨「錯的那一種解法」並說明原因。
 * choice 是 'A' 或 'B'；explanation 是學生的說明。
 * 回傳 { pass, feedback, questionId }；通過時 questionId 是收錄進題庫的題目編號。
 */
export async function dumbbotJudge(draftId, choice, explanation) {
  const pick = String(choice ?? '').trim().toUpperCase();
  const clean = String(explanation ?? '').trim();
  if (!draftId) throw new ApiError('找不到這一題，請重新上傳題目');
  if (pick !== 'A' && pick !== 'B') throw new ApiError('請選擇 A 或 B');
  if (!clean) throw new ApiError('請說明笨笨哪裡做錯了');
  // 假資料模式：選對錯誤選項、而且說明至少 8 個字就算通過
  const mockFn = () =>
    pick === mock.mockDumbbotWrongOption && clean.length >= 8 ? { ...mock.mockJudgePass } : { ...mock.mockJudgeFail };
  return runAi(mockFn, () =>
    callBackend('/api/dumbbot', { action: 'judge', draftId, choice: pick, explanation: clean }, mockFn),
  );
}

// ===== ④ 我的題庫 =====

/** 讀取自己的題庫（不含答案），新的在前面。最多 50 題。 */
export async function listMyQuestions() {
  const mode = await getMode();
  if (mode !== 'live') {
    if (mode === 'mock') await delay();
    return structuredClone(mock.mockMyQuestions);
  }
  const user = await requireUser();
  const fb = await loadFirebase();
  const { collection, query, where, limit, getDocs } = fb.fsMod;
  let snap;
  try {
    snap = await getDocs(
      query(collection(fb.db, 'questions'), where('ownerUid', '==', user.uid), limit(MY_QUESTIONS_LIMIT)),
    );
  } catch (err) {
    throw new ApiError('讀取題庫失敗，請稍後再試', { cause: err });
  }
  return snap.docs
    .map((d) => ({ questionId: d.id, ...toPlainData(d.data()) }))
    .sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

// ===== ⑤ 對電腦對戰（後端：張○誠 api/battle.js） =====

/**
 * 電腦出題。usedIds 是這場已經出過的電腦題目編號陣列。
 * 回傳 { questionId, text, difficulty }（不含答案）。
 */
export async function computerAttack(usedIds = []) {
  const used = Array.isArray(usedIds) ? usedIds.map(String) : [];
  const mockFn = () => {
    const pool = mock.mockComputerQuestions;
    const unused = pool.filter((q) => !used.includes(q.questionId));
    const list = unused.length > 0 ? unused : pool;
    return { ...list[Math.floor(Math.random() * list.length)] };
  };
  if (MOCK_MODE) {
    await delay();
    return mockFn();
  }
  return callBackend('/api/battle', { action: 'computerAttack', usedIds: used }, mockFn);
}

/** 送出學生對電腦題目的答案。回傳 { correct }（由後端程式比對） */
export async function checkAnswer(questionId, answer) {
  if (!questionId) throw new ApiError('找不到這一題');
  const clean = String(answer ?? '').trim();
  if (!clean) throw new ApiError('請先輸入答案');
  const mockFn = () => {
    const correctAnswer = mock.mockComputerAnswers[questionId];
    if (correctAnswer === undefined) throw new ApiError('找不到這一題');
    return { correct: mock.mockAnswerEquals(clean, correctAnswer) };
  };
  if (MOCK_MODE) {
    await delay();
    return mockFn();
  }
  return callBackend('/api/battle', { action: 'answer', questionId, answer: clean }, mockFn);
}

/** 也可以用 api.函式名稱() 的方式呼叫 */
export const api = {
  login,
  logout,
  getCurrentUser,
  getMode,
  saveRobot,
  scan,
  confirmProblem,
  tutor,
  dumbbotChallenge,
  dumbbotJudge,
  listMyQuestions,
  computerAttack,
  checkAnswer,
};
export default api;

// ===== 以下是內部工具，其他檔案不用呼叫 =====

/** 會用到 AI 的函式：假資料模式直接回假資料，其他模式呼叫後端 */
async function runAi(mockFn, liveFn) {
  if (MOCK_MODE) {
    await delay();
    return MOCK_LIMITED ? { limited: true } : mockFn();
  }
  return liveFn();
}

/** 呼叫後端；自動帶上登入憑證。本機開發時，後端檔案還沒建立（404）就改回傳假資料。 */
async function callBackend(path, body, mockFallback) {
  const token = await getAuthToken();
  if (!token) throw new ApiError('請先登入', { status: 401 });

  let res;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new ApiError('網路連線有問題，請檢查網路後再試一次', { cause: err });
  }

  if (res.status === 404 && IS_LOCALHOST && mockFallback) {
    console.warn(`[api.js] ${path} 還沒完成，先回傳假資料`);
    return mockFallback();
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // 回應不是 JSON，下面統一處理
  }
  if (!res.ok) {
    throw new ApiError(data?.error || '伺服器發生錯誤，請稍後再試', { status: res.status });
  }
  if (data === null) throw new ApiError('伺服器回應格式錯誤，請稍後再試', { status: res.status });
  return data;
}

async function getAuthToken() {
  const mode = await getMode();
  if (mode === 'fake') {
    const code = readStorage('sessionStorage', SESSION_KEY);
    return code ? `fake:${code}` : null;
  }
  const fb = await loadFirebase();
  await fb.auth.authStateReady();
  return fb.auth.currentUser ? fb.auth.currentUser.getIdToken() : null;
}

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new ApiError('請先登入', { status: 401 });
  return user;
}

// 向後端詢問目前是不是本機假資料庫模式（只問一次）
let backendInfoPromise = null;
function getBackendInfo() {
  backendInfoPromise ??= fetch('/api/health')
    .then((res) => (res.ok ? res.json() : {}))
    .catch(() => ({}));
  return backendInfoPromise;
}

// 需要時才從 Google 官方 CDN 載入 Firebase（假資料模式完全不載入）
let firebasePromise = null;
function loadFirebase() {
  firebasePromise ??= (async () => {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
    const [appMod, authMod, fsMod] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-auth.js`),
      import(`${base}/firebase-firestore.js`),
    ]);
    const app = appMod.initializeApp(firebaseConfig);
    const auth = authMod.getAuth(app);
    // 關掉分頁就登出，避免下一位同學用同一台平板時還是上一個人的帳號
    await authMod.setPersistence(auth, authMod.browserSessionPersistence);
    const db = fsMod.getFirestore(app);
    return { auth, db, authMod, fsMod };
  })().catch((err) => {
    firebasePromise = null;
    throw new ApiError('無法連線到登入服務，請檢查網路後再試一次', { cause: err });
  });
  return firebasePromise;
}

async function loadUserProfile(fb, uid, studentCode) {
  const fallback = { uid, studentCode, classId: studentCode.slice(0, 3), robotId: null, robotName: null, robotSkin: null };
  try {
    const snap = await fb.fsMod.getDoc(fb.fsMod.doc(fb.db, 'users', uid));
    return snap.exists() ? { ...fallback, ...toPlainData(snap.data()), uid } : fallback;
  } catch (err) {
    console.warn('[api.js] 讀取使用者資料失敗，先使用預設值', err?.code ?? err);
    return fallback;
  }
}

function fakeUserFor(studentCode, mode) {
  return {
    ...mock.mockUser,
    ...readSavedRobot(studentCode),
    uid: `${mode}-${studentCode}`,
    studentCode,
    classId: studentCode.slice(0, 3),
  };
}

// 機器人的檢查規則和 firestore.rules 的 validRobot()、validUser() 相同
function isValidRobot({ robotId, robotSkin, robotName }) {
  const skinOk = robotId === mock.CLASSIC_ROBOT_ID
    ? mock.CLASSIC_SKINS.includes(robotSkin)
    : mock.OTHER_ROBOT_IDS.includes(robotId) && robotSkin === 'original';
  return skinOk && mock.ROBOT_NAME_PATTERN.test(robotName);
}

function robotStorageKey(studentCode) {
  return `teachbot.robot.${studentCode}`;
}

/** 假資料模式存在瀏覽器裡的機器人；沒有或格式不對時回傳空物件 */
function readSavedRobot(studentCode) {
  try {
    const saved = JSON.parse(readStorage('localStorage', robotStorageKey(studentCode)) ?? 'null');
    if (!saved || !isValidRobot(saved)) return {};
    return { robotId: saved.robotId, robotSkin: saved.robotSkin, robotName: saved.robotName };
  } catch {
    return {};
  }
}

function loginErrorMessage(code) {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/invalid-email':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return '代號或密碼不正確';
    case 'auth/too-many-requests':
      return '嘗試太多次了，請等一下再試';
    case 'auth/network-request-failed':
      return '網路連線有問題，請檢查網路後再試一次';
    default:
      return '登入失敗，請稍後再試';
  }
}

// Firestore 的時間欄位轉成 ISO 字串，畫面比較好處理
function toPlainData(data) {
  const result = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    result[key] = value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value;
  }
  return result;
}

function delay() {
  return new Promise((resolve) => setTimeout(resolve, MOCK_DELAY_MS));
}

function readStorage(kind, key) {
  try {
    return globalThis[kind]?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(kind, key, value) {
  try {
    globalThis[kind]?.setItem(key, value);
  } catch {
    // 瀏覽器不允許儲存時（例如無痕模式的某些設定），重新整理後需要重新登入
  }
}

function removeStorage(kind, key) {
  try {
    globalThis[kind]?.removeItem(key);
  } catch {
    // 忽略
  }
}
