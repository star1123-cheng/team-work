// Firebase 網頁設定（負責人：張○誠）
// 這些是 Firebase 的「公開設定（Web Config）」，本來就會出現在每個使用者的瀏覽器裡，
// 不是密碼。真正保護資料的是 firestore.rules 安全規則。
// 注意：服務帳戶金鑰、Gemini 金鑰等私密設定絕對不可以放在這裡或任何前端檔案。

export const firebaseConfig = {
  apiKey: 'AIzaSyCbADzbe0HPM_7osDQxjB5JY-me03of3rI',
  authDomain: 'teachbot-arena.firebaseapp.com',
  projectId: 'teachbot-arena',
  storageBucket: 'teachbot-arena.firebasestorage.app',
  messagingSenderId: '870545322779',
  appId: '1:870545322779:web:8be7e12c81ca40d0a319be',
};

// 從 Google 官方 CDN 載入的 Firebase 網頁版本（固定版本，升級前先測試）
export const FIREBASE_SDK_VERSION = '12.19.0';

// 學生帳號的電子郵件格式：代號@teachbot.example（例如 99901@teachbot.example）
export const STUDENT_EMAIL_DOMAIN = 'teachbot.example';
