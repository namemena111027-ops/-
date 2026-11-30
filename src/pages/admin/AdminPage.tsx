import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useApp } from '../../app/AppState'
import { Link, navigate } from '../../app/router'
import { PageHeader } from '../../components/layout'
import { Button, cx, Dialog, EmptyState, ErrorState, Field, LoadingState, StatusBadge, Surface } from '../../components/ui'
import { AnnouncementCard, statusFor } from '../../components/cards'
import { IconShield } from '../../components/icons'
import { can, ROLE_LABEL } from '../../lib/permissions'
import { deriveDisplay, statusLabel } from '../../lib/status'
import { announcementView, KIND_LABEL, needsStrongConfirm, SEVERITY_LABEL, validateDraft, VIEW_LABEL, type AnnouncementDraft } from '../../lib/announcements'
import { LIMITS, reportTypeLabel } from '../../lib/reports'
import { addDays, serviceDate, dayLabel, fmtDateTime, fmtTime, taipeiAt } from '../../lib/time'
import { PermissionError, type StatusUpdate } from '../../data/adapters/types'
import { DemoAdapter } from '../../data/adapters/demo'
import type { Announcement, AnnouncementKind, AuditLog, Incident, IncidentState, ScheduledTrip, Severity, Snapshot, StudentReport, TripStatusValue } from '../../types/domain'

const SECTIONS = [
  ['overview', '總覽'],
  ['events', '事件處理'],
  ['reports', '學生回報'],
  ['trips', '班次狀態'],
  ['announcements', '公告'],
  ['schedule', '路線與班表'],
  ['audit', '稽核紀錄'],
  ['system', '系統'],
] as const
type SectionKey = (typeof SECTIONS)[number][0]

const INCIDENT_LABEL: Record<IncidentState, string> = { open: '待處理', verifying: '查證中', confirmed: '已確認', resolved: '已結案', dismissed: '不成立' }

export function AdminPage({ section }: { section: string | undefined }) {
  const { session, adapter } = useApp()
  if (!session || session.role === 'student') return <Login denied={!!session && session.role === 'student'} />
  const key = (SECTIONS.find(([k]) => k === section)?.[0] ?? 'overview') as SectionKey
  return (
    <>
      <PageHeader title="管理中心" eyebrow={session.demo ? '展示模式・管理端' : '管理端'}>
        {session.demo
          ? '這是展示用的管理端：沒有真正的登入，所有操作只存在這台裝置，不會發布給任何人。'
          : '你的每一個操作都會由伺服器再次檢查權限，並寫入稽核紀錄。'}
      </PageHeader>
      <div className="admin">
        <nav className="admin-nav" aria-label="管理中心">
          <p className="admin-who">
            <IconShield size={16} /> {session.label}
          </p>
          {SECTIONS.map(([k, label]) => (
            <Link key={k} to={`/admin/${k}`} className={cx('admin-nav-a', k === key && 'on')} aria-current={k === key ? 'page' : undefined}>
              {label}
            </Link>
          ))}
          <SignOut />
        </nav>
        <div className="admin-main">
          <AdminSection key={key} k={key} demo={adapter instanceof DemoAdapter} />
        </div>
      </div>
    </>
  )
}

function SignOut() {
  const { adapter, setSession, toast } = useApp()
  return (
    <Button
      size="sm"
      variant="quiet"
      onClick={async () => {
        await adapter.signOut()
        setSession(null)
        toast('已登出管理中心')
        navigate('/admin')
      }}
    >
      登出
    </Button>
  )
}

