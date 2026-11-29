import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Snapshot } from '../types/domain'
import type { DataAdapter, Session } from '../data/adapters/types'
import { DemoAdapter } from '../data/adapters/demo'
import type { Connection } from '../lib/status'
import { serviceDate } from '../lib/time'
import { readJSON, writeJSON } from '../lib/storage'
import { POLL_MS } from '../config'

export interface Prefs {
  routeId: string | null
  stopId: string | null
  readNotices: string[]
}

export interface Toast {
  id: number
  text: string
  tone: 'info' | 'success' | 'warning' | 'error'
}

interface AppStateValue {
  adapter: DataAdapter
  demo: DemoAdapter | null
  snapshot: Snapshot | null
  connection: Connection
  now: Date
  today: string
  /** `fresh`: after a write, never reuse a request that started before it */
  refresh: (fresh?: boolean) => Promise<Snapshot | null>
  session: Session | null
  setSession: (s: Session | null) => void
  prefs: Prefs
  setPrefs: (p: Partial<Prefs>) => void
  toasts: Toast[]
  toast: (text: string, tone?: Toast['tone']) => void
  dismissToast: (id: number) => void
}

const Ctx = createContext<AppStateValue | null>(null)
const PREFS = 'cbw-prefs'

export function AppStateProvider({ adapter, children }: { adapter: DataAdapter; children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [connection, setConnection] = useState<Connection>({ state: 'loading', lastSyncAt: null, error: null })
  const [now, setNow] = useState(() => adapter.now())
  const [session, setSession] = useState<Session | null>(null)
  const [prefs, setPrefsState] = useState<Prefs>(() => ({ routeId: null, stopId: null, readNotices: [], ...readJSON<Partial<Prefs>>(PREFS, {}) }))
  const [toasts, setToasts] = useState<Toast[]>([])
  const inflight = useRef<Promise<Snapshot | null> | null>(null)
  const toastSeq = useRef(0)

  const refresh = useCallback((fresh = false): Promise<Snapshot | null> => {
    const pending = inflight.current
    if (pending) return fresh ? pending.then(() => refresh(true)) : pending
    const p = (async () => {
      try {
        const s = await adapter.getSnapshot()
        setSnapshot(s)
        setConnection({ state: 'online', lastSyncAt: s.fetched_at, error: null })
        return s
      } catch (e) {
        // keep the last good snapshot, but mark it as possibly outdated
        setConnection((c) => ({ state: 'offline', lastSyncAt: c.lastSyncAt, error: (e as Error).message }))
        return null
      } finally {
        setNow(adapter.now())
        inflight.current = null
      }
    })()
    inflight.current = p
    return p
  }, [adapter])

  useEffect(() => {
    void refresh()
    void adapter.getSession().then(setSession).catch(() => setSession(null))
    const tick = window.setInterval(() => setNow(adapter.now()), 10_000)
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, POLL_MS)
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    const onOnline = () => void refresh()
    const onOffline = () => setConnection((c) => ({ ...c, state: 'offline', error: '裝置目前沒有網路連線' }))
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.clearInterval(tick)
      window.clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [adapter, refresh])

  const setPrefs = useCallback((p: Partial<Prefs>) => {
    setPrefsState((old) => {
      const next = { ...old, ...p }
      writeJSON(PREFS, next)
      return next
    })
  }, [])

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const toast = useCallback(
    (text: string, tone: Toast['tone'] = 'info') => {
      const id = ++toastSeq.current
      setToasts((t) => [...t.slice(-2), { id, text, tone }])
      window.setTimeout(() => dismissToast(id), 5200)
    },
    [dismissToast],
  )

  const value = useMemo<AppStateValue>(
    () => ({
      adapter,
      demo: adapter instanceof DemoAdapter ? adapter : null,
      snapshot,
      connection,
      now,
      today: serviceDate(now),
      refresh,
      session,
      setSession,
      prefs,
      setPrefs,
      toasts,
      toast,
      dismissToast,
    }),
    [adapter, snapshot, connection, now, refresh, session, prefs, setPrefs, toasts, toast, dismissToast],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppStateValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}
