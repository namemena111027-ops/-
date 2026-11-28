// Hash-based routing: GitHub Pages serves one index.html, so deep links like
// .../school-bus-waiting/#/routes/demo-am keep working after a refresh.
import { useSyncExternalStore, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { parseHash, type Match } from '../lib/route'

export { parseHash, type Match }

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute(): Match {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => '')
  return parseHash(hash)
}

export function navigate(to: string, opts: { replace?: boolean } = {}) {
  const url = `#${to}`
  if (opts.replace) window.history.replaceState(null, '', url)
  else window.location.hash = to
  if (opts.replace) window.dispatchEvent(new HashChangeEvent('hashchange'))
}

export function Link({ to, children, ...rest }: { to: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a href={`#${to}`} {...rest}>
      {children}
    </a>
  )
}
