// What the student sees is derived here, in one place, from (trip, official status, clock, connection).
// Rules that must never be broken:
//  1. No data -> "unconfirmed", never "normal". Absence of reports is not evidence of anything.
//  2. Only official sources (school confirmation, authorised GPS) can produce on-time / delayed / cancelled.
//  3. Expired official data is shown as expired, never as current.
//  4. A network failure is shown as a connection problem, never as "bus not coming".
import type { ScheduledTrip, SourceType, TripStatus, TripStatusValue } from '../types/domain'
import { dayLabel, fmtDateTime, fmtTime } from './time'

export type DisplayKind =
  | 'unconfirmed'
  | 'on_time'
  | 'delayed'
  | 'cancelled'
  | 'stale'
  | 'offline'
  | 'completed'
  | 'no_service'
  | 'upcoming'

export interface Connection {
  state: 'loading' | 'online' | 'offline'
  lastSyncAt: string | null
  error: string | null
}

export interface DisplayState {
  kind: DisplayKind
  /** short text label used together with the icon; colour is never the only signal */
  badge: string
  title: string
  detail: string
  official: boolean
  sourceLabel: string
  updatedAt: string | null
  validUntil: string | null
  eta: string | null
  etaNote: string | null
  alternative: string | null
  explanation: string | null
  lastKnown: DisplayState | null
}

export const OFFICIAL_SOURCES: SourceType[] = ['school_confirmed', 'gps']
export const TRIP_END_GRACE_MIN = 20

export function isOfficial(s: TripStatus | null | undefined): s is TripStatus {
  return !!s && OFFICIAL_SOURCES.includes(s.source_type)
}

export function sourceLabel(src: SourceType | null | undefined): string {
  switch (src) {
    case 'school_confirmed':
      return '校方確認'
    case 'gps':
      return '授權定位資料'
    case 'student_report':
      return '學生回報（未經確認）'
    case 'system':
      return '系統'
    default:
      return '尚無資料來源'
  }
}

export function statusLabel(v: TripStatusValue): string {
  return {
    unknown: '未知',
    scheduled: '表定（尚未確認）',
    confirmed_on_time: '已確認按表定行駛',
    confirmed_delayed: '已確認延誤',
    confirmed_cancelled: '已確認取消',
    completed: '已完成',
    stale: '已過期',
  }[v]
}

export function tripWindow(trip: ScheduledTrip): { start: string; end: string } {
  const times = trip.scheduled_arrivals.map((a) => new Date(a.time).getTime())
  const last = Math.max(new Date(trip.scheduled_departure).getTime(), ...times)
  return { start: trip.scheduled_departure, end: new Date(last + TRIP_END_GRACE_MIN * 60000).toISOString() }
}

/** An official source confirmed the bus passed this stop. A student report never counts. */
export function stopPassed(status: TripStatus | null | undefined, stopId: string): boolean {
  return isOfficial(status) && status.passed_stop_ids.includes(stopId)
}

interface Input {
  trip: ScheduledTrip | null
  status: TripStatus | null
  now: Date
  connection: Connection
  today: string
}

const blank = (kind: DisplayKind, badge: string, title: string, detail: string): DisplayState => ({
  kind,
  badge,
  title,
  detail,
  official: false,
  sourceLabel: sourceLabel('none'),
  updatedAt: null,
  validUntil: null,
  eta: null,
  etaNote: null,
  alternative: null,
  explanation: null,
  lastKnown: null,
})

