import { DATA_MODE, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config'
import { DemoAdapter } from './adapters/demo'
import { LiveAdapter } from './adapters/live'
import type { DataAdapter } from './adapters/types'

export function createAdapter(): DataAdapter {
  return DATA_MODE === 'live' ? new LiveAdapter(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : new DemoAdapter()
}

export { DemoAdapter, LiveAdapter }
export type { DataAdapter }
