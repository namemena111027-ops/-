-- Database tests for the 校車等車 migrations: permissions, RLS, report rules, announcements, audit.
-- Run with tests/db/run.sh. Each check prints "ok - …" or "not ok - …"; any unexpected error stops the run.
\set ON_ERROR_STOP 1
set client_min_messages = notice;

create schema t;
create function t.ok(c boolean, d text) returns text language plpgsql as $$
begin
  if c is true then raise notice 'ok - %', d; return 'ok'; end if;
  raise warning 'not ok - %', d; return 'not ok';
end $$;
create function t.throws(q text, code text, d text) returns text language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if sqlstate = code then return t.ok(true, d); end if;
    return t.ok(false, format('%s（預期 %s，實際 %s：%s）', d, code, sqlstate, sqlerrm));
  end;
  return t.ok(false, d || '（沒有發生錯誤）');
end $$;
grant usage on schema t to public;
grant execute on all functions in schema t to public;

-- fixtures, created by the migration owner (as the Supabase dashboard / seed would)
insert into public.routes (id, name) values ('r1', '測試路線');
insert into public.stops (id, name) values ('s1', '測試站 1'), ('s2', '測試站 2'), ('s3', '測試站 3');
insert into public.route_stops values ('r1', 's1', 1), ('r1', 's2', 2), ('r1', 's3', 3);
insert into public.scheduled_trips (id, route_id, service_date, label, scheduled_departure, scheduled_arrivals)
select id, 'r1', d, label, now() + o, jsonb_build_array(
    jsonb_build_object('stop_id', 's1', 'time', now() + o),
    jsonb_build_object('stop_id', 's2', 'time', now() + o + interval '10 minutes'),
    jsonb_build_object('stop_id', 's3', 'time', now() + o + interval '20 minutes'))
from (values
  ('t1', public.taipei_today(), '測試班次一', interval '5 minutes'),
  ('t2', public.taipei_today(), '測試班次二', interval '8 minutes'),
  ('t-late', public.taipei_today(), '晚班', interval '3 hours'),
  ('t-tomorrow', public.taipei_today() + 1, '明日班次', interval '24 hours')
) v (id, d, label, o);
insert into public.staff_members (user_id, role, display_label) values ('5aaff000-0000-4000-8000-000000000001'::uuid, 'staff', '測試校方人員')
  on conflict do nothing;
insert into public.app_settings values ('school_contact', '測試聯絡方式'), ('internal_note', '僅限校方');
insert into public.announcements (title, content, kind, severity, affected_routes, author_role, status)
values ('草稿公告標題', '這是一則尚未發布的草稿內容', 'general', 'info', '{r1}', '測試', 'draft');

-- ── anonymous visitor (publishable key, not signed in) ──
set role anon;
select t.ok((select count(*) from public.routes) = 1, '訪客可以讀取公開路線');
select t.ok((select count(*) from public.announcements) = 0, '訪客看不到草稿公告');
select t.ok((select count(*) from public.app_settings) = 1, '訪客只讀得到公開的聯絡方式設定');
select t.ok(public.my_role() = 'student', '未登入時角色為一般使用者');
select t.throws($$insert into public.trip_status (trip_id, status, source_type) values ('t1', 'confirmed_on_time', 'school_confirmed')$$, '42501', '訪客不能直接寫入班次狀態');
select t.throws($$select public.submit_report('t1', 's1', 'not_arrived')$$, '42501', '訪客必須先取得匿名身分才能回報');
select t.throws($$select public.set_trip_status('t1', 'confirmed_on_time', '', null, null, 30, '{}')$$, '42501', '訪客不能更新班次狀態');
reset role;

