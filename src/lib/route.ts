// Pure hash-route parsing (no React), so it can be unit-tested and reused.
export interface Match {
  name: string
  params: Record<string, string>
  query: URLSearchParams
  path: string
}

const TABLE: [string, string][] = [
  ['home', '/'],
  ['routes', '/routes'],
  ['route', '/routes/:id'],
  ['stop', '/stops/:id'],
  ['report', '/report'],
  ['notices', '/notices'],
  ['history', '/history'],
  ['about', '/about'],
  ['admin', '/admin'],
  ['admin', '/admin/:section'],
]

/** a malformed escape such as %E0 in a hand-typed URL must not crash the app */
const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function parseHash(hash: string): Match {
  const raw = hash.replace(/^#/, '') || '/'
  const [pathPart, qs = ''] = raw.split('?')
  const path = ('/' + pathPart.replace(/^\/+|\/+$/g, '')).replace(/\/+/g, '/')
  const segs = path.split('/').filter(Boolean)
  for (const [name, pattern] of TABLE) {
    const ps = pattern.split('/').filter(Boolean)
    if (ps.length !== segs.length) continue
    const params: Record<string, string> = {}
    if (ps.every((p, i) => (p.startsWith(':') ? ((params[p.slice(1)] = safeDecode(segs[i])), true) : p === segs[i]))) {
      return { name, params, query: new URLSearchParams(qs), path }
    }
  }
  return { name: 'not_found', params: {}, query: new URLSearchParams(qs), path }
}
