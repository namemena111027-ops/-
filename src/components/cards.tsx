import { useId, useState, type ReactNode } from 'react'
import type { Announcement, ReportSummary, Route, ScheduledTrip, Snapshot, Stop, TripStatus } from '../types/domain'
import { deriveDisplay, pickRelevantTrip, stopPassed, type Connection, type DisplayState } from '../lib/status'
import { announcementView, KIND_LABEL, SEVERITY_LABEL, VIEW_LABEL } from '../lib/announcements'
import { publicSummaryText } from '../lib/reports'
import { dayLabel, fmtDateTime, fmtTime, relative } from '../lib/time'
import { Link } from '../app/router'
import { cx, SourceChip, StatusBadge, Surface, useAutoHeight } from './ui'
import { IconBell, IconChevron, IconInfo, IconUsers } from './icons'

export function statusFor(snap: Snapshot | null, tripId: string | undefined): TripStatus | null {
  return (tripId && snap?.statuses.find((s) => s.trip_id === tripId)) || null
}

export function TripStatusCard({
  trip,
  status,
  stop,
  now,
  today,
  connection,
  actions,
  compact,
}: {
  trip: ScheduledTrip | null
  status: TripStatus | null
  stop: Stop | null
  now: Date
  today: string
  connection: Connection
  actions?: ReactNode
  compact?: boolean
}) {
  const d = deriveDisplay({ trip, status, now, connection, today })
  const titleId = useId()
  const shown = d.kind === 'offline' ? d.lastKnown : null
  const ref = useAutoHeight<HTMLDivElement>(d.kind + (d.detail ?? ''))
  const stopTime = trip && stop ? trip.scheduled_arrivals.find((a) => a.stop_id === stop.id)?.time ?? null : null
  return (
    <Surface as="section" className={cx('status-card', `k-${d.kind}`, compact && 'compact')} radius={compact ? 22 : 28} elevated aria-labelledby={titleId}>
      <div ref={ref} className="status-inner">
        <div className="status-top">
          <StatusBadge kind={d.kind} text={d.badge} />
          <SourceChip official={d.official} label={d.sourceLabel} />
        </div>
        <h2 id={titleId} className="status-title" aria-live="polite">
          {d.title}
        </h2>
        <p className="status-detail">{d.detail}</p>
        {d.kind === 'cancelled' && (
          <div className="status-note" role="note">
            <b>替代安排</b>
            <p>{d.alternative ?? '尚未確認。請留在安全、有人的地方，聯絡學校或家長；不要搭乘陌生人的車輛。'}</p>
          </div>
        )}
        {d.explanation && d.kind !== 'stale' && <p className="status-expl">校方說明：{d.explanation}</p>}
        {d.kind === 'stale' && d.lastKnown && (
          <p className="status-expl">
            過期前的資訊：{d.lastKnown.title}（{fmtDateTime(d.updatedAt, now)} 確認，有效到 {fmtTime(d.validUntil)}）
          </p>
        )}
        {shown && (
          <div className="status-note" role="note">
            <b>最後一次取得的資料（可能已過期）</b>
            <p>
              {shown.title}。{shown.official ? `來源：${shown.sourceLabel}。` : ''}
            </p>
          </div>
        )}
        <dl className="status-meta">
          {trip && (
            <div>
              <dt>班次</dt>
              <dd>
                {dayLabel(trip.service_date, now)} {trip.label}
              </dd>
            </div>
          )}
          {stop && (
            <div>
              <dt>{stop.name}・表定</dt>
              <dd>{fmtTime(stopTime)}</dd>
            </div>
          )}
          <div>
            <dt>{d.kind === 'offline' ? '最後更新' : '資訊時間'}</dt>
            <dd>{d.updatedAt ? relative(d.updatedAt, now) : '沒有確認資訊'}</dd>
          </div>
          {d.validUntil && d.kind !== 'offline' && (
            <div>
              <dt>有效到</dt>
              <dd>{fmtTime(d.validUntil)}</dd>
            </div>
          )}
        </dl>
        {stop && status && stopPassed(status, stop.id) && <p className="status-expl">官方來源確認：校車已通過{stop.name}。</p>}
        {actions && <div className="status-actions">{actions}</div>}
      </div>
    </Surface>
  )
}

export function RouteCard({ route, snap, now, today, connection }: { route: Route; snap: Snapshot; now: Date; today: string; connection: Connection }) {
  const trips = snap.trips.filter((t) => t.route_id === route.id && t.active)
  const todays = trips.filter((t) => t.service_date === today)
  const trip = pickRelevantTrip(trips, route.id, now, today)
  const d: DisplayState = deriveDisplay({ trip, status: statusFor(snap, trip?.id), now, today, connection })
  const other = todays.filter((t) => t.id !== trip?.id).flatMap((t) => {
    const s = statusFor(snap, t.id)
    if (!s || !['school_confirmed', 'gps'].includes(s.source_type)) return []
    return s.status === 'confirmed_cancelled' || s.status === 'confirmed_delayed'
      ? [t.label + '（曾確認' + (s.status === 'confirmed_cancelled' ? '取消' : '延誤') + '）'] : []
  })
  return (
    <Surface as="li" className="route-card press" radius={24} elevated>
      <Link to={`/routes/${encodeURIComponent(route.id)}`} className="card-link">
        <div className="route-card-head">
          <div>
            <h2 className="route-name">{route.name}</h2>
            <p className="muted">{route.direction}</p>
          </div>
          <IconChevron />
        </div>
        <div className="route-card-row">
          <StatusBadge kind={d.kind} text={d.badge} size="sm" />
          {trip && <span>{trip.service_date}・{trip.label}</span>}
          <span className="muted small">今日排定 {todays.length} 班</span>
        </div>
        <p className="small muted">
          {other.length > 0 && <span className="block">今日其他班次：{other.join('、')}</span>}
          路線代號：{route.code ?? '尚未取得'}　·　資料更新：{relative(snap.fetched_at, now)}
        </p>
      </Link>
    </Surface>
  )
}