-- ── student 1 (anonymous auth account) ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', false);
select t.throws($$select public.create_trip('bad','r1',(now() at time zone 'Asia/Taipei')::date,'加班車',true,'[]')$$, '42501', '學生無法新增班次');
select t.ok(public.my_role() = 'student', '匿名帳號的角色為一般使用者');
select t.ok((public.submit_report('t1', 's1', 'not_arrived') ->> 'kind') = 'created', '學生可以送出回報');
select t.ok((public.submit_report('t1', 's1', 'not_arrived') ->> 'kind') = 'duplicate', '10 分鐘內同站重複回報會被擋下');
select t.ok((public.submit_report('t1', 's1', 'maybe_passed') ->> 'kind') = 'duplicate', '同站換問題類型也算重複回報');
select t.ok((public.submit_report('t1', 's9', 'not_arrived') ->> 'kind') = 'invalid', '班次不停靠的站點會被拒絕');
select t.ok((public.submit_report('t-late', 's1', 'not_arrived') ->> 'kind') = 'invalid', '不在回報時段內會被拒絕');
select t.ok((public.submit_report('t-tomorrow', 's1', 'not_arrived') ->> 'kind') = 'invalid', '非今日班次會被拒絕');
select t.ok((public.submit_report('t1', 's1', 'bogus') ->> 'kind') = 'invalid', '未知的問題類型會被拒絕');
select t.throws($$update public.trip_status set status = 'confirmed_on_time'$$, '42501', '學生不能直接修改班次狀態');
select t.throws($$insert into public.student_reports (trip_id, stop_id, report_type, expires_at) values ('t1', 's1', 'other', now())$$, '42501', '學生不能繞過函式直接寫入回報');
select t.throws($$select * from public.report_votes$$, '42501', '學生無法讀取回報者識別資料');
select t.ok((select count(*) from public.student_reports) = 0, '學生讀不到原始回報');
select t.ok((select count(*) from public.incidents) = 0, '學生讀不到事件處理資料');
select t.ok((select count(*) from public.staff_members) = 0, '學生讀不到管理人員名單');
select t.ok((select count(*) from public.app_settings) = 1, '學生讀不到內部設定');
select t.ok((select count(*) from public.public_report_summaries()) = 1, '學生可以讀取彙整後的回報摘要');
select t.ok(not exists (select 1 from public.public_report_summaries() r where to_jsonb(r) ? 'reporter'), '回報摘要不含回報者身分');
select t.throws($$select public.set_trip_status('t1', 'confirmed_on_time', '', null, null, 30, '{}')$$, '42501', '學生不能更新班次狀態');
select t.throws($$select public.publish_announcement('假冒公告標題', '這是一則假冒校方的公告內容', 'general', 'info', '{r1}', '{}', null, null)$$, '42501', '學生不能發布公告');
select t.throws($$select public.purge_old_reports()$$, '42501', '學生不能執行資料清除');
reset role;

-- ── student 2 and 3: "me too" ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000002', false);
select t.ok((public.submit_report('t1', 's1', 'not_arrived') ->> 'kind') = 'joined', '同班次、同站、同類型的回報會合併');
select t.ok((select r.count from public.public_report_summaries() r where r.trip_id = 't1' and r.stop_id = 's1') = 2, '合併後回報人數為 2');
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000003', false);
select t.ok((public.join_report((select r.report_id from public.public_report_summaries() r where r.trip_id = 't1')) ->> 'kind') = 'joined', '「我也遇到」可以加入既有回報');
select t.ok((public.join_report((select r.report_id from public.public_report_summaries() r where r.trip_id = 't1')) ->> 'kind') = 'duplicate', '同一人不能重複加入');
select t.ok((select r.count from public.public_report_summaries() r where r.trip_id = 't1' and r.stop_id = 's1') = 3, '加入後回報人數為 3');
reset role;

-- ── student 4: rate limit ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000004', false);
select t.ok((select bool_and(k in ('created', 'joined')) from (
  select public.submit_report(x.tr, x.st, 'not_arrived') ->> 'kind' as k
    from (values ('t1', 's2'), ('t1', 's3'), ('t2', 's1'), ('t2', 's2'), ('t2', 's3')) x (tr, st)) q), '一小時內前 5 次回報可以送出');
select t.ok((public.submit_report('t1', 's1', 'not_arrived') ->> 'kind') = 'rate_limited', '第 6 次回報會被頻率限制');
select t.ok(((public.submit_report('t1', 's1', 'maybe_passed') ->> 'retry_after_min')::int) between 1 and 60, '頻率限制會告知需要等待的分鐘數');
reset role;

