import { useState } from 'react'
import { useApp } from '../app/AppState'
import { PageHeader } from '../components/layout'
import { AnnouncementCard, ReportSummaryCard } from '../components/cards'
import { Button, EmptyState, ErrorState, LoadingState, Segmented, Surface } from '../components/ui'
import { IconInfo } from '../components/icons'
import { announcementView } from '../lib/announcements'
import { fmtDateTime } from '../lib/time'

type Filter = 'all' | 'official' | 'reports' | 'system'

export function NotificationsPage() {
  const { snapshot, connection, refresh, now, prefs, setPrefs } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const unread = snapshot ? snapshot.announcements.filter((a) => !prefs.readNotices.includes(a.id)).map((a) => a.id) : []
  const [routeId, setRouteId] = useState('')
  const [tripId, setTripId] = useState('')
  const [severity, setSeverity] = useState('')
  const [scope, setScope] = useState('all')
  if (!snapshot) return connection.state === 'offline' ? <ErrorState title="暫時無法取得通知" onRetry={() => void refresh()} /> : <LoadingState />
  const official = snapshot.announcements.filter(a => (!routeId || a.affected_routes.includes(routeId)) && (!tripId || a.affected_trips.includes(tripId)) && (!severity || a.severity === severity)).sort((a, b) => {
    const rank = (x: typeof a) => (announcementView(x, now) === 'active' ? 0 : 1)
    return rank(a) - rank(b) || Number(b.severity === 'critical') - Number(a.severity === 'critical') || (b.published_at ?? '').localeCompare(a.published_at ?? '')
  })
  const myRoute = prefs.routeId ?? snapshot.routes[0]?.id
  const reports = snapshot.report_summaries.filter(s => scope === 'all' || snapshot.trips.some(t => t.id === s.trip_id && t.route_id === myRoute))
  const filterLabels = [snapshot.routes.find(r => r.id === routeId)?.name,
    snapshot.trips.find(t => t.id === tripId)?.label,
    severity === 'critical' ? '重大' : severity === 'warning' ? '提醒' : severity === 'info' ? '一般' : ''].filter(Boolean)
  const resetFilters = () => { setRouteId(''); setTripId(''); setSeverity('') }
  const show = (f: Filter) => filter === 'all' || filter === f
  return (
    <>
      <PageHeader title="通知" eyebrow="Notifications">
        校方正式公告、學生回報摘要與系統通知分開顯示。站內通知不會在背景推播到你的手機。
      </PageHeader>
      <Segmented
        label="通知類型"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: '全部' },
          { value: 'official', label: '校方公告' },
          { value: 'reports', label: '學生回報' },
          { value: 'system', label: '系統' },
        ]}
      />
      <div className="stack notice-stack">
        {show('official') && (
          <section className="stack" aria-labelledby="n-off">
            <h2 id="n-off" className="section-title">
              校方正式公告
            </h2>
            <details><summary>篩選公告{filterLabels.length ? '・' + filterLabels.join('、') : ''}</summary>
              <label className="select">影響路線<select value={routeId} onChange={e => {setRouteId(e.target.value); setTripId('')}}><option value="">全部路線</option>{snapshot.routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
              <label className="select">指定班次<select value={tripId} onChange={e => setTripId(e.target.value)}><option value="">全部班次</option>{snapshot.trips.filter(t => !routeId || t.route_id === routeId).map(t => <option key={t.id} value={t.id}>{t.service_date} {t.label}</option>)}</select></label>
              <label className="select">重要程度<select value={severity} onChange={e => setSeverity(e.target.value)}><option value="">全部程度</option><option value="critical">重大</option><option value="warning">提醒</option><option value="info">一般</option></select></label>
            </details>
            {filterLabels.length > 0 && <div className="btn-row">
              <span className="small" role="status">符合條件的公告共 {official.length} 則</span>
              <Button size="sm" onClick={resetFilters}>清除公告篩選</Button>
            </div>}
            {official.length ? (
              official.map((a) => (
                <div key={a.id} className="unread-wrap">
                  {unread.includes(a.id) && <span className="unread">新</span>}
                  <AnnouncementCard a={a} now={now} routes={snapshot.routes} all={snapshot.announcements} onRead={unread.includes(a.id) ? () => setPrefs({ readNotices: [...prefs.readNotices, a.id] }) : undefined} />
                </div>
              ))
            ) : (
              <EmptyState title={filterLabels.length ? '沒有符合這組條件的公告' : '目前沒有校方公告'} />
            )}
          </section>
        )}
        {show('reports') && (
          <section className="stack" aria-labelledby="n-rep">
            <h2 id="n-rep" className="section-title">
              學生回報摘要（未經確認）
            </h2>
            <Segmented label="回報路線" value={scope} onChange={setScope} options={[{value:'all', label:'全部路線'}, {value:'mine', label:'我的路線'}]} />
            {reports.length ? (
              reports.map((s) => <ReportSummaryCard key={s.report_id} s={s} stops={snapshot.stops} />)
            ) : (
              <EmptyState title={scope === 'mine' ? '我的路線目前沒有有效回報' : '目前沒有有效的學生回報'} action={scope === 'mine' && <Button size="sm" onClick={() => setScope('all')}>查看全部路線回報</Button>} />
            )}
          </section>
        )}
        {show('system') && (
          <section className="stack" aria-labelledby="n-sys">
            <h2 id="n-sys" className="section-title">
              系統通知
            </h2>
            {connection.state === 'offline' && (
              <Surface as="article" radius={20} className="notice notice-system">
                <div className="notice-inner">
                  <div className="notice-kind">
                    <IconInfo size={16} />
                    <span>系統資訊</span>
                  </div>
                  <p className="notice-title">目前無法連線，畫面上的資料可能已過期。</p>
                </div>
              </Surface>
            )}
            {connection.state !== 'offline' && !snapshot.notices.length && <EmptyState title="目前沒有系統通知" />}
            {snapshot.notices.map((n) => (
              <Surface as="article" key={n.id} radius={20} className="notice notice-system">
                <div className="notice-inner">
                  <div className="notice-kind">
                    <IconInfo size={16} />
                    <span>系統資訊</span>
                  </div>
                  <p className="notice-title">{n.title}</p>
                  <p className="small">{n.body}</p>
                  <p className="small muted">{fmtDateTime(n.at, now)}</p>
                </div>
              </Surface>
            ))}
          </section>
        )}
      </div>
    </>
  )
}
