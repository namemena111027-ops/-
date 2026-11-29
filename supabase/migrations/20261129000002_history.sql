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
        || coalesce((
          select jsonb_agg(jsonb_build_object('at', l.at, 'text', case l.after
            when 'verifying' then '校方查證中' when 'confirmed' then '校方已確認'
            when 'resolved' then '已處理' when 'dismissed' then '查證後不成立' else '重新開啟事件' end)
            order by l.at,l.id)
          from public.audit_logs l where l.action='update_incident' and l.target_type='incident'
            and l.target_id=inc.id::text and l.after is distinct from l.before
        ), case when state <> 'open' then jsonb_build_array(jsonb_build_object('at', updated_at, 'text',
             case state when 'verifying' then '校方查證中' when 'confirmed' then '校方已確認' when 'resolved' then '已處理' else '查證後不成立' end)) else '[]'::jsonb end)
    ) as x from inc
    union all
    select jsonb_build_object(
      'date', service_date, 'route_id', route_id, 'trip_id', trip_id, 'trip_label', label, 'kind', '校方更新班次狀態',
      'confirmed', true, 'resolved', status in ('completed', 'confirmed_on_time'),
      'updates', jsonb_build_array(jsonb_build_object('at', coalesce(confirmed_at, updated_at), 'text', '校方更新班次狀態'))
    ) from conf
  ) q
$$;

create function public.daily_anomaly_count() returns integer
language plpgsql stable security definer set search_path=public as $$
begin
  perform public.require_staff();
  return (select count(distinct trip_id)::int from (
    select target_id as trip_id from public.audit_logs where action='set_trip_status'
      and after in ('confirmed_delayed','confirmed_cancelled') and (at at time zone 'Asia/Taipei')::date=public.taipei_today()
    union select trip_id from public.trip_status where source_type in ('school_confirmed','gps')
      and status in ('confirmed_delayed','confirmed_cancelled') and (updated_at at time zone 'Asia/Taipei')::date=public.taipei_today()
  ) confirmed);
end $$;
revoke all on function public.daily_anomaly_count() from public, anon;
grant execute on function public.daily_anomaly_count() to authenticated;
