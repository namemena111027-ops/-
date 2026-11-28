# 正式模式設定（Supabase）

正式模式需要真實的資料與授權。下列步驟需要由取得授權的人執行；本專案不包含任何真實班表、站名或聯絡電話。

## 1. 建立資料庫

1. 在 Supabase 建立專案（區域建議選擇亞洲）。
2. 在 SQL Editor 依序執行：
   - `supabase/migrations/20261128000001_schema.sql`
   - `supabase/migrations/20261128000002_security.sql`
   - `supabase/migrations/20261128000003_functions.sql`
   （或使用 Supabase CLI：`supabase db push`）

## 2. 身分驗證

1. Authentication → Sign In / Providers：開啟 **Anonymous sign-ins**。學生回報時會自動取得匿名身分，只用來做頻率限制。
2. 建議同時開啟 CAPTCHA（Attack Protection），降低大量建立匿名帳號的風險。
3. 為每位校方管理人員建立 Email 帳號（Authentication → Users → Add user）。

## 3. 授權校方人員

在 SQL Editor 執行（把 user id 換成上一步建立的帳號 id）：

```sql
insert into public.staff_members (user_id, role, display_label)
values ('00000000-0000-0000-0000-000000000000', 'staff', '學校交通車承辦人');
```

`role` 只能是 `staff` 或 `maintainer`。移除授權就刪除該列。

## 4. 輸入正式資料

由校方提供後，再輸入路線、站點、停靠順序與班次。格式可參考 `supabase/seed.example.sql`（範例檔內所有值都是需要替換的占位文字，不是實際資料）。

聯絡方式：

```sql
insert into public.app_settings (key, value) values ('school_contact', '（校方提供的正式聯絡方式）')
on conflict (key) do update set value = excluded.value;
```

## 5. 定期清除舊資料

在 Database → Extensions 開啟 `pg_cron`，然後：

```sql
select cron.schedule('purge-old-reports', '15 3 * * *', $$select public.purge_old_reports()$$);
```

## 6. 設定網站

GitHub 儲存庫 → Settings → Secrets and variables → Actions：

| 類型 | 名稱 | 值 |
| --- | --- | --- |
| Variables | `VITE_DATA_MODE` | `live` |
| Variables | `VITE_SUPABASE_URL` | 專案網址（Project Settings → API） |
| Secrets | `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable key（以 `sb_publishable_` 開頭） |

**不要**把 secret key 或 service role key 放在任何地方的 `VITE_` 變數裡——它們會被打包進網站，任何人都看得到。

設定完成後重新執行 Actions 的部署。三項都有值時網站才會切換成正式模式；缺任何一項都會維持展示模式。

## 7. 上線前檢查

- 用一般瀏覽器（未登入）確認：看得到路線與狀態，看不到稽核紀錄與原始回報。
- 用學生身分回報一次，確認公開摘要出現、班次狀態沒有改變。
- 用校方帳號更新一次狀態，確認學生端顯示「校方確認」與有效期限，稽核紀錄有一筆。
- 拔掉網路，確認畫面顯示連線問題，而不是展示資料。
