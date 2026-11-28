// All service dates and clock times are in Asia/Taipei (UTC+8, no daylight saving).
export const TZ = 'Asia/Taipei'

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const hm = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const md = new Intl.DateTimeFormat('zh-TW', { timeZone: TZ, month: 'numeric', day: 'numeric', weekday: 'short' })

/** Service date (YYYY-MM-DD) of an instant, in Taipei time. */
export function serviceDate(at: Date | string): string {
  return ymd.format(typeof at === 'string' ? new Date(at) : at)
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** ISO timestamp for a Taipei wall-clock time on a service date. */
export function taipeiAt(date: string, hhmm: string): string {
  return `${date}T${hhmm}:00+08:00`
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '—' : hm.format(d)
}

export function dayLabel(date: string, now: Date): string {
  const today = serviceDate(now)
  if (date === today) return '今天'
  if (date === addDays(today, 1)) return '明天'
  if (date === addDays(today, -1)) return '昨天'
  return md.format(new Date(`${date}T12:00:00+08:00`))
}

export function fmtDateTime(iso: string | null | undefined, now: Date): string {
  if (!iso) return '—'
  return `${dayLabel(serviceDate(iso), now)} ${fmtTime(iso)}`
}

export function minutesBetween(a: string | Date, b: string | Date): number {
  return (new Date(b).getTime() - new Date(a).getTime()) / 60000
}

export function relative(iso: string | null | undefined, now: Date): string {
  if (!iso) return '沒有紀錄'
  const m = Math.round(minutesBetween(iso, now))
  if (m < 1 && m > -1) return '剛剛'
  if (m < 0) return `${fmtDateTime(iso, now)}`
  if (m < 60) return `${m} 分鐘前`
  if (m < 60 * 24) return `${Math.floor(m / 60)} 小時前`
  return fmtDateTime(iso, now)
}

export function isValidIso(s: string | null | undefined): boolean {
  return !!s && !Number.isNaN(new Date(s).getTime())
}
