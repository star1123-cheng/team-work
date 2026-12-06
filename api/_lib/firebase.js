// 連線 Firestore、驗證登入（負責人：張○誠）
//
// 兩種模式：
//   - 正式：用 Vercel 環境變數裡的服務帳戶（FIREBASE_PROJECT_ID、FIREBASE_CLIENT_EMAIL、FIREBASE_PRIVATE_KEY）
//     連線真的 Firestore，用 Firebase Authentication 驗證學生的登入憑證。
//   - 本機假資料庫：.env 設定 USE_FAKE_DB=1 時，資料存在記憶體裡（重新啟動就清空），
//     登入憑證用 api.js 產生的「fake:代號」。沒有 Firebase 金鑰的組員也能開發。
//     為了安全，在 Vercel 上（不管正式或預覽網址）一律不會啟用假資料庫。
//
// 使用範例：
//   import { verifyUser, getDoc, setDoc, SERVER_TIME } from './_lib/firebase.js';
//   const user = await verifyUser(request);            // { uid, studentCode, classId }
//   await setDoc('drafts', draftId, { ownerUid: user.uid, text, createdAt: SERVER_TIME });
//   const draft = await getDoc('drafts', draftId);     // 找不到回傳 null
//
// 所有函式的第一個參數都是集合名稱（users、questions、answers、drafts、usage），
// 欄位格式依照 docs/合作分工表.md 7-2。

import { HttpError } from './http.js';

const ON_VERCEL = Boolean(process.env.VERCEL);
const STUDENT_EMAIL_DOMAIN = 'teachbot.example';

if (process.env.USE_FAKE_DB === '1' && ON_VERCEL) {
  console.warn('[firebase] Vercel 上不允許 USE_FAKE_DB，已改用正式資料庫');
}

/** 是否為本機假資料庫模式 */
export const FAKE_DB = process.env.USE_FAKE_DB === '1' && !ON_VERCEL;

/** 寫入時放在欄位裡，代表「伺服器時間」，例如 { createdAt: SERVER_TIME } */
export const SERVER_TIME = Object.freeze({ __teachbotServerTime: true });

/** 環境變數裡的私密金鑰是用字面上的 \n 存放，要換回真正的換行 */
export function normalizePrivateKey(raw) {
  return String(raw ?? '').replace(/\\n/g, '\n');
}

// ===== 正式模式：firebase-admin（需要時才載入） =====

let adminPromise = null;

function loadAdmin() {
  adminPromise ??= (async () => {
    const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } = process.env;
    if (!FIREBASE_PROJECT_ID || !FIREBASE_CLIENT_EMAIL || !FIREBASE_PRIVATE_KEY) {
      throw new Error('Firebase 環境變數沒有設定完整（本機開發請在 .env 設定 USE_FAKE_DB=1）');
    }
    const [{ initializeApp, getApps, cert }, firestoreMod, { getAuth }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/firestore'),
      import('firebase-admin/auth'),
    ]);
    const app =
      getApps()[0] ??
      initializeApp({
        credential: cert({
          projectId: FIREBASE_PROJECT_ID,
          clientEmail: FIREBASE_CLIENT_EMAIL,
          privateKey: normalizePrivateKey(FIREBASE_PRIVATE_KEY),
        }),
      });
    return { db: firestoreMod.getFirestore(app), auth: getAuth(app), FieldValue: firestoreMod.FieldValue };
  })().catch((err) => {
    adminPromise = null;
    throw err;
  });
  return adminPromise;
}

/** 需要使用 Firestore 進階功能時才用（例如複雜查詢）；假資料庫模式不能用 */
export async function getAdminFirestore() {
  if (FAKE_DB) throw new Error('假資料庫模式不支援 getAdminFirestore()');
  return (await loadAdmin()).db;
}

// ===== 本機假資料庫：存在記憶體裡 =====

const fakeStore = new Map(); // 集合名稱 → Map(文件 ID → 資料)

function fakeCollection(name) {
  if (!fakeStore.has(name)) fakeStore.set(name, new Map());
  return fakeStore.get(name);
}

