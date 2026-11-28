// Domain model. Field names follow the database schema in supabase/migrations.
// Status values never encode colours; presentation is decided in lib/status.ts.

export type DataMode = 'demo' | 'live'

export interface Route {
  id: string
  name: string
  /** official route code; null until a real one is provided */
  code: string | null
  description: string
  direction: string
  active: boolean
  created_at: string
  updated_at: string
}

export interface Stop {
  id: string
  name: string
  description: string
  active: boolean
}

export interface RouteStop {
  route_id: string
  stop_id: string
  stop_order: number
}

export interface StopArrival {
  stop_id: string
  /** ISO timestamp with +08:00 offset */
  time: string
}

export interface ScheduledTrip {
  id: string
  route_id: string
  /** YYYY-MM-DD in Asia/Taipei */
  service_date: string
  direction: string
  label: string
  scheduled_departure: string
  scheduled_arrivals: StopArrival[]
  active: boolean
}

export type TripStatusValue =
  | 'unknown'
  | 'scheduled'
  | 'confirmed_on_time'
  | 'confirmed_delayed'
  | 'confirmed_cancelled'
  | 'completed'
  | 'stale'

/** Where a piece of status information came from. Only 'school_confirmed' and 'gps' are official. */
export type SourceType = 'none' | 'student_report' | 'school_confirmed' | 'gps' | 'system'

export interface TripStatus {
  trip_id: string
  status: TripStatusValue
  source_type: SourceType
  source_reference: string | null
  confirmed_at: string | null
  valid_until: string | null
  updated_at: string
  explanation: string | null
  /** confirmed new arrival estimate; null means not confirmed */
  new_eta: string | null
  /** confirmed alternative arrangement (cancellations) */
  alternative: string | null
  /** stops an official source confirmed the bus has passed */
  passed_stop_ids: string[]
}

export type ReportType = 'not_arrived' | 'maybe_passed' | 'maybe_cancelled' | 'stop_info_wrong' | 'other'
export type ModerationStatus = 'pending' | 'reviewing' | 'accepted' | 'dismissed'

export interface StudentReport {
  id: string
  trip_id: string
  stop_id: string
  report_type: ReportType
  created_at: string
  expires_at: string
  moderation_status: ModerationStatus
  public_summary: string
  /** number of distinct people who reported or joined ("我也遇到") */
  count: number
}

/** Public, aggregated view of reports — never contains reporter identity. */
export interface ReportSummary {
  trip_id: string
  stop_id: string
  report_type: ReportType
  count: number
  latest_at: string
  report_id: string
}

export type AnnouncementKind = 'delay' | 'cancellation' | 'alternative' | 'general' | 'correction'
export type AnnouncementStatus = 'draft' | 'published' | 'corrected' | 'retracted'
export type Severity = 'info' | 'warning' | 'critical'

export interface Announcement {
  id: string
  title: string
  content: string
  kind: AnnouncementKind
  severity: Severity
  affected_routes: string[]
  affected_trips: string[]
  published_at: string | null
  expires_at: string | null
  author_role: string
  status: AnnouncementStatus
  corrects_id: string | null
  status_note: string | null
}

export type IncidentState = 'open' | 'verifying' | 'confirmed' | 'resolved' | 'dismissed'

export interface IncidentNote {
  at: string
  actor_role: string
  kind: 'contacted_dispatch' | 'verification_result' | 'status_change' | 'note'
  text: string
}

export interface Incident {
  id: string
  trip_id: string
  stop_id: string | null
  state: IncidentState
  created_at: string
  updated_at: string
  notes: IncidentNote[]
}

export interface AuditLog {
  id: string
  action: string
  actor_role: string
  target_type: string
  target_id: string
  at: string
  summary: string
  before: string | null
  after: string | null
}

export interface SystemNotice {
  id: string
  title: string
  body: string
  at: string
}

export type Role = 'student' | 'staff' | 'maintainer'

export interface Snapshot {
  mode: DataMode
  fetched_at: string
  routes: Route[]
  stops: Stop[]
  route_stops: RouteStop[]
  trips: ScheduledTrip[]
  statuses: TripStatus[]
  announcements: Announcement[]
  report_summaries: ReportSummary[]
  notices: SystemNotice[]
  contact: { label: string; value: string | null; note: string }
}

export interface ReportInput {
  route_id: string
  trip_id: string
  stop_id: string
  report_type: ReportType
}

export type ReportOutcome =
  | { kind: 'created'; report_id: string }
  | { kind: 'joined'; report_id: string }
  | { kind: 'duplicate'; report_id: string }
  | { kind: 'rate_limited'; retry_after_min: number }
  | { kind: 'invalid'; reason: string }
  | { kind: 'error'; reason: string }
