# TeachBot Arena 前端交接

適用分支為 `feat/home-ui`。本文件放在前端負責的 `public/css/`，依分工表對共用 `docs/` 的約定，待組員在群組確認後可再移入共用文件區。

## 啟動與驗收入口

使用 Node.js **24.x**。在專案根目錄執行下列指令。

```powershell
node --version
npm ci
npm run dev
```

開啟 [假資料預覽](http://127.0.0.1:3000/?mock=1)，輸入學生代號 `99901`，密碼留空。這條前端驗收路徑使用現有 API 的假資料模式。使用 [AI 限額模式](http://127.0.0.1:3000/?mock=limited) 時，AI 類函式回傳 `{ limited: true }`，可搭配 `createAiLimitNotice()`。掃描入口目前顯示待串接提示，因此大廳本身不會觸發這個回應。

本機測試伺服器的假資料庫模式由專案現有設定 `USE_FAKE_DB=1` 控制，和網址的純前端假資料模式不同。正式 Firebase 登入與部署設定由組員管理。執行 `npm test` 可跑完現有專案測試。

## 頁面與模組

| 功能 | 入口及實作 |
| --- | --- |
| 登入、大廳、題庫讀取、三題解鎖 | `public/index.html`、`js/ui/home.js`。大廳以現有題庫回傳筆數決定解鎖，進入與再次挑戰共用此門檻。 |
| 工坊 | `js/ui/workshop.js` 使用既有 `ROBOT_NAMES`、`ROBOT_SKINS`，確認後將本次預覽套用到大廳、競技場與結算。 |
| 技能收藏室 | `js/ui/collection.js` 呈現實際題庫資料，統計星級、篩選難度及單元，並展開技能詳情。 |
| 競技場及結果 | `js/battle.js` 在假資料模式使用 `mockBattleState`、`api.computerAttack()` 和 `api.checkAnswer()` 做展示。`js/ui/battle-result.js` 只計入玩家實際完成判定的作答。空資料顯示「尚無紀錄」，平手與超時另有明確標示的情境範例。 |
| 共用呈現 | `js/ui/components.js`、`skill-card.js`、`question-card.js`、`art.js`、`robot-stage.js` 提供提示、題卡、角色顯示及待機互動。 |
| 演出與聲音 | `js/ui/battle-effects.js` 管理戰鬥動畫與清理。`audio-manager.js`、`audio-synth.js`、`audio-settings.js` 統一管理播放、合成配樂及設定。 |

表內 `js/` 路徑均相對於 `public/`。共用樣式從 [共用遊戲介面](README.md) 開始，設計變數集中在 `variables.css`。正式素材位於 `public/assets/teachbot-art/`，共 18 張 WebP。17 張原始 PNG 已另行備份於 Git 專案外，不隨正式網頁部署。來源見 [素材來源](../assets/CREDITS.md) 及 [音訊說明](../assets/audio/README.md)。

### 既有呈現介面

- `createBattleEffects(stage, { select, note })` 現有方法包含 `attack(kind, { from, to, landed, onImpact, onComplete })`、`defend(side, { onComplete })`、`announce(text)`、`getMode()`、`clear()` 和 `dispose()`。攻擊種類目前為 `lightning`、`impact`，方向為 `player`、`computer`。正式串接時應先接收裁決，再交給動畫。回呼可同步血量**顯示**和操作提示。
- `audio.setScene(scene, resultCue)` 場景為 `login`、`base`、`workshop`、`collection`、`battle`、`result`。結算音樂使用 `victory`、`defeat`、`draw`。`audio.play(name, scope)` 播放既有提示，`audio.setAnswering()` 降低作答時的配樂，`audio.countdown(deadline, seconds)` 去除重複的末三秒提示。離場用 `clearBattle()` 清音效。聲音在受信任的使用者操作後啟用，音量設定只存本機。

## 正式整合清單

介面依 [合作分工表第七節](../../docs/合作分工表.md#七介面約定第一週前-3-天定案) 與 `public/js/api.js` 的現況整理。

| 項目 | 已有介面及畫面 | 待組員確認 |
| --- | --- | --- |
| A．掃描 | 大廳「開始學習」是待串接入口。現有 `api.scan(image)` 接資料網址並回傳 `{ text }`，`api.confirmProblem(text)` 回傳 `{ draftId, grade, unit, difficulty }` 或拒絕結果。後續 `api.tutor(draftId, message)`、`api.dumbbotChallenge(draftId)`、`api.dumbbotJudge(draftId, choice, explanation)` 提供流程介面。大廳已有題庫讀取與重試。 | 掃描頁的開啟、取消和返回基地方式。收錄成功後應在何時通知大廳重新呼叫 `api.listMyQuestions()`。 |
| B．工坊 | 既有帳號讀取 `api.login()`、`api.getCurrentUser()`。分工表定義 `robotName`、`robotSkin` 與預設選項。工坊套用的是本次瀏覽的預覽。 | 正式儲存介面、寫入權限、失敗回饋，以及重新登入時以已儲存資料恢復裝備的驗收。 |
| C．競技場 | 分工表預期提供 `createBattle(myUid)`、`chooseQuestion(state, question)`、`applyResult(state, correct)`、`computerAnswers(difficulty)`、`timeLimit(difficulty)`。現有 API 包裝層提供 `computerAttack(usedIds)` 回傳 `{ questionId, text, difficulty }`，以及 `checkAnswer(questionId, answer)` 回傳 `{ correct }`。本分支仍以既有假資料事件演出。 | 正式初始化，`choosing`、`answering`、`finished` 的狀態交接，選題及答題的送出與錯誤處理，血量與可用技能來源，換回合、超時裁決與戰鬥結束。 |
| D．結算與紀錄 | 勝利、重新充能、平手場景，以及玩家本次作答的對錯、正確率與展示回合。再次挑戰沿用現有假資料初始化。 | 裁決完成後的結果與完整回合數來源，答題紀錄的權限與保存範圍，賽後可公開的欄位與時機，以及正式再次挑戰流程。 |
| E．音訊與動畫 | 既有動畫掛載及聲音事件管理已接到假資料流程，離場可以清除計時器、特效及音源。 | 正式狀態轉移如何映射到命中、護盾、回合提示與結算音樂，以及何種正式事件識別方式可用來去除重送或重播。 |

題庫透過 `api.listMyQuestions()` 取得，正式模式查詢上限為 50 題。表中的規則函式屬於文件預期。目前分支沒有 `public/js/battle-rules.js`、`api/battle.js` 和掃描頁實作。正式答案由後端保護，前端展示只使用玩家已送出的答案與判定結果。

第十階段的低風險修正包括切換場景時清除機器人招呼的計時器及畫面狀態、避免競技場載入中切到別的場景後仍被開啟，以及把登入表單原生備援設定為 POST，避免原生提交時將輸入帶入網址。表單正常提交仍走原有 JavaScript 和 `api.login()`。工坊及題庫改為獨立場景後，已整理不再使用的舊彈窗樣式。

## 本機驗收結果

- Node.js 24.23.0 執行 `npm test`，28 項全數通過。
- Edge 無頭瀏覽器使用 `?mock=1` 通過 19 個驗收群組，涵蓋登入、工坊取消與裝備、題目長文及篩選、對戰作答、四種特效、三種結算、學習紀錄、再次挑戰與登出。五種視窗尺寸檢查 11 個畫面，無水平溢出，主要觸控操作達 48 × 48 CSS px。
- 連續進出競技場 10 次，離場後競技場計時器、動態監聽與特效節點皆為零。共用 AudioContext 維持一個，背景音樂排程同時最多一個。四款特效圖在同一頁各請求一次。
- 追加音訊與結算回歸通過，涵蓋操作前靜音、五場景切換、三種結算音樂、倒數去重、音量及靜音持久化、背景與離場清理、音訊初始化故障、完整與精簡特效，以及系統減少動態。無頭瀏覽器確認有音訊輸出，實際聽感待人工驗收。
- 18 張 WebP 曾與原圖比對解碼、尺寸和透明通道。移除只作備份的 PNG 後，正式圖片由約 41.36 MiB 降至 10.48 MiB（含介面 SVG）。18 張 WebP 仍超過分工表每張 200 KB 的效能目標，留待後續優化。假資料完整流程中無 Console 例外、正式 API 請求或外部請求，測試密碼未進入瀏覽器儲存。
- `?mock=limited` 透過現有 API 與共用提示元件驗證用量上限。掃描頁串接完成後仍需從拍照流程驗收提示。
- 本機冷載入完成約 191 ms，首次內容繪製約 200 ms；登入後至基地素材就緒約 709 ms。50 題篩選的本機執行樣本約 2.4 ms，雷電演出測得 99 個畫面更新，95 百分位間隔為 16.8 ms。以上為 Edge 無頭瀏覽器取樣。

## 提交盤點與已知限制

- 比對時本機 `HEAD`、`origin/main` 及 GitHub `main` 均為 `04e0031`。已提交歷史的 ahead／behind 為 0／0。現有前端成果主要是未追蹤檔案，需用 `git ls-files --others --exclude-standard` 盤點。
- 建議提交 `public/index.html`、`public/js/battle.js`、`public/js/ui/` 內本次前端模組，`public/css/` 的樣式與交接說明，`public/assets/icons.svg`、`CREDITS.md`、`audio/README.md`、`teachbot-art/` 的正式 WebP 與來源說明。加入前以實際檔名覆核。
- 備查的前版 SVG 為 `hangar.svg`、`platform.svg`、`robot.svg`、`mission-learn.svg`、`mission-library.svg`、`mission-arena.svg`、`mission-workshop.svg`。現行頁面未引用，這些檔案仍保留在工作區，可先排除於提交清單。
- 排除 `.env`、服務帳戶憑證、其他金鑰、學生照片、`node_modules/`、本機工具資料夾、暫存檔、錄影及驗收探針。`.gitignore` 已覆蓋前述機密、照片、套件與常見暫存規則，錄影副檔名仍應由選檔時排除。既有 `.env.example` 是受追蹤的範本。
- Safari、iPadOS、實體 Android 平板、正式 Firebase、正式戰鬥與真人聽感仍需驗收。實體裝置優先確認第一次觸控允許音訊、切到背景再返回、橫直轉向、螢幕鍵盤是否遮住送出按鈕、長題閱讀、降低動態效果，以及完整與精簡特效的流暢度。

## GitHub 草稿

**建議 commit message**

```text
完成 TeachBot Arena 前端介面與假資料驗收
```

**PR 標題**　完成 TeachBot Arena 前端遊戲介面及團隊交接

**PR 說明**

> ### 已完成
>
> - 加入登入、機器人基地、工坊、技能收藏室、競技場、結算及聲音設定。
> - 導入正式 WebP 美術、三種造型、題庫篩選與題目詳情、競技場解鎖、戰鬥演出和學習回饋。
> - 統一共用樣式、音訊管理與場景離場清理，附前端交接文件。
>
> ### 假資料驗證方式
>
> - Node.js 24 執行 `npm run dev`，開啟 `http://127.0.0.1:3000/?mock=1`，用 `99901` 登入且密碼留空。
> - `?mock=limited` 可搭配現有 AI 類函式驗證用量上限回應及共用提示。
>
> ### 尚待正式整合
>
> - 掃描與學習流程導航及收錄後更新，工坊設定儲存與恢復。
> - 正式對戰狀態機、超時裁決、戰鬥結果與賽後學習紀錄。正式事件與演出之間需定案去重方式。
>
> ### 測試結果
>
> - Node.js 24 既有專案測試 28 項通過。
> - Edge 假資料驗收及效能觀察詳見本文件「本機驗收結果」。
>
> ### 已知限制
>
> - 工坊裝備為目前瀏覽預覽。對戰與結算為假資料展示。Safari、實體平板和正式帳號需再驗收。
