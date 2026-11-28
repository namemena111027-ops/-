// Student reports: validation, duplicate handling, rate limiting and public aggregation.
// A report is a signal for staff to verify. It never changes the official trip status.
import type { ReportInput, ReportSummary, ReportType, ScheduledTrip, StudentReport } from '../types/domain'
import { fmtTime } from './time'

export const REPORT_TYPES: { value: ReportType; label: string; hint: string }[] = [
  { value: 'not_arrived', label: '車輛尚未抵達', hint: '已過表定時間，還沒看到校車' },
  { value: 'maybe_passed', label: '車輛疑似已通過', hint: '懷疑校車已經開過這個站' },
  { value: 'maybe_cancelled', label: '班次可能取消', hint: '聽說或看到可能停駛的訊息' },
  { value: 'stop_info_wrong', label: '站點資訊有誤', hint: '站名、時間或位置與實際不符' },
  { value: 'other', label: '其他問題', hint: '其他與這個班次有關的狀況' },
]

export const reportTypeLabel = (t: ReportType) => REPORT_TYPES.find((x) => x.value === t)?.label ?? t

export const LIMITS = {
  /** how long a report stays active */
  reportTtlMin: 45,
  /** reporting opens this long before the stop's scheduled time */
  windowBeforeMin: 30,
  /** and closes this long after it */
  windowAfterMin: 90,
  /** same person, same trip and stop: one report per this many minutes */
  samePlaceCooldownMin: 10,
  /** same person: at most this many reports per hour */
  perHour: 5,
}

export function stopTime(trip: ScheduledTrip, stopId: string): string | null {
  return trip.scheduled_arrivals.find((a) => a.stop_id === stopId)?.time ?? null
}

export function reportWindow(trip: ScheduledTrip, stopId: string): { opens: Date; closes: Date } | null {
  const t = stopTime(trip, stopId)
  if (!t) return null
  const ms = new Date(t).getTime()
  return { opens: new Date(ms - LIMITS.windowBeforeMin * 60000), closes: new Date(ms + LIMITS.windowAfterMin * 60000) }
}

export function validateReport(input: Partial<ReportInput>, trip: ScheduledTrip | undefined, now: Date): string | null {
  if (!input.route_id || !input.trip_id || !input.stop_id || !input.report_type) return '請先選擇路線、站點、班次與問題類型。'
  if (!REPORT_TYPES.some((t) => t.value === input.report_type)) return '問題類型不正確。'
  if (!trip || trip.id !== input.trip_id || trip.route_id !== input.route_id || !trip.active) return '找不到這個班次，請重新選擇。'
  const w = reportWindow(trip, input.stop_id)
  if (!w) return '這個班次不停靠所選的站點。'
  if (now < w.opens) return `這個站點的回報會在 ${fmtTime(w.opens.toISOString())} 開放（表定時間前 ${LIMITS.windowBeforeMin} 分鐘）。`
  if (now > w.closes) return '這個班次的回報時間已經結束。'
  return null
}

export interface DeviceHistoryItem {
  trip_id: string
  stop_id: string
  at: string
  report_id: string
}

/** Rate limiting for one reporter (device in demo mode, authenticated user id in live mode). */
export function checkRateLimit(
  history: DeviceHistoryItem[],
  input: Pick<ReportInput, 'trip_id' | 'stop_id'>,
  now: Date,
): { ok: true } | { ok: false; kind: 'duplicate'; report_id: string } | { ok: false; kind: 'rate_limited'; retry_after_min: number } {
  const t = now.getTime()
  const same = history
    .filter((h) => h.trip_id === input.trip_id && h.stop_id === input.stop_id)
    .find((h) => t - new Date(h.at).getTime() < LIMITS.samePlaceCooldownMin * 60000)
  if (same) return { ok: false, kind: 'duplicate', report_id: same.report_id }
  const lastHour = history.filter((h) => t - new Date(h.at).getTime() < 60 * 60000).sort((a, b) => a.at.localeCompare(b.at))
  if (lastHour.length >= LIMITS.perHour) {
    const oldest = new Date(lastHour[0].at).getTime()
    return { ok: false, kind: 'rate_limited', retry_after_min: Math.max(1, Math.ceil((oldest + 60 * 60000 - t) / 60000)) }
  }
  return { ok: true }
}

export const isReportActive = (r: StudentReport, now: Date) =>
  r.moderation_status !== 'dismissed' && new Date(r.expires_at).getTime() > now.getTime()

/** An existing active report the user can join instead of creating a near-identical one. */
export function findJoinable(reports: StudentReport[], input: Pick<ReportInput, 'trip_id' | 'stop_id' | 'report_type'>, now: Date) {
  return (
    reports
      .filter((r) => isReportActive(r, now) && r.trip_id === input.trip_id && r.stop_id === input.stop_id && r.report_type === input.report_type)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null
  )
}

export function summarize(reports: StudentReport[], now: Date): ReportSummary[] {
  return reports
    .filter((r) => isReportActive(r, now))
    .map((r) => ({ trip_id: r.trip_id, stop_id: r.stop_id, report_type: r.report_type, count: r.count, latest_at: r.created_at, report_id: r.id }))
    .sort((a, b) => b.latest_at.localeCompare(a.latest_at))
}

export function publicSummaryText(s: Pick<ReportSummary, 'report_type' | 'count'>): string {
  const what = {
    not_arrived: '尚未見到校車',
    maybe_passed: '校車疑似已通過',
    maybe_cancelled: '班次可能取消',
    stop_info_wrong: '站點資訊可能有誤',
    other: '其他狀況',
  }[s.report_type]
  return `近期收到 ${s.count} 人回報「${what}」，尚未經校方確認。`
}