function Login({ denied }: { denied: boolean }) {
  const { adapter, setSession, toast } = useApp()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(denied ? '這個帳號沒有管理權限。' : null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      const s = await adapter.signIn(email.trim(), password)
      setSession(s)
      if (s.role === 'student') setErr('這個帳號沒有管理權限。')
    } catch (x) {
      setErr((x as Error).message || '登入失敗')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <PageHeader title="管理中心" eyebrow="授權人員">
        提供校方管理人員確認車況、處理回報與發布公告。
      </PageHeader>
      <Surface radius={26} elevated className="login">
        {adapter instanceof DemoAdapter ? (
          <>
            <h2 className="section-title">展示模式</h2>
            <p>展示模式沒有真正的登入與權限保護，只能切換成展示角色，所有操作只存在這台裝置。正式模式會使用後端身分驗證，並由資料庫檢查權限。</p>
            <div className="btn-row">
              <Button
                variant="primary"
                onClick={() => {
                  setSession(adapter.demoSignIn('staff'))
                  toast('已進入展示管理端（校方管理人員）')
                }}
              >
                以展示管理人員進入
              </Button>
              <Button
                onClick={() => {
                  setSession(adapter.demoSignIn('maintainer'))
                  toast('已進入展示管理端（平台維護者）')
                }}
              >
                以展示維護者進入
              </Button>
            </div>
          </>
        ) : (
          <form onSubmit={submit} className="stack" noValidate>
            <Field label="電子郵件">{(id, d) => <input id={id} aria-describedby={d} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
            <Field label="密碼" error={err}>
              {(id, d) => <input id={id} aria-describedby={d} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
            </Field>
            <Button type="submit" variant="primary" disabled={busy || !email || !password}>
              {busy ? '登入中…' : '登入'}
            </Button>
          </form>
        )}
        {err && adapter instanceof DemoAdapter && <p className="field-err">{err}</p>}
      </Surface>
    </>
  )
}

interface Lists {
  anomalyCount: number
  reports: StudentReport[]
  incidents: Incident[]
  announcements: Announcement[]
  audit: AuditLog[]
}

function useAdminData(section: SectionKey) {
  const { adapter, session, setSession, toast, refresh } = useApp()
  const [lists, setLists] = useState<Lists | null>(null)
  const [error, setError] = useState<string | null>(null)
  const writing = useRef(false)
  const load = useCallback(async () => {
    try {
      const api = adapter.admin()
      const [reports, incidents, announcements, audit, anomalyCount] = await Promise.all([
        ['overview','events','reports'].includes(section) ? api.listReports() : [],
        ['overview','events'].includes(section) ? api.listIncidents() : [],
        ['overview','announcements'].includes(section) ? api.listAnnouncements() : [],
        section === 'audit' && can(session?.role, 'view_audit') ? api.listAudit() : Promise.resolve([]),
        section === 'overview' ? api.dailyAnomalyCount() : 0,
      ])
      setLists({ reports, incidents, announcements, audit, anomalyCount })
      setError(null)
      return true
    } catch (e) {
      if (e instanceof PermissionError) {
        setSession(null)
        toast('權限不足或登入已過期，請重新登入。', 'warning')
      }
      setError((e as Error).message)
      return false
    }
  }, [adapter, section, session, setSession, toast])
  useEffect(() => {
    void load()
  }, [load])
  const run = useCallback(
    async (fn: () => Promise<unknown>, ok: string) => {
      if (writing.current) return false
      writing.current = true
      try {
        await fn()
        const [adminOk, publicData] = await Promise.all([load(), refresh(true)])
        if (adminOk && publicData) toast(ok, 'success')
        else toast('變更已保存，畫面尚未同步。請重新同步。', 'warning')
        return true
      } catch (e) {
        if (e instanceof PermissionError) setSession(null)
        toast((e as Error).message, 'error')
        return false
      } finally {
        writing.current = false
      }
    },
    [load, refresh, toast, setSession],
  )
  return { lists, error, load, run }
}

function AdminSection({ k, demo }: { k: SectionKey; demo: boolean }) {
  const app = useApp()
  const data = useAdminData(k)
  const [statusTrip, setStatusTrip] = useState<ScheduledTrip | null>(null)
  const [draft, setDraft] = useState<{ base: Partial<AnnouncementDraft>; correcting: Announcement | null } | null>(null)
  if (!app.snapshot) return app.connection.state === 'offline' ? <ErrorState title="無法連線" onRetry={() => void app.refresh()} /> : <LoadingState />
  if (data.error && !data.lists) return <ErrorState title="無法載入管理資料" body={data.error} onRetry={() => void data.load()} />
  if (!data.lists) return <LoadingState label="正在載入管理資料…" />
  const snap = app.snapshot
  const L = data.lists
  const ctx: Ctx = { snap, L, app, data, openStatus: setStatusTrip, openDraft: (base, correcting = null) => setDraft({ base, correcting }), demo }
  return (
    <>
      {(data.error || app.connection.state === 'offline') && <ErrorState title="畫面尚未同步" body="正在顯示最後取得的資料。" onRetry={() => { void data.load(); void app.refresh(true) }} />}
      {k === 'overview' && <Overview c={ctx} />}
      {k === 'events' && <Events c={ctx} />}
      {k === 'reports' && <Reports c={ctx} />}
      {k === 'trips' && <Trips c={ctx} />}
      {k === 'announcements' && <Announcements c={ctx} />}
      {k === 'schedule' && <Schedule c={ctx} />}
      {k === 'audit' && <Audit c={ctx} />}
      {k === 'system' && <System c={ctx} />}
      {statusTrip && <StatusDialog c={ctx} trip={statusTrip} onClose={() => setStatusTrip(null)} />}
      {draft && <AnnouncementEditor c={ctx} base={draft.base} correcting={draft.correcting} onClose={() => setDraft(null)} />}
    </>
  )
}

interface Ctx {
  snap: Snapshot
  L: Lists
  app: ReturnType<typeof useApp>
  data: ReturnType<typeof useAdminData>
  openStatus: (t: ScheduledTrip) => void
  openDraft: (base: Partial<AnnouncementDraft>, correcting?: Announcement | null) => void
  demo: boolean
}

const tripName = (snap: Snapshot, id: string, now: Date) => {
  const t = snap.trips.find((x) => x.id === id)
  const r = snap.routes.find((x) => x.id === t?.route_id)
  return t ? `${dayLabel(t.service_date, now)} ${r?.name ?? ''} ${t.label}` : id
}
const stopName = (snap: Snapshot, id: string | null) => (id ? snap.stops.find((s) => s.id === id)?.name ?? id : '—')

function Panel({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <Surface as="section" radius={24} elevated className="panel" aria-label={title}>
      <div className="panel-head">
        <h2 className="section-title">{title}</h2>
        {actions}
      </div>
      {children}
    </Surface>
  )
}

function Overview({ c }: { c: Ctx }) {
  const { snap, L, app } = c
  const now = app.now
  const todays = snap.trips.filter((t) => t.service_date === app.today)
  const activeReports = L.reports.filter((r) => r.moderation_status !== 'dismissed' && new Date(r.expires_at) > now)
  const pending = L.incidents.filter((i) => i.state === 'open' || i.state === 'verifying')
  const sts = todays.filter(t => t.active).map(trip => deriveDisplay({trip, status: statusFor(snap, trip.id), now, today: app.today, connection: app.connection}).kind)
  const latest = L.announcements.filter((a) => a.status !== 'draft').sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? ''))[0]
  const kpi: [string, string | number, string?][] = [
    ['今日班次', todays.length],
    ['有效學生回報', activeReports.reduce((n, r) => n + r.count, 0), `${activeReports.length} 則`],
    ['待確認事件', pending.length],
    ['今日累計異常班次', L.anomalyCount, '今日曾確認延誤或取消，每班計一次'],
    ['目前有效延誤', app.connection.state === 'online' ? sts.filter(s => s === 'delayed').length : '未知'],
    ['目前有效取消', app.connection.state === 'online' ? sts.filter(s => s === 'cancelled').length : '未知'],
    ['系統狀態', app.connection.state === 'online' ? '正常' : app.connection.state === 'offline' ? '離線' : '載入中', app.adapter.mode === 'live' ? '正式資料' : '展示模式'],
  ]
  return (
    <div className="stack">
      <div className="kpis">
        {kpi.map(([label, v, sub]) => (
          <Surface key={label} radius={20} className="kpi">
            <span className="kpi-label">{label}</span>
            <b className="kpi-v">{v}</b>
            {sub && <span className="small muted">{sub}</span>}
          </Surface>
        ))}
      </div>
      <Panel title="今日班次">
        <TripTable c={c} trips={todays} />
      </Panel>
      <Panel title="最新公告">{latest ? <AnnouncementCard a={latest} now={now} routes={snap.routes} all={L.announcements} /> : <EmptyState title="尚未發布公告" />}</Panel>
    </div>
  )
}

