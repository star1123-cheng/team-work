---
name: arena-ui-threejs-battle
description: >-
  維護 TeachBot Arena 的原生前端。修改或檢查介面、機器人工坊、技能卡、收藏室、競技場、
  結算、動畫、音效、響應式、無障礙或前端效能時使用。目前使用 HTML、CSS、JavaScript、
  Web Animations API 與 Web Audio API。Three.js 僅供未來擴充規劃。
---

# Arena UI & Battle Experience Skill

## 適用範圍

用於維護玩家看見及操作的畫面，以及串接既有學習流程和對戰結果。掃描辨識、蘇格拉底引導、電腦示範題庫品質交由掃描與引導組員的 Skill。笨笨評判、帳號與題庫權限、對戰裁決交由後端與規則負責人。

依 [AGENTS.md](../../../AGENTS.md)、[CLAUDE.md](../../../CLAUDE.md) 與 [合作分工表](../../../docs/合作分工表.md) 工作。畫面範圍是 `public/index.html`、`public/css/`、`public/assets/`、`public/vendor/`、`public/js/battle.js`、`public/js/ui/`。後端請求透過既有 `api.js`，勝負及傷害依 `battle-rules.js`。API、Firebase 規則、AI 提示詞及裁決契約由負責人維護。共用文件修改前先告知組員。

## 標準工作流

1. 讀團隊規範及相關介面約定。檢查分支、HEAD、暫存與工作目錄。由當前版本的程式碼確認功能已存在、待合併或尚未實作。
2. 找到既有元件與設計變數。從入口追到資料來源、事件觸發、狀態轉換、離場及失敗清理。
3. 在對應模組做最小改動。保留公開資料契約、鍵盤焦點及動效模式。使用 `textContent` 或 DOM API 呈現不可信內容。畫面不得直接取得後端私有答案或其他帳號的資料。
4. 驗證正常路徑、缺漏資料、失敗重試、連點、離場與切換帳號。依 [測試與生命週期參考](references/battle-lifecycle-and-testing.md) 驗證響應式、無障礙、資源清理及必要的效能取樣。
5. 跑 `npm test`、`git diff --check` 和適用的瀏覽器測試，回報基準 SHA、測試模式、結果與未驗收項目。從專案根目錄執行下節的 Skill 檢核。

## 視覺、角色與收藏

- 先用 `variables.css` 的色彩、字體、間距及操作尺寸，重用共用按鈕、提示、卡片與對話框。以科幻機甲的金屬框及短暫能量光強化資訊層級，文字、焦點與操作狀態優先。素材規格與常見修正見 [UI 與素材參考](references/ui-and-assets.md)。
- 由角色目錄取得八種角色、十種外觀。玩家暱稱與角色正式名分欄。工坊以詞庫建暱稱草稿，支援逐段鎖定與隨機選取。取消捨棄草稿，確認階段等待既有非同步回呼。失敗保留草稿可重試，過期回覆不得更新目前帳號。正式永久儲存尚未接上工坊。
- 維護有圖騰版本時，八款圖騰 × 三種星級共用技能卡。專門單元優先於一般運算，未知單元沿用 fallback。分類、排序、詳情、日期與焦點依收藏室既有實作。統計只計本次可讀題庫，保留異常資料處理及空白、讀取中、錯誤狀態。收藏數、難度、答題紀錄及技能收錄由實際資料決定。
- WebP 優先保留可用透明度與長寬比，比對尺寸、容量及授權，更新 `CREDITS.md`。只在需要的場景載入素材，避免重複下載與未經同意的新依賴。

## 學習、對戰與動效

- 掃描 → 蘇格拉底引導 → 笨笨挑戰 → 收錄刷新 → 收藏室／競技場。維持既有 callback 的參數與結束條件。獎勵只能根據有效收錄完成事件及目前帳號的同一筆題目顯示。
- 競技場依規則狀態呈現血量、回合、倒數、技能使用、攻防、結算與再戰。動畫回呼可更新呈現，不能產生另一筆傷害、答案提交或結算。再戰建立新局，重新檢查題庫。題目耗盡的替代裁決須以已合併規則為準。
- 鏡像、站姿與出招位移各自分層，特效以畫面座標計算。CSS 和 Web Animations API 共用完整、輕量及減少動態策略。聲音經單一 AudioContext，由使用者手勢解鎖，尊重靜音與音量。離場取消 timer、RAF、動畫、監聽器、粒子及該場景音效，忽略舊回覆。
- 驗收 1440 × 1000、1024 × 768、768 × 1024、390 × 844、360 × 640。主要操作區至少 48 × 48 CSS px，確認鍵盤操作、對話框開關與焦點還原、完整長題及無整頁水平溢出。

## 未實作的 Three.js 擴充

目前使用原生 HTML、CSS、JavaScript、Web Animations API、Web Audio API。只有獲全組同意才依規範固定 `three@0.187.0`，競技場才延遲載入。先設計 CSS 備援，涵蓋輕量、減少動態、WebGL 不可用、context loss 及離場資源釋放。驗收基準及版別差異見 [測試與生命週期參考](references/battle-lifecycle-and-testing.md)。

## Skill 驗證

使用 Node.js 24，在專案根目錄執行：

```powershell
node .agents/skills/arena-ui-threejs-battle/scripts/verify-arena-ui.mjs
node .agents/skills/arena-ui-threejs-battle/scripts/verify-arena-ui.mjs --require-modern
```

預設要求現行技能系統完整，`--require-modern` 等同預設。只在驗收歷史快照時使用 `--allow-legacy`；偵測到任何新版訊號時仍要求新版完整。必要檢核失敗時以 exit code 1 結束。將 PASS、FAIL、SKIP、MANUAL 分開回報，另行執行專案測試與瀏覽器驗收。

題庫耗盡分開驗證規則層與前端。先核對當前 `createBattle` 呼叫是否實際傳入 `questionIds`，再安排三題耗盡至結算的遊戲驗收。見 [對戰生命週期](references/battle-lifecycle-and-testing.md)。

現行 main 已包含八款機器人的正式中英文名、競技場站姿與鏡像、八款圖騰與 24 種卡片組合、收藏室與鍵盤焦點管理，以及技能動畫與音效。維護這些功能時以當前分支的介面及驗收結果為準。
