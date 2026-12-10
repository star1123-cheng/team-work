# B-笨笨找錯與題庫

負責人：張○誠（Claude Code）

## 這個 skill 做什麼？
本 skill（`dumbbot-misconception-battle`）負責「學會之後」的流程。笨笨機器人會寫出兩種解法，一個對、一個藏著國小學生常見的迷思概念。學生要找出錯的那一個，並用自己的話教會笨笨錯在哪裡。說明通過後，後端把題目收錄進學生的題庫，成為對戰技能。本 skill 也管理對戰規則（扣血、換回合、勝負）、對電腦對戰的後端、Firestore 安全規則與共用 API。

它的核心原則：**對錯由程式決定、答案永遠不到前端、呼叫 AI 前先檢查每日用量**。

## 要給它什麼資料？
- 學生已經跟引導機器人學會的題目草稿（後端 `drafts`，內含題目、年級、單元、難度、答案、算式）
- 學生選的選項（A 或 B）與說明文字（300 字以內）
- 對戰時：學生的題庫（不含答案）與作答結果

## 它會產生什麼？

| 階段 | 回傳給前端 | 說明 |
|---|---|---|
| 產生解法 | `{ text, options: { A, B } }` | 一對一錯，錯的隨機放在 A 或 B；不含答案 |
| 評判說明 | `{ pass, feedback, questionId }` | 笨笨口吻的回饋；通過時回傳新收錄的題號 |
| 每日用量用完 | `{ limited: true }` | 畫面顯示「今天的 AI 次數用完了」 |
| 電腦出題 | `{ questionId, text, difficulty }` | 不含答案 |
| 比對答案 | `{ correct }` | 由程式比對，不交給 AI |

## 測試例子
- 題目：「一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？」（答案 1/4）
- 產生解法（錯誤解法可能在 A 或 B）：
```json
{
  "text": "一桶油有 3/4 公升，平分給 3 人，每人分到幾公升？",
  "options": {
    "A": "3/4 ÷ 3 = 3/4 × 3 = 9/4，每人分到 9/4 公升",
    "B": "3/4 ÷ 3 = 3/4 × 1/3 = 1/4，每人分到 1/4 公升"
  }
}
```
- 學生選 A，說明：「除以 3 不是乘以 3，要乘以 1/3」
- 評判結果：
```json
{ "pass": true, "feedback": "原來除以 3 就是乘以 1/3，笨笨懂了，謝謝你！", "questionId": "q_draft123" }
```

## 理論依據
- **錯例學習（Erroneous Examples）**（Große & Renkl, 2007；Adams et al., 2014）：找出並解釋錯誤範例，比只看正確範例更能釐清概念。笨笨的錯誤解法只藏一個迷思，學生要比較兩種解法才找得到。
- **以教促學與門徒效應**（Biswas et al., 2005；Chase et al., 2009）：學生要「教會笨笨」，為了說明清楚而加深自己的理解。
- **形成性回饋**：沒通過時笨笨用問題引導，不說「你錯了」；最多 3 次，最後一次才溫和說出錯誤關鍵。
- **遊戲化與學生出題**（Plass et al., 2015；Pareto et al., 2012）：學會的題目變成對戰技能，題目越難，電腦答對率越低。

## 系統串接規劃

```mermaid
flowchart LR
    T[A 引導機器人：學會了] --> C[B 笨笨產生 A/B 解法]
    C -->|程式核對終值| P[學生選錯的那個]
    P -->|程式比對選項| J[AI 評判說明，最多 3 次]
    J -->|通過| Q[後端收錄 questions＋answers]
    Q --> L[我的題庫，limit 50]
    L --> B[競技場：battle-rules.js 計算扣血與勝負]
```

使用技術：原生 HTML／JavaScript 前端＋ Vercel Serverless Functions（`api/`）＋ Google Gemini（經 `api/_lib/usage.js` 每日用量控管）＋ Firebase Authentication 與 Firestore（台灣區域）。

## 目前進度
- [x] skill 定義（`SKILL.md`、`references/`）
- [x] 自動化檢核腳本：60／60 項通過；`npm test` 136／136 通過（合併 PR #55、#56 後的 main；含試跑以外單元的檢查）
- [x] 解法中的每個算式由程式驗算，錯誤解法只能錯在迷思概念那一步（不再出現「3 ÷ 9 = 0.33」這類多餘的錯）
- [x] 用真的 Gemini 試跑 6 題：修正「最後一個算式要等於終值」的誤擋後，產生解法成功 3／6 → 5／6（剩下 1 題是 AI 的錯誤做法剛好算出正確答案，被正確擋下）
- [x] 跑保留組 `node scripts/dumbbot-trial.mjs --holdout`（6 題不同單元，規則調整時沒看過）：產生解法 **6／6**，而且都第一次就合格；評判說明應通過 6／6、應擋下 11／11（另 1 次 AI 逾時）。這批題目已經看過結果，之後若再改規則要換一批新的保留題
- [x] 笨笨挑戰、收錄題庫、我的題庫串接網頁
- [x] 對戰規則與對電腦對戰後端
- [x] Firestore 安全規則已發布、網頁部署：https://teachbot-arena.vercel.app
- [ ] 介面約定中的暫定項目定案（草稿新欄位、回合算法、平手、未約分答案是否算對）
- [ ] 試用學生帳號建立與實際課堂試用

## 怎麼檢核
在專案根目錄執行：

```powershell
node skills/B-笨笨找錯與題庫/scripts/verify-dumbbot-battle.mjs
```

## 檔案
- `SKILL.md`：skill 本體（五個工作流與禁止事項）
- `references/misconceptions-and-rules.md`：教學理論、常見迷思概念、評分標準與對戰規則數字
- `scripts/verify-dumbbot-battle.mjs`：自動化檢核腳本
- `dumbbot-misconception-battle.zip`：打包好的 skill
