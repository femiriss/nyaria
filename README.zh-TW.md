# Nyaria

Nyaria 是一個 Firefox 擴充功能，會把瀏覽器的下載交給 [aria2](https://aria2.github.io/)，並內建 [AriaNg](https://github.com/mayswind/AriaNg) 介面來管理下載任務。

它是 Alex Hua 的 [Aria2 Explorer](https://github.com/alexhua/Aria2-Explorer) 的 Firefox 移植版。Nyaria 是獨立的分支，與 Aria2 Explorer 專案沒有關聯，也未經其認可；Nyaria 的問題請回報到這裡，不要打擾上游。

## 功能

- 攔截下載並交給 aria2，可依網站、副檔名和最小檔案大小篩選
- 按住 Alt 點擊連結，改由 Firefox 自己下載
- 從右鍵選單把單一連結或整頁的連結送到 aria2
- 監看一或多台 aria2 伺服器，在工具列徽章顯示速度和任務數
- 依網址規則自動選擇 RPC 伺服器
- 以分頁、視窗、工具列彈出視窗或 Firefox 側邊欄開啟 AriaNg

## 與 Aria2 Explorer 的差異

- **下載攔截**：Firefox 沒有 `downloads.onDeterminingFilename`，所以 Nyaria 用 `webRequest` 檢查回應（`Content-Disposition`、`Content-Type`、`Content-Length`），並取消要攔截的請求；沒被攔到的再由 `downloads.onCreated` 兜底。兩條路徑使用同一套攔截規則。
- **請求標頭**：被攔截的下載會把 Firefox 實際送出的 User-Agent、Referer 和 Cookie 交給 aria2，開啟 `privacy.resistFingerprinting` 時也能正常下載。查詢 Cookie 時會考慮容器分頁、全方位 Cookie 保護和第一方隔離。
- **側邊欄**：Chrome 的側邊面板改成 Firefox 側邊欄，只有點擊工具列按鈕時才會開啟。
- **移除**：防止休眠（`chrome.power`）、`aria2://` 啟動器，以及外部訊息 API（`externally_connectable`）。Firefox 不支援這些功能。

## 安裝

需要 Firefox 161 以上。

- **已簽名版本**：在 `about:addons` 打開齒輪選單，選「從檔案安裝附加元件」，再選擇 `.xpi`。
- **開發用**：打開 `about:debugging#/runtime/this-firefox`，點「載入臨時附加元件」，選擇 `manifest.json`。

安裝後請到 Nyaria 的設定頁授權網站存取。Firefox 的 MV3 擴充預設沒有網站權限，沒有授權就無法攔截下載。

## 致謝

- [Aria2 Explorer](https://github.com/alexhua/Aria2-Explorer)，作者 Alex Hua，是 Nyaria 的基礎。Copyright (c) 2023, Alex Hua，依 [BSD 3-Clause 授權](LICENSE)使用。
- [AriaNg](https://github.com/mayswind/AriaNg) 1.3.15，作者 mayswind，內建為網頁介面，依 [MIT 授權](ui/ariang/LICENSE)使用。Nyaria 只額外加入 `js/nyaria-compat.js`，讓 AriaNg 的頁內連結能在擴充的 origin 上運作，並把 AriaNg 的設定帶進隱私視窗。
- [Font Awesome Free](https://fontawesome.com/)，用於設定頁。Copyright 2023 Fonticons, Inc.，依 [SIL OFL 1.1、CC BY 4.0 與 MIT](https://fontawesome.com/license/free) 授權使用。

## 授權

[BSD 3-Clause](LICENSE)
