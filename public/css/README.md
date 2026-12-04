# 共用遊戲介面

頁面依序載入 `/css/variables.css`、`/css/ui.css` 和 `/css/game.css`。色彩、字型、間距及動畫時間集中在 `variables.css`。

| 用途 | 樣式或元件 |
| --- | --- |
| 主要與次要操作 | `button button-primary`、`button button-secondary`。回基地可加 `back-base`，並接到頁面的返回操作。 |
| 科技面板與資訊列 | `game-card`、`info-bar`。 |
| 表單與進度 | 標籤用 `field`，欄位用 `input`，原生 `progress` 用 `game-progress`。 |
| 對話視窗 | 原生 `dialog` 搭配 `game-card game-dialog`、有標題的 `dialog-heading` 和關閉按鈕。 |
| 轉場與提示 | 進場區塊使用 `view`。一般、載入、錯誤狀態使用 `notice`、`notice notice-loading`、`notice notice-error`。 |

在模組中可匯入 `/js/ui/components.js` 的 `createNotice(message, { error })`、`createAiLimitNotice()` 或 `withBusyButton(button, label, action)`。收到 API 的 `{ limited: true }` 時再插入 AI 用量用完提示。題目清單可匯入 `/js/ui/question-card.js` 的 `createQuestionCard(question)`，沿用既有的題目卡欄位。
