-- Server-side operations. Each one checks the caller itself (security definer + auth.uid()),
-- validates input, and writes an audit record. Clients cannot bypass these checks.

create or replace function public.taipei_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Taipei')::date $$;

create or replace function public.require_staff() returns public.staff_members
language plpgsql stable security definer set search_path = public as $$
declare s public.staff_members;
begin
  select * into s from public.staff_members where user_id = auth.uid();
  if not found then
    raise exception '你沒有執行這個操作的權限' using errcode = '42501';
  end if;
  return s;
end $$;

create or replace function public.audit(p_action text, p_actor public.staff_members, p_target_type text, p_target_id text, p_summary text, p_before text default null, p_after text default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (action, actor_id, actor_role, target_type, target_id, summary, before, after)
  values (p_action, p_actor.user_id, p_actor.display_label, p_target_type, p_target_id, p_summary, p_before, p_after)
$$;

create or replace function public.report_summary_text(p_type text, p_count int) returns text
language sql immutable as $$
  select format('近期收到 %s 人回報「%s」，尚未經校方確認。', p_count,
    case p_type when 'not_arrived' then '尚未見到校車' when 'maybe_passed' then '校車疑似已通過'
      when 'maybe_cancelled' then '班次可能取消' when 'stop_info_wrong' then '站點資訊可能有誤' else '其他狀況' end)
$$;

-- shared rate-limit / duplicate check for one reporter
create or replace function public.reporter_check(p_reporter uuid, p_trip text, p_stop text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_dup uuid; v_count int; v_oldest timestamptz;
begin
  select report_id into v_dup from public.report_votes
   where reporter = p_reporter and trip_id = p_trip and stop_id = p_stop and created_at > now() - interval '10 minutes' limit 1;
  if v_dup is not null then
    return jsonb_build_object('kind', 'duplicate', 'report_id', v_dup);
  end if;
  select count(*), min(created_at) into v_count, v_oldest from public.report_votes
   where reporter = p_reporter and created_at > now() - interval '1 hour';
  if v_count >= 5 then
    return jsonb_build_object('kind', 'rate_limited', 'retry_after_min', greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - now())) / 60)::int));
  end if;
  return null;
end $$;

