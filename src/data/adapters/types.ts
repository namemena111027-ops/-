import type {
  Announcement,
  AuditLog,
  DataMode,
  Incident,
  IncidentNote,
  IncidentState,
  ModerationStatus,
  ReportInput,
  ReportOutcome,
  Role,
  ScheduledTrip,
  Snapshot,
  StudentReport,
  TripStatusValue,
} from '../../types/domain'
import type { AnnouncementDraft } from '../../lib/announcements'

export interface HistoryItem {
  date: string
  route_id: string
  trip_id: string
  trip_label: string
  kind: string
  confirmed: boolean
  resolved: boolean
  updates: { at: string; text: string }[]
}

export interface StatusUpdate {
  trip_id: string
  status: TripStatusValue
  explanation: string
  new_eta: string | null
  alternative: string | null
  valid_minutes: number
  passed_stop_ids: string[]
}

export interface Session {
  role: Role
  /** label shown in the UI, never a student's personal data */
  label: string
  /** true when the session is a demo role switch, not a real login */
  demo: boolean
}

export interface AdminApi {
  listReports(): Promise<StudentReport[]>
  moderateReport(id: string, status: ModerationStatus, reason: string): Promise<void>
  listIncidents(): Promise<Incident[]>
  updateIncident(id: string, state: IncidentState, note: Omit<IncidentNote, 'at' | 'actor_role'> | null): Promise<void>
  setTripStatus(u: StatusUpdate): Promise<void>
  listAnnouncements(): Promise<Announcement[]>
  publishAnnouncement(d: AnnouncementDraft, publishAt: string | null): Promise<string>
  correctAnnouncement(id: string, d: AnnouncementDraft, note: string): Promise<string>
  retractAnnouncement(id: string, reason: string): Promise<void>
  createTrip(t: ScheduledTrip): Promise<void>
  saveTrip(t: ScheduledTrip): Promise<void>
  dailyAnomalyCount(): Promise<number>
  listAudit(): Promise<AuditLog[]>
}

export interface DataAdapter {
  readonly mode: DataMode
  /** current time for this adapter (the demo can simulate a different time of day) */
  now(): Date
  getSnapshot(): Promise<Snapshot>
  submitReport(input: ReportInput): Promise<ReportOutcome>
  joinReport(reportId: string): Promise<ReportOutcome>
  getHistory(): Promise<HistoryItem[]>
  getSession(): Promise<Session | null>
  signIn(email: string, password: string): Promise<Session>
  signOut(): Promise<void>
  admin(): AdminApi
}

export class PermissionError extends Error {
  constructor(message = '你沒有執行這個操作的權限。') {
    super(message)
    this.name = 'PermissionError'
  }
}