/** 測試用：清空假資料庫 */
export function resetFakeDb() {
  fakeStore.clear();
}

// ===== 驗證登入 =====

/**
 * 從請求標頭 Authorization: Bearer <token> 驗證學生身分。
 * 成功回傳 { uid, studentCode, classId }；失敗丟出 401／403 的 HttpError。
 */
export async function verifyUser(request) {
  const header = request.headers.get('authorization') ?? '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new HttpError(401, '請先登入');
  const token = match[1].trim();

  if (FAKE_DB) {
    const fake = token.match(/^fake:(\d{5})$/);
    if (!fake) throw new HttpError(401, '請先登入（本機假資料庫模式）');
    const studentCode = fake[1];
    return { uid: `fake-${studentCode}`, studentCode, classId: studentCode.slice(0, 3) };
  }

  const { auth } = await loadAdmin();
  let decoded;
  try {
    decoded = await auth.verifyIdToken(token);
  } catch {
    throw new HttpError(401, '登入已過期，請重新登入');
  }
  const [studentCode, domain] = String(decoded.email ?? '').split('@');
  if (domain !== STUDENT_EMAIL_DOMAIN || !/^\d{5}$/.test(studentCode ?? '')) {
    throw new HttpError(403, '這個帳號不能使用本系統');
  }
  return { uid: decoded.uid, studentCode, classId: studentCode.slice(0, 3) };
}

// ===== 讀寫文件 =====

/** 讀取一份文件；找不到回傳 null。時間欄位會轉成 ISO 字串。 */
export async function getDoc(collection, id) {
  checkPath(collection, id);
  if (FAKE_DB) {
    const data = fakeCollection(collection).get(id);
    return data ? structuredClone(data) : null;
  }
  const { db } = await loadAdmin();
  const snap = await db.collection(collection).doc(id).get();
  return snap.exists ? toPlainData(snap.data()) : null;
}

/** 寫入一份文件（整份覆蓋）；options.merge = true 時只更新有給的欄位 */
export async function setDoc(collection, id, data, { merge = false } = {}) {
  checkPath(collection, id);
  if (FAKE_DB) {
    const col = fakeCollection(collection);
    const prepared = prepareFake(data);
    col.set(id, merge ? { ...(col.get(id) ?? {}), ...prepared } : prepared);
    return;
  }
  const { db, FieldValue } = await loadAdmin();
  await db.collection(collection).doc(id).set(prepareReal(data, FieldValue), { merge });
}