function TripTable({ c, trips }: { c: Ctx; trips: ScheduledTrip[] }) {
  const { snap, app } = c
  if (!trips.length) return <EmptyState title="沒有班次" />
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">班次</th>
            <th scope="col">發車</th>
            <th scope="col">目前狀態</th>
            <th scope="col">來源・時間</th>
            <th scope="col">
              <span className="sr-only">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {trips.map((t) => {
            const st = statusFor(snap, t.id)
            const d = deriveDisplay({ trip: t, status: st, now: app.now, today: app.today, connection: app.connection })
            return (
              <tr key={t.id}>
                <td data-l="班次">{tripName(snap, t.id, app.now)}</td>
                <td data-l="發車">{fmtTime(t.scheduled_departure)}</td>
                <td data-l="狀態">
                  <StatusBadge kind={d.kind} text={d.badge} size="sm" />
                </td>
                <td data-l="來源">{st ? `${d.sourceLabel}・${fmtTime(st.confirmed_at ?? st.updated_at)}` : '—'}</td>
                <td>
                  {can(app.session?.role, 'update_trip_status') && (
                    <Button size="sm" onClick={() => c.openStatus(t)}>
                      更新狀態
                    </Button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Events({ c }: { c: Ctx }) {
  const { L, snap, app, data } = c
  const [open, setOpen] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  if (!L.incidents.length) return <EmptyState title="目前沒有待處理的事件" body="學生回報後，系統會自動建立事件提醒你查證。" />
  return (
    <div className="stack">
      {L.incidents.map((i) => {
        const reports = L.reports.filter((r) => r.trip_id === i.trip_id)
        const note = notes[i.id] ?? ''
        const setNote = (value: string) => setNotes(prev => ({...prev, [i.id]: value}))
        const isOpen = open === i.id
        const act = (state: IncidentState, kind: 'contacted_dispatch' | 'verification_result' | 'note' | 'status_change', text: string, ok: string) =>
          data.run(() => app.adapter.admin().updateIncident(i.id, state, text ? { kind, text } : null), ok).then((saved) => { if (saved) setNotes(prev => prev[i.id] === note ? {...prev, [i.id]: ''} : prev) })
        return (
          <Panel
            key={i.id}
            title={tripName(snap, i.trip_id, app.now)}
            actions={<span className={cx('pill', i.state === 'open' && 'pill-open', i.state === 'resolved' && 'pill-ok')}>{INCIDENT_LABEL[i.state]}</span>}
          >
            <p className="small muted">
              首次回報站點：{stopName(snap, i.stop_id)}・建立 {fmtDateTime(i.created_at, app.now)}・更新 {fmtDateTime(i.updated_at, app.now)}
            </p>
            <p className="small">
              相關回報：{reports.length ? reports.map((r) => `${stopName(snap, r.stop_id)}「${reportTypeLabel(r.report_type)}」${r.count} 人`).join('；') : '無'}
            </p>
            <button type="button" className="disclosure" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : i.id)}>
              {isOpen ? '收合處理步驟' : '展開處理步驟'}
            </button>
            {isOpen && (
              <div className="stack incident-body">
                <p>下一步：{{ open:'開始查證並聯絡調度', verifying:'記錄查證結果', confirmed:'通知學生並追蹤處理結果', resolved:'已結案，可查閱處理紀錄', dismissed:'已完成查證，可查閱原因' }[i.state]}。</p>
                {i.notes.length > 0 && (
                  <ol className="mini-timeline">
                    {i.notes.map((n, j) => (
                      <li key={j}>
                        <time dateTime={n.at}>{fmtTime(n.at)}</time> {n.text}（{n.actor_role}）
                      </li>
                    ))}
                  </ol>
                )}
                <Field label="處理紀錄（會寫入稽核紀錄，不要填寫學生個資）">
                  {(id, d) => <textarea id={id} aria-describedby={d} rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
                </Field>
                <div className="btn-row wrap">
                  <Button size="sm" onClick={() => void act('verifying', 'note', note, '已標記為查證中')}>
                    1. 標記查證中
                  </Button>
                  <Button size="sm" disabled={!note.trim()} onClick={() => void act('verifying', 'contacted_dispatch', note, '已記錄聯絡調度')}>
                    2. 記錄已聯絡調度
                  </Button>
                  <Button size="sm" disabled={!note.trim()} onClick={() => void act('confirmed', 'verification_result', note, '已記錄查證結果')}>
                    3. 記錄查證結果
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const t = snap.trips.find((x) => x.id === i.trip_id)
                      if (t) c.openStatus(t)
                    }}
                  >
                    4. 更新班次狀態
                  </Button>
                  <Button size="sm" onClick={() => c.openDraft({ affected_routes: [snap.trips.find((x) => x.id === i.trip_id)?.route_id ?? ''], affected_trips: [i.trip_id], kind: 'delay' })}>
                    5. 發布公告
                  </Button>
                  <Button size="sm" onClick={() => void act('resolved', 'note', note || '事件已處理', '事件已結案')}>
                    6. 結案
                  </Button>
                  <Button size="sm" variant="quiet" onClick={() => void act('dismissed', 'note', note || '查證後不成立', '已標記為不成立')}>
                    標記不成立
                  </Button>
                </div>
              </div>
            )}
          </Panel>
        )
      })}
    </div>
  )
}

function Reports({ c }: { c: Ctx }) {
  const { L, snap, app, data } = c
  if (!L.reports.length) return <EmptyState title="目前沒有學生回報" />
  return (
    <Panel title="學生回報（不含任何身分資料）">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">時間</th>
              <th scope="col">班次・站點</th>
              <th scope="col">類型</th>
              <th scope="col">人數</th>
              <th scope="col">狀態</th>
              <th scope="col">
                <span className="sr-only">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {L.reports.map((r) => {
              const expired = new Date(r.expires_at) <= app.now
              return (
                <tr key={r.id} className={expired ? 'dim' : ''}>
                  <td data-l="時間">{fmtTime(r.created_at)}</td>
                  <td data-l="班次">
                    {tripName(snap, r.trip_id, app.now)}・{stopName(snap, r.stop_id)}
                  </td>
                  <td data-l="類型">{reportTypeLabel(r.report_type)}</td>
                  <td data-l="人數">{r.count}</td>
                  <td data-l="狀態">{expired ? '已過期' : { pending: '待審', reviewing: '審查中', accepted: '已採納', dismissed: '已駁回' }[r.moderation_status]}</td>
                  <td>
                    <div className="btn-row">
                      <Button size="sm" disabled={r.moderation_status === 'accepted'} onClick={() => void data.run(() => app.adapter.admin().moderateReport(r.id, 'accepted', '查證屬實'), '已採納回報')}>
                        採納
                      </Button>
                      <Button size="sm" variant="quiet" disabled={r.moderation_status === 'dismissed'} onClick={() => void data.run(() => app.adapter.admin().moderateReport(r.id, 'dismissed', '查證不成立或重複'), '已駁回回報')}>
                        駁回
                      </Button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted">採納只代表回報內容屬實，不會自動更改班次狀態；班次狀態必須另外確認並更新。</p>
    </Panel>
  )
}

function Trips({ c }: { c: Ctx }) {
  const { snap, app } = c
  return (
    <div className="stack">
      <Panel title="今天">
        <TripTable c={c} trips={snap.trips.filter((t) => t.service_date === app.today)} />
      </Panel>
      <Panel title="明天">
        <TripTable c={c} trips={snap.trips.filter((t) => t.service_date === addDays(app.today, 1))} />
      </Panel>
    </div>
  )
}

const STATUS_OPTIONS: { v: TripStatusValue; label: string }[] = [
  { v: 'confirmed_on_time', label: '已確認按表定行駛' },
  { v: 'confirmed_delayed', label: '已確認延誤' },
  { v: 'confirmed_cancelled', label: '已確認取消' },
  { v: 'completed', label: '已完成' },
  { v: 'unknown', label: '改回未確認' },
]

function StatusDialog({ c, trip, onClose }: { c: Ctx; trip: ScheduledTrip; onClose: () => void }) {
  const { app, data, snap } = c
  const cur = statusFor(snap, trip.id)
  const [status, setStatus] = useState<TripStatusValue>(cur?.status && cur.status !== 'stale' ? cur.status : 'confirmed_on_time')
  const [explanation, setExplanation] = useState(cur?.explanation ?? '')
  const [eta, setEta] = useState(cur?.new_eta ? fmtTime(cur.new_eta) : '')
  const [alt, setAlt] = useState(cur?.alternative ?? '')
  const [valid, setValid] = useState(30)
  const [passed, setPassed] = useState<string[]>(cur?.passed_stop_ids ?? [])
  const [step, setStep] = useState<'edit' | 'confirm'>('edit')
  const [checked, setChecked] = useState(false)
  const err =
    status === 'confirmed_cancelled' && explanation.trim().length < 4
      ? '取消班次必須寫明原因。'
      : eta && !/^\d{2}:\d{2}$/.test(eta)
        ? '預估到站時間格式為 HH:MM。'
        : null
  const update: StatusUpdate = {
    trip_id: trip.id,
    status,
    explanation,
    new_eta: status === 'confirmed_delayed' && eta ? taipeiAt(trip.service_date, eta) : null,
    alternative: status === 'confirmed_cancelled' ? alt : null,
    valid_minutes: status === 'completed' || status === 'unknown' ? 0 : valid,
    passed_stop_ids: passed,
  }
  const strong = status === 'confirmed_cancelled'
  const initial = useRef(JSON.stringify(update))
  const closeEditor = () => {
    if (initial.current === JSON.stringify(update) || window.confirm('放棄尚未保存的修改？')) onClose()
  }
  return (
    <Dialog
      open
      onClose={closeEditor}
      title={step === 'edit' ? '更新班次狀態' : '確認發布狀態'}
      wide
      footer={
        step === 'edit' ? (
          <>
            <Button onClick={closeEditor}>取消</Button>
            <Button variant="primary" disabled={!!err} onClick={() => setStep('confirm')}>
              下一步：確認
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep('edit')}>返回修改</Button>
            <Button
              variant={strong ? 'danger' : 'primary'}
              disabled={strong && !checked}
              onClick={async () => {
                const ok = await data.run(() => app.adapter.admin().setTripStatus(update), '班次狀態已更新')
                if (ok) onClose()
              }}
            >
              {strong ? '確認取消這個班次' : '確認更新'}
            </Button>
          </>
        )
      }
    >
      <p className="small muted">{tripName(snap, trip.id, app.now)}</p>
      {step === 'edit' ? (
        <div className="stack">
          <fieldset className="radio-list">
            <legend>新的狀態</legend>
            {STATUS_OPTIONS.map((o) => (
              <label key={o.v} className="radio">
                <input type="radio" name="trip-status" value={o.v} checked={status === o.v} onChange={() => setStatus(o.v)} />
                {o.label}
              </label>
            ))}
          </fieldset>
          <Field label={status === 'confirmed_cancelled' ? '取消原因（必填，會公開顯示）' : '補充說明（會公開顯示）'}>
            {(id, d) => <textarea id={id} aria-describedby={d} rows={2} maxLength={300} value={explanation} onChange={(e) => setExplanation(e.target.value)} />}
          </Field>
          {status === 'confirmed_delayed' && (
            <Field label="新的預估到站時間（選填）" hint="此欄未綁定站點，不會公開為本站到站時間。若已確認，請在補充說明寫明站名與時間。">
              {(id, d) => <input id={id} aria-describedby={d} type="time" value={eta} onChange={(e) => setEta(e.target.value)} />}
            </Field>
          )}
          {status === 'confirmed_cancelled' && (
            <Field label="已確認的替代安排（選填）" hint="只填寫已經確認的安排；不要建議學生自行搭便車。">
              {(id, d) => <textarea id={id} aria-describedby={d} rows={2} maxLength={300} value={alt} onChange={(e) => setAlt(e.target.value)} />}
            </Field>
          )}
          {status !== 'completed' && status !== 'unknown' && (
            <Field label="這個狀態的有效時間" hint="超過有效時間後，學生端會顯示「資訊已過期」。">
              {(id, d) => (
                <select id={id} aria-describedby={d} value={valid} onChange={(e) => setValid(Number(e.target.value))}>
                  {[15, 30, 60, 120].map((m) => (
                    <option key={m} value={m}>
                      {m} 分鐘
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          <fieldset className="check-list">
            <legend>經確認已通過的站點（選填）</legend>
            {trip.scheduled_arrivals.map((a) => (
              <label key={a.stop_id} className="radio">
                <input type="checkbox" checked={passed.includes(a.stop_id)} onChange={(e) => setPassed((p) => (e.target.checked ? [...p, a.stop_id] : p.filter((x) => x !== a.stop_id)))} />
                {stopName(snap, a.stop_id)}
              </label>
            ))}
          </fieldset>
          {err && (
            <p className="field-err" role="alert">
              {err}
            </p>
          )}
        </div>
      ) : (
        <div className="stack">
          <p>
            將公開顯示為：<b>{statusLabel(status)}</b>
            {update.valid_minutes ? `，有效 ${update.valid_minutes} 分鐘` : ''}。
          </p>
          {explanation && <p>說明：{explanation}</p>}
          {update.new_eta && <p>班次記錄：{fmtTime(update.new_eta)}（未指定站點，學生端不顯示此時間）</p>}
          {status === 'confirmed_delayed' && !update.new_eta && <p>學生端會顯示「新的到站時間尚未確認」。</p>}
          {strong && (
            <label className="radio confirm-box">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              我已向調度人員確認這個班次取消，了解學生可能因此離開站點。
            </label>
          )}
        </div>
      )}
    </Dialog>
  )
}

function Announcements({ c }: { c: Ctx }) {
  const { L, snap, app, data } = c
  const [retract, setRetract] = useState<Announcement | null>(null)
  const [reason, setReason] = useState('')
  return (
    <div className="stack">
      <div className="btn-row">
        <Button variant="primary" onClick={() => c.openDraft({})}>
          新增公告
        </Button>
      </div>
      {L.announcements.length === 0 && <EmptyState title="尚未有任何公告" />}
      {L.announcements.map((a) => {
        const view = announcementView(a, app.now)
        return (
          <div key={a.id} className="stack-tight">
            <AnnouncementCard a={a} now={app.now} routes={snap.routes} all={L.announcements} />
            {(view === 'active' || view === 'scheduled') && (
              <div className="btn-row">
                <Button
                  size="sm"
                  onClick={() =>
                    c.openDraft(
                      { title: `更正：${a.title}`.slice(0, 60), content: a.content, kind: 'correction', severity: a.severity, affected_routes: a.affected_routes, affected_trips: a.affected_trips },
                      a,
                    )
                  }
                >
                  更正
                </Button>
                <Button size="sm" variant="quiet" onClick={() => { setReason(''); setRetract(a) }}>
                  撤銷
                </Button>
              </div>
            )}
          </div>
        )
      })}
      {retract && (
        <Dialog
          open
          onClose={() => setRetract(null)}
          title="撤銷公告"
          footer={
            <>
              <Button onClick={() => setRetract(null)}>取消</Button>
              <Button
                variant="danger"
                disabled={reason.trim().length < 4}
                onClick={async () => {
                  if (await data.run(() => app.adapter.admin().retractAnnouncement(retract.id, reason), '公告已撤銷')) {
                    setRetract(null)
                    setReason('')
                  }
                }}
              >
                確認撤銷
              </Button>
            </>
          }
        >
          <p>「{retract.title}」撤銷後會在學生端標示為已撤銷，並保留紀錄。</p>
          <Field label="撤銷原因（會公開顯示）">{(id, d) => <textarea id={id} aria-describedby={d} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        </Dialog>
      )}
    </div>
  )
}

function AnnouncementEditor({ c, base, correcting, onClose }: { c: Ctx; base: Partial<AnnouncementDraft>; correcting: Announcement | null; onClose: () => void }) {
  const { snap, app, data } = c
  const [d, setD] = useState<AnnouncementDraft>({
    title: base.title ?? '',
    content: base.content ?? '',
    kind: base.kind ?? 'general',
    severity: base.severity ?? 'info',
    affected_routes: base.affected_routes?.filter(Boolean) ?? [],
    affected_trips: base.affected_trips ?? [],
    expires_at: base.expires_at ?? new Date(app.now.getTime() + 6 * 3600_000).toISOString(),
  })
  const [note, setNote] = useState('')
  const [step, setStep] = useState<'edit' | 'confirm'>('edit')
  const [checked, setChecked] = useState(false)
  const errors = validateDraft(d, app.now).concat(correcting && note.trim().length < 4 ? ['請說明更正原因。'] : [])
  const strong = needsStrongConfirm(d)
  const trips = snap.trips.filter((t) => t.service_date >= app.today && (d.affected_routes.length === 0 || d.affected_routes.includes(t.route_id)))
  const toggle = (list: string[], v: string, on: boolean) => (on ? [...new Set([...list, v])] : list.filter((x) => x !== v))
  const publish = async () => {
    const api = app.adapter.admin()
    const ok = await data.run(() => (correcting ? api.correctAnnouncement(correcting.id, d, note) : api.publishAnnouncement(d, null)), correcting ? '更正公告已發布' : '公告已發布')
    if (ok) onClose()
  }
  const initial = useRef(JSON.stringify([d, note]))
  const closeEditor = () => {
    if (initial.current === JSON.stringify([d, note]) || window.confirm('放棄尚未保存的修改？')) onClose()
  }
  return (
    <Dialog
      open
      onClose={closeEditor}
      wide
      title={correcting ? '更正公告' : step === 'edit' ? '新增公告' : '確認發布'}
      footer={
        step === 'edit' ? (
          <>
            <Button onClick={closeEditor}>取消</Button>
            <Button variant="primary" disabled={errors.length > 0} onClick={() => setStep('confirm')}>
              預覽並確認
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep('edit')}>返回修改</Button>
            <Button variant={strong ? 'danger' : 'primary'} disabled={strong && !checked} onClick={() => void publish()}>
              {correcting ? '發布更正' : '發布公告'}
            </Button>
          </>
        )
      }
    >
      {step === 'edit' ? (
        <div className="stack">
          {correcting && <p className="small">原公告「{correcting.title}」發布更正後，會標示為「已更正」並連到新的公告。</p>}
          <Field label="標題">{(id, dd) => <input id={id} aria-describedby={dd} maxLength={60} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} />}</Field>
          <Field label="內容" hint="寫清楚影響範圍、學生下一步該怎麼做；只寫已經確認的資訊。">
            {(id, dd) => <textarea id={id} aria-describedby={dd} rows={4} maxLength={1000} value={d.content} onChange={(e) => setD({ ...d, content: e.target.value })} />}
          </Field>
          <div className="two-col">
            <Field label="公告類型">
              {(id, dd) => (
                <select id={id} aria-describedby={dd} value={d.kind} onChange={(e) => setD({ ...d, kind: e.target.value as AnnouncementKind })}>
                  {(Object.keys(KIND_LABEL) as AnnouncementKind[]).map((k) => (
                    <option key={k} value={k}>
                      {KIND_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="重要程度">
              {(id, dd) => (
                <select id={id} aria-describedby={dd} value={d.severity} onChange={(e) => setD({ ...d, severity: e.target.value as Severity })}>
                  {(Object.keys(SEVERITY_LABEL) as Severity[]).map((k) => (
                    <option key={k} value={k}>
                      {SEVERITY_LABEL[k]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <fieldset className="check-list">
            <legend>影響路線</legend>
            {snap.routes.map((r) => (
              <label key={r.id} className="radio">
                <input type="checkbox" checked={d.affected_routes.includes(r.id)} onChange={(e) => {
                  const routes = toggle(d.affected_routes, r.id, e.target.checked)
                  const allowedTrips = snap.trips.filter(t => !routes.length || routes.includes(t.route_id))
                  setD({ ...d, affected_routes: routes, affected_trips: d.affected_trips.filter(id => allowedTrips.some(t => t.id === id)) })
                }} />
                {r.name}
              </label>
            ))}
          </fieldset>
          <fieldset className="check-list">
            <legend>影響班次</legend>
            {trips.map((t) => (
              <label key={t.id} className="radio">
                <input type="checkbox" checked={d.affected_trips.includes(t.id)} onChange={(e) => setD({ ...d, affected_trips: toggle(d.affected_trips, t.id, e.target.checked) })} />
                {tripName(snap, t.id, app.now)}
              </label>
            ))}
          </fieldset>
          <Field label="有效期限">
            {(id, dd) => (
              <select
                id={id}
                aria-describedby={dd}
                value={d.expires_at ? String(Math.round((new Date(d.expires_at).getTime() - app.now.getTime()) / 3600_000)) : 'none'}
                onChange={(e) => setD({ ...d, expires_at: e.target.value === 'none' ? null : new Date(app.now.getTime() + Number(e.target.value) * 3600_000).toISOString() })}
              >
                {[2, 6, 12, 24, 72].map((h) => (
                  <option key={h} value={h}>
                    {h} 小時後失效
                  </option>
                ))}
                <option value="none">不設期限</option>
              </select>
            )}
          </Field>
          {correcting && (
            <Field label="更正原因（會公開顯示）">{(id, dd) => <textarea id={id} aria-describedby={dd} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          )}
          {errors.length > 0 && (
            <ul className="field-err" role="alert">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="stack">
          <p className="small muted">以下是學生會看到的公告：</p>
          <AnnouncementCard
            a={{ id: 'preview', ...d, published_at: app.now.toISOString(), author_role: app.session?.label ?? '', status: 'published', corrects_id: correcting?.id ?? null, status_note: null }}
            now={app.now}
            routes={snap.routes}
          />
          {strong && (
            <label className="radio confirm-box">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              這是重大公告（取消或重要），內容已再次確認無誤。
            </label>
          )}
        </div>
      )}
    </Dialog>
  )
}

function Schedule({ c }: { c: Ctx }) {
  const { snap, app, data } = c
  const [edit, setEdit] = useState<ScheduledTrip | null>(null)
  const [creating, setCreating] = useState(false)
  const [preview, setPreview] = useState(false)
  const begin = (t: ScheduledTrip, create: boolean) => {
    setCreating(create)
    setPreview(false)
    setTimes(t.scheduled_arrivals.map(a => a.time ? fmtTime(a.time) : ''))
    setActive(t.active)
    setEdit(create ? {...t, id: crypto.randomUUID()} : t)
  }
  const [times, setTimes] = useState<string[]>([])
  const [active, setActive] = useState(true)
  const trips = snap.trips.filter((t) => t.service_date >= app.today)
  return (
    <div className="stack">
      <Panel title="路線與站點">
        {snap.routes.map((r) => (
          <div key={r.id} className="route-stops">
            <b>{r.name}</b>
            <Button size="sm" onClick={() => begin({id:'', route_id:r.id, direction:r.direction, service_date:app.today, label:'',
              active:true, scheduled_departure:'', scheduled_arrivals:snap.route_stops.filter(s => s.route_id === r.id)
                .sort((a,b) => a.stop_order - b.stop_order).map(s => ({stop_id:s.stop_id, time:''}))}, true)}>新增班次</Button>
            <span className="small muted">
              {' '}
              {snap.route_stops
                .filter((rs) => rs.route_id === r.id)
                .sort((a, b) => a.stop_order - b.stop_order)
                .map((rs) => stopName(snap, rs.stop_id))
                .join(' → ')}
            </span>
          </div>
        ))}
        <p className="small muted">新增路線與站點需要平台維護者在正式資料庫中建立；學生端會自動列出新的路線。</p>
      </Panel>
      <Panel title="班表">
        <ul className="plain-list">
          {trips.map((t) => (
            <li key={t.id} className="row-between">
              <span>
                {tripName(snap, t.id, app.now)}・{fmtTime(t.scheduled_departure)} 發車{t.active ? '' : '（已停用）'}
              </span>
              <Button
                size="sm"
                onClick={() => begin(t, false)}
              >
                編輯
              </Button>
              <Button size="sm" onClick={() => begin({...t, label:(t.label + '（副本）').slice(0,40)}, true)}>複製班次</Button>
            </li>
          ))}
        </ul>
      </Panel>
      {edit && (
        <Dialog
          open
          onClose={() => setEdit(null)}
          title={preview ? '確認班表變更' : creating ? '新增班次' : '編輯班次'}
          footer={
            <>
              <Button onClick={() => setEdit(null)}>取消</Button>
              <Button
                variant="primary"
                disabled={!edit.label.trim() || !edit.service_date || edit.service_date < app.today || !times.length || times.some((t, i) => !t || (i > 0 && t <= times[i - 1]))}
                onClick={async () => {
                  if (!preview) {setPreview(true); return}
                  const next: ScheduledTrip = { ...edit, active, scheduled_departure: taipeiAt(edit.service_date, times[0]), scheduled_arrivals: edit.scheduled_arrivals.map((a, i) => ({ ...a, time: taipeiAt(edit.service_date, times[i]) })) }
                  if (await data.run(() => creating ? app.adapter.admin().createTrip(next) : app.adapter.admin().saveTrip(next), '班表已更新')) setEdit(null)
                }}
              >
                {preview ? '確認儲存' : '預覽班表'}
              </Button>
            </>
          }
        >
          {preview ? <div className="stack"><b>{snap.routes.find(r => r.id === edit.route_id)?.name}・{edit.service_date}・{edit.label}・{active ? '排定' : '停用'}</b>
            <ol>{edit.scheduled_arrivals.map((a,i) => <li key={a.stop_id}>{stopName(snap,a.stop_id)} {times[i]}</li>)}</ol>
            <Button onClick={() => setPreview(false)}>返回修改</Button></div> : <>
          <p className="small muted">{snap.routes.find(r => r.id === edit.route_id)?.name}</p>
          <Field label="班次名稱">{id => <input id={id} maxLength={40} value={edit.label} onChange={e => setEdit({...edit, label:e.target.value})} />}</Field>
          {creating && <Field label="服務日期">{id => <input id={id} type="date" min={app.today} max={addDays(app.today, 7)} value={edit.service_date} onChange={e => setEdit({...edit, service_date:e.target.value})} />}</Field>}
          <p>儲存後表定發車時間：{times[0] || '待填'}（與第一站同步）。</p>
          {times.some((t, i) => !t || (i > 0 && t <= times[i - 1])) && <p role="alert">請填妥各站時間，後一站須晚於前一站。</p>}
          {edit.scheduled_arrivals.map((a, i) => (
            <Field key={a.stop_id} label={`${stopName(snap, a.stop_id)} 表定時間`}>
              {(id, d) => <input id={id} aria-describedby={d} type="time" value={times[i] ?? ''} onChange={(e) => setTimes((t) => t.map((x, j) => (j === i ? e.target.value : x)))} />}
            </Field>
          ))}
          <label className="radio">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            這個班次照常排定（取消勾選代表停用，不同於臨時取消）
          </label></>}
        </Dialog>
      )}
    </div>
  )
}

function Audit({ c }: { c: Ctx }) {
  const { L, app } = c
  const [date, setDate] = useState('')
  const [search, setSearch] = useState('')
  const logs = L.audit.filter(l => (!date || serviceDate(l.at) === date)
    && [l.actor_role, l.action, l.summary, l.target_id, tripName(c.snap, l.target_id, app.now)].join(' ').includes(search.trim()))
  if (!can(app.session?.role, 'view_audit')) return <EmptyState title="你沒有查看稽核紀錄的權限" />
  if (!L.audit.length) return <EmptyState title="尚無稽核紀錄" body="更新班次狀態、發布或更正公告、處理事件時都會留下紀錄。" />
  return (
    <Panel title="稽核紀錄">
      <label className="select">操作日期<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label className="select">班次、角色或操作類型<input type="search" value={search} onChange={e => setSearch(e.target.value)} /></label>
      {!logs.length && <p>沒有符合條件的操作紀錄。</p>}
      <ol className="mini-timeline">
        {logs.map((l) => (
          <li key={l.id}>
            <time dateTime={l.at}>{fmtDateTime(l.at, app.now)}</time> {l.summary}
            <span className="small muted">（{l.actor_role}）</span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}

function System({ c }: { c: Ctx }) {
  const { app, demo } = c
  const role = app.session?.role
  return (
    <div className="stack">
      <Panel title="資料模式">
        <ul className="plain-list">
          <li>目前模式：{app.adapter.mode === 'live' ? '正式資料模式' : '展示模式（所有資料皆為模擬）'}</li>
          <li>連線狀態：{app.connection.state === 'online' ? '正常' : app.connection.state === 'offline' ? `無法連線（${app.connection.error ?? ''}）` : '載入中'}</li>
          <li>最後成功更新：{fmtDateTime(app.connection.lastSyncAt, app.now)}</li>
          <li>目前角色：{role ? ROLE_LABEL[role] : '—'}</li>
        </ul>
        {demo && app.demo && (
          <Button
            size="sm"
            onClick={async () => {
              app.demo?.reset()
              await app.refresh(true)
              app.toast('展示資料已重設')
            }}
          >
            重設展示資料
          </Button>
        )}
      </Panel>
      <Panel title="回報限制">
        <ul className="plain-list">
          <li>同一人、同一班次、同一站點：{LIMITS.samePlaceCooldownMin} 分鐘內只計一次</li>
          <li>同一人每小時最多 {LIMITS.perHour} 則回報</li>
          <li>回報有效 {LIMITS.reportTtlMin} 分鐘；只在表定時間前 {LIMITS.windowBeforeMin} 分鐘到後 {LIMITS.windowAfterMin} 分鐘之間開放</li>
          <li>正式模式由資料庫函式強制執行，不依賴瀏覽器。</li>
        </ul>
      </Panel>
      <Panel title="資料保留">
        <p className="small">學生回報在正式資料庫保留 30 天後刪除原始紀錄，只保留彙整數量；稽核紀錄保留 1 年。（正式模式啟用後由排程執行。）</p>
      </Panel>
      {can(role, 'manage_staff') ? (
        <Panel title="授權帳號管理（平台維護者）">
          <p className="small">正式模式的管理帳號記錄在資料庫的 staff_members 資料表，只能由平台維護者以伺服器端權限新增或移除；瀏覽器無法自行取得管理權限。</p>
        </Panel>
      ) : (
        <Panel title="授權帳號管理">
          <p className="small muted">只有平台維護者可以管理授權帳號。</p>
        </Panel>
      )}
    </div>
  )
}
