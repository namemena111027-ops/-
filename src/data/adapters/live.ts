// Live adapter: Supabase (PostgREST + Auth) over plain fetch.
// - The browser only ever holds the publishable key and the signed-in user's own access token.
// - Every write goes through a database function that checks the caller's role server-side.
// - If the backend cannot be reached this adapter throws; it never substitutes demo data.
import type { Announcement, AuditLog, Incident, ReportInput, ReportOutcome, ScheduledTrip, Snapshot, StudentReport, TripStatus } from '../../types/domain'
import type { AnnouncementDraft } from '../../lib/announcements'
import { addDays, serviceDate } from '../../lib/time'
import { parseRole } from '../../lib/permissions'
import { readJSON, remove, writeJSON } from '../../lib/storage'
import { PermissionError, type AdminApi, type DataAdapter, type HistoryItem, type Session, type StatusUpdate } from './types'

interface Tokens {
  access_token: string
  refresh_token: string
  expires_at: number
}

const STAFF_KEY = 'cbw-live-session'
const ANON_KEY = 'cbw-live-anon'

export class NetworkError extends Error {
  constructor(message = '無法連線到資料服務。') {
    super(message)
    this.name = 'NetworkError'
  }
}

export class LiveAdapter implements DataAdapter {
  readonly mode = 'live' as const
  private staff: Tokens | null
  private anon: Tokens | null

  constructor(
    private url: string,
    private key: string,
    private fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {
    this.staff = readJSON<Tokens | null>(STAFF_KEY, null, 'session')
    this.anon = readJSON<Tokens | null>(ANON_KEY, null)
  }

  now(): Date {
    return new Date()
  }

  private async call<T>(path: string, init: { method?: string; body?: unknown; token?: string | null; prefer?: string } = {}): Promise<T> {
    let res: Response
    try {
      res = await this.fetchImpl(`${this.url}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          apikey: this.key,
          Authorization: `Bearer ${init.token ?? this.key}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(init.prefer ? { Prefer: init.prefer } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
      })
    } catch {
      throw new NetworkError()
    }
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (res.status === 401 || res.status === 403 || (data && data.code === '42501')) throw new PermissionError()
    if (!res.ok) throw new Error((data && (data.message || data.msg || data.error_description)) || `資料服務錯誤（${res.status}）`)
    return data as T
  }

  private get<T>(table: string, token?: string | null) {
    return this.call<T>(`/rest/v1/${table}`, { token })
  }

  private rpc<T>(fn: string, args: Record<string, unknown>, token?: string | null) {
    return this.call<T>(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, token })
  }

