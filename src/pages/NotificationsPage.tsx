import { useEffect, useState } from 'react'
import { useApp } from '../app/AppState'
import { PageHeader } from '../components/layout'
import { AnnouncementCard, ReportSummaryCard } from '../components/cards'
import { EmptyState, ErrorState, LoadingState, Segmented, Surface } from '../components/ui'
import { IconInfo } from '../components/icons'
import { announcementView } from '../lib/announcements'
import { fmtDateTime } from '../lib/time'

type Filter = 'all' | 'official' | 'reports' | 'system'

export function NotificationsPage() {
  const { snapshot, connection, refresh, now, prefs, setPrefs } = useApp()
  const [filter, setFilter] = useState<Filter>('all')
  const unread = snapshot ? snapshot.announcements.filter((a) => !prefs.readNotices.includes(a.id)).map((a) => a.id) : []
  // mark official announcements as read once they have been on screen for a moment
  useEffect(() => {
    if (!unread.length) return
    const t = window.setTimeout(() => setPrefs({ readNotices: [...prefs.readNotices, ...unread].slice(-200) }), 2500)
    return () => window.clearTimeout(t)
  }, [unread.join(','), prefs.readNotices, setPrefs])

  if (!snapshot) return connection.state === 'offline' ? <ErrorState title="暫時無法取得通知" onRetry={() => void refresh()} /> : <LoadingState />
  const official = [...snapshot.announcements].sort((a, b) => {
    const rank = (x: typeof a) => (announcementView(x, now) === 'active' ? 0 : 1)
    return rank(a) - rank(b) || (b.published_at ?? '').localeCompare(a.published_at ?? '')
  })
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
            {official.length ? (
              official.map((a) => (
                <div key={a.id} className="unread-wrap">
                  {unread.includes(a.id) && <span className="unread">新</span>}
                  <AnnouncementCard a={a} now={now} routes={snapshot.routes} all={snapshot.announcements} />
                </div>
              ))
            ) : (
              <EmptyState title="目前沒有校方公告" />
            )}
          </section>
        )}
        {show('reports') && (
          <section className="stack" aria-labelledby="n-rep">
            <h2 id="n-rep" className="section-title">
              學生回報摘要（未經確認）
            </h2>
            {snapshot.report_summaries.length ? (
              snapshot.report_summaries.map((s) => <ReportSummaryCard key={s.report_id} s={s} stops={snapshot.stops} />)
            ) : (
              <EmptyState title="目前沒有有效的學生回報" />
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
