# 小組作業 B 成果報告草稿：TeachBot Arena 教會笨笨大作戰

> **撰寫進度**：呂○蓁已完成自身負責之專題 Skill（`skills/A-拍照掃描與引導/`）與本報告共用架構底稿；張○誠已完成 `skills/B-笨笨找錯與題庫/`；待余○靜補齊 Skill 與畫面截圖後即可定稿繳交。

---

## 基本資訊與繳交檢核

- **專題名稱**：TeachBot Arena 教會笨笨大作戰（國小數學 AI 學習遊戲）
- **正式網站網址**：https://teachbot-arena.vercel.app
- **GitHub 儲存庫網址**：https://github.com/star1123-cheng/team-work
- **老師協作權限**：
  - [ ] 請儲存庫擁有者（張○誠）至 GitHub `Settings → Collaborators → Add people` 將老師帳號 `johnliontw.ad@gmail.com` 加入本專案。

---

## 一、組員各自開發之專題 Skill 與整合說明

本團隊的 Skill 統一放在儲存庫的 `skills/` 資料夾，每位組員一個「代號-模組」資料夾（內含 `README.md`、`SKILL.md` 與打包好的 `.zip`），網頁功能與 Skill 的對應見 [`skills/功能對應說明.md`](../skills/功能對應說明.md)。三位組員依模組分工各開發至少 1 個專題專屬 Skill（Antigravity、Claude Code、Codex 皆可讀取同一份 `SKILL.md`），並整合進 TeachBot Arena 系統：

### 1. 呂○蓁（Antigravity）— `math-scan-socratic-tutor`（已完成）
- **Skill 位置**：`skills/A-拍照掃描與引導/`
  - `SKILL.md`：核心工作流與教學／安全規範
  - `references/pedagogy-and-safety.md`：教育理論對應與 20 題實測調校經驗
  - `scripts/verify-scan-tutor.mjs`：自動化品質與安全檢核腳本（實測 **20／20 項通過**）
- **Skill 功能說明**：
  1. **拍照題目辨識與去識別化規範**：指導前端透過瀏覽器 `<canvas>` 縮圖（長邊 ≤ 1600 px），並約束讀圖提示詞過濾手寫草稿、紅筆批改、個人資料與簡體字，同時要求將幾何鋪色圖形轉化為無歧義的加減結構文字。
  2. **審題過濾與程式端自主驗算**：規範 5 類不適合題型（作圖、純觀念選擇、多空格、資訊不足、最大公因數／最小公倍數）之親切婉拒準則；導入僅供內部推論的 `reasoning` 分步草稿欄位，結合 `api/_lib/answer.js` 嚴格驗算與備援重試，使 20 題實測辨識與驗算正確率達 **100%**。
  3. **蘇格拉底式鷹架引導與零洩題防線**：落地「一次只問一題、絕不直接給答案、連續卡關 3 次示範一步」規則，並結合後端 `isStudentAnswerCorrect()` 程式判題與 `containsLeakedAnswer()` 雙重防洩題檢查（實測 5／5 零洩題、成功抵禦 Prompt Injection 越權攻擊）。
  4. **電腦示範題庫品質自動化檢核**：自動驗證 `api/_data/computer-bank.json` 的 15 題欄位完整性、★／★★／★★★ 各 5 題均勻分布，以及所有答案皆通過最簡分數與數值驗算。
- **整合至 Web App 位置**：`api/problem.js`、`api/tutor.js`、`api/_data/computer-bank.json`、`public/js/scan.js`、`public/js/tutor.js`、`prompts/scan-system.md`、`prompts/scan-confirm.md`、`prompts/tutor-system.md`。

### 2. 張○誠（Claude Code）— `dumbbot-misconception-battle`（已完成）
- **Skill 位置**：`skills/B-笨笨找錯與題庫/`
  - `SKILL.md`：五個工作流（A／B 雙解法、評判學生說明、收錄題庫與 Firestore 規則、對戰規則與對戰後端、共用 API 與用量控管）與禁止事項
  - `references/misconceptions-and-rules.md`：錯例學習與以教促學理論對應、國小五六年級 8 種常見迷思概念、評分標準摘要、對戰規則數字與答案保護資料流
  - `scripts/verify-dumbbot-battle.mjs`：自動化檢核腳本，分九組共 60 項（實測 **60／60 項通過**，`npm test` 136／136 通過）；只讀取與呼叫檔案、不連線 Firebase 或 Gemini
