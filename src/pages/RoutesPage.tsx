import { useApp } from '../app/AppState'
import { PageHeader } from '../components/layout'
import { AnnouncementCard, ReportSummaryCard, RouteCard, statusFor, StatusTimeline, TripStatusCard } from '../components/cards'
import { EmptyState, ErrorState, LinkButton, LoadingState, Segmented, StatusBadge, Surface } from '../components/ui'
import { Link, navigate, useRoute } from '../app/router'
import { deriveDisplay, pickRelevantTrip } from '../lib/status'
import { validateReport } from '../lib/reports'
import { isAnnouncementActive } from '../lib/announcements'
import { addDays, dayLabel, fmtTime } from '../lib/time'

function useSnapshotOrState() {
  const app = useApp()
  if (app.snapshot) return { app, gate: null }
  return {
    app,
    gate:
      app.connection.state === 'offline' ? (
        <ErrorState title="暫時無法取得最新資訊" body="這是網路或系統的問題，不代表校車沒有來。" onRetry={() => void app.refresh()} />
      ) : (
        <LoadingState />
      ),
  }
}

export function RoutesPage() {
  const { app, gate } = useSnapshotOrState()
  const snap = app.snapshot
  return (
    <>
      <PageHeader title="路線" eyebrow="Routes">
        第一版先支援草屯線；新增路線時，這裡會自動列出。
      </PageHeader>
      {gate ??
        (snap && snap.routes.length ? (
          <ul className="card-list" aria-label="路線列表">
            {snap.routes.map((r) => (
              <RouteCard key={r.id} route={r} snap={snap} now={app.now} today={app.today} connection={app.connection} />
            ))}
          </ul>
        ) : (
          <EmptyState title="目前沒有可用的路線" body="正式路線資料需要由校方提供。" />
        ))}
    </>
  )
}

export function RouteDetailPage({ id }: { id: string }) {
  const { app, gate } = useSnapshotOrState()
  const snap = app.snapshot
  const query = useRoute().query
  const tripId = query.get('trip')
  function select(date: string, trip?: string) {
    const params = new URLSearchParams({date})
    if (trip) params.set('trip', trip)
    navigate('/routes/' + encodeURIComponent(id) + '?' + params, {replace:true})
  }
  if (gate || !snap) return gate
  const route = snap.routes.find((r) => r.id === id)
  if (!route) return <EmptyState title="找不到這條路線" action={<LinkButton href="#/routes">回到路線列表</LinkButton>} />
  const { now, today, connection } = app
  const tomorrow = addDays(today, 1)
  const relevant = pickRelevantTrip(snap.trips, id, now, today)
  const chosen = snap.trips.find(t => t.route_id === id && t.active && t.id === tripId)
  const requestedDate = query.get('date')
  const date = chosen?.service_date ?? (requestedDate && (requestedDate === today || requestedDate === tomorrow || snap.trips.some(t => t.route_id === id && t.service_date === requestedDate && t.active)) ? requestedDate : relevant?.service_date ?? today)
  const extraDates = [...new Set(snap.trips.filter(t => t.route_id === id && t.active && t.service_date > tomorrow).map(t => t.service_date))].sort()
  const trips = snap.trips.filter(t => t.route_id === id && t.service_date === date && t.active)
  const trip = trips.find((t) => t.id === tripId) ?? (relevant && relevant.service_date === date ? relevant : trips[0]) ?? null
  const status = statusFor(snap, trip?.id)
  const summaries = snap.report_summaries.filter((s) => s.trip_id === trip?.id)
  const anns = snap.announcements.filter((a) => a.affected_routes.includes(id) && a.status !== 'draft')
  return (
    <>
      <PageHeader title={route.name} eyebrow="路線詳細">
        {route.description}
      </PageHeader>
      <div className="home-grid">
        <div className="col-main">
          <Segmented
            label="選擇日期"
            value={date === today ? 'today' : date === tomorrow ? 'tomorrow' : date}
            options={[
              { value: 'today', label: `今天` },
              { value: 'tomorrow', label: `明天（表定）` },
            ]}
            onChange={v => select(v === 'today' ? today : tomorrow)}
          />
          {extraDates.length > 0 && <label className="select">其他排定日期<select value={extraDates.includes(date) ? date : ''} onChange={e => select(e.target.value || today)}>
            <option value="">選擇日期</option>{extraDates.map(d => <option key={d}>{d}</option>)}
          </select></label>}
          {trips.length > 1 && (
            <div className="trip-pills" role="group" aria-label="選擇班次">
              {trips.map((t) => (
                <button key={t.id} type="button" aria-pressed={t.id === trip?.id} className={t.id === trip?.id ? 'on' : ''} onClick={() => select(date, t.id)}>
                  {t.label} {fmtTime(t.scheduled_departure)}
                </button>
              ))}
            </div>
          )}
          <TripStatusCard trip={trip} status={status} stop={null} now={now} today={today} connection={connection} compact />
          {trip ? (
            <Surface as="section" radius={22} className="timeline-card" aria-label="停靠站點">
              <h2 className="section-title">停靠站點與表定時間</h2>
              <StatusTimeline trip={trip} stops={snap.stops} status={status} now={now} />
            </Surface>
          ) : (
            <EmptyState title={`${dayLabel(date, now)}沒有排定的班次`} />
          )}
        </div>
        <div className="col-side">
          <section className="stack" aria-labelledby="rd-reports">
            <h2 id="rd-reports" className="section-title">
              學生回報摘要
            </h2>
            {summaries.length ? summaries.map((s) => <ReportSummaryCard key={s.report_id} s={s} stops={snap.stops} />) : <EmptyState title="這個班次目前沒有有效的學生回報" body="沒有回報不代表一切正常。" />}
          </section>
          <section className="stack" aria-labelledby="rd-ann">
            <h2 id="rd-ann" className="section-title">
              這條路線的公告
            </h2>
            {anns.length ? anns.map((a) => <AnnouncementCard key={a.id} a={a} now={now} routes={snap.routes} all={snap.announcements} />) : <EmptyState title="目前沒有公告" />}
          </section>
          <p className="small">
            <Link to="/history">查看歷史異常紀錄 →</Link>
          </p>
        </div>
      </div>
    </>
  )
}