/** 新增一份文件，自動產生 ID 並回傳 */
export async function addDoc(collection, data) {
  checkPath(collection);
  if (FAKE_DB) {
    const id = `fake_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    fakeCollection(collection).set(id, prepareFake(data));
    return id;
  }
  const { db, FieldValue } = await loadAdmin();
  const ref = await db.collection(collection).add(prepareReal(data, FieldValue));
  return ref.id;
}

/** 更新文件的部分欄位；文件不存在時丟出 404 的 HttpError */
export async function updateDoc(collection, id, data) {
  checkPath(collection, id);
  if (FAKE_DB) {
    const col = fakeCollection(collection);
    if (!col.has(id)) throw new HttpError(404, '找不到資料');
    col.set(id, { ...col.get(id), ...prepareFake(data) });
    return;
  }
  const { db, FieldValue } = await loadAdmin();
  try {
    await db.collection(collection).doc(id).update(prepareReal(data, FieldValue));
  } catch (err) {
    if (err?.code === 5) throw new HttpError(404, '找不到資料'); // 5 = NOT_FOUND
    throw err;
  }
}

/** 刪除一份文件（不存在也不會出錯） */
export async function deleteDoc(collection, id) {
  checkPath(collection, id);
  if (FAKE_DB) {
    fakeCollection(collection).delete(id);
    return;
  }
  const { db } = await loadAdmin();
  await db.collection(collection).doc(id).delete();
}

/**
 * 依欄位查詢（只支援「等於」），一定要給 limit（最多 100）。
 * 例：listDocs('questions', { where: { ownerUid: uid }, limit: 50 })
 * 回傳 [{ id, ...資料 }]。
 */
export async function listDocs(collection, { where = {}, limit } = {}) {
  checkPath(collection);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error('listDocs 一定要給 limit（1～100）');
  }
  const conditions = Object.entries(where);
  if (FAKE_DB) {
    const rows = [];
    for (const [id, data] of fakeCollection(collection)) {
      if (conditions.every(([field, value]) => data[field] === value)) rows.push({ id, ...structuredClone(data) });
      if (rows.length >= limit) break;
    }
    return rows;
  }
  const { db } = await loadAdmin();
  let query = db.collection(collection);
  for (const [field, value] of conditions) query = query.where(field, '==', value);
  const snap = await query.limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...toPlainData(d.data()) }));
}

/**
 * 一次完成多個寫入，全部成功或全部失敗（例如收錄題庫：寫 questions、寫 answers、刪 drafts）。
 * operations 範例：
 *   [{ type: 'set', collection: 'questions', id, data },
 *    { type: 'set', collection: 'answers', id, data },
 *    { type: 'delete', collection: 'drafts', id: draftId }]
 */
export async function runBatch(operations) {
  for (const op of operations) {
    if (!['set', 'update', 'delete'].includes(op.type)) throw new Error(`不支援的批次動作：${op.type}`);
    checkPath(op.collection, op.id);
  }
  if (FAKE_DB) {
    for (const op of operations) {
      const col = fakeCollection(op.collection);
      if (op.type === 'update' && !col.has(op.id)) throw new HttpError(404, '找不到資料');
    }
    for (const op of operations) {
      const col = fakeCollection(op.collection);
      if (op.type === 'set') col.set(op.id, prepareFake(op.data));
      if (op.type === 'update') col.set(op.id, { ...col.get(op.id), ...prepareFake(op.data) });
      if (op.type === 'delete') col.delete(op.id);
    }
    return;
  }
  const { db, FieldValue } = await loadAdmin();
  const batch = db.batch();
  for (const op of operations) {
    const ref = db.collection(op.collection).doc(op.id);
    if (op.type === 'set') batch.set(ref, prepareReal(op.data, FieldValue));
    if (op.type === 'update') batch.update(ref, prepareReal(op.data, FieldValue));
    if (op.type === 'delete') batch.delete(ref);
  }
  await batch.commit();
}

// 假資料庫的交易一次只跑一個（排隊），效果等同 Firestore「同一份文件同時只有一個交易成功」
let fakeTxQueue = Promise.resolve();

/**
 * 交易（Transaction）：先讀、再依讀到的內容決定怎麼寫，中間不會被其他請求插隊。
 * 用在「同一份草稿同時收到兩個請求」也不能算錯的地方，例如說明次數、收錄題庫。
 *
 *   const result = await runTransaction(async (tx) => {
 *     const draft = await tx.get('drafts', draftId);       // 找不到回傳 null
 *     if (draft.judgeAttempts >= 3) return { ok: false };
 *     tx.update('drafts', draftId, { judgeAttempts: draft.judgeAttempts + 1 });
 *     return { ok: true };
 *   });
 *
 * 規則（和 Firestore 相同）：
 *   - 所有 tx.get 都要寫在 tx.set、tx.update、tx.delete 前面。
 *   - 寫入要等函式結束才一起生效；函式丟出錯誤就全部不寫。
 *   - 正式資料庫遇到衝突時會「整個函式重跑」，所以函式裡不要呼叫 AI 或做其他有副作用的事。
 */
export async function runTransaction(fn) {
  if (FAKE_DB) {
    const run = fakeTxQueue.then(() => runFakeTransaction(fn));
    fakeTxQueue = run.catch(() => {});
    return run;
  }
  const { db, FieldValue } = await loadAdmin();
  return db.runTransaction(async (t) => {
    const ref = (collection, id) => {
      checkPath(collection, id);
      return db.collection(collection).doc(id);
    };
    return fn({
      async get(collection, id) {
        const snap = await t.get(ref(collection, id));
        return snap.exists ? toPlainData(snap.data()) : null;
      },
      set(collection, id, data, { merge = false } = {}) {
        t.set(ref(collection, id), prepareReal(data, FieldValue), { merge });
      },
      update(collection, id, data) {
        t.update(ref(collection, id), prepareReal(data, FieldValue));
      },
      delete(collection, id) {
        t.delete(ref(collection, id));
      },
    });
  });
}

async function runFakeTransaction(fn) {
  const writes = []; // { type, collection, id, data, merge }
  const tx = {
    async get(collection, id) {
      if (writes.length > 0) throw new Error('交易裡的 tx.get 要寫在所有寫入前面');
      return getDoc(collection, id);
    },
    set(collection, id, data, { merge = false } = {}) {
      checkPath(collection, id);
      writes.push({ type: 'set', collection, id, data: prepareFake(data), merge });
    },
    update(collection, id, data) {
      checkPath(collection, id);
      writes.push({ type: 'update', collection, id, data: prepareFake(data) });
    },
    delete(collection, id) {
      checkPath(collection, id);
      writes.push({ type: 'delete', collection, id });
    },
  };
  const result = await fn(tx);
  commitFakeWrites(writes);
  return result;
}

/**
 * 假資料庫交易的寫入：先檢查全部都能成功（例如 update 的文件要存在），再一次寫進去。
 * 檢查和寫入之間沒有 await，不會有其他請求插進來；失敗時一筆都不寫，
 * 也不需要「整份還原」（整份還原會把其他請求剛寫好的資料一起蓋掉）。
 */
function commitFakeWrites(writes) {
  const exists = new Map(); // 「集合/編號」→ 依前面的寫入推算，文件此時是否存在
  for (const op of writes) {
    const key = `${op.collection}/${op.id}`;
    const present = exists.has(key) ? exists.get(key) : fakeCollection(op.collection).has(op.id);
    if (op.type === 'update' && !present) throw new HttpError(404, '找不到資料');
    exists.set(key, op.type !== 'delete');
  }
  for (const op of writes) {
    const col = fakeCollection(op.collection);
    if (op.type === 'set') col.set(op.id, op.merge ? { ...(col.get(op.id) ?? {}), ...op.data } : op.data);
    if (op.type === 'update') col.set(op.id, { ...col.get(op.id), ...op.data });
    if (op.type === 'delete') col.delete(op.id);
  }
}

/**
 * 計數器加 1，但不超過上限（用在每日 AI 次數）。同時有很多請求也不會算錯。
 * 回傳 { allowed, count }：allowed 為 false 代表已經到上限，這次沒有加。
 */
export async function incrementWithLimit(collection, id, field, max) {
  checkPath(collection, id);
  if (FAKE_DB) {
    const col = fakeCollection(collection);
    const current = Number(col.get(id)?.[field] ?? 0);
    if (current >= max) return { allowed: false, count: current };
    col.set(id, { ...(col.get(id) ?? {}), [field]: current + 1 });
    return { allowed: true, count: current + 1 };
  }
  const { db } = await loadAdmin();
  const ref = db.collection(collection).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = Number(snap.exists ? (snap.get(field) ?? 0) : 0);
    if (current >= max) return { allowed: false, count: current };
    tx.set(ref, { [field]: current + 1 }, { merge: true });
    return { allowed: true, count: current + 1 };
  });
}

// ===== 內部工具 =====

const ALLOWED_COLLECTIONS = new Set(['users', 'questions', 'answers', 'drafts', 'usage']);

function checkPath(collection, id) {
  if (!ALLOWED_COLLECTIONS.has(collection)) {
    throw new Error(`不認得的集合名稱：${collection}（要新增集合請先更新合作分工表 7-2）`);
  }
  if (id !== undefined && (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id))) {
    throw new HttpError(400, '資料編號格式不正確');
  }
}

function prepareFake(data) {
  const result = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    result[key] = value === SERVER_TIME ? new Date().toISOString() : structuredClone(value);
  }
  return result;
}

function prepareReal(data, FieldValue) {
  const result = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    result[key] = value === SERVER_TIME ? FieldValue.serverTimestamp() : value;
  }
  return result;
}

function toPlainData(data) {
  const result = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    result[key] = value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value;
  }
  return result;
}