export function AnnouncementCard({ a, now, routes, all, onRead }: { a: Announcement; now: Date; routes: Route[]; all?: Announcement[]; onRead?: () => void }) {
  const [open, setOpen] = useState(false)
  const view = announcementView(a, now)
  const fix = all?.find((x) => x.corrects_id === a.id)
  const ref = useAutoHeight<HTMLDivElement>(open)
  const invalid = view !== 'active'
  return (
    <Surface as="article" className={cx('notice notice-official', invalid && 'is-invalid', `sev-${a.severity}`)} radius={22} elevated>
      <div ref={ref} className="notice-inner">
        <div className="notice-kind">
          <IconBell size={16} />
          <span>校方正式公告</span>
          <span className="pill">{KIND_LABEL[a.kind]}</span>
          <span className={cx('pill', `pill-${a.severity}`)}>{SEVERITY_LABEL[a.severity]}</span>
          {invalid && <span className="pill pill-invalid">{VIEW_LABEL[view]}</span>}
        </div>
        <h3 className="notice-title">{invalid ? <s>{a.title}</s> : a.title}</h3>
        <p className="small muted">
          {a.author_role}・發布於 {fmtDateTime(a.published_at, now)}
          {a.expires_at ? `・有效到 ${fmtDateTime(a.expires_at, now)}` : ''}
        </p>
        {a.status_note && <p className="notice-status-note">{view === 'retracted' ? '撤銷原因' : '更正說明'}：{a.status_note}</p>}
        {fix && <p className="small">更正後的公告：「{fix.title}」</p>}
        <button type="button" className="disclosure" aria-expanded={open} onClick={() => { setOpen(!open); if (!open && a.severity !== 'critical') onRead?.() }}>
          {open ? '收合內容' : '查看內容'}
        </button>
        {open && (
          <div className="notice-body">
            <p>{a.content}</p>
            {onRead && a.severity === 'critical' && <button className="disclosure" onClick={onRead}>我已閱讀</button>}
            <p className="small muted">影響路線：{a.affected_routes.map((id) => routes.find((r) => r.id === id)?.name ?? id).join('、') || '—'}</p>
          </div>
        )}
      </div>
    </Surface>
  )
}

export function ReportSummaryCard({ s, stops, onJoin, joinDisabled }: { s: ReportSummary; stops: Stop[]; onJoin?: () => void; joinDisabled?: boolean }) {
  return (
    <Surface as="article" className="notice notice-report" radius={20}>
      <div className="notice-inner">
        <div className="notice-kind">
          <IconUsers size={16} />
          <span>學生回報摘要</span>
          <span className="pill pill-unconfirmed">未經確認</span>
        </div>
        <p className="notice-title">{publicSummaryText(s)}</p>
        <p className="small muted">站點：{stops.find((x) => x.id === s.stop_id)?.name ?? s.stop_id}・最近一則：{fmtTime(s.latest_at)}</p>
        {onJoin && (
          <button type="button" className="disclosure" onClick={onJoin} disabled={joinDisabled}>
            我也遇到相同情況
          </button>
        )}
      </div>
    </Surface>
  )
}

export function StatusTimeline({ trip, stops, status, now, highlight }: { trip: ScheduledTrip; stops: Stop[]; status: TripStatus | null; now: Date; highlight?: string | null }) {
  return (
    <ol className="timeline" aria-label={`${trip.label}停靠站與表定時間`}>
      {trip.scheduled_arrivals.map((a, i) => {
        const st = stops.find((s) => s.id === a.stop_id)
        const passed = stopPassed(status, a.stop_id)
        return (
          <li key={a.stop_id} className={cx('tl-item', passed && 'passed', highlight === a.stop_id && 'hl')}>
            <span className="tl-dot" aria-hidden="true" />
            <Link to={`/stops/${encodeURIComponent(a.stop_id)}?route=${encodeURIComponent(trip.route_id)}&trip=${encodeURIComponent(trip.id)}`} className="tl-link">
              <span className="tl-name">{st?.name ?? a.stop_id}</span>
              <span className="tl-time">
                <small>表定</small> {fmtTime(a.time)}
              </span>
            </Link>
            {passed && <span className="tl-flag">官方確認已通過</span>}
            {i === 0 && <span className="sr-only">起點</span>}
          </li>
        )
      })}
      <li className="tl-foot small muted">
        <IconInfo size={14} /> 時間軸只顯示{dayLabel(trip.service_date, now)}的表定時間；沒有官方定位資料時，不顯示車輛位置。
      </li>
    </ol>
  )
}