  private async fresh(t: Tokens | null, storeKey: string, kind: 'local' | 'session'): Promise<Tokens | null> {
    if (!t) return null
    if (t.expires_at - 60 > Date.now() / 1000) return t
    try {
      const r = await this.call<{ access_token: string; refresh_token: string; expires_in: number }>('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: t.refresh_token },
      })
      const n = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Math.floor(Date.now() / 1000) + r.expires_in }
      writeJSON(storeKey, n, kind)
      return n
    } catch (e) {
      if (e instanceof NetworkError) throw e
      remove(storeKey, kind)
      return null
    }
  }

  async getSnapshot(): Promise<Snapshot> {
    const today = serviceDate(new Date())
    const dates = Array.from({ length: 9 }, (_, i) => addDays(today, i - 1)).join(',')
    const [routes, stops, route_stops, trips, announcements, report_summaries, notices, settings] = await Promise.all([
      this.get<Snapshot['routes']>('routes?select=*&active=is.true&order=name'),
      this.get<Snapshot['stops']>('stops?select=*'),
      this.get<Snapshot['route_stops']>('route_stops?select=*'),
      this.get<ScheduledTrip[]>(`scheduled_trips?select=*&service_date=in.(${dates})&order=scheduled_departure`),
      this.get<Announcement[]>('announcements?select=*&status=neq.draft&order=published_at.desc&limit=50'),
      this.rpc<Snapshot['report_summaries']>('public_report_summaries', {}),
      this.get<Snapshot['notices']>('system_notices?select=*&order=at.desc&limit=10'),
      this.get<{ key: string; value: string }[]>('app_settings?select=key,value&key=eq.school_contact'),
    ])
    const ids = trips.map((t) => t.id)
    const statuses = ids.length ? await this.get<TripStatus[]>(`trip_status?select=*&trip_id=in.(${ids.map(encodeURIComponent).join(',')})`) : []
    const contact = settings[0]?.value ?? null
    return {
      mode: 'live',
      fetched_at: new Date().toISOString(),
      routes,
      stops,
      route_stops,
      trips,
      statuses,
      announcements,
      report_summaries,
      notices,
      contact: { label: '學校聯絡方式', value: contact, note: contact ? '由校方設定' : '校方尚未設定聯絡方式。' },
    }
  }

  /** Reporters get an anonymous account so the server can rate-limit per person without any personal data. */
  private async reporterToken(): Promise<string> {
    this.anon = await this.fresh(this.anon, ANON_KEY, 'local')
    if (this.anon) return this.anon.access_token
    const r = await this.call<{ access_token: string; refresh_token: string; expires_in: number }>('/auth/v1/signup', { method: 'POST', body: {} })
    this.anon = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Math.floor(Date.now() / 1000) + r.expires_in }
    writeJSON(ANON_KEY, this.anon)
    return this.anon.access_token
  }

  private async report(fn: 'submit_report' | 'join_report', args: Record<string, unknown>): Promise<ReportOutcome> {
    try {
      const token = await this.reporterToken()
      const r = await this.rpc<{ kind: ReportOutcome['kind']; report_id?: string; retry_after_min?: number; reason?: string }>(fn, args, token)
      switch (r.kind) {
        case 'created':
        case 'joined':
        case 'duplicate':
          return { kind: r.kind, report_id: r.report_id ?? '' }
        case 'rate_limited':
          return { kind: 'rate_limited', retry_after_min: r.retry_after_min ?? 10 }
        case 'invalid':
          return { kind: 'invalid', reason: r.reason ?? '回報內容不正確。' }
        default:
          return { kind: 'error', reason: r.reason ?? '回報沒有送出。' }
      }
    } catch (e) {
      return { kind: 'error', reason: e instanceof NetworkError ? '目前無法連線，回報沒有送出。' : (e as Error).message }
    }
  }

  submitReport(input: ReportInput) {
    return this.report('submit_report', { p_trip_id: input.trip_id, p_stop_id: input.stop_id, p_report_type: input.report_type })
  }

  joinReport(reportId: string) {
    return this.report('join_report', { p_report_id: reportId })
  }

  getHistory(): Promise<HistoryItem[]> {
    return this.rpc<HistoryItem[]>('public_history', { p_days: 30 })
  }

  async getSession(): Promise<Session | null> {
    this.staff = await this.fresh(this.staff, STAFF_KEY, 'session')
    if (!this.staff) return null
    const role = parseRole(await this.rpc<string>('my_role', {}, this.staff.access_token))
    return { role, label: role === 'student' ? '一般帳號' : role === 'maintainer' ? '平台維護者' : '校方管理人員', demo: false }
  }

  async signIn(email: string, password: string): Promise<Session> {
    const r = await this.call<{ access_token: string; refresh_token: string; expires_in: number }>('/auth/v1/token?grant_type=password', {
      method: 'POST',
      body: { email, password },
    })
    this.staff = { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Math.floor(Date.now() / 1000) + r.expires_in }
    writeJSON(STAFF_KEY, this.staff, 'session')
    return (await this.getSession()) as Session
  }

  async signOut(): Promise<void> {
    const t = this.staff
    this.staff = null
    remove(STAFF_KEY, 'session')
    if (t) await this.call('/auth/v1/logout', { method: 'POST', token: t.access_token }).catch(() => undefined)
  }

  admin(): AdminApi {
    const tok = async () => {
      this.staff = await this.fresh(this.staff, STAFF_KEY, 'session')
      if (!this.staff) throw new PermissionError('登入已過期，請重新登入。')
      return this.staff.access_token
    }
    const draftArgs = (d: AnnouncementDraft) => ({
      p_title: d.title,
      p_content: d.content,
      p_kind: d.kind,
      p_severity: d.severity,
      p_routes: d.affected_routes,
      p_trips: d.affected_trips,
      p_expires_at: d.expires_at,
    })
    return {
      listReports: async () => this.get<StudentReport[]>('student_reports?select=*&order=created_at.desc&limit=200', await tok()),
      moderateReport: async (id, status, reason) => {
        await this.rpc('moderate_report', { p_report_id: id, p_status: status, p_reason: reason }, await tok())
      },
      listIncidents: async () => this.get<Incident[]>('incidents?select=*,notes:incident_notes(at,actor_role,kind,text)&order=updated_at.desc&limit=100', await tok()),
      updateIncident: async (id, state, note) => {
        await this.rpc('update_incident', { p_incident_id: id, p_state: state, p_note_kind: note?.kind ?? null, p_note_text: note?.text ?? null }, await tok())
      },
      setTripStatus: async (u: StatusUpdate) => {
        await this.rpc(
          'set_trip_status',
          {
            p_trip_id: u.trip_id,
            p_status: u.status,
            p_explanation: u.explanation,
            p_new_eta: u.new_eta,
            p_alternative: u.alternative,
            p_valid_minutes: u.valid_minutes,
            p_passed_stop_ids: u.passed_stop_ids,
          },
          await tok(),
        )
      },
      listAnnouncements: async () => this.get<Announcement[]>('announcements?select=*&order=published_at.desc.nullsfirst&limit=200', await tok()),
      publishAnnouncement: async (d, publishAt) => this.rpc<string>('publish_announcement', { ...draftArgs(d), p_publish_at: publishAt }, await tok()),
      correctAnnouncement: async (id, d, note) => this.rpc<string>('correct_announcement', { p_id: id, ...draftArgs(d), p_note: note }, await tok()),
      retractAnnouncement: async (id, reason) => {
        await this.rpc('retract_announcement', { p_id: id, p_reason: reason }, await tok())
      },
      createTrip: async t => {
        await this.rpc('create_trip', { p_id: t.id, p_route: t.route_id, p_date: t.service_date, p_label: t.label,
          p_active: t.active, p_arrivals: t.scheduled_arrivals }, await tok())
      },
      saveTrip: async (t: ScheduledTrip) => {
        await this.rpc('save_trip', { p_trip_id: t.id, p_label: t.label, p_active: t.active, p_arrivals: t.scheduled_arrivals }, await tok())
      },
      dailyAnomalyCount: async () => this.rpc<number>('daily_anomaly_count', {}, await tok()),
      listAudit: async () => this.get<AuditLog[]>('audit_logs?select=*&order=at.desc&limit=200', await tok()),
    }
  }
}
