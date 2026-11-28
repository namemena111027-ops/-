// Browser storage can be missing, full or blocked (private mode). Every access is guarded and the app
// works without it. Only per-device conveniences and the demo's simulated data live here.
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function store(kind: 'local' | 'session'): Store | null {
  try {
    const s = kind === 'local' ? globalThis.localStorage : globalThis.sessionStorage
    return s ?? null
  } catch {
    return null
  }
}

export function readJSON<T>(key: string, fallback: T, kind: 'local' | 'session' = 'local'): T {
  try {
    const raw = store(kind)?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown, kind: 'local' | 'session' = 'local'): void {
  try {
    store(kind)?.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable: keep working in memory */
  }
}

export function remove(key: string, kind: 'local' | 'session' = 'local'): void {
  try {
    store(kind)?.removeItem(key)
  } catch {
    /* ignore */
  }
}
