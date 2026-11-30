import { useState } from 'react'
import { useApp } from '../app/AppState'
import { PageHeader } from '../components/layout'
import { AnnouncementCard, ReportSummaryCard, statusFor, TripStatusCard } from '../components/cards'
import { Button, Dialog, EmptyState, ErrorState, LinkButton, LoadingState, Segmented, Surface } from '../components/ui'
import { IconPhone, IconShield } from '../components/icons'
import { deriveDisplay, pickRelevantTrip } from '../lib/status'
import { isAnnouncementActive } from '../lib/announcements'
import { reportWindow } from '../lib/reports'
import { fmtTime } from '../lib/time'
import { SCENARIOS, type ScenarioKey } from '../data/demo/seed'
import type { Snapshot } from '../types/domain'

export function useSelection(snapshot: Snapshot) {
  const { prefs, setPrefs } = useApp()
  const routes = snapshot.routes
  const routeId = routes.some((r) => r.id === prefs.routeId) ? (prefs.routeId as string) : routes[0]?.id ?? ''
  const routeStops = snapshot.route_stops.filter((rs) => rs.route_id === routeId).sort((a, b) => a.stop_order - b.stop_order)
  const stopId = routeStops.some((rs) => rs.stop_id === prefs.stopId) ? (prefs.stopId as string) : routeStops[0]?.stop_id ?? ''
  return { routes, routeId, routeStops, stopId, setRoute: (id: string) => setPrefs({ routeId: id }), setStop: (id: string) => setPrefs({ stopId: id }) }
}

export function ContactDialog({ open, onClose, snapshot }: { open: boolean; onClose: () => void; snapshot: Snapshot }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="聯絡校方與安全提醒"
      footer={
        <Button variant="primary" onClick={onClose}>
          知道了
        </Button>
      }
    >
      <p>
        <b>{snapshot.contact.label}：</b>
        {snapshot.contact.value ?? '尚未設定'}
      </p>
      <p className="small muted">{snapshot.contact.note}</p>
      <ul className="safety">
        <li>請留在有照明、有人的地方等候，不要在車道上張望。</li>
        <li>校車沒有出現時，先聯絡學校或家長，告訴他們你在哪一站。</li>
        <li>不要搭乘陌生人的車輛，也不要自行步行到很遠的地方。</li>
        <li>網站顯示「尚未確認」時，代表還沒有正式資訊，並不代表一切正常。</li>
      </ul>
    </Dialog>
  )
}

function DemoConsole() {
  const { demo, refresh, toast, connection } = useApp()
  const [open, setOpen] = useState(false)
  if (!demo) return null
  const cur = demo.state.scenario
  const pick = async (k: ScenarioKey) => {
    demo.setScenario(k)
    await refresh(true)
    toast(`已切換展示情境：${SCENARIOS.find((s) => s.key === k)?.label}`)
  }
  return (
    <Surface as="aside" className="demo-console" radius={22} aria-labelledby="demo-console-title">
      <div className="demo-console-head">
        <h2 id="demo-console-title">展示控制台</h2>
        <button type="button" className="disclosure" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? '收合' : '切換情境'}
        </button>
      </div>
      <p className="small muted">
        模擬時間 {fmtTime(demo.now().toISOString())}・目前情境：{SCENARIOS.find((s) => s.key === cur)?.label}
        {connection.state === 'offline' ? '・模擬離線中' : ''}
      </p>
      {open && (
        <div className="demo-scenarios" role="group" aria-label="展示情境">
          {SCENARIOS.map((s) => (
            <button key={s.key} type="button" className={s.key === cur ? 'on' : ''} aria-pressed={s.key === cur} onClick={() => void pick(s.key)}>
              <b>{s.label}</b>
              <small>{s.note}</small>
            </button>
          ))}
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              demo.setOffline(!demo.state.offline)
              void refresh(true)
            }}
          >
            {demo.state.offline ? '恢復模擬網路' : '模擬網路中斷'}
          </Button>
        </div>
      )}
      <p className="small muted">體驗導覽：選擇未確認車況，在首頁回報校車未到，再到展示管理端開啟事件查證。所有操作只影響這台裝置。</p>
    </Surface>
  )
}

export function HomePage() {
  const { snapshot, connection, now, today, refresh } = useApp()
  const [contact, setContact] = useState(false)
  if (!snapshot) {
    return connection.state === 'offline' ? (
      <ErrorState title="暫時無法取得最新資訊" body="這是網路或系統的問題，不代表校車沒有來。請重新整理，或直接聯絡學校。" onRetry={() => void refresh()} />
    ) : (
      <LoadingState />
    )
  }
  return <Home snapshot={snapshot} now={now} today={today} connection={connection} contact={contact} setContact={setContact} />
}