-- ── school staff ──
set role authenticated;
select set_config('request.jwt.claim.sub', '5aaff000-0000-4000-8000-000000000001', false);
select t.ok(public.my_role() = 'staff', '名單內的帳號角色為校方人員');
select t.ok((select count(*) from public.student_reports) > 0, '校方可以讀取原始回報');
select t.ok((select count(*) from public.staff_members) = 1, '校方只讀得到自己的人員資料');
select t.throws($$select * from public.report_votes$$, '42501', '校方也讀不到回報者識別資料');
select public.set_trip_status('t1', 'confirmed_delayed', '路況壅塞', now() + interval '25 minutes', null, 30, '{}');
select t.ok((select status from public.trip_status where trip_id = 't1') = 'confirmed_delayed', '校方可以更新班次狀態');
select t.ok((select source_type from public.trip_status where trip_id = 't1') = 'school_confirmed', '校方更新的來源標記為校方確認');
select t.ok((select valid_until > now() + interval '29 minutes' from public.trip_status where trip_id = 't1'), '校方更新帶有有效期限');
select t.throws($$select public.set_trip_status('t2', 'confirmed_cancelled', '', null, null, 30, '{}')$$, '22023', '取消班次必須寫明原因');
select t.throws($$select public.set_trip_status('t2', 'teleported', '原因說明', null, null, 30, '{}')$$, '22023', '未知的班次狀態會被拒絕');
select t.throws($$select public.publish_announcement('延誤通知標題', '延誤公告必須指定受影響班次', 'delay', 'warning', '{r1}', '{}', null, null)$$, '22023', '延誤公告必須指定受影響班次');
select t.throws($$select public.publish_announcement('一般通知標題', '有效期限早於現在的公告內容', 'general', 'info', '{r1}', '{}', now() - interval '1 minute', null)$$, '22023', '公告有效期限必須晚於現在');
select public.publish_announcement('第一班延誤通知', '今天第一班因路況延誤約 15 分鐘', 'delay', 'warning', '{r1}', '{t1}', now() + interval '2 hours', null) as a1 \gset
select public.correct_announcement(:'a1', '第一班延誤更正', '更正：延誤約 25 分鐘，請留意後續通知', 'delay', 'warning', '{r1}', '{t1}', now() + interval '2 hours', '延誤時間更新') as a2 \gset
select t.ok((select status from public.announcements where id = :'a1') = 'corrected', '原公告標記為已更正，不會被刪除');
select t.ok((select corrects_id::text from public.announcements where id = :'a2') = :'a1', '更正公告會連結原公告');
select t.ok((select kind from public.announcements where id = :'a2') = 'correction', '更正公告的類型為更正');
select t.throws(format($$select public.correct_announcement(%L, '再次更正標題', '再次更正的內容文字', 'delay', 'info', '{r1}', '{t1}', null, '再改一次')$$, :'a1'), '22023', '已更正的公告不能再次更正');
select public.retract_announcement(:'a2', '資訊有誤撤銷');
select t.ok((select status from public.announcements where id = :'a2') = 'retracted', '公告可以撤銷並保留紀錄');
select t.throws(format($$select public.retract_announcement(%L, '再次撤銷原因')$$, :'a2'), '22023', '已撤銷的公告不能再撤銷');
select public.update_incident((select id from public.incidents where trip_id = 't1'), 'confirmed', 'verification_result', '已聯絡司機確認塞車（內部備註 SECRET-NOTE）');
select public.moderate_report((select id from public.student_reports where trip_id = 't1' and stop_id = 's1' and report_type = 'not_arrived'), 'accepted', '屬實');
select t.throws($$select public.save_trip('t2', '測試班次二', true, '[{"stop_id":"s1","time":"2026-01-01T08:00:00+08"},{"stop_id":"s2","time":"2026-01-01T07:50:00+08"}]'::jsonb)$$, '22023', '班表各站時間必須依序遞增');
select public.save_trip('t2', '測試班次二（修改）', true, (select scheduled_arrivals from public.scheduled_trips where id = 't2'));
select t.ok((select label from public.scheduled_trips where id = 't2') = '測試班次二（修改）', '校方可以修改班表');
select t.ok((select count(*) from public.audit_logs) = 7, '每個成功的校方操作都寫入一筆稽核紀錄（失敗的不寫）');
select t.ok((select bool_and(actor_role = '測試校方人員' and actor_id is not null) from public.audit_logs), '稽核紀錄包含操作者與角色');
select public.create_trip('extra','r1',(now() at time zone 'Asia/Taipei')::date+1,'加班車',true,
  jsonb_build_array(jsonb_build_object('stop_id','s1','time',((now() at time zone 'Asia/Taipei')::date+1)::text || 'T07:00:00+08:00')));
select t.ok((select active from public.scheduled_trips where id='extra'), '校方可以新增班次');
reset role;

-- ── back to a student: what the public sees afterwards ──
set role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-4000-8000-000000000001', false);
select t.ok((select status from public.trip_status where trip_id = 't1') = 'confirmed_delayed', '學生看得到校方確認的狀態');
select t.ok((select count(*) from public.audit_logs) = 0, '學生讀不到稽核紀錄');
select t.ok(jsonb_array_length(public.public_history(30)) >= 1, '歷史紀錄由實際發生的事件產生');
select t.ok(public.public_history(30)::text not like '%SECRET-NOTE%', '歷史紀錄不外洩校方內部備註');
select t.ok(public.public_history(30)::text not like '%a0000000%', '歷史紀錄不含回報者識別');
reset role;

-- ── owner-level guarantees ──
select t.throws($$insert into public.trip_status (trip_id, status, source_type) values ('t2', 'confirmed_delayed', 'student_report')$$, '23514', '資料庫約束：學生回報不能成為官方狀態');
select t.ok((select count(*) from public.incidents where trip_id = 't1') = 1, '同班次的多筆回報歸入同一個事件');
update public.student_reports set expires_at = now() - interval '1 minute' where trip_id = 't1' and stop_id = 's2';
select t.ok(not exists (select 1 from public.public_report_summaries() r where r.trip_id = 't1' and r.stop_id = 's2'), '過期的回報不再出現在公開摘要');
update public.student_reports set created_at = now() - interval '31 days' where trip_id = 't2';
select t.ok(public.purge_old_reports() >= 1, '超過 30 天的回報會被清除');
select t.ok((select count(*) from public.report_votes where trip_id = 't2') = 0, '清除回報時一併清除回報者識別');
