-- Row Level Security. Public can read published, non-personal data. Nobody writes official tables directly:
-- every write goes through the security-definer functions in the next migration, which check the caller.

create or replace function public.staff_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.staff_members where user_id = auth.uid()
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff_members where user_id = auth.uid())
$$;

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(public.staff_role(), 'student')
$$;

alter table public.routes enable row level security;
alter table public.stops enable row level security;
alter table public.route_stops enable row level security;
alter table public.scheduled_trips enable row level security;
alter table public.trip_status enable row level security;
alter table public.staff_members enable row level security;
alter table public.student_reports enable row level security;
alter table public.report_votes enable row level security;
alter table public.incidents enable row level security;
alter table public.incident_notes enable row level security;
alter table public.announcements enable row level security;
alter table public.audit_logs enable row level security;
alter table public.system_notices enable row level security;
alter table public.app_settings enable row level security;
alter table public.user_preferences enable row level security;

create policy routes_read on public.routes for select to anon, authenticated using (active or public.is_staff());
create policy stops_read on public.stops for select to anon, authenticated using (true);
create policy route_stops_read on public.route_stops for select to anon, authenticated using (true);
create policy trips_read on public.scheduled_trips for select to anon, authenticated using (active or public.is_staff());
create policy status_read on public.trip_status for select to anon, authenticated using (true);
create policy announcements_read on public.announcements for select to anon, authenticated using (status <> 'draft' or public.is_staff());
create policy notices_read on public.system_notices for select to anon, authenticated using (true);
create policy settings_read on public.app_settings for select to anon, authenticated using (key in ('school_contact') or public.is_staff());

-- raw reports, incidents and audit data: staff only
create policy reports_staff_read on public.student_reports for select to authenticated using (public.is_staff());
create policy incidents_staff_read on public.incidents for select to authenticated using (public.is_staff());
create policy incident_notes_staff_read on public.incident_notes for select to authenticated using (public.is_staff());
create policy audit_staff_read on public.audit_logs for select to authenticated using (public.is_staff());
create policy staff_self_read on public.staff_members for select to authenticated using (user_id = auth.uid() or public.staff_role() = 'maintainer');
-- report_votes has no policy at all: only the security-definer functions touch it

create policy prefs_own on public.user_preferences for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- defence in depth on top of RLS: browsers cannot write official tables even if a policy were added by mistake
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
revoke select on public.report_votes from anon, authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