function Home({ snapshot, now, today, connection, contact, setContact }: { snapshot: Snapshot; now: Date; today: string; connection: ReturnType<typeof useApp>['connection']; contact: boolean; setContact: (v: boolean) => void }) {
  const { refresh } = useApp()
  const [syncing, setSyncing] = useState(false)
  const [feedback, setFeedback] = useState({ context: '', text: '' })
  const sel = useSelection(snapshot)
  const stop = snapshot.stops.find((s) => s.id === sel.stopId) ?? null
  const trip = pickRelevantTrip(snapshot.trips.filter(t => t.scheduled_arrivals.some(a => a.stop_id === sel.stopId)), sel.routeId, now, today)
  const status = statusFor(snapshot, trip?.id)
  const d = deriveDisplay({ trip, status, now, connection, today })
  const context = JSON.stringify([sel.routeId, sel.stopId, trip?.id])
  async function sync() {
    setSyncing(true)
    try {
      const next = await refresh(true)
      const nextTrip = next && pickRelevantTrip(next.trips.filter(t => t.scheduled_arrivals.some(a => a.stop_id === sel.stopId)), sel.routeId, now, today)
      const unchanged = nextTrip?.id === trip?.id && JSON.stringify(statusFor(next, nextTrip?.id)) === JSON.stringify(status)
      setFeedback({context: JSON.stringify([sel.routeId, sel.stopId, next ? nextTrip?.id : trip?.id]), text: !next ? '目前無法取得最新資料。' : unchanged
        ? '已重新取得資料，這個班次暫無新的車況。' : '已取得更新的班次車況。'})

    } finally {
      setSyncing(false)
    }
  }
  const w = trip && stop ? reportWindow(trip, stop.id) : null
  const canReport = !!w && trip?.service_date === today && now >= w.opens && now <= w.closes && connection.state !== 'offline'
  const reportFirst = canReport && (d.kind === 'unconfirmed' || d.kind === 'delayed' || d.kind === 'stale')
  const reportHref = `#/report?route=${encodeURIComponent(sel.routeId)}&trip=${encodeURIComponent(trip?.id ?? '')}&stop=${encodeURIComponent(sel.stopId)}`
  const routeHref = '#/routes/' + encodeURIComponent(sel.routeId) + (trip ? '?trip=' + encodeURIComponent(trip.id) : '')
  const summaries = snapshot.report_summaries.filter((s) => s.trip_id === trip?.id)
  const anns = snapshot.announcements.filter((a) => isAnnouncementActive(a, now) && a.affected_routes.includes(sel.routeId)).slice(0, 3)
  return (
    <>
      <PageHeader title="今天的校車" />
      <div className="home-grid">
        <div className="col-main">
          <Surface className="picker" radius={22}>
            {sel.routes.length > 1 && sel.routes.length <= 3 ? (
              <Segmented label="選擇路線" value={sel.routeId} options={sel.routes.map((r) => ({ value: r.id, label: r.name.replace(/（示範）$/, '') }))} onChange={sel.setRoute} />
            ) : (
              <label className="select">
                <span>路線</span>
                <select value={sel.routeId} onChange={(e) => sel.setRoute(e.target.value)}>
                  {sel.routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="select">
              <span>我的站點</span>
              <select value={sel.stopId} onChange={(e) => sel.setStop(e.target.value)}>
                {sel.routeStops.map((rs) => (
                  <option key={rs.stop_id} value={rs.stop_id}>
                    {snapshot.stops.find((s) => s.id === rs.stop_id)?.name ?? rs.stop_id}
                  </option>
                ))}
              </select>
            </label>
          </Surface>
          <TripStatusCard
            trip={trip}
            status={status}
            stop={stop}
            now={now}
            today={today}
            connection={connection}
            actions={
              <>
                {reportFirst ? (
                  <LinkButton href={reportHref + '&from=home&type=not_arrived'} variant="primary"  size="lg" block>
                    回報校車未到
                  </LinkButton>
                ) : (
                  <LinkButton href={routeHref} variant="primary" size="lg" block>
                    查看班次與停靠站
                  </LinkButton>
                )}
                <div className="btn-row">
                  {reportFirst ? (
                    <LinkButton href={routeHref}>查看班次與停靠站</LinkButton>
                  ) : canReport ? (
                    <LinkButton href={reportHref + '&from=home'}>回報異常</LinkButton>
                  ) : null}
                  <Button onClick={() => setContact(true)}>
                    <IconPhone size={18} /> 聯絡校方
                  </Button>
                </div>
                <div className="btn-row sync-row">
                  <Button size="sm" disabled={syncing} onClick={() => void sync()}>{syncing ? '同步中…' : '重新取得車況'}</Button>
                  <span className="small muted">最近成功同步：{fmtTime(connection.lastSyncAt)}</span>
                </div>
                <span className="small" role="status">{feedback.context === context ? feedback.text : ''}</span>
              </>
            }
          />
          {summaries.length > 0 && (
            <section className="stack" aria-labelledby="home-reports">
              <h2 id="home-reports" className="section-title">
                近期學生回報
              </h2>
              <p className="small muted">回報會通知校方查證，但不會自動變成正式車況。</p>
              {summaries.map((s) => (
                <ReportSummaryCard key={s.report_id} s={s} stops={snapshot.stops} />
              ))}
            </section>
          )}
        </div>
        <div className="col-side">
          <section className="stack" aria-labelledby="home-ann">
            <h2 id="home-ann" className="section-title">
              校方最新公告
            </h2>
            {anns.length ? anns.map((a) => <AnnouncementCard key={a.id} a={a} now={now} routes={snapshot.routes} all={snapshot.announcements} />) : <EmptyState title="目前沒有有效的校方公告" body="沒有公告不代表一切正常；請以上方車況卡片的來源與時間為準。" />}
          </section>
          <Surface as="section" className="safety-card" radius={22} aria-labelledby="home-safety">
            <h2 id="home-safety" className="section-title">
              <IconShield size={18} /> 安全與聯絡
            </h2>
            <p className="small">等了很久仍沒有消息時：留在安全、有人的地方，先聯絡學校或家長。</p>
            <Button size="sm" onClick={() => setContact(true)}>
              查看聯絡方式
            </Button>
          </Surface>
          <DemoConsole />
        </div>
      </div>
      <ContactDialog open={contact} onClose={() => setContact(false)} snapshot={snapshot} />
    </>
  )
}
