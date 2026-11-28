-- 範例格式，不是實際資料。
-- 所有「（請填入…）」都必須換成校方提供的正式資訊；本專案不提供、也不自行推測草屯線的站名或時間。
-- 這個檔案預設不會被執行。確認內容正確後，再手動在 SQL Editor 執行。

begin;

insert into public.routes (id, name, description, direction) values
  ('（請填入路線代號）', '（請填入路線名稱）', '（請填入說明）', '（請填入方向，例如：某站 → 學校）');

insert into public.stops (id, name, description) values
  ('（請填入站點代號）', '（請填入站名）', '（請填入公開可說明的位置描述，不要寫學生住處）');

insert into public.route_stops (route_id, stop_id, stop_order) values
  ('（路線代號）', '（站點代號）', 1);

-- 每一個營運日的每一個班次一列；時間一律寫台北時間（+08:00）
insert into public.scheduled_trips (id, route_id, service_date, direction, label, scheduled_departure, scheduled_arrivals) values
  ('（路線代號）-（日期）', '（路線代號）', '（YYYY-MM-DD）', '（方向）', '（班次名稱）', '（YYYY-MM-DD）T（HH:MM）:00+08:00',
   '[{"stop_id": "（站點代號）", "time": "（YYYY-MM-DD）T（HH:MM）:00+08:00"}]'::jsonb);

rollback; -- 確認無誤後改成 commit
