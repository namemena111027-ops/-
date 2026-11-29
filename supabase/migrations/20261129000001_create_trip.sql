-- A client-generated id makes retries target the same trip. Existing trips are never overwritten.
create function public.create_trip(p_id text, p_route text, p_date date, p_label text, p_active boolean, p_arrivals jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  staff public.staff_members := public.require_staff();
  route public.routes;
  arrival jsonb;
  previous_time timestamptz;
  arrival_time timestamptz;
  previous_order int := 0;
  station_order int;
begin
  select * into strict route from public.routes where id = p_route and active;
  if p_date is null or p_date < (now() at time zone 'Asia/Taipei')::date
    or nullif(trim(p_label), '') is null or length(trim(p_label)) > 40
    or jsonb_typeof(p_arrivals) is distinct from 'array' or jsonb_array_length(p_arrivals) < 1 then
    raise exception '請確認班次日期、名稱與站點' using errcode = '22023';
  end if;
  for arrival in select value from jsonb_array_elements(p_arrivals) loop
    arrival_time := (arrival->>'time')::timestamptz;
    select stop_order into station_order from public.route_stops where route_id = p_route and stop_id = arrival->>'stop_id';
    if station_order is null or station_order <= previous_order or arrival_time is null
       or (arrival_time at time zone 'Asia/Taipei')::date <> p_date or arrival_time <= previous_time then
      raise exception '站點順序、日期或時間不正確' using errcode = '22023';
    end if;
    previous_order := station_order;
    previous_time := arrival_time;
  end loop;
  insert into public.scheduled_trips(id, route_id, service_date, direction, label, scheduled_departure, scheduled_arrivals, active)
    values(p_id, p_route, p_date, route.direction, trim(p_label), (p_arrivals->0->>'time')::timestamptz, p_arrivals, p_active);
  perform public.audit('create_trip', staff, 'trip', p_id, '新增班次：' || trim(p_label));
end $$;
revoke all on function public.create_trip(text,text,date,text,boolean,jsonb) from public, anon;
grant execute on function public.create_trip(text,text,date,text,boolean,jsonb) to authenticated;
