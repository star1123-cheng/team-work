# 素材來源

| 檔案 | 來源 |
| --- | --- |
| `icons.svg` | 教會笨笨大作戰專案原創向量介面圖示，由 Codex 為本頁繪製。 |
| 遊戲標題與控制艙 | 使用 HTML、CSS 和專案原創向量圖示製作。 |
| `teachbot-art/*.webp` | 角色、背景、標誌、平台、入口、特效與結算美術均由 OpenAI AI 圖像生成工具製作。第 11-6 階段從原始 PNG 等比例縮放並重新編碼，保留透明通道。一般解析度優先載入同為 2:1 的 `logo-1100.webp`，高像素密度畫面可載入 `logo.webp`。 |

17 張原始 PNG 和優化前的 18 張 WebP 分別備份於專案外的 `TeachBot-original-assets/`、`TeachBot-WebP-backup/`。製作紀錄見 [素材說明](teachbot-art/ASSET-README.txt)，詳見 [圖片盤點與容量](ASSET-INVENTORY.md)。

第 11-1 階段的 7 張透明 WebP 位於 `robots/`，由組員余○靜提供。原始檔案沿用於角色資料設定，未重新編碼或另外改色。角色與檔案對照見 [新角色素材說明](robots/README.md)。

字型使用裝置的系統字型。

遊戲音樂與音效使用為本專案原創撰寫的 Web Audio 合成配方。素材來源及後續替換方式見 [音訊說明](audio/README.md)。
