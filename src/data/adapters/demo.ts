// Demo adapter: simulated data kept in memory and in this device's localStorage only.
// It is NOT a shared, multi-user system — another phone will not see these reports.
import type {
  Announcement,
  AuditLog,
  Incident,
  ReportInput,
  ReportOutcome,
  Role,
  ScheduledTrip,
  Snapshot,
  StudentReport,
  TripStatus,
} from '../../types/domain'
import { DEMO_ROUTE_STOPS, DEMO_ROUTES, DEMO_STOPS, demoTrips, scenarioData, SCENARIOS, type ScenarioKey, type TripOverride } from '../demo/seed'
import { checkRateLimit, findJoinable, LIMITS, publicSummaryText, summarize, validateReport, type DeviceHistoryItem } from '../../lib/reports'
import { sanitizeText, validateDraft, type AnnouncementDraft } from '../../lib/announcements'
import { serviceDate, taipeiAt } from '../../lib/time'
import { can, ROLE_LABEL } from '../../lib/permissions'
import { statusLabel } from '../../lib/status'
import { readJSON, remove, writeJSON } from '../../lib/storage'
import { PermissionError, type AdminApi, type DataAdapter, type HistoryItem, type Session, type StatusUpdate } from './types'

const KEY = 'cbw-demo-v1'
const SESSION_KEY = 'cbw-demo-session'

export interface DemoState {
  version: 1
  scenario: ScenarioKey
  /** simulated clock: simAt corresponds to realAt */
  realAt: number
  simAt: number
  statuses: TripStatus[]
  reports: StudentReport[]
  incidents: Incident[]
  announcements: Announcement[]
  audit: AuditLog[]
  addedTrips?: ScheduledTrip[]
  overrides: Record<string, TripOverride>
  device: DeviceHistoryItem[]
  joined: string[]
  offline: boolean
}

const INCIDENT_PUBLIC_TEXT: Record<Incident['state'], string> = {
  open: '收到學生回報',
  verifying: '校方查證中',
  confirmed: '校方已確認',
  resolved: '已處理',
  dismissed: '查證後不成立',
}

