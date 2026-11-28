// DEMO DATA ONLY. Every stop name, time and event here is fictional and exists to show how the product
// behaves. None of it describes the real 草屯線 service. The UI labels all of it as simulated.
import type {
  Announcement,
  Incident,
  Route,
  RouteStop,
  ScheduledTrip,
  Stop,
  StudentReport,
  TripStatus,
} from '../../types/domain'
import { addDays, taipeiAt } from '../../lib/time'
import { LIMITS } from '../../lib/reports'

const T0 = '2026-11-01T00:00:00+08:00'

export const DEMO_ROUTES: Route[] = [
  {
    id: 'demo-am',
    name: '草屯線・上學（示範）',
    code: null,
    description: '以草屯線通勤情境製作的示範路線。站名與時間都是虛構的，正式班表尚未取得。',
    direction: '示範站 A → 學校',
    active: true,
    created_at: T0,
    updated_at: T0,
  },
  {
    id: 'demo-pm',
    name: '草屯線・放學（示範）',
    code: null,
    description: '放學方向的示範路線。站名與時間都是虛構的。',
    direction: '學校 → 示範站 A',
    active: true,
    created_at: T0,
    updated_at: T0,
  },
]

export const DEMO_STOPS: Stop[] = [
  { id: 'stop-a', name: '示範站 A', description: '虛構站點（起點）', active: true },
  { id: 'stop-b', name: '示範站 B', description: '虛構站點', active: true },
  { id: 'stop-c', name: '示範站 C', description: '虛構站點', active: true },
  { id: 'stop-d', name: '示範站 D', description: '虛構站點', active: true },
  { id: 'stop-school', name: '學校（示範）', description: '虛構終點', active: true },
]

const AM: [string, string][] = [
  ['stop-a', '06:35'],
  ['stop-b', '06:45'],
  ['stop-c', '06:55'],
  ['stop-d', '07:05'],
  ['stop-school', '07:25'],
]
const PM: [string, string][] = [
  ['stop-school', '16:40'],
  ['stop-d', '17:00'],
  ['stop-c', '17:10'],
  ['stop-b', '17:20'],
  ['stop-a', '17:30'],
]

export const DEMO_ROUTE_STOPS: RouteStop[] = [
  ...AM.map(([stop_id], i) => ({ route_id: 'demo-am', stop_id, stop_order: i + 1 })),
  ...PM.map(([stop_id], i) => ({ route_id: 'demo-pm', stop_id, stop_order: i + 1 })),
]

export type TripOverride = Partial<Pick<ScheduledTrip, 'active' | 'scheduled_arrivals' | 'scheduled_departure' | 'label'>>

export function demoTrips(today: string, overrides: Record<string, TripOverride>): ScheduledTrip[] {
  const out: ScheduledTrip[] = []
  for (const date of [addDays(today, -1), today, addDays(today, 1)]) {
    for (const [route, plan, label] of [
      ['demo-am', AM, '上學班次'],
      ['demo-pm', PM, '放學班次'],
    ] as const) {
      const id = `${route}-${date}`
      const t: ScheduledTrip = {
        id,
        route_id: route,
        service_date: date,
        direction: route === 'demo-am' ? '往學校' : '往示範站 A',
        label,
        scheduled_departure: taipeiAt(date, plan[0][1]),
        scheduled_arrivals: plan.map(([stop_id, hhmm]) => ({ stop_id, time: taipeiAt(date, hhmm) })),
        active: true,
      }
      out.push({ ...t, ...(overrides[id] ?? {}) })
    }
  }
  return out
}

export type ScenarioKey =
  | 'unconfirmed'
  | 'reports'
  | 'delayed'
  | 'cancelled'
  | 'on_time'
  | 'stale'
  | 'correction'
  | 'offline'
  | 'evening'
  | 'realtime'

export const SCENARIOS: { key: ScenarioKey; label: string; clock: string | null; note: string }[] = [
  { key: 'unconfirmed', label: '等了很久，沒有資料', clock: '06:58', note: '沒有任何確認資訊時的畫面' },
  { key: 'reports', label: '多位學生回報未見車', clock: '06:58', note: '回報只提醒校方查證，不會變成正式車況' },
  { key: 'delayed', label: '校方確認延誤', clock: '07:00', note: '沒有可靠的到站時間時，不顯示預估' },
  { key: 'cancelled', label: '校方確認取消', clock: '06:50', note: '顯示已確認的替代安排與安全提醒' },
  { key: 'on_time', label: '已確認按表定行駛', clock: '06:50', note: '只有在有效時間內的確認才顯示正常' },
  { key: 'stale', label: '資料已過期', clock: '07:20', note: '過了有效期限的確認不再當成現況' },
  { key: 'correction', label: '公告發布錯誤後更正', clock: '07:02', note: '錯誤的公告標示為已更正，不再有效' },
  { key: 'offline', label: '網路突然中斷', clock: '06:58', note: '顯示最後一次資料與時間，標示可能過期' },
  { key: 'evening', label: '晚上查看隔天班次', clock: '21:30', note: '隔天的表定時間不是今晚的即時車況' },
  { key: 'realtime', label: '使用現在的實際時間', clock: null, note: '依你現在的時間顯示示範班次' },
]

