-- 校車等車 schema (Supabase / PostgreSQL 15+).
-- Times are timestamptz. service_date is the Asia/Taipei calendar date of the trip.
create extension if not exists pgcrypto;

create table public.routes (
  id text primary key,
  name text not null check (length(name) between 1 and 60),
  code text,
  description text not null default '',
  direction text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.stops (
  id text primary key,
  name text not null check (length(name) between 1 and 60),
  description text not null default '',
  -- only filled when a reasonable public location is provided; never a student's home
  public_location text,
  active boolean not null default true
);

create table public.route_stops (
  route_id text not null references public.routes (id) on delete cascade,
  stop_id text not null references public.stops (id) on delete restrict,
  stop_order int not null check (stop_order > 0),
  primary key (route_id, stop_id),
  unique (route_id, stop_order)
);

create table public.scheduled_trips (
  id text primary key,
  route_id text not null references public.routes (id) on delete cascade,
  service_date date not null,
  direction text not null default '',
  label text not null check (length(label) between 1 and 40),
  scheduled_departure timestamptz not null,
  scheduled_arrivals jsonb not null default '[]' check (jsonb_typeof(scheduled_arrivals) = 'array'),
  active boolean not null default true
);
create index scheduled_trips_date_idx on public.scheduled_trips (service_date);

create table public.trip_status (
  trip_id text primary key references public.scheduled_trips (id) on delete cascade,
  status text not null check (status in ('unknown', 'scheduled', 'confirmed_on_time', 'confirmed_delayed', 'confirmed_cancelled', 'completed', 'stale')),
  source_type text not null check (source_type in ('none', 'student_report', 'school_confirmed', 'gps', 'system')),
  source_reference text,
  confirmed_at timestamptz,
  valid_until timestamptz,
  updated_at timestamptz not null default now(),
  explanation text check (length(explanation) <= 300),
  new_eta timestamptz,
  alternative text check (length(alternative) <= 300),
  passed_stop_ids text[] not null default '{}',
  -- a student report can never become an official on-time / delayed / cancelled status
  constraint unofficial_sources_cannot_confirm check (source_type in ('school_confirmed', 'gps') or status in ('unknown', 'scheduled', 'stale'))
);

-- who is staff is decided here, server-side; never by a client flag or an e-mail string
create table public.staff_members (
  user_id uuid primary key,
  role text not null check (role in ('staff', 'maintainer')),
  display_label text not null default '校方管理人員',
  created_at timestamptz not null default now()
);

create table public.student_reports (
  id uuid primary key default gen_random_uuid(),
  trip_id text not null references public.scheduled_trips (id) on delete cascade,
  stop_id text not null references public.stops (id),
  report_type text not null check (report_type in ('not_arrived', 'maybe_passed', 'maybe_cancelled', 'stop_info_wrong', 'other')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  moderation_status text not null default 'pending' check (moderation_status in ('pending', 'reviewing', 'accepted', 'dismissed')),
  public_summary text not null default '',
  count int not null default 1 check (count >= 1)
);
create index student_reports_trip_idx on public.student_reports (trip_id, stop_id, report_type);

-- reporter identity (anonymous auth uid) is stored only here, for rate limiting; it is never exposed
create table public.report_votes (
  report_id uuid not null references public.student_reports (id) on delete cascade,
  reporter uuid not null,
  trip_id text not null,
  stop_id text not null,
  created_at timestamptz not null default now(),
  primary key (report_id, reporter)
);
create index report_votes_reporter_idx on public.report_votes (reporter, created_at);

create table public.incidents (
  id uuid primary key default gen_random_uuid(),
  trip_id text not null references public.scheduled_trips (id) on delete cascade,
  stop_id text references public.stops (id),
  state text not null default 'open' check (state in ('open', 'verifying', 'confirmed', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.incident_notes (
  id bigserial primary key,
  incident_id uuid not null references public.incidents (id) on delete cascade,
  at timestamptz not null default now(),
  actor_role text not null,
  kind text not null check (kind in ('contacted_dispatch', 'verification_result', 'status_change', 'note')),
  text text not null check (length(text) between 1 and 300)
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 4 and 60),
  content text not null check (length(content) between 10 and 1000),
  kind text not null check (kind in ('delay', 'cancellation', 'alternative', 'general', 'correction')),
  severity text not null check (severity in ('info', 'warning', 'critical')),
  affected_routes text[] not null default '{}',
  affected_trips text[] not null default '{}',
  published_at timestamptz,
  expires_at timestamptz,
  author_role text not null,
  status text not null default 'draft' check (status in ('draft', 'published', 'corrected', 'retracted')),
  corrects_id uuid references public.announcements (id),
  status_note text check (length(status_note) <= 300)
);

create table public.audit_logs (
  id bigserial primary key,
  action text not null,
  actor_id uuid,
  actor_role text not null,
  target_type text not null,
  target_id text not null,
  at timestamptz not null default now(),
  summary text not null,
  before text,
  after text
);

create table public.system_notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  at timestamptz not null default now()
);

create table public.app_settings (
  key text primary key,
  value text not null
);

create table public.user_preferences (
  user_id uuid primary key,
  route_id text references public.routes (id) on delete set null,
  stop_id text references public.stops (id) on delete set null,
  notify boolean not null default false,
  theme text not null default 'system' check (theme in ('system', 'light', 'dark')),
  updated_at timestamptz not null default now()
);