export function StopDetailPage({ id, routeHint }: { id: string; routeHint: string | null }) {
  const { app, gate } = useSnapshotOrState()
  const snap = app.snapshot
  const tripHint = useRoute().query.get('trip')
  if (gate || !snap) return gate
  const stop = snap.stops.find((s) => s.id === id)
  if (!stop) return <EmptyState title="找不到這個站點" action={<LinkButton href="#/routes">回到路線列表</LinkButton>} />
  const { now, today, connection } = app
  const routeIds = snap.route_stops.filter((rs) => rs.stop_id === id).map((rs) => rs.route_id)
  const ordered = routeHint && routeIds.includes(routeHint) ? [routeHint, ...routeIds.filter((r) => r !== routeHint)] : routeIds
  const anns = snap.announcements.filter((a) => isAnnouncementActive(a, now) && a.affected_routes.some((r) => routeIds.includes(r)))
  return (
    <>
      <PageHeader title={stop.name} eyebrow="站點詳細">
        {stop.description}
      </PageHeader>
      <div className="stack">
        {ordered.map((rid) => {
          const route = snap.routes.find((r) => r.id === rid)
          const serving = snap.trips.filter(t => t.active && t.route_id === rid && t.scheduled_arrivals.some(a => a.stop_id === id))
          const trip = serving.find(t => t.id === tripHint) ?? pickRelevantTrip(serving, rid, now, today)
          const status = statusFor(snap, trip?.id)
          const d = deriveDisplay({ trip, status, now, connection, today })
          const at = trip?.scheduled_arrivals.find((a) => a.stop_id === id)?.time
          const reason = connection.state === 'offline' ? '目前離線，恢復連線後即可查詢回報時段。'
            : !trip ? '本站沒有排定班次，可查詢其他路線。'
            : trip.service_date !== today ? '當天開放回報，請查看班次日期。'
            : validateReport({route_id: rid, trip_id: trip.id, stop_id: id, report_type: 'not_arrived'}, trip, now)
          const sums = snap.report_summaries.filter((s) => s.trip_id === trip?.id && s.stop_id === id)
          return (
            <Surface as="section" key={rid} radius={24} elevated className="stop-route" aria-label={route?.name}>
              <div className="route-card-head">
                <div>
                  <h2 className="route-name">{route?.name}</h2>
                  <p className="muted small">{trip ? `${dayLabel(trip.service_date, now)} ${trip.label}` : '沒有排定的班次'}</p>
                </div>
                <StatusBadge kind={d.kind} text={d.badge} size="sm" />
              </div>
              <p className="big-time">
                <small>表定到站</small> {fmtTime(at)}
              </p>
              <p className="small">
                {d.title}・{d.official ? `來源：${d.sourceLabel}` : d.sourceLabel}
              </p>
              {sums.map((s) => (
                <ReportSummaryCard key={s.report_id} s={s} stops={snap.stops} />
              ))}
              <div className="btn-row">
                {reason ? <p className="small">{reason}</p> : <LinkButton href={`#/report?route=${encodeURIComponent(rid)}&trip=${encodeURIComponent(trip?.id ?? '')}&stop=${encodeURIComponent(id)}&from=stop&type=not_arrived`} variant="primary">
                  回報校車未到
                </LinkButton>}
                <LinkButton href={`#/routes/${encodeURIComponent(rid)}${trip ? '?trip=' + encodeURIComponent(trip.id) : ''}`}>查看班次與停靠站</LinkButton>
              </div>
            </Surface>
          )
        })}
        <section className="stack" aria-labelledby="sd-ann">
          <h2 id="sd-ann" className="section-title">
            相關正式公告
          </h2>
          {anns.length ? anns.map((a) => <AnnouncementCard key={a.id} a={a} now={now} routes={snap.routes} all={snap.announcements} />) : <EmptyState title="目前沒有相關的有效公告" />}
        </section>
      </div>
    </>
  )
}
