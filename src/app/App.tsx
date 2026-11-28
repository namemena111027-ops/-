import { useMemo } from 'react'
import { AppStateProvider } from './AppState'
import { useRoute } from './router'
import { AppShell } from '../components/layout'
import { EmptyState, LinkButton } from '../components/ui'
import { createAdapter } from '../data'
import type { DataAdapter } from '../data/adapters/types'
import { HomePage } from '../pages/HomePage'
import { RouteDetailPage, RoutesPage, StopDetailPage } from '../pages/RoutesPage'
import { ReportPage } from '../features/reports/ReportFlow'
import { NotificationsPage } from '../pages/NotificationsPage'
import { HistoryPage } from '../pages/HistoryPage'
import { AboutPage } from '../pages/AboutPage'
import { AdminPage } from '../pages/admin/AdminPage'

function Pages() {
  const r = useRoute()
  switch (r.name) {
    case 'home':
      return <HomePage />
    case 'routes':
      return <RoutesPage />
    case 'route':
      return <RouteDetailPage id={r.params.id} />
    case 'stop':
      return <StopDetailPage id={r.params.id} routeHint={r.query.get('route')} />
    case 'report':
      return <ReportPage />
    case 'notices':
      return <NotificationsPage />
    case 'history':
      return <HistoryPage />
    case 'about':
      return <AboutPage />
    case 'admin':
      return <AdminPage section={r.params.section} />
    default:
      return (
        <>
          <h1 className="sr-only">找不到頁面</h1>
          <EmptyState title="找不到這個頁面" body="網址可能已經變更。" action={<LinkButton href="#/">回到首頁</LinkButton>} />
        </>
      )
  }
}

function Shell() {
  const r = useRoute()
  return (
    <AppShell wide={r.name === 'admin'}>
      <Pages />
    </AppShell>
  )
}

export function App({ adapter }: { adapter?: DataAdapter }) {
  const a = useMemo(() => adapter ?? createAdapter(), [adapter])
  return (
    <AppStateProvider adapter={a}>
      <Shell />
    </AppStateProvider>
  )
}
