import type { DataMode } from './types/domain'

const env: Partial<ImportMetaEnv> = (import.meta as { env?: ImportMetaEnv }).env ?? {}

export const SUPABASE_URL = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
/** Publishable (client-safe) key only. Secret / service-role keys must never reach the browser. */
export const SUPABASE_PUBLISHABLE_KEY = env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''

export const LIVE_CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY)

/**
 * Live mode requires an explicit opt-in *and* a configured backend. Without both the app runs in demo
 * mode and says so on every page. Live mode never falls back to demo data.
 */
export const DATA_MODE: DataMode = LIVE_CONFIGURED && env.VITE_DATA_MODE === 'live' ? 'live' : 'demo'

export const POLL_MS = DATA_MODE === 'live' ? 30_000 : 15_000

export const DEMO_LABEL = '展示模式｜所有車況與站點資料均為模擬，不代表真實校車資訊。'
