# Edge Functions

目前沒有使用 Edge Functions。

所有需要權限的操作（回報、合併、頻率限制、狀態更新、公告、班表、稽核、資料清除）都寫成資料庫函式，放在 `../migrations/20261128000003_functions.sql`。原因：

- 權限檢查與資料寫入在同一個交易裡完成，不會出現「檢查通過但寫入失敗」或反過來的情況。
- 不需要在任何伺服器程式中保存高權限金鑰。
- 可以直接在 PostgreSQL 上測試（`supabase/tests/db_test.sql`）。

日後若要加入手機推播（需要呼叫第三方推播服務並保存其金鑰），才會在這裡新增 Edge Function，金鑰放在 Supabase 的 Function Secrets，不會進入前端。
