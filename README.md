# 校車等車 Campus Bus・草屯線

> 校車可能會遲到，但資訊不應該失聯。

一個讓學生在等校車時，能清楚知道「現在的車況是否已經確認」的網站：查看班次狀態、回報異常、接收校方公告，並在資訊不足時知道下一步該怎麼做。

- 網站：https://namemena111027-ops.github.io/-/
- 儲存庫：https://github.com/namemena111027-ops/-（GitHub 會把非英文的儲存庫名稱轉成 `-`）
- 目前資料模式：**展示模式（Demo）**。所有車況、站點與時間都是模擬資料，不代表真實校車資訊。

> 本網站不是學校官方網站，未使用校徽，也不代表學校立場。

---

## 目錄

1. [使用者問題](#使用者問題)
2. [功能](#功能)
3. [展示模式與正式模式](#展示模式與正式模式)
4. [資料來源與可信度](#資料來源與可信度)
5. [系統架構](#系統架構)
6. [安裝與開發](#安裝與開發)
7. [測試](#測試)
8. [資料庫設定（正式模式）](#資料庫設定正式模式)
9. [部署](#部署)
10. [安全與隱私](#安全與隱私)
11. [目前限制](#目前限制)
12. [AI 協作分工](#ai-協作分工)
13. [文件索引](#文件索引)

---

## 使用者問題

這個專案的起點是：「我因為草屯線學生專車經常延誤、缺少及時資訊，而開始思考如何改善學生等車的體驗。」

車遲遲沒來時，學生不知道今天有沒有發車、是不是只是延誤、校方知不知道、有沒有替代安排、該繼續等還是聯絡家人。問題不只是遲到，而是**資訊斷線**。

本專案沒有任何班次異常的統計資料，因此文件與網站中都不寫延誤率、停駛次數等數字。

## 功能

**學生端（手機優先）**

- 首頁：選擇路線與站點後，最顯眼的位置就是目前車況、資料來源、確認時間與有效期限。
- 六種狀態清楚區分：尚未確認、已確認按表定、延誤、取消、資料已過期、無法連線（另有「表定」「已完成」「無班次」）。狀態同時用文字、圖示與顏色表示。
- 回報流程：路線 → 站點 → 班次 → 問題類型，從首頁一鍵帶入前三項。相同班次、站點、類型的回報會合併成「我也遇到」，並有頻率限制。
- 通知分三類：校方正式公告、學生回報摘要、系統通知，彼此不混用。
- 歷史紀錄：只顯示實際發生過的事件，沒有事件就是空的。
- 聯絡與安全提醒：等不到車時的建議（留在安全處、聯絡學校或家長、不搭陌生人的車）。
- 關於頁：專案起點、設計決策、目前完成與未完成的項目、AI 協作紀錄。

**管理端（桌面版為完整版面）**

- 總覽、事件處理（查證流程與處理紀錄）、學生回報審查、班次狀態更新、公告（發布、更正、撤銷）、路線與班表、稽核紀錄、系統資訊。
- 取消班次與重要公告需要二次確認；更正與撤銷保留原公告並公開顯示原因；每個操作都寫入稽核紀錄。

## 展示模式與正式模式

| | 展示模式（Demo） | 正式模式（Live） |
| --- | --- | --- |
| 何時啟用 | 預設 | `VITE_DATA_MODE=live` **且** 設定了 Supabase 網址與 publishable key |
| 資料 | 虛構的「示範站 A–D」與模擬時間 | Supabase（PostgreSQL） |
| 儲存位置 | 只在這台裝置（localStorage），**不是**跨裝置即時系統 | 伺服器資料庫，所有裝置共用 |
| 管理端登入 | 沒有真正的登入，只能切換展示角色，畫面會明確說明 | Supabase Auth 帳號＋資料庫內的人員名單 |
| 權限 | 只在前端模擬 | 資料庫 Row Level Security 與函式內再次檢查 |
| 無法連線時 | 可用控制台模擬 | 顯示連線問題，**絕不**改用展示資料 |

展示模式的每一頁頂端都會顯示：「展示模式｜所有車況與站點資料均為模擬，不代表真實校車資訊。」

首頁的「展示控制台」可以切換十種情境（沒有資料、多人回報、延誤、取消、正常、資料過期、公告更正、網路中斷、晚上查隔天、使用實際時間），方便檢查各種狀態。

## 資料來源與可信度

詳見 [docs/data-trust-model.md](docs/data-trust-model.md)。重點：

1. 沒有資料＝「尚未確認」，不是「正常」。
2. 只有**校方確認**或**授權定位**能產生正常／延誤／取消；學生回報不論幾人都不會變成正式狀態（資料庫也有約束擋住）。
3. 每筆正式狀態都有有效期限；過期就顯示「目前資訊已過期」。
4. 網路中斷顯示為連線問題，並標出最後一次成功更新的時間。
5. 沒有 GPS 就不畫地圖，只顯示表定時間軸並註明是表定。
6. 正式班表尚未取得：網站不含任何真實草屯線站名或時間。

## 系統架構

```
瀏覽器（React 19 + TypeScript，Vite 建置，GitHub Pages 靜態託管，hash 路由）
  ├─ src/lib/            純邏輯：時間（Asia/Taipei）、狀態推導、回報規則、公告、權限、連續圓角
  ├─ src/data/adapters/  DataAdapter 介面
  │    ├─ demo.ts        展示資料（記憶體＋localStorage，模擬時鐘）
  │    └─ live.ts        Supabase REST／Auth（只帶 publishable key 與使用者自己的權杖）
  ├─ src/components/     UI 元件（連續圓角 Surface、按鈕、分段控制、對話框…）
  ├─ src/pages/          頁面；src/features/reports 回報流程；src/pages/admin 管理端
  └─ src/styles/         設計 token 與樣式（淺色／深色、減少動態）

Supabase（正式模式）
  ├─ migrations/0001     資料表與約束
  ├─ migrations/0002     Row Level Security 與讀取政策
  └─ migrations/0003     伺服器端函式：回報、合併、頻率限制、狀態更新、公告、稽核、資料保留
```

選擇理由：GitHub Pages 只能放靜態檔案，所以前端打包成靜態網站、用 hash 路由讓任何頁面重新整理都不會 404；需要跨裝置與權限保護的部分交給 Supabase，權限檢查放在資料庫裡，而不是靠前端隱藏按鈕。

## 安裝與開發

需要 Node.js 22 以上。

```bash
npm install
npm run dev          # 開發伺服器（展示模式）
npm run build        # 建置到 dist/
npm run preview      # 預覽建置結果
npm run typecheck    # 型別檢查（網站與測試程式）
```

要在本機接正式資料，複製 `.env.example` 為 `.env.local` 並填入（只填公開設定）。

## 測試

```bash
npm run test:unit    # 單元＋整合測試（Node 內建 test runner）
npm run test:tz      # 同一組測試在 America/Los_Angeles 時區重跑，確認台北時間邏輯不受機器時區影響
npm run test:db      # 資料庫測試：在暫時的 PostgreSQL 套用 migrations，測 RLS、權限、回報規則、稽核
npm run build && npm run test:e2e   # 真實瀏覽器（Chromium）：使用流程、無障礙、版面、截圖
```

- `test:db` 會自動啟動一個暫時的本機 PostgreSQL；也可以設定 `DATABASE_URL` 指向一個可建立資料庫的 PostgreSQL。
- 端對端測試的截圖存在 `test-results/screens/`，CI 會上傳成 Artifact。
- 實際執行結果記錄在 [docs/test-report.md](docs/test-report.md)。

## 資料庫設定（正式模式）

完整步驟見 [docs/live-setup.md](docs/live-setup.md)。摘要：

1. 建立 Supabase 專案，依序執行 `supabase/migrations/` 的三個檔案。
2. 在 Authentication 開啟 Anonymous sign-ins（學生回報用匿名身分做頻率限制，不收集個資）。
3. 建立校方人員帳號後，在 `staff_members` 加入該帳號的 user id 與角色。
4. 由校方提供並輸入正式路線、站點與班表（本專案不提供、也不會自行捏造）。
5. 在 GitHub 儲存庫設定 `VITE_DATA_MODE=live`、`VITE_SUPABASE_URL`（Variables）與 `VITE_SUPABASE_PUBLISHABLE_KEY`（Secrets），重新部署。

## 部署

推送到 `main` 後，GitHub Actions（`.github/workflows/deploy.yml`）會依序：安裝 → 型別檢查 → 單元／整合測試 → 時區測試 → 資料庫測試 → 建置 → 端對端測試 → 產生測試報告 → 打包 Pages → 部署。任何一步失敗就不會部署。

第一次使用需要在儲存庫的 Settings → Pages 把 Source 設為「GitHub Actions」。

網站使用相對路徑與 hash 路由，所以不論儲存庫叫什麼名字都能正常運作；日後若把儲存庫改名（例如 `school-bus-waiting`），網址會變成 `https://namemena111027-ops.github.io/新名稱/`，程式不需要修改。

## 安全與隱私

詳見 [docs/security.md](docs/security.md)。

- 前端只會有 publishable key；secret／service role key 不會出現在程式、建置結果或 workflow 檔（有測試檢查）。
- 正式模式所有寫入都經過資料庫函式，函式內檢查身分與角色；資料表本身對瀏覽器角色撤銷寫入權限，並開啟 RLS。
- 查看車況不需登入；回報不需姓名、學號、電話或位置。回報者識別（匿名帳號 id）只存在一張任何瀏覽器角色都讀不到的表，30 天後隨回報一起刪除。
- 公告內容一律以純文字顯示。

## 目前限制

- **沒有正式班表**：站名與時間都是虛構的示範資料。
- **沒有 GPS**：沒有授權的定位資料來源，因此沒有地圖與車輛位置。
- **正式模式尚未上線**：程式與資料庫已完成並經過測試，但需要 Supabase 專案、校方授權帳號與正式資料。
- **展示模式只存在單一裝置**：在另一支手機看不到你的回報，這是刻意的；跨裝置需要正式模式。
- **沒有背景推播**：目前只有站內通知。
- **視覺測試不是像素比對**：不同機器字型渲染不同，所以用幾何檢查（橫向捲動、陰影裁切、圓角）加上截圖人工檢視。
- **型別定義**：本機開發環境無法安裝 `@types/react`，React 元件的完整型別檢查在 CI 執行。

## AI 協作分工

詳見 [docs/design-history.md](docs/design-history.md#ai-協作紀錄)。

| 項目 | 負責 |
| --- | --- |
| 發現問題、提出需求、產品原則、介面方向、驗收標準 | Lucius |
| 程式、資料庫設計、測試程式、CI／部署設定、文件初稿 | AI（Anthropic 的 Claude）依需求撰寫 |
| 自動化測試執行 | AI 執行，結果見 docs/test-report.md |
| 手機與電腦實機驗收 | Lucius（尚待完成） |

本專案的程式由 AI 協助撰寫，不是全部由我手寫。

## 文件索引

- [產品需求](docs/product-requirements.md)
- [資訊架構](docs/information-architecture.md)
- [設計系統](docs/design-system.md)
- [資料可信度模型](docs/data-trust-model.md)
- [安全設計](docs/security.md)
- [正式模式設定](docs/live-setup.md)
- [測試報告](docs/test-report.md)
- [設計歷程與 AI 協作紀錄](docs/design-history.md)
