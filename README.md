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

沒有鏡頭也能用觸控飛。接鍵盤時，方向鍵控制方向，空白鍵拍翅。

鏡頭影像只在裝置上處理，不會上傳。

## 技術

純靜態網頁，不需要建置，也不需要 API 金鑰。

- 3D 地球：CesiumJS
- 衛星影像與地名：Esri World Imagery、Esri／OpenStreetMap Nominatim
- 3D 房子：Overture Maps 建物（含 OpenStreetMap）；沒有高度資料的房子依用途與面積估計
- 地形：AWS Open Data Terrain Tiles
- 手臂辨識：MediaPipe Pose Landmarker，在 Web Worker 執行（裝置不支援時改在主執行緒）

`js/wings.js`（手臂 → 動作）和 `js/flight.js`（動作 → 飛行）是純邏輯，靈敏度與速度都在這兩個檔案調整。

```bash
python3 -m http.server 8000   # 本機執行
node --test                   # 測試
node tools/build-eagle.mjs    # 重新產生老鷹模型
node tools/build-facade.mjs   # 重新產生外牆貼圖
```
