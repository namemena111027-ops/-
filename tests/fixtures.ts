// Shared builders for tests. Everything here is test data, not real 草屯線 information.
import type { ScheduledTrip, StudentReport, TripStatus } from '../src/types/domain'
import type { Connection } from '../src/lib/status'
import { taipeiAt } from '../src/lib/time'

export const DAY = '2026-11-28'
export const at = (hhmm: string, date = DAY) => new Date(taipeiAt(date, hhmm))

export function trip(over: Partial<ScheduledTrip> = {}, date = DAY): ScheduledTrip {
  return {
    id: `t-${date}`,
    route_id: 'r1',
    service_date: date,
    direction: '往學校',
    label: '測試班次',
    scheduled_departure: taipeiAt(date, '06:35'),
    scheduled_arrivals: [
      { stop_id: 's1', time: taipeiAt(date, '06:35') },
      { stop_id: 's2', time: taipeiAt(date, '06:50') },
      { stop_id: 's3', time: taipeiAt(date, '07:10') },
    ],
    active: true,
    ...over,
  }
}

export function status(over: Partial<TripStatus> = {}): TripStatus {
  return {
    trip_id: `t-${DAY}`,
    status: 'confirmed_on_time',
    source_type: 'school_confirmed',
    source_reference: '測試',
    confirmed_at: taipeiAt(DAY, '06:40'),
    valid_until: taipeiAt(DAY, '07:10'),
    updated_at: taipeiAt(DAY, '06:40'),
    explanation: null,
    new_eta: null,
    alternative: null,
    passed_stop_ids: [],
    ...over,
  }
}

export function report(over: Partial<StudentReport> = {}): StudentReport {
  return {
    id: 'r-1',
    trip_id: `t-${DAY}`,
    stop_id: 's2',
    report_type: 'not_arrived',
    created_at: taipeiAt(DAY, '06:55'),
    expires_at: taipeiAt(DAY, '07:40'),
    moderation_status: 'pending',
    public_summary: '',
    count: 1,
    ...over,
  }
}

export const online: Connection = { state: 'online', lastSyncAt: taipeiAt(DAY, '06:55'), error: null }
export const offline = (lastSyncAt: string | null): Connection => ({ state: 'offline', lastSyncAt, error: 'network' })

/** In-memory Web Storage for tests that need persistence. */
export class MemoryStorage {
  private m = new Map<string, string>()
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  keys() {
    return [...this.m.keys()]
  }
}

export function installStorage(): { local: MemoryStorage; session: MemoryStorage; restore: () => void } {
  const local = new MemoryStorage()
  const session = new MemoryStorage()
  const prev = {
    local: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
    session: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
  }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: local })
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: session })
  return {
    local,
    session,
    restore() {
      for (const [k, d] of [['localStorage', prev.local], ['sessionStorage', prev.session]] as const) {
        if (d) Object.defineProperty(globalThis, k, d)
        else delete (globalThis as Record<string, unknown>)[k]
      }
    },
  }
}
