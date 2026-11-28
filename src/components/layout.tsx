import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useRoute } from '../app/router'
import { useApp } from '../app/AppState'
import { DEMO_LABEL } from '../config'
import { cx } from './ui'
import { IconBell, IconHistory, IconHome, IconInfo, IconRoute, IconShield } from './icons'

const NAV = [
  { to: '/', name: 'home', label: '首頁', Icon: IconHome },
  { to: '/routes', name: 'routes', label: '路線', Icon: IconRoute },
  { to: '/notices', name: 'notices', label: '通知', Icon: IconBell },
  { to: '/history', name: 'history', label: '歷史', Icon: IconHistory },
  { to: '/about', name: 'about', label: '關於', Icon: IconInfo },
]

const active = (routeName: string, nav: string) =>
  nav === routeName || (nav === 'routes' && (routeName === 'route' || routeName === 'stop'))

function Brand() {
  return (
    <Link to="/" className="brand" aria-label="校車等車 Campus Bus 首頁">
      <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M16 1.5c9.8 0 14.5 4.7 14.5 14.5S25.8 30.5 16 30.5 1.5 25.8 1.5 16 6.2 1.5 16 1.5Z" fill="var(--brand)" />
        <rect x="9" y="8" width="14" height="13" rx="3" fill="none" stroke="#fff" strokeWidth="2" />
        <path d="M9 15h14M12.5 24v-3M19.5 24v-3" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="brand-text">
        <b>校車等車</b>
        <small>Campus Bus</small>
      </span>
    </Link>
  )
}

export function DemoBanner() {
  const { adapter } = useApp()
  if (adapter.mode !== 'demo') return null
  return (
    <div className="demo-banner" role="note">
      <span className="demo-tag">DEMO</span>
      <span>{DEMO_LABEL}</span>
    </div>
  )
}

export function AppShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  const route = useRoute()
  const { toasts, dismissToast, adapter, connection } = useApp()
  const main = useRef<HTMLElement | null>(null)
  const first = useRef(true)

  // move focus to the new page's heading so screen readers and keyboards land in the right place
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const h = main.current?.querySelector<HTMLElement>('h1')
    if (h) {
      h.setAttribute('tabindex', '-1')
      h.focus({ preventScroll: true })
    }
    window.scrollTo({ top: 0 })
  }, [route.path])

  return (
    <div className={cx('app', adapter.mode === 'demo' && 'is-demo')}>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), main.current?.focus())}>
        跳到主要內容
      </a>
      <header className="topbar">
        <div className="topbar-inner">
          <Brand />
          <nav className="topnav" aria-label="主要導覽">
            {NAV.map((n) => (
              <Link key={n.to} to={n.to} className={cx('topnav-a', active(route.name, n.name) && 'on')} aria-current={active(route.name, n.name) ? 'page' : undefined}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="topbar-actions">
            {connection.state === 'offline' && <span className="conn-dot" title="目前無法連線">離線</span>}
            <span className={cx('mode-chip', adapter.mode === 'live' ? 'mode-live' : 'mode-demo')}>{adapter.mode === 'live' ? '正式資料' : '展示模式'}</span>
            <Link to="/admin" className={cx('admin-link', route.name === 'admin' && 'on')} aria-label="管理中心">
              <IconShield size={18} />
              <span>管理</span>
            </Link>
          </div>
        </div>
        <DemoBanner />
      </header>
      <main id="main" ref={main} tabIndex={-1} className={cx('main', wide && 'main-wide')}>
        <div className="page" key={route.path}>
          {children}
        </div>
      </main>
      <nav className="tabbar" aria-label="主要導覽">
        {NAV.map((n) => (
          <Link key={n.to} to={n.to} className={cx('tab', active(route.name, n.name) && 'on')} aria-current={active(route.name, n.name) ? 'page' : undefined}>
            <n.Icon size={22} />
            <span>{n.label}</span>
          </Link>
        ))}
      </nav>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={cx('toast', `toast-${t.tone}`)}>
            <span>{t.text}</span>
            <button type="button" className="toast-x" aria-label="關閉通知" onClick={() => dismissToast(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PageHeader({ title, eyebrow, children }: { title: string; eyebrow?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
      {children && <div className="page-lede">{children}</div>}
    </div>
  )
}
