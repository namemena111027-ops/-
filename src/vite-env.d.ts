interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  /** 'live' only when a real, verified data source is configured; anything else means demo */
  readonly VITE_DATA_MODE?: string
  readonly BASE_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}

// stylesheets are imported for their side effects and bundled by Vite
declare module '*.css' {}