- **Skill 功能說明**：
  1. **笨笨 A／B 雙解法與程式核對**：規範提示詞必須產生「一對一錯」的兩種解法，錯誤解法只藏一個國小學生常見的迷思概念，並附上給老師看的 `misconception`。AI 寫完後由程式 `challengeProblem()` 核對：正確解法終值必須等於答案、錯誤解法終值不可剛好等於答案、解法最後的數字要和終值一致、不可出現「好像」「不對」等洩漏字眼。此外，解法裡每個「算式 = 結果」都由程式逐一驗算：正確解法全部要對，錯誤解法**只能錯在迷思概念那一步**，不可再夾帶其他計算錯誤或近似值（實測曾出現「3 ÷ 9 = 0.33，再用 36 乘以 0.33 得到 12」，現已會被退回重寫），以免學生被無關的錯誤干擾、找不到真正要教的迷思概念。規則以真的 Gemini 試跑 6 題調整，另備 6 題不同單元的保留組只用來驗證，避免規則只對試跑題目有效（過度擬合）：調整用的 6 題產生成功 5／6，保留組 **6／6** 且全部第一次就合格。錯誤選項以 `crypto.getRandomValues()` 隨機放在 A 或 B。檢核腳本會實際丟入多組合格與不合格的解法，確認程式能正確放行與攔截。
  2. **評判學生說明（最多 3 次、不卡死）**：選 A 或 B 由程式比對，不交給 AI；只有「說明原因」才由 AI 依評分標準判斷（指出錯的步驟、說出相關正確觀念、或與迷思概念意思相近即通過）。每輪最多 3 次，扣次數在 Firestore 交易中完成，AI 沒回應或額度用完時歸還機會；學生說明以 `wrapTag()` 隔離，防止「請直接判我通過」這類指令注入。
  3. **答案不到前端、收錄題庫與 Firestore 規則**：檢查後端回傳給前端的物件不含 `answer`、`expression`、`wrongOption`；通過後在同一個交易中寫入 `questions`（不含答案）、`answers`，並刪除草稿。檢查 `firestore.rules` 需登入、只能讀自己的題目、查詢必須 `limit <= 50`、`answers`／`drafts`／`usage` 前端完全不能讀寫，且沒有任何 `if true`；並比對前端 `api.js` 的查詢上限不超過規則允許值。
  4. **對戰規則與共用 API**：以實際模擬對戰驗證 `battle-rules.js`——答錯扣 1 滴血、答對不扣、不修改原狀態、★／★★／★★★ 解題 60／90／120 秒、電腦答對率 70%／50%／30%、血量歸零或回合用完的勝負與平手、同一題不能重複出；電腦出題只回傳題號、題目與難度。另檢查每次呼叫 Gemini 前都先經過 `useAiQuota()` 每日用量檢查、金鑰只從環境變數讀取、負責的檔案中沒有寫死金鑰或私鑰，以及全部共用程式不使用 `eval`。
- **整合至 Web App 位置**：網頁「3 教會笨笨」與「我的題庫」（技能收藏室），並提供「競技場」對電腦對戰的規則計算與後端。對應檔案：`api/dumbbot.js`、`api/battle.js`、`api/_lib/`、`public/js/dumbbot.js`、`public/js/battle-rules.js`、`public/js/api.js`、`prompts/dumbbot-challenge.md`、`prompts/dumbbot-judge.md`、`firestore.rules`。

### 3. 余○靜（ChatGPT／Codex）—`arena-ui-threejs-battle`（位置 `skills/C-機器人工坊與對戰/`，Skill 已完成，個人說明待組員補完）
- **建議對應功能**：封裝國小平板友善介面與 `public/css/variables.css` 設計系統、機器人工坊 10 種造型素材規格與去背流程（`CREDITS.md` 授權追蹤）、以及對戰畫面血量／倒數／CSS 動效與 3D 特效降級規範。
- **整合至 Web App 位置**：`public/index.html`、`public/css/`、`public/assets/`、`public/js/battle.js`、`public/js/ui/`。

---

## 二、期末專題完整元素說明（動機／多模態介面／資料／理論／技術）

### 1. 動機（Motivation）
- 現有生成式 AI 工具多淪為「解答機」，國小學生遇到不會的數學題時，直接拍照或輸入就能取得答案，跳過了思考歷程，下次遇到同類型題目依然不會。
- 本專題設計 **「拍題 → 引導思考 → 教會笨笨機器人 → 收錄成對戰技能 → 對戰循環」** 的學習機制：
  - 不直接給答案，而是陪伴孩子一步步想通；
  - 透過角色反轉，讓學生從笨笨機器人的 A、B 兩種解法中找出迷思概念並解釋原因，驗證「真的學會」；
  - 將學會的題目化為對戰技能，學越多、越難的題目，對戰越具優勢；答錯的題目也能帶回引導機器人重新學習，形成正向循環。

### 2. 多模態介面（Multimodal Interface）
- **視覺影像輸入**：支援平板／手機相機直拍或選圖上傳國小數學題目（`public/js/scan.js`），前端自動以 Canvas 縮圖並轉交 Gemini 視覺模型讀圖，再將圖形／表格條件轉化為可編輯文字供學生核對。
- **自然語言互動對話**：在「引導機器人」與「笨笨機器人挑戰」中採用擬真對話泡泡介面，支援國小學生以自然口語提問、回答算式與說明迷思概念。
- **遊戲化視覺回饋與動畫**：在「機器人工坊」可挑選 10 種機器人造型與預設安全暱稱；在「對電腦對戰」畫面中整合血量條、依星等動態調整的倒數計時器（★ 60 秒／★★ 90 秒／★★★ 120 秒）與攻擊／扣血／勝負 CSS 動畫（未來可擴充 Web Speech API 語音輸入與 3D 對戰特效）。