export function deriveDisplay(input: Input): DisplayState {
  const { trip, status, now, connection, today } = input
  if (connection.state === 'offline') {
    const last = connection.lastSyncAt ? deriveDisplay({ ...input, connection: { ...connection, state: 'online' } }) : null
    const d = blank(
      'offline',
      '連線中斷',
      '暫時無法取得最新資訊',
      connection.lastSyncAt
        ? `最後一次成功更新是 ${fmtDateTime(connection.lastSyncAt, now)}。下方是當時的資料，可能已經過期，請勿依此判斷校車現在的位置。`
        : '目前沒有任何可用的資料。這是網路或系統的問題，不代表校車沒有來。',
    )
    d.sourceLabel = '無法連線'
    d.lastKnown = last
    d.updatedAt = connection.lastSyncAt
    return d
  }
  if (!trip) {
    return blank('no_service', '無班次', '這一天沒有排定的班次', '若你認為今天應該有車，請聯絡校方確認，不要只依這個畫面判斷。')
  }
  if (trip.service_date > today) {
    return blank(
      'upcoming',
      '表定',
      '尚無即時車況',
      `這是${dayLabel(trip.service_date, now)}的表定班次（${fmtTime(trip.scheduled_departure)} 發車）。表定時間不代表實際車況。`,
    )
  }
  const ended = now.getTime() > new Date(tripWindow(trip).end).getTime()
  if (!isOfficial(status) || status.status === 'unknown' || status.status === 'scheduled') {
    return blank(
      'unconfirmed',
      '尚未確認',
      '車況尚未確認',
      ended ? '這個班次的表定時間已過，仍沒有校方確認的資訊。' : '目前沒有校方確認的最新資訊。沒有人回報，也不代表一切正常。',
    )
  }
  const withSource = (d: DisplayState): DisplayState => ({
    ...d,
    official: true,
    sourceLabel: sourceLabel(status.source_type),
    updatedAt: status.confirmed_at ?? status.updated_at,
    validUntil: status.valid_until,
    explanation: status.explanation,
  })
  const expired = status.status === 'stale' || (!!status.valid_until && now.getTime() > new Date(status.valid_until).getTime())
  if (expired) {
    const previous = status.status === 'stale' ? null : deriveDisplay({ ...input, status: { ...status, valid_until: null } })
    const d = withSource(
      blank(
        'stale',
        '已過期',
        '目前資訊已過期',
        '最後一次更新已超過資料有效期限，請勿依此判斷車輛現在的位置。',
      ),
    )
    d.lastKnown = previous
    return d
  }
  switch (status.status) {
    case 'confirmed_on_time':
      return withSource(blank('on_time', '按表定', '目前已確認按原定班次行駛', '這是校方或授權來源在有效時間內的確認。'))
    case 'confirmed_delayed': {
      const d = withSource(blank('delayed', '延誤', '校車已確認延誤', ''))
      d.eta = status.new_eta
      d.etaNote = status.new_eta ? `新的預估到站時間 ${fmtTime(status.new_eta)}` : '新的到站時間尚未確認'
      d.detail = d.etaNote
      return d
    }
    case 'confirmed_cancelled': {
      const d = withSource(blank('cancelled', '取消', '本班次已取消', ''))
      d.alternative = status.alternative
      d.detail = status.alternative
        ? '校方已確認替代安排，請依下方說明行動。'
        : '替代安排尚未確認。請留在安全、有人的地方，聯絡學校或家長；不要搭乘陌生人的車輛。'
      return d
    }
    case 'completed':
      return withSource(blank('completed', '已完成', '本班次已完成', '校方已確認本班次行駛完畢。'))
    default:
      return blank('unconfirmed', '尚未確認', '車況尚未確認', '目前沒有校方確認的最新資訊。')
  }
}

/** Pick the trip that matters right now for a route: an in-progress or next trip today, otherwise the next service day's first trip. */
export function pickRelevantTrip(trips: ScheduledTrip[], routeId: string, now: Date, today: string): ScheduledTrip | null {
  const mine = trips
    .filter((t) => t.route_id === routeId && t.active)
    .sort((a, b) => a.scheduled_departure.localeCompare(b.scheduled_departure))
  const t = now.getTime()
  const todays = mine.filter((x) => x.service_date === today)
  const current = todays.find((x) => new Date(tripWindow(x).end).getTime() >= t)
  if (current) return current
  const future = mine.find((x) => x.service_date > today)
  if (future) return future
  return todays.length ? todays[todays.length - 1] : null
}