create or replace function public.ensure_incident(p_trip text, p_stop text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.incidents set updated_at = now() where trip_id = p_trip and state in ('open', 'verifying');
  if not found then
    insert into public.incidents (trip_id, stop_id) values (p_trip, p_stop);
  end if;
end $$;

create or replace function public.submit_report(p_trip_id text, p_stop_id text, p_report_type text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_trip public.scheduled_trips;
  v_stop_time timestamptz;
  v_check jsonb;
  v_existing public.student_reports;
  v_id uuid;
begin
  if v_uid is null then
    return jsonb_build_object('kind', 'invalid', 'reason', '需要匿名身分才能回報。');
  end if;
  if p_report_type not in ('not_arrived', 'maybe_passed', 'maybe_cancelled', 'stop_info_wrong', 'other') then
    return jsonb_build_object('kind', 'invalid', 'reason', '問題類型不正確。');
  end if;
  select * into v_trip from public.scheduled_trips where id = p_trip_id and active;
  if not found or v_trip.service_date <> public.taipei_today() then
    return jsonb_build_object('kind', 'invalid', 'reason', '找不到今天的這個班次。');
  end if;
  select (a->>'time')::timestamptz into v_stop_time from jsonb_array_elements(v_trip.scheduled_arrivals) a where a->>'stop_id' = p_stop_id;
  if v_stop_time is null then
    return jsonb_build_object('kind', 'invalid', 'reason', '這個班次不停靠所選的站點。');
  end if;
  if now() < v_stop_time - interval '30 minutes' or now() > v_stop_time + interval '90 minutes' then
    return jsonb_build_object('kind', 'invalid', 'reason', '目前不在這個站點的回報時段內。');
  end if;
  -- serialise reports for the same trip / stop / type so concurrent first reports merge into one
  perform pg_advisory_xact_lock(hashtext(p_trip_id || '|' || p_stop_id || '|' || p_report_type));
  v_check := public.reporter_check(v_uid, p_trip_id, p_stop_id);
  if v_check is not null then return v_check; end if;

  select * into v_existing from public.student_reports
   where trip_id = p_trip_id and stop_id = p_stop_id and report_type = p_report_type
     and moderation_status <> 'dismissed' and expires_at > now()
   order by created_at desc limit 1 for update;
  if found then
    insert into public.report_votes (report_id, reporter, trip_id, stop_id) values (v_existing.id, v_uid, p_trip_id, p_stop_id)
      on conflict do nothing;
    if not found then
      return jsonb_build_object('kind', 'duplicate', 'report_id', v_existing.id);
    end if;
    update public.student_reports set count = count + 1, public_summary = public.report_summary_text(report_type, count + 1)
     where id = v_existing.id;
    perform public.ensure_incident(p_trip_id, p_stop_id);
    return jsonb_build_object('kind', 'joined', 'report_id', v_existing.id);
  end if;

  insert into public.student_reports (trip_id, stop_id, report_type, expires_at, public_summary)
  values (p_trip_id, p_stop_id, p_report_type, now() + interval '45 minutes', public.report_summary_text(p_report_type, 1))
  returning id into v_id;
  insert into public.report_votes (report_id, reporter, trip_id, stop_id) values (v_id, v_uid, p_trip_id, p_stop_id);
  perform public.ensure_incident(p_trip_id, p_stop_id);
  return jsonb_build_object('kind', 'created', 'report_id', v_id);
end $$;

create or replace function public.join_report(p_report_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_r public.student_reports; v_check jsonb;
begin
  if v_uid is null then return jsonb_build_object('kind', 'invalid', 'reason', '需要匿名身分才能回報。'); end if;
  select * into v_r from public.student_reports where id = p_report_id and moderation_status <> 'dismissed' and expires_at > now() for update;
  if not found then return jsonb_build_object('kind', 'invalid', 'reason', '這則回報已經失效。'); end if;
  if exists (select 1 from public.report_votes where report_id = p_report_id and reporter = v_uid) then
    return jsonb_build_object('kind', 'duplicate', 'report_id', p_report_id);
  end if;
  v_check := public.reporter_check(v_uid, v_r.trip_id, v_r.stop_id);
  if v_check is not null then return v_check; end if;
  insert into public.report_votes (report_id, reporter, trip_id, stop_id) values (p_report_id, v_uid, v_r.trip_id, v_r.stop_id);
  update public.student_reports set count = count + 1, public_summary = public.report_summary_text(report_type, count + 1) where id = p_report_id;
  perform public.ensure_incident(v_r.trip_id, v_r.stop_id);
  return jsonb_build_object('kind', 'joined', 'report_id', p_report_id);
end $$;

-- aggregated, identity-free view of active reports
create or replace function public.public_report_summaries()
returns table (trip_id text, stop_id text, report_type text, count int, latest_at timestamptz, report_id uuid)
language sql stable security definer set search_path = public as $$
  select r.trip_id, r.stop_id, r.report_type, r.count, r.created_at, r.id
    from public.student_reports r
   where r.moderation_status <> 'dismissed' and r.expires_at > now()
   order by r.created_at desc
$$;

-- public history built from recorded events only; internal staff notes are not exposed
create or replace function public.public_history(p_days int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with inc as (
    select i.*, t.service_date, t.route_id, t.label, s.status as trip_status
      from public.incidents i
      join public.scheduled_trips t on t.id = i.trip_id
      left join public.trip_status s on s.trip_id = i.trip_id
     where i.created_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
  ), conf as (
    select s.*, t.service_date, t.route_id, t.label
      from public.trip_status s join public.scheduled_trips t on t.id = s.trip_id
     where s.source_type in ('school_confirmed', 'gps') and s.status not in ('unknown', 'scheduled')
       and s.updated_at > now() - make_interval(days => least(greatest(p_days, 1), 90))
       and not exists (select 1 from public.incidents i where i.trip_id = s.trip_id)
  )
  select coalesce(jsonb_agg(x order by x->>'date' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'date', service_date, 'route_id', route_id, 'trip_id', trip_id, 'trip_label', label, 'kind', '學生回報異常',
      'confirmed', coalesce(trip_status not in ('unknown', 'scheduled'), false),
      'resolved', state in ('resolved', 'dismissed'),
      'updates', jsonb_build_array(jsonb_build_object('at', created_at, 'text', '收到學生回報'))
        || case when state <> 'open' then jsonb_build_array(jsonb_build_object('at', updated_at, 'text',
             case state when 'verifying' then '校方查證中' when 'confirmed' then '校方已確認' when 'resolved' then '已處理' else '查證後不成立' end)) else '[]'::jsonb end
    ) as x from inc
    union all
    select jsonb_build_object(
      'date', service_date, 'route_id', route_id, 'trip_id', trip_id, 'trip_label', label, 'kind', '校方更新班次狀態',
      'confirmed', true, 'resolved', status in ('completed', 'confirmed_on_time'),
      'updates', jsonb_build_array(jsonb_build_object('at', coalesce(confirmed_at, updated_at), 'text', '校方更新班次狀態'))
    ) from conf
  ) q
$$;

create or replace function public.set_trip_status(
  p_trip_id text, p_status text, p_explanation text, p_new_eta timestamptz, p_alternative text, p_valid_minutes int, p_passed_stop_ids text[]
) returns void language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_prev text;
begin
  if p_status not in ('confirmed_on_time', 'confirmed_delayed', 'confirmed_cancelled', 'completed', 'unknown') then
    raise exception '狀態不正確' using errcode = '22023';
  end if;
  if not exists (select 1 from public.scheduled_trips where id = p_trip_id) then
    raise exception '找不到班次' using errcode = '22023';
  end if;
  if p_status = 'confirmed_cancelled' and length(coalesce(trim(p_explanation), '')) < 4 then
    raise exception '取消班次必須寫明原因' using errcode = '22023';
  end if;
  if p_valid_minutes < 0 or p_valid_minutes > 240 then
    raise exception '有效時間必須在 0–240 分鐘之間' using errcode = '22023';
  end if;
  select status into v_prev from public.trip_status where trip_id = p_trip_id;
  insert into public.trip_status as t (trip_id, status, source_type, source_reference, confirmed_at, valid_until, updated_at, explanation, new_eta, alternative, passed_stop_ids)
  values (p_trip_id, p_status, 'school_confirmed', s.display_label, now(),
          case when p_valid_minutes > 0 then now() + make_interval(mins => p_valid_minutes) end, now(),
          nullif(trim(p_explanation), ''), case when p_status = 'confirmed_delayed' then p_new_eta end,
          case when p_status = 'confirmed_cancelled' then nullif(trim(p_alternative), '') end, coalesce(p_passed_stop_ids, '{}'))
  on conflict (trip_id) do update set status = excluded.status, source_type = excluded.source_type, source_reference = excluded.source_reference,
    confirmed_at = excluded.confirmed_at, valid_until = excluded.valid_until, updated_at = excluded.updated_at, explanation = excluded.explanation,
    new_eta = excluded.new_eta, alternative = excluded.alternative, passed_stop_ids = excluded.passed_stop_ids;
  perform public.audit('set_trip_status', s, 'trip', p_trip_id, format('班次狀態：%s → %s', coalesce(v_prev, '無'), p_status), v_prev, p_status);
end $$;

create or replace function public.check_announcement(p_kind text, p_severity text, p_routes text[], p_trips text[], p_expires_at timestamptz) returns void
language plpgsql immutable as $$
begin
  if p_kind not in ('delay', 'cancellation', 'alternative', 'general', 'correction') or p_severity not in ('info', 'warning', 'critical') then
    raise exception '公告類型或重要程度不正確' using errcode = '22023';
  end if;
  if coalesce(array_length(p_routes, 1), 0) = 0 then raise exception '請選擇受影響的路線' using errcode = '22023'; end if;
  if p_kind in ('delay', 'cancellation') and coalesce(array_length(p_trips, 1), 0) = 0 then
    raise exception '延誤與取消公告必須指定受影響的班次' using errcode = '22023';
  end if;
end $$;

create or replace function public.publish_announcement(
  p_title text, p_content text, p_kind text, p_severity text, p_routes text[], p_trips text[], p_expires_at timestamptz, p_publish_at timestamptz default null
) returns text language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_id uuid;
begin
  perform public.check_announcement(p_kind, p_severity, p_routes, p_trips, p_expires_at);
  if p_expires_at is not null and p_expires_at <= now() then raise exception '有效期限必須晚於現在' using errcode = '22023'; end if;
  insert into public.announcements (title, content, kind, severity, affected_routes, affected_trips, published_at, expires_at, author_role, status)
  values (trim(p_title), trim(p_content), p_kind, p_severity, p_routes, coalesce(p_trips, '{}'), coalesce(p_publish_at, now()), p_expires_at, s.display_label, 'published')
  returning id into v_id;
  perform public.audit('publish_announcement', s, 'announcement', v_id::text, format('發布公告：%s', trim(p_title)));
  return v_id::text;
end $$;

create or replace function public.correct_announcement(
  p_id uuid, p_title text, p_content text, p_kind text, p_severity text, p_routes text[], p_trips text[], p_expires_at timestamptz, p_note text
) returns text language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_old public.announcements; v_id uuid;
begin
  select * into v_old from public.announcements where id = p_id for update;
  if not found or v_old.status <> 'published' then raise exception '只有有效的公告可以更正' using errcode = '22023'; end if;
  if length(coalesce(trim(p_note), '')) < 4 then raise exception '請說明更正原因' using errcode = '22023'; end if;
  perform public.check_announcement('correction', p_severity, p_routes, p_trips, p_expires_at);
  update public.announcements set status = 'corrected', status_note = trim(p_note) where id = p_id;
  insert into public.announcements (title, content, kind, severity, affected_routes, affected_trips, published_at, expires_at, author_role, status, corrects_id)
  values (trim(p_title), trim(p_content), 'correction', p_severity, p_routes, coalesce(p_trips, '{}'), now(), p_expires_at, s.display_label, 'published', p_id)
  returning id into v_id;
  perform public.audit('correct_announcement', s, 'announcement', p_id::text, format('更正公告：%s → %s（%s）', v_old.title, trim(p_title), trim(p_note)), v_old.title, trim(p_title));
  return v_id::text;
end $$;

create or replace function public.retract_announcement(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_old public.announcements;
begin
  select * into v_old from public.announcements where id = p_id for update;
  if not found or v_old.status not in ('published', 'draft') then raise exception '這則公告不能撤銷' using errcode = '22023'; end if;
  if length(coalesce(trim(p_reason), '')) < 4 then raise exception '請說明撤銷原因' using errcode = '22023'; end if;
  update public.announcements set status = 'retracted', status_note = trim(p_reason) where id = p_id;
  perform public.audit('retract_announcement', s, 'announcement', p_id::text, format('撤銷公告：%s（%s）', v_old.title, trim(p_reason)), v_old.status, 'retracted');
end $$;

create or replace function public.moderate_report(p_report_id uuid, p_status text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_prev text;
begin
  if p_status not in ('pending', 'reviewing', 'accepted', 'dismissed') then raise exception '狀態不正確' using errcode = '22023'; end if;
  select moderation_status into v_prev from public.student_reports where id = p_report_id for update;
  if not found then raise exception '找不到回報' using errcode = '22023'; end if;
  update public.student_reports set moderation_status = p_status where id = p_report_id;
  perform public.audit('moderate_report', s, 'student_report', p_report_id::text, format('回報審查：%s → %s %s', v_prev, p_status, coalesce(p_reason, '')), v_prev, p_status);
end $$;

create or replace function public.update_incident(p_incident_id uuid, p_state text, p_note_kind text, p_note_text text) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_prev text;
begin
  if p_state not in ('open', 'verifying', 'confirmed', 'resolved', 'dismissed') then raise exception '狀態不正確' using errcode = '22023'; end if;
  select state into v_prev from public.incidents where id = p_incident_id for update;
  if not found then raise exception '找不到事件' using errcode = '22023'; end if;
  update public.incidents set state = p_state, updated_at = now() where id = p_incident_id;
  if p_note_text is not null and length(trim(p_note_text)) > 0 then
    insert into public.incident_notes (incident_id, actor_role, kind, text) values (p_incident_id, s.display_label, coalesce(p_note_kind, 'note'), left(trim(p_note_text), 300));
  end if;
  perform public.audit('update_incident', s, 'incident', p_incident_id::text, format('事件狀態：%s → %s', v_prev, p_state), v_prev, p_state);
end $$;

create or replace function public.save_trip(p_trip_id text, p_label text, p_active boolean, p_arrivals jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare s public.staff_members := public.require_staff(); v_prev timestamptz; v_t timestamptz; v_first timestamptz;
begin
  if jsonb_typeof(p_arrivals) <> 'array' or jsonb_array_length(p_arrivals) = 0 then raise exception '站點時間不正確' using errcode = '22023'; end if;
  for v_t in select (a->>'time')::timestamptz from jsonb_array_elements(p_arrivals) a loop
    if v_first is null then v_first := v_t; end if;
    if v_prev is not null and v_t <= v_prev then raise exception '各站時間必須依停靠順序遞增' using errcode = '22023'; end if;
    v_prev := v_t;
  end loop;
  update public.scheduled_trips set label = trim(p_label), active = p_active, scheduled_arrivals = p_arrivals, scheduled_departure = v_first where id = p_trip_id;
  if not found then raise exception '找不到班次' using errcode = '22023'; end if;
  perform public.audit('save_trip', s, 'trip', p_trip_id, format('修改班表：%s%s', trim(p_label), case when p_active then '' else '（停用）' end));
end $$;

-- retention: raw reports and reporter ids are kept for 30 days (schedule with pg_cron in production)
create or replace function public.purge_old_reports() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from public.student_reports where created_at < now() - interval '30 days';
  get diagnostics n = row_count;
  delete from public.audit_logs where at < now() - interval '1 year';
  return n;
end $$;

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function public.public_report_summaries(), public.public_history(int), public.my_role(), public.is_staff(), public.staff_role() to anon, authenticated;
grant execute on function public.submit_report(text, text, text), public.join_report(uuid) to authenticated;
grant execute on function
  public.set_trip_status(text, text, text, timestamptz, text, int, text[]),
  public.publish_announcement(text, text, text, text, text[], text[], timestamptz, timestamptz),
  public.correct_announcement(uuid, text, text, text, text, text[], text[], timestamptz, text),
  public.retract_announcement(uuid, text),
  public.moderate_report(uuid, text, text),
  public.update_incident(uuid, text, text, text),
  public.save_trip(text, text, boolean, jsonb)
to authenticated;
