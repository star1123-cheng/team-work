# 素材來源

| 檔案 | 來源 |
| --- | --- |
| `icons.svg` | 教會笨笨大作戰專案原創向量介面圖示，由 Codex 為本頁繪製。 |
| 遊戲標題與控制艙 | 使用 HTML、CSS 和專案原創向量圖示製作。 |
| `teachbot-art/*.webp` | 角色、背景、標誌、平台、入口、特效與結算美術均由 OpenAI AI 圖像生成工具製作。第 11-6 階段從原始 PNG 等比例縮放並重新編碼，保留透明通道。一般解析度優先載入同為 2:1 的 `logo-1100.webp`，高像素密度畫面可載入 `logo.webp`。 |

17 張原始 PNG 和優化前的 18 張 WebP 分別備份於專案外的 `TeachBot-original-assets/`、`TeachBot-WebP-backup/`。製作紀錄見 [素材說明](teachbot-art/ASSET-README.txt)，詳見 [圖片盤點與容量](ASSET-INVENTORY.md)。

第 11-1 階段新增以下 7 張透明 WebP。專案成員余○靜規劃角色設計，使用 OpenAI ChatGPT 圖像生成工具產出素材，並負責挑選及確認成品。

- `robots/robot-dragon.webp`
- `robots/robot-rabbit.webp`
- `robots/robot-shadow.webp`
- `robots/robot-angel.webp`
- `robots/robot-titan.webp`
- `robots/robot-cat.webp`
- `robots/robot-cosmic.webp`

這些素材用於 TeachBot Arena 專案，使用時須遵守適用的 OpenAI 服務條款及相關第三方權利規範。原始 WebP 沿用於角色資料設定，角色與檔案對照見 [新角色素材說明](robots/README.md)。

焚天赤龍競技場分層衍生素材 `robots/robot-dragon-body.webp`（768 × 653，125,570 位元組）與 `robots/robot-dragon-head.webp`（384 × 351，32,442 位元組），取自專案成員提供的赤龍關節原型身體與頭頸 PNG，等比例縮放並用 Edge Canvas 編碼為透明 WebP。兩檔專供龍息動畫，沿用上述素材的專案用途及權利規範。原始 PNG 保留在專案外，既有 `robot-dragon.webp` 繼續用於待機及降級呈現。

第 13-1C-4 階段加入 `skills/skill-*.webp` 八款正式技能圖騰。TeachBot Arena 專案成員負責視覺規劃，使用 OpenAI ChatGPT 圖像生成功能逐張生成，挑選並確認最終版本後轉換為 WebP。成品從專案外的 `TeachBot-skill-icons-WebP/` 原樣匯入。素材使用須遵守適用的 [OpenAI 使用條款](https://openai.com/policies/terms-of-use/) 及相關第三方權利規範。檔名、用途及容量見 [圖片盤點與容量](ASSET-INVENTORY.md#第-13-1c-4-階段技能圖騰)。

字型使用裝置的系統字型。

星穹守望者的 `robots/robot-cosmic-v11-orbit.webp`（702 × 768，54,882 位元組）及 `robots/robot-cosmic-v11-pose.webp`（768 × 799，91,410 位元組）取自專案成員提供並驗收的《星穹光束 V11》原型內嵌 PNG。使用 Edge Canvas 等比例轉為透明 WebP，沿用上述專案用途及權利規範。原始待機立繪繼續使用 `robot-cosmic.webp`。

- 星河圖層 SHA-256 `85f43a847e060ad7e5c46bedb0d1aac89dce0e4b6f468c9c8a05ef5ead759f91`
- 側身圖層 SHA-256 `f0ff96006efd497493f1762a3581385c782fd6b2a04ba3c8aac0e0297948c2dc`

遊戲音樂與音效使用為本專案原創撰寫的 Web Audio 合成配方。素材來源及後續替換方式見 [音訊說明](audio/README.md)。
