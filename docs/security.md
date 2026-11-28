# 安全設計

## 威脅與對策

| 威脅 | 對策 |
| --- | --- |
| 未授權的人假冒校方發布「取消」 | 正式模式的所有寫入都透過 `security definer` 資料庫函式，函式第一步呼叫 `require_staff()`，依 `staff_members` 表判斷身分；瀏覽器角色對資料表沒有寫入權限 |
| 修改前端程式取得管理權限 | 前端的權限表只決定「顯示什麼」；真正的檢查在資料庫。`my_role()` 由伺服器回傳，前端收到未知字串一律當成學生 |
| 高權限金鑰外洩 | 前端只讀 `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`、`VITE_DATA_MODE`；有測試掃描 `src/`、`public/`、`index.html`、workflow，確認沒有 service role／secret key |
| 灌票、洗版回報 | 回報只能透過 `submit_report()`／`join_report()`；同一人同站 10 分鐘一次、一小時 5 次；同一人不能重複加入同一則回報；回報不會改變正式狀態 |
| 學生個資外洩 | 不收集姓名、學號、電話、位置。回報者的匿名帳號 id 只存在 `report_votes`，這張表對任何瀏覽器角色（包括校方）都沒有讀取權限 |
| 內部處理紀錄外洩 | 事件處理備註只有校方讀得到；公開歷史紀錄由 `public_history()` 產生，只輸出狀態變化的固定文字 |
| 公告內容注入 | 公告以純文字節點顯示，不使用 `innerHTML`；控制字元會被移除 |
| 網路中斷造成誤解 | 正式模式無法連線時直接顯示錯誤，**不會**改用展示資料 |
| 錯誤操作無法追查 | 每個成功的校方操作寫入 `audit_logs`（操作者、角色、目標、前後狀態）；失敗的操作因交易回滾不會留下紀錄 |

## 角色

| 角色 | 來源 | 權限 |
| --- | --- | --- |
| 訪客 | 未登入（publishable key） | 讀取公開資料 |
| 學生 | 匿名登入（只為了頻率限制） | 讀取公開資料、回報 |
| 校方人員 `staff` | `staff_members.role = 'staff'` | 加上：讀取原始回報與事件、審查回報、更新狀態、公告、班表、稽核紀錄 |
| 平台維護者 `maintainer` | `staff_members.role = 'maintainer'` | 加上：查看人員名單 |

`staff_members` 只能由資料庫擁有者（Supabase 後台或 SQL）新增，瀏覽器無法寫入。

## Row Level Security 摘要

- 所有資料表都開啟 RLS。
- 公開讀取：路線、站點、班次（啟用中）、班次狀態、非草稿公告、系統通知、公開設定（聯絡方式）。
- 只有校方能讀：原始回報、事件、事件備註、稽核紀錄。
- 沒有任何政策：`report_votes`（另外撤銷 select 權限）。
- 使用者偏好：只能讀寫自己的一筆。
- 另外對 `anon`、`authenticated` 撤銷所有資料表的 insert／update／delete／truncate，即使日後誤加政策也寫不進去。

## 資料保留

- `purge_old_reports()` 刪除 30 天前的回報（回報者識別隨之刪除）與一年前的稽核紀錄。正式上線時用 pg_cron 每日執行。
- 只有資料庫擁有者能執行，學生與校方都不能呼叫（有測試）。

## 驗證方式

`supabase/tests/db_test.sql` 在真正的 PostgreSQL 上以 `anon`、`authenticated`（學生）、`authenticated`（校方）三種身分實際執行查詢與函式，共 66 項檢查；並做過「拿掉一條規則，確認測試會失敗」的反向驗證。結果見 [test-report.md](test-report.md)。

## 展示模式的界線

展示模式沒有真正的登入，任何人都能切換成展示管理角色——畫面上會明確寫出這一點。展示資料只存在該裝置，不會發布給任何人。