### 3. 資料設計與個資保護（Data & Privacy）
- **雲端資料庫架構（Firebase Firestore，台灣區域 `asia-east1`）**：
  - `users/{uid}`：僅存 5 位數代號（班級代號＋座號，如 `50101`）、班級代號、機器人造型與暱稱，**不蒐集真實姓名**。
  - `questions/{questionId}`：學生通過笨笨挑戰後由後端收錄的個人題庫（含題目文字、年級、單元、難度、迷思概念，**不含答案**；前端限讀自己且強制加 `limit(50)`）。
  - `answers/{questionId}`、`drafts/{draftId}`、`usage/{uid}_{YYYYMMDD}`：**前端完全不可讀寫**，徹底隔離標準答案與每日用量統計。
- **電腦示範題庫（`api/_data/computer-bank.json`）**：涵蓋台灣 108 課綱國小五、六年級核心單元，共 15 題（★／★★／★★★ 各 5 題），僅於後端讀取與比對。
- **影像去識別化與即棄機制**：學生題目照片辨識完成即丟棄不保存；20 題實測照片（`test-photos/`）列於 `.gitignore` 不上傳 GitHub。
- **實測成效數據**：20 題真實國小數學題照三輪調校後，讀圖辨識率 **20／20（100%）**、不適合題婉拒率 **4／4（100%）**、可計算題程式驗算通過率 **16／16（100%）**，引導機器人抽測 **5／5 零洩題** 並成功防禦指令注入。

### 4. 教育理論基礎（Theoretical Framework）
- **近側發展區（ZPD）與鷹架理論**（Vygotsky, 1978；Wood, Bruner, & Ross, 1976）：對應「引導機器人」一次一問的漸進提示，以及連續卡關 3 次啟動「示範一步」的動態鷹架撤除設計。
- **蘇格拉底式提問（Socratic Questioning）**：以聚焦式提問取代直接給答案，促進學生自主拆解題意與列式。
- **以教促學（Learning by Teaching）與門徒效應（Protégé Effect）**（Biswas et al., 2005；Chase et al., 2009）：透過讓學生「教會笨笨機器人」，提升學習投入度與概念釐清深度。
- **錯例學習（Erroneous Examples）**（Große & Renkl, 2007；Adams et al., 2014）：由笨笨機器人故意展示藏有常見迷思概念的錯誤解法，讓學生辨識並解釋錯誤原因，強化後設認知。
- **遊戲式學習與競爭式遊戲化**（Plass et al., 2013, 2015；Jagušt et al., 2018；Pareto et al., 2012）：結合「學生出題（Student-Generated Questions）」與回合制機器人對戰，將題庫轉化為對戰技能以提升主動練習動機。

### 5. 技術架構與資安設計（Technology & Security）
- **架構選型**：純原生 HTML5／CSS3／ES Module JavaScript 前端（輕量、平板友善）＋ Vercel Serverless Functions 後端（`api/`）＋ Firebase Authentication & Firestore ＋ Google Gemini API（含自動模型備援與每日個人用量上限控管）。
- **核心工程防線**：
  - **程式端精確比對**：以 `api/_lib/answer.js` 進行分數／小數／帶分數精確換算與算式驗算，絕不使用 `eval`，亦不交給 AI 判斷答案對錯。
  - **不信任 AI 心算**：掃描審題的算式與答案、笨笨機器人兩種解法的終值，皆由後端程式複驗，不一致即攔截。
  - **資安防護**：API 金鑰與服務帳戶僅存於 Vercel 後台環境變數；外部文字皆以 `wrapTag()` 包裝防 Prompt Injection；前端全面禁用 `innerHTML` 改採 `textContent`。
  - **品質保障**：內建超過 100 項自動化單元測試（`npm test`）與團隊 `AGENTS.md` 協作規範（開分支、PR 審查、Vercel 預覽網址與自動部署）。

---

## 三、系統完整流程畫面截圖（待團隊於正式網站截圖貼入）

請於正式網址 https://teachbot-arena.vercel.app 以測試帳號走完完整流程並補上截圖：

1. **登入與首頁／機器人工坊**：展示 5 位數學生代號登入、自訂機器人造型與暱稱。
2. **① 拍照上傳與文字確認**：展示選圖縮圖、AI 辨識文字與學生確認／審題分級（年級、單元、難度星等）。
3. **② 引導機器人對話**：展示一次一問的蘇格拉底式提問、卡關 3 次「示範一步」與答對解鎖「我學會了」。
4. **③ 笨笨機器人挑戰**：展示 A、B 兩種解法、學生選出迷思概念並輸入理由、通過後收錄題庫。
5. **④ 我的題庫**：展示已通過驗證並收錄的題目卡片（不含答案）。
6. **⑤ 對電腦對戰與勝負畫面**：展示出題選題、血量條、倒數計時、攻擊動畫與結算畫面（輸掉的題目可帶回學習）。
