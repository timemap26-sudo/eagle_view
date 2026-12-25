# 鷹眼 eagle_view

站在 iPad 前張開雙臂，像老鷹一樣飛越真實的衛星 3D 地景。

**開始飛：<https://timemap26-sudo.github.io/eagle_view/>**

## 怎麼玩

1. 用 iPad 的 Safari 開啟網頁，在地圖上點一個地方，或搜尋地名、選推薦地點。
2. 按「張開翅膀起飛」並允許使用鏡頭。把 iPad 立好，退後約兩公尺，讓雙臂都入鏡。
3. 雙臂平舉一秒，就會起飛。

| 動作 | 效果 |
| --- | --- |
| 拍動雙臂 | 往前加速 |
| 雙臂舉高 | 上升 |
| 雙臂放低 | 下降（完全放下是收翅俯衝） |
| 一高一低 | 往低的那側轉彎 |
| 雙臂平舉 | 滑翔 |
| 離開畫面 | 停在空中等你回來 |

### 其他操控方式

選好地點後，也可以不用鏡頭：

| 方式 | 轉彎 | 上升、下降 | 拍翅 |
| --- | --- | --- | --- |
| 轉動 iPad | 像方向盤一樣左右轉動 | 左手的「上升」「下降」按鍵 | 右手的「拍翅」按鍵 |
| 鍵盤 | `←` `→` 或 `A` `D` | `↑` `↓` 或 `W` `S` | 空白鍵 |
| 觸控 | 搖桿左右 | 搖桿上下 | 「拍翅」按鍵 |

鍵盤還可以用 `V` 換視角、`M` 開關聲音、`Esc` 換地點。轉動 iPad 前，建議先在控制中心鎖定螢幕方向；起飛前拿穩一秒會自動校準，飛行中換了姿勢可以按「校準」。

鏡頭影像只在裝置上處理，不會上傳。

## 技術

純靜態網頁，不需要建置，也不需要 API 金鑰。

- 3D 地球：CesiumJS
- 衛星影像與地名：Esri World Imagery、Esri／OpenStreetMap Nominatim
- 地形：AWS Open Data Terrain Tiles
- 手臂辨識：MediaPipe Pose Landmarker，在 Web Worker 執行（裝置不支援時改在主執行緒）

`js/wings.js`（手臂 → 動作）和 `js/flight.js`（動作 → 飛行）是純邏輯，靈敏度與速度都在這兩個檔案調整。轉動 iPad 的靈敏度在 `js/tilt.js`。

```bash
python3 -m http.server 8000   # 本機執行
node --test                   # 測試
node tools/build-eagle.mjs    # 重新產生老鷹模型
```
