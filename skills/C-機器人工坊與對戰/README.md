# C-機器人工坊與對戰

負責人：余○靜（ChatGPT／Codex）

> **待余○靜補完**：本資料夾先建立架構，`SKILL.md` 與打包好的 `.zip` 由余○靜完成後放入，並改寫下面各節。Skill 名稱 `arena-ui-threejs-battle` 為簡報上的暫定名稱，可修改。

## 這個 skill 做什麼？（建議內容）
負責學生看得到的介面與對戰畫面：國小平板友善的版面與 `public/css/variables.css` 設計系統、機器人工坊（造型立繪、外殼配色、安全暱稱製造所），以及競技場對電腦對戰畫面（雙方血量條、依星等倒數計時、作答介面、攻擊與扣血動畫、3D 特效與 CSS 動畫的替代做法）。

扣血、換回合、勝負的計算一律呼叫 B 的 `public/js/battle-rules.js`，畫面只負責顯示。

## 要給它什麼資料？（建議內容）
- 學生選的機器人造型、配色與暱稱詞組
- B 提供的對戰狀態物件（血量、攻擊方、回合、倒數截止時間、勝負）

## 它會產生什麼？（建議內容）
- 機器人工坊與競技場的畫面、動畫與音效
- 素材授權紀錄（`public/assets/CREDITS.md`）

## 目前進度
- [x] 機器人工坊與競技場畫面已串接並部署：https://teachbot-arena.vercel.app
- [ ] skill 定義（`SKILL.md`）
- [ ] 打包好的 `.zip`
- [ ] 改寫本 README（測試例子、理論依據、系統串接規劃）

## 對應網頁檔案
`public/index.html`、`public/css/`、`public/assets/`、`public/vendor/`、`public/js/battle.js`、`public/js/ui/`