export interface ScenarioData {
  statuses: TripStatus[]
  reports: StudentReport[]
  incidents: Incident[]
  announcements: Announcement[]
  offline: boolean
}

export function scenarioData(key: ScenarioKey, today: string): ScenarioData {
  const am = `demo-am-${today}`
  const at = (hhmm: string) => taipeiAt(today, hhmm)
  const plus = (hhmm: string, min: number) => new Date(new Date(at(hhmm)).getTime() + min * 60000).toISOString()
  const status = (s: Partial<TripStatus>): TripStatus => ({
    trip_id: am,
    status: 'unknown',
    source_type: 'school_confirmed',
    source_reference: '示範：學校交通車承辦人（模擬）',
    confirmed_at: null,
    valid_until: null,
    updated_at: s.confirmed_at ?? at('06:00'),
    explanation: null,
    new_eta: null,
    alternative: null,
    passed_stop_ids: [],
    ...s,
  })
  const report = (id: string, stop: string, type: StudentReport['report_type'], hhmm: string, count: number): StudentReport => ({
    id,
    trip_id: am,
    stop_id: stop,
    report_type: type,
    created_at: at(hhmm),
    expires_at: plus(hhmm, LIMITS.reportTtlMin),
    moderation_status: 'pending',
    public_summary: '',
    count,
  })
  const ann = (a: Partial<Announcement>): Announcement => ({
    id: 'a',
    title: '',
    content: '',
    kind: 'general',
    severity: 'info',
    affected_routes: ['demo-am'],
    affected_trips: [am],
    published_at: at('06:50'),
    expires_at: plus('06:50', 180),
    author_role: '校方管理人員（示範）',
    status: 'published',
    corrects_id: null,
    status_note: null,
    ...a,
  })
  const base: ScenarioData = { statuses: [], reports: [], incidents: [], announcements: [], offline: false }
  switch (key) {
    case 'reports':
      return {
        ...base,
        reports: [report('r-c-1', 'stop-c', 'not_arrived', '06:56', 4), report('r-b-1', 'stop-b', 'maybe_passed', '06:50', 1)],
        incidents: [
          { id: 'inc-1', trip_id: am, stop_id: 'stop-c', state: 'open', created_at: at('06:56'), updated_at: at('06:57'), notes: [] },
        ],
      }
    case 'delayed':
      return {
        ...base,
        statuses: [
          status({
            status: 'confirmed_delayed',
            confirmed_at: at('06:59'),
            valid_until: plus('06:59', 30),
            explanation: '示範：車輛在途中受到交通管制影響（模擬內容）。',
          }),
        ],
        announcements: [
          ann({
            id: 'ann-delay',
            title: '上學班次延誤（模擬公告）',
            content: '示範：今天上學班次延誤，新的到站時間確認後會再更新。請在站點安全處等候。',
            kind: 'delay',
            severity: 'warning',
            published_at: at('06:59'),
          }),
        ],
      }
    case 'cancelled':
      return {
        ...base,
        statuses: [
          status({
            status: 'confirmed_cancelled',
            confirmed_at: at('06:45'),
            valid_until: plus('06:45', 120),
            explanation: '示範：車輛故障，本班次停駛（模擬內容）。',
            alternative: '示範：學校安排替代車輛 07:15 從示範站 C 出發，請在站牌等候老師點名（模擬內容）。',
          }),
        ],
        announcements: [
          ann({
            id: 'ann-cancel',
            title: '上學班次取消與替代安排（模擬公告）',
            content: '示範：本班次停駛。替代車輛 07:15 從示範站 C 出發。若無法前往，請聯絡學校，不要搭乘陌生人的車輛。',
            kind: 'cancellation',
            severity: 'critical',
            published_at: at('06:46'),
          }),
        ],
      }
    case 'on_time':
      return {
        ...base,
        statuses: [status({ status: 'confirmed_on_time', confirmed_at: at('06:42'), valid_until: plus('06:42', 30), passed_stop_ids: ['stop-a'] })],
      }
    case 'stale':
      return {
        ...base,
        statuses: [status({ status: 'confirmed_on_time', confirmed_at: at('06:40'), valid_until: at('07:00') })],
      }
    case 'correction':
      return {
        ...base,
        statuses: [status({ status: 'confirmed_delayed', confirmed_at: at('06:58'), valid_until: plus('06:58', 30) })],
        announcements: [
          ann({
            id: 'ann-wrong',
            title: '上學班次延誤約 30 分鐘（模擬公告）',
            content: '示範：今天上學班次延誤約 30 分鐘。',
            kind: 'delay',
            severity: 'warning',
            published_at: at('06:55'),
            status: 'corrected',
            status_note: '延誤時間尚未確認，已更正。',
          }),
          ann({
            id: 'ann-fix',
            title: '更正：延誤時間尚未確認（模擬公告）',
            content: '示範：先前公告的「約 30 分鐘」並未經確認。延誤屬實，新的到站時間確認後再公告。',
            kind: 'correction',
            severity: 'warning',
            published_at: at('07:00'),
            corrects_id: 'ann-wrong',
          }),
        ],
      }
    case 'offline':
      return { ...base, offline: true }
    default:
      return base
  }
}
