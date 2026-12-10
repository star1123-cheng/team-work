# UI 與素材參考

修改介面元件、角色、收藏室或美術時使用。版別與測試證據見 [測試與生命週期參考](battle-lifecycle-and-testing.md)。

## 設計變數與元件

- 用 [variables.css](../../../../public/css/variables.css) 的語意色彩、字型、間距、邊線及 `--touch`。先檢查 [ui.css](../../../../public/css/ui.css)、[game.css](../../../../public/css/game.css)、[scenes.css](../../../../public/css/scenes.css) 與 [components.js](../../../../public/js/ui/components.js) 能否重用。新增值前先確認能否在相同語意的元件間共用。
- 金屬邊框與能量光區分層級，選中、鎖定或已使用要同時有文字或語意狀態。長題目的卡片預覽可縮短，詳情須保有完整原文。實際題目使用安全 DOM 呈現，切勿把題庫資料插進 `innerHTML`。
- 素材拉伸時檢查寬高、`aspect-ratio`、`object-fit`。翅膀與武器被裁切時，先檢查舞台格線、容器高度與動畫外框。大廳底座偏亮時，調底座與光效層，保留角色原始尺寸與亮度。長單元和暱稱壓迫時，檢查換行、格線最小尺寸和詳情捲動。

## 機器人與工坊

[robot-catalog.js](../../../../public/js/ui/robot-catalog.js) 定義八種角色。下表的正式名稱及十種外觀均為現行 main 功能，正式名稱來自 PR #51。ID、造型數量與資產路徑在基準 main 已存在。

| 角色 ID | PR #51 正式名 | 造型身分與圖檔 |
| --- | --- | --- |
| `classic` | 雷霆裁決者／Thunder Judicator | `blue`、`red`、`green`，`public/assets/teachbot-art/robot-{blue,red,green}.webp` |
| `dragon` | 焚天赤龍／Inferno Dragon | `original`，`public/assets/robots/robot-dragon.webp` |
| `rabbit` | 幻月星兔／Lunar Phantom | `original`，`public/assets/robots/robot-rabbit.webp` |
| `shadow` | 暗夜弒神者／Shadow Reaper | `original`，`public/assets/robots/robot-shadow.webp` |
| `angel` | 六翼神諭者／Divine Seraph | `original`，`public/assets/robots/robot-angel.webp` |
| `titan` | 泰坦破滅者／Titan Destroyer | `original`，`public/assets/robots/robot-titan.webp` |
| `cat` | 幻影靈貓／Phantom Lynx | `original`，`public/assets/robots/robot-cat.webp` |
| `cosmic` | 星穹守望者／Cosmic Guardian | `original`，`public/assets/robots/robot-cosmic.webp` |

- 由角色目錄解析舊帳號只有 `robotSkin` 的資料。未知角色回到 `classic`，無效造型用該角色第一個造型。暱稱是 `robotName`，與角色正式名及 ID 各自獨立。
- [nickname-catalog.js](../../../../public/js/ui/nickname-catalog.js) 與 [nickname-editor.js](../../../../public/js/ui/nickname-editor.js) 使用三段安全詞庫和舊版預設名稱，不提供任意暱稱輸入。逐段選擇或鎖定，隨機只更動未鎖定段落，全鎖時停用隨機。保留舊分隔符的讀取相容性，新組合由詞庫直接串接。
- [workshop.js](../../../../public/js/ui/workshop.js) 保留草稿與 `classicSkin`。確認時鎖定操作，等待 `saveSelection(selection)`，請求與登入工作階段皆相符才套用並返回。失敗保留草稿可重試，取消、離場與登出作廢待回覆請求。現有 `home.js` 回呼只支援當次登入預覽。

## 現行圖騰分類、星級與收藏室

分類遵循 `classifySkillUnit(unit)` 的第一個符合項目。別改原始 `unit` 或由圖騰推算難度。

| 順序 | 單元 | 圖騰 | 檔名 |
| --- | --- | --- | --- |
| 1 | 百分率、百分比、植樹或非字串 | 星核裁決 | `skill-star.webp` |
| 2 | 分數、約分、通分、分母、分子 | 次元裂隙 | `skill-dimension.webp` |
| 3 | 小數 | 量子脈衝 | `skill-quantum.webp` |
| 4 | 時間、速率、度量衡、單位換算及測量等 | 時空領域 | `skill-time.webp` |
| 5 | 幾何、圖形、面積、體積、周長及對稱等 | 幻域矩陣 | `skill-matrix.webp` |
| 6 | 四則混合或跨類型混合 | 星核裁決 | `skill-star.webp` |
| 7 | 乘法 | 烈焰爆破 | `skill-fire.webp` |
| 8 | 除法 | 寒冰裂解 | `skill-ice.webp` |
| 9 | 加法、減法 | 雷光衝擊 | `skill-lightning.webp` |
| 10 | 空字串、未知單元 | 星核裁決 | `skill-star.webp` |

例如分數除法使用次元裂隙，小數乘法使用量子脈衝。重用 [skill-card.js](../../../../public/js/ui/skill-card.js) 與有圖騰版本的 `public/css/skill-card.css`。一星冰藍銀邊、二星紫色雙層、三星金色翼框；缺少有效星級時維持中性，24 種是外觀組合。

[collection.js](../../../../public/js/ui/collection.js) 在現行 main 以桌面三欄顯示分類、卡片及詳情，行動版使用可滑動分類與對話框。只用本次取得的最多 50 筆題庫計算統計，篩選及排序不重打 API。異常列不進卡片清單。日期先核對日曆日再解析時間戳記，無效或缺少日期排最後並保留原相對順序。篩選、重繪和版型切換須清掉不可用的選取；詳情關閉時將焦點還給觸發卡片或可用的替代控制項。

## 素材交付

- 採英文小寫連字號檔名，角色及圖騰保留透明通道。交付前核對解碼、尺寸、容量與 SHA-256。依 [合作分工表](../../../../docs/合作分工表.md) 的素材容量目標與 [素材盤點](../../../../public/assets/ASSET-INVENTORY.md) 已記錄的例外處理，避免因達標而犧牲辨讀。
- #51 的八張圖騰位於 `public/assets/skills/`，各為 384 × 384 透明 WebP、單張低於 100,000 bytes，共 535,128 bytes。參照原始成品比對，避免無必要重壓縮或同圖重複下載；場景外圖示可延遲解碼與載入。
- 新資產記錄製作工具、來源與適用條款到 [CREDITS.md](../../../../public/assets/CREDITS.md)。外部特效保留原授權聲明與出處。勿替素材補上未確認的授權，也勿把原始大圖、測試錄影、學生照片或本機絕對路徑放進交付。