let seq = 0
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`

export function freshState(key: ScenarioKey, realNow = Date.now()): DemoState {
  const today = serviceDate(new Date(realNow))
  const sc = SCENARIOS.find((s) => s.key === key) ?? SCENARIOS[0]
  const simAt = sc.clock ? new Date(taipeiAt(today, sc.clock)).getTime() : realNow
  const d = scenarioData(sc.key, today)
  return {
    version: 1,
    scenario: sc.key,
    realAt: realNow,
    simAt,
    ...d,
    reports: d.reports.map((r) => ({ ...r, public_summary: publicSummaryText(r) })),
    audit: [],
    overrides: {},
    device: [],
    joined: [],
  }
}

export interface DemoOptions {
  persist?: boolean
  latencyMs?: number
  realNow?: () => number
}

export class DemoAdapter implements DataAdapter {
  readonly mode = 'demo' as const
  private s: DemoState
  private persist: boolean
  private latency: number
  private realNow: () => number
  private session: Session | null

  constructor(opts: DemoOptions = {}) {
    this.persist = opts.persist ?? true
    this.latency = opts.latencyMs ?? 180
    this.realNow = opts.realNow ?? (() => Date.now())
    const saved = this.persist ? readJSON<DemoState | null>(KEY, null) : null
    // a saved demo older than 12 hours is restarted so "today" stays today
    this.s = saved && saved.version === 1 && this.realNow() - saved.realAt < 12 * 3600_000 ? saved : freshState('unconfirmed', this.realNow())
    this.session = this.persist ? readJSON<Session | null>(SESSION_KEY, null, 'session') : null
    this.save()
  }

  get state(): Readonly<DemoState> {
    return this.s
  }

  now(): Date {
    return new Date(this.s.simAt + (this.realNow() - this.s.realAt))
  }

  private save() {
    if (this.persist) writeJSON(KEY, this.s)
  }

  private wait<T>(v: T): Promise<T> {
    return this.latency ? new Promise((r) => setTimeout(() => r(v), this.latency)) : Promise.resolve(v)
  }

  setScenario(key: ScenarioKey) {
    this.s = freshState(key, this.realNow())
    this.save()
  }

  /** simulate a network outage / recovery */
  setOffline(v: boolean) {
    this.s.offline = v
    this.save()
  }

  reset() {
    this.setScenario('unconfirmed')
  }

  private trips(): ScheduledTrip[] {
    return [...demoTrips(serviceDate(this.now()), this.s.overrides), ...(this.s.addedTrips ?? []).map(t => ({ ...t, ...this.s.overrides[t.id] }))]
  }

  async getSnapshot(): Promise<Snapshot> {
    await this.wait(null)
    if (this.s.offline) throw new Error('模擬：網路連線中斷')
    const now = this.now()
    return {
      mode: 'demo',
      fetched_at: now.toISOString(),
      routes: DEMO_ROUTES,
      stops: DEMO_STOPS,
      route_stops: DEMO_ROUTE_STOPS,
      trips: this.trips(),
      statuses: this.s.statuses,
      announcements: this.s.announcements.filter((a) => a.status !== 'draft'),
      report_summaries: summarize(this.s.reports, now),
      notices: [
        {
          id: 'n-demo',
          title: '目前為展示模式',
          body: '車況、站點、回報與公告都是模擬資料，只存在這台裝置，不代表真實校車資訊。',
          at: new Date(this.s.realAt).toISOString(),
        },
        {
          id: 'n-live',
          title: '正式資料模式尚未啟用',
          body: '需要校方提供正式班表、授權管理帳號並完成後端設定後才會啟用。',
          at: new Date(this.s.realAt).toISOString(),
        },
      ],
      contact: { label: '學校聯絡方式', value: null, note: '尚未設定真實聯絡電話（展示模式）。請使用學校公告的正式聯絡方式。' },
    }
  }

  async submitReport(input: ReportInput): Promise<ReportOutcome> {
    await this.wait(null)
    if (this.s.offline) return { kind: 'error', reason: '目前無法連線，回報沒有送出。請稍後再試。' }
    const now = this.now()
    const trip = this.trips().find((t) => t.id === input.trip_id)
    const invalid = validateReport(input, trip, now)
    if (invalid) return { kind: 'invalid', reason: invalid }
    const rl = checkRateLimit(this.s.device, input, now)
    if (!rl.ok) return rl.kind === 'duplicate' ? { kind: 'duplicate', report_id: rl.report_id } : { kind: 'rate_limited', retry_after_min: rl.retry_after_min }
    const existing = findJoinable(this.s.reports, input, now)
    if (existing) return this.join(existing.id, now)
    const r: StudentReport = {
      id: uid('r'),
      trip_id: input.trip_id,
      stop_id: input.stop_id,
      report_type: input.report_type,
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + LIMITS.reportTtlMin * 60000).toISOString(),
      moderation_status: 'pending',
      public_summary: '',
      count: 1,
    }
    r.public_summary = publicSummaryText(r)
    this.s.reports.push(r)
    this.s.device.push({ trip_id: r.trip_id, stop_id: r.stop_id, at: r.created_at, report_id: r.id })
    this.s.joined.push(r.id)
    this.ensureIncident(r.trip_id, r.stop_id, now)
    this.save()
    return { kind: 'created', report_id: r.id }
  }

  private join(id: string, now: Date): ReportOutcome {
    const r = this.s.reports.find((x) => x.id === id)
    if (!r || new Date(r.expires_at) <= now || r.moderation_status === 'dismissed') return { kind: 'invalid', reason: '這則回報已經失效。' }
    if (this.s.joined.includes(id)) return { kind: 'duplicate', report_id: id }
    const rl = checkRateLimit(this.s.device, r, now)
    if (!rl.ok) return rl.kind === 'duplicate' ? { kind: 'duplicate', report_id: rl.report_id } : { kind: 'rate_limited', retry_after_min: rl.retry_after_min }
    r.count += 1
    r.public_summary = publicSummaryText(r)
    this.s.joined.push(id)
    this.s.device.push({ trip_id: r.trip_id, stop_id: r.stop_id, at: now.toISOString(), report_id: id })
    this.ensureIncident(r.trip_id, r.stop_id, now)
    this.save()
    return { kind: 'joined', report_id: id }
  }

  async joinReport(reportId: string): Promise<ReportOutcome> {
    await this.wait(null)
    if (this.s.offline) return { kind: 'error', reason: '目前無法連線，回報沒有送出。' }
    return this.join(reportId, this.now())
  }

  private ensureIncident(trip_id: string, stop_id: string, now: Date) {
    const open = this.s.incidents.find((i) => i.trip_id === trip_id && (i.state === 'open' || i.state === 'verifying'))
    if (open) {
      open.updated_at = now.toISOString()
      return
    }
    this.s.incidents.push({ id: uid('inc'), trip_id, stop_id, state: 'open', created_at: now.toISOString(), updated_at: now.toISOString(), notes: [] })
  }

  async getHistory(): Promise<HistoryItem[]> {
    await this.wait(null)
    const trips = this.trips()
    const label = (id: string) => trips.find((t) => t.id === id)?.label ?? id
    const items: HistoryItem[] = []
    for (const inc of this.s.incidents) {
      const t = trips.find((x) => x.id === inc.trip_id)
      const st = this.s.statuses.find((s) => s.trip_id === inc.trip_id)
      const transitions = this.s.audit.filter(l => l.action === 'update_incident' && l.target_id === inc.id && l.after !== l.before)
        .reverse().flatMap(l => {
          const state = Object.keys(INCIDENT_PUBLIC_TEXT).find(key => JSON.stringify(key) === l.after) as Incident['state'] | undefined
          return state ? [{at:l.at, text:INCIDENT_PUBLIC_TEXT[state]}] : []
        })
      items.push({
        date: t?.service_date ?? serviceDate(inc.created_at),
        route_id: t?.route_id ?? '',
        trip_id: inc.trip_id,
        trip_label: label(inc.trip_id),
        kind: '學生回報異常',
        confirmed: !!st && st.status !== 'unknown' && st.status !== 'scheduled',
        resolved: inc.state === 'resolved' || inc.state === 'dismissed',
        // same rule as the live database: staff notes stay internal, history only shows the state change
        updates: [
          { at: inc.created_at, text: '收到學生回報' },
          ...(transitions.length ? transitions : inc.state === 'open' ? [] : [{ at: inc.updated_at, text: INCIDENT_PUBLIC_TEXT[inc.state] }]),
        ],
      })
    }
    for (const st of this.s.statuses) {
      if (this.s.incidents.some((i) => i.trip_id === st.trip_id)) continue
      if (st.status === 'unknown' || st.status === 'scheduled') continue
      const t = trips.find((x) => x.id === st.trip_id)
      items.push({
        date: t?.service_date ?? serviceDate(st.updated_at),
        route_id: t?.route_id ?? '',
        trip_id: st.trip_id,
        trip_label: label(st.trip_id),
        kind: statusLabel(st.status),
        confirmed: true,
        resolved: st.status === 'completed' || st.status === 'confirmed_on_time',
        updates: [{ at: st.confirmed_at ?? st.updated_at, text: `校方更新：${statusLabel(st.status)}` }],
      })
    }
    return items.sort((a, b) => b.date.localeCompare(a.date) || (b.updates[0]?.at ?? '').localeCompare(a.updates[0]?.at ?? ''))
  }

  async getSession(): Promise<Session | null> {
    return this.session
  }

  /** Demo mode has no real login. This only switches the demo role on this device and is labelled as such. */
  demoSignIn(role: Exclude<Role, 'student'>): Session {
    this.session = { role, label: `${ROLE_LABEL[role]}（展示）`, demo: true }
    if (this.persist) writeJSON(SESSION_KEY, this.session, 'session')
    return this.session
  }

  async signIn(): Promise<Session> {
    throw new Error('展示模式沒有真正的登入。正式模式會使用後端身分驗證。')
  }

  async signOut(): Promise<void> {
    this.session = null
    if (this.persist) remove(SESSION_KEY, 'session')
  }

  private need(action: Parameters<typeof can>[1]) {
    if (!can(this.session?.role, action)) throw new PermissionError()
    return this.session as Session
  }

  private log(action: string, target_type: string, target_id: string, summary: string, before: unknown = null, after: unknown = null) {
    this.s.audit.unshift({
      id: uid('log'),
      action,
      actor_role: this.session?.label ?? '未知',
      target_type,
      target_id,
      at: this.now().toISOString(),
      summary,
      before: before == null ? null : JSON.stringify(before),
      after: after == null ? null : JSON.stringify(after),
    })
  }

  admin(): AdminApi {
    const self = this
    const done = <T>(v: T) => {
      self.save()
      return self.wait(v)
    }
    return {
      async listReports() {
        self.need('view_raw_reports')
        return self.wait([...self.s.reports].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      },
      async moderateReport(id, status, reason) {
        self.need('moderate_report')
        const r = self.s.reports.find((x) => x.id === id)
        if (!r) throw new Error('找不到回報。')
        const before = r.moderation_status
        r.moderation_status = status
        self.log('moderate_report', 'student_report', id, `回報審查：${before} → ${status}${reason ? `（${sanitizeText(reason)}）` : ''}`, before, status)
        return done(undefined)
      },
      async listIncidents() {
        self.need('view_raw_reports')
        return self.wait([...self.s.incidents].sort((a, b) => b.updated_at.localeCompare(a.updated_at)))
      },
      async updateIncident(id, state, note) {
        const s = self.need('update_trip_status')
        const inc = self.s.incidents.find((x) => x.id === id)
        if (!inc) throw new Error('找不到事件。')
        const before = inc.state
        inc.state = state
        inc.updated_at = self.now().toISOString()
        if (note) inc.notes.push({ ...note, text: sanitizeText(note.text), at: inc.updated_at, actor_role: s.label })
        self.log('update_incident', 'incident', id, `事件狀態：${before} → ${state}${note ? `；${sanitizeText(note.text)}` : ''}`, before, state)
        return done(undefined)
      },
      async setTripStatus(u: StatusUpdate) {
        const s = self.need('update_trip_status')
        if (!self.trips().some((t) => t.id === u.trip_id)) throw new Error('找不到班次。')
        if (!['confirmed_on_time', 'confirmed_delayed', 'confirmed_cancelled', 'completed', 'unknown'].includes(u.status)) throw new Error('狀態不正確。')
        if (u.status === 'confirmed_cancelled' && !u.explanation.trim()) throw new Error('取消班次必須填寫原因。')
        if (u.valid_minutes < 0 || u.valid_minutes > 240) throw new Error('有效時間必須在 0–240 分鐘之間。')
        const now = self.now()
        const prev = self.s.statuses.find((x) => x.trip_id === u.trip_id) ?? null
        const next: TripStatus = {
          trip_id: u.trip_id,
          status: u.status,
          source_type: 'school_confirmed',
          source_reference: s.label,
          confirmed_at: now.toISOString(),
          valid_until: u.valid_minutes > 0 ? new Date(now.getTime() + u.valid_minutes * 60000).toISOString() : null,
          updated_at: now.toISOString(),
          explanation: sanitizeText(u.explanation) || null,
          new_eta: u.status === 'confirmed_delayed' ? u.new_eta : null,
          alternative: u.status === 'confirmed_cancelled' ? sanitizeText(u.alternative ?? '') || null : null,
          passed_stop_ids: u.passed_stop_ids,
        }
        self.s.statuses = [...self.s.statuses.filter((x) => x.trip_id !== u.trip_id), next]
        self.log('set_trip_status', 'trip', u.trip_id, `班次狀態：${prev ? statusLabel(prev.status) : '無'} → ${statusLabel(u.status)}`, prev?.status ?? null, u.status)
        return done(undefined)
      },
      async listAnnouncements() {
        self.need('publish_announcement')
        return self.wait([...self.s.announcements].sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '')))
      },
      async publishAnnouncement(d: AnnouncementDraft, publishAt) {
        const s = self.need('publish_announcement')
        const errs = validateDraft(d, self.now())
        if (errs.length) throw new Error(errs.join(' '))
        const a: Announcement = {
          id: uid('ann'),
          title: sanitizeText(d.title),
          content: sanitizeText(d.content),
          kind: d.kind,
          severity: d.severity,
          affected_routes: d.affected_routes,
          affected_trips: d.affected_trips,
          published_at: publishAt ?? self.now().toISOString(),
          expires_at: d.expires_at,
          author_role: s.label,
          status: 'published',
          corrects_id: null,
          status_note: null,
        }
        self.s.announcements.push(a)
        self.log('publish_announcement', 'announcement', a.id, `發布公告：${a.title}`)
        await done(undefined)
        return a.id
      },
      async correctAnnouncement(id, d, note) {
        const s = self.need('correct_announcement')
        const old = self.s.announcements.find((x) => x.id === id)
        if (!old) throw new Error('找不到公告。')
        if (old.status !== 'published') throw new Error('只有有效的公告可以更正。')
        const errs = validateDraft(d, self.now())
        if (errs.length) throw new Error(errs.join(' '))
        if (!note.trim()) throw new Error('請說明更正原因。')
        old.status = 'corrected'
        old.status_note = sanitizeText(note)
        const fix: Announcement = {
          id: uid('ann'),
          title: sanitizeText(d.title),
          content: sanitizeText(d.content),
          kind: 'correction',
          severity: d.severity,
          affected_routes: d.affected_routes,
          affected_trips: d.affected_trips,
          published_at: self.now().toISOString(),
          expires_at: d.expires_at,
          author_role: s.label,
          status: 'published',
          corrects_id: id,
          status_note: null,
        }
        self.s.announcements.push(fix)
        self.log('correct_announcement', 'announcement', id, `更正公告：${old.title} → ${fix.title}（${sanitizeText(note)}）`, old.title, fix.title)
        await done(undefined)
        return fix.id
      },
      async retractAnnouncement(id, reason) {
        self.need('correct_announcement')
        const a = self.s.announcements.find((x) => x.id === id)
        if (!a) throw new Error('找不到公告。')
        if (a.status !== 'published' && a.status !== 'draft') throw new Error('這則公告不能撤銷。')
        if (!reason.trim()) throw new Error('請說明撤銷原因。')
        const before = a.status
        a.status = 'retracted'
        a.status_note = sanitizeText(reason)
        self.log('retract_announcement', 'announcement', id, `撤銷公告：${a.title}（${sanitizeText(reason)}）`, before, 'retracted')
        return done(undefined)
      },
      async createTrip(t: ScheduledTrip) {
        self.need('manage_schedule')
        const ordered = DEMO_ROUTE_STOPS.filter(s => s.route_id === t.route_id).sort((a,b) => a.stop_order - b.stop_order)
        const valid = t.label.trim() && t.label.trim().length <= 40 && t.service_date >= serviceDate(self.now())
          && t.scheduled_arrivals.length > 0 && t.scheduled_arrivals.every((a, i, all) => {
            const index = ordered.findIndex(s => s.stop_id === a.stop_id)
            return index >= 0 && serviceDate(a.time) === t.service_date && (!i ||
              (index > ordered.findIndex(s => s.stop_id === all[i-1].stop_id) && Date.parse(a.time) > Date.parse(all[i-1].time)))
          })
        if (!valid || self.trips().some(x => x.id === t.id)) throw new Error('請確認班次名稱、日期及站點時間。')
        self.s.addedTrips = [...(self.s.addedTrips ?? []), {...t, scheduled_departure: t.scheduled_arrivals[0].time}]
        self.log('create_trip', 'trip', t.id, '新增班次：' + t.label)
        return done(undefined)
      },
      async saveTrip(t: ScheduledTrip) {
        self.need('manage_schedule')
        const prev = self.trips().find((x) => x.id === t.id)
        if (!prev) throw new Error('找不到班次。')
        const times = t.scheduled_arrivals.map((a) => a.time)
        if (times.some((x, i) => i > 0 && x <= times[i - 1])) throw new Error('各站時間必須依停靠順序遞增。')
        self.s.overrides[t.id] = {
          active: t.active,
          scheduled_arrivals: t.scheduled_arrivals,
          scheduled_departure: t.scheduled_arrivals[0]?.time ?? t.scheduled_departure,
          label: sanitizeText(t.label),
        }
        self.log('save_trip', 'trip', t.id, `修改班表：${prev.label}${t.active ? '' : '（停用）'}`)
        return done(undefined)
      },
      async dailyAnomalyCount() {
        self.need('view_audit')
        const today = serviceDate(self.now())
        const ids = new Set(self.s.statuses.filter(s => serviceDate(s.updated_at) === today &&
          ['confirmed_delayed','confirmed_cancelled'].includes(s.status)).map(s => s.trip_id))
        for (const l of self.s.audit) {
          if (l.action === 'set_trip_status' && serviceDate(l.at) === today &&
            ['"confirmed_delayed"','"confirmed_cancelled"'].includes(l.after ?? '')) ids.add(l.target_id)
        }
        return ids.size
      },
      async listAudit() {
        self.need('view_audit')
        return self.wait([...self.s.audit])
      },
    }
  }
}
