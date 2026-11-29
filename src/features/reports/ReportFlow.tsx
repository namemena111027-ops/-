import { useMemo, useState, type ReactNode } from 'react'
import { useApp } from '../../app/AppState'
import { useRoute } from '../../app/router'
import { PageHeader } from '../../components/layout'
import { Button, cx, EmptyState, ErrorState, LinkButton, LoadingState, Surface } from '../../components/ui'
import { IconCheck, IconInfo } from '../../components/icons'
import { findJoinable, LIMITS, publicSummaryText, REPORT_TYPES, reportWindow, validateReport } from '../../lib/reports'
import { fmtTime } from '../../lib/time'
import type { ReportOutcome, ReportType, StudentReport } from '../../types/domain'

export function ReportPage() {
  const { snapshot, connection, refresh } = useApp()
  if (!snapshot) {
    return connection.state === 'offline' ? <ErrorState title="目前無法連線" body="回報需要網路連線。這是網路或系統的問題，不代表校車沒有來。" onRetry={() => void refresh()} /> : <LoadingState />
  }
  return <ReportFlow />
}

function ReportFlow() {
  const { snapshot, adapter, now, today, refresh, connection } = useApp()
  const q = useRoute().query
  const snap = snapshot!
  const [routeId, setRouteId] = useState(q.get('route') && snap.routes.some((r) => r.id === q.get('route')) ? (q.get('route') as string) : '')
  const [stopId, setStopId] = useState(q.get('stop') ?? '')
  const [tripId, setTripId] = useState(q.get('trip') ?? '')
  const [type, setType] = useState<ReportType | ''>('')
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ReportOutcome | null>(null)

  const stops = snap.route_stops.filter((rs) => rs.route_id === routeId).sort((a, b) => a.stop_order - b.stop_order)
  const validStop = stops.some((s) => s.stop_id === stopId) ? stopId : ''
  const trips = snap.trips.filter((t) => t.route_id === routeId && t.service_date === today && t.active)
  const trip = trips.find((t) => t.id === tripId)
  const input = { route_id: routeId, trip_id: trip?.id ?? '', stop_id: validStop, report_type: type || undefined }
  const problem = routeId && validStop && trip && type ? validateReport(input, trip, now) : null
  // an existing public summary with the same trip/stop/type: offer to join it instead of adding a new one
  const joinable = useMemo(() => {
    if (!trip || !validStop || !type) return null
    const pseudo: StudentReport[] = snap.report_summaries.map((s) => ({
      id: s.report_id,
      trip_id: s.trip_id,
      stop_id: s.stop_id,
      report_type: s.report_type,
      created_at: s.latest_at,
      expires_at: new Date(new Date(s.latest_at).getTime() + LIMITS.reportTtlMin * 60000).toISOString(),
      moderation_status: 'pending',
      public_summary: '',
      count: s.count,
    }))
    return findJoinable(pseudo, { trip_id: trip.id, stop_id: validStop, report_type: type }, now)
  }, [snap.report_summaries, trip, validStop, type, now])

  const submit = async () => {
    if (!trip || !type || problem) return
    setBusy(true)
    setFailure('')
    try {
      const r = joinable ? await adapter.joinReport(joinable.id) : await adapter.submitReport({ route_id: routeId, trip_id: trip.id, stop_id: validStop, report_type: type })
      setResult(r)
      await refresh(true)
    } catch {
      setFailure('暫時無法確認送出結果。請查看最近回報後再試，已保留你的選擇。')
    } finally {
      setBusy(false)
    }
  }

  if (result) return <ReportResult r={result} again={() => setResult(null)} />

  const step = !routeId ? 1 : !validStop ? 2 : !trip ? 3 : !type ? 4 : 5
  return (
    <>
      <PageHeader title="回報校車狀況" eyebrow="學生回報">
        只要選四個項目。回報會通知校方查證，但<b>不代表</b>校方已確認延誤或停駛。
      </PageHeader>
      {connection.state === 'offline' && <ErrorState title="目前無法連線" body="回報需要網路連線，送出前請先確認網路。" onRetry={() => void refresh()} />}
      {validStop && <a href={`#/stops/${encodeURIComponent(validStop)}?route=${encodeURIComponent(routeId)}`}>返回站點</a>}
      {failure && <p role="alert">{failure}</p>}
      <ol className="steps">
        <Step n={1} title="路線" current={step} done={!!routeId} summary={snap.routes.find((r) => r.id === routeId)?.name}>
          <div className="choice-grid" role="group" aria-label="路線">
            {snap.routes.map((r) => (
              <Choice key={r.id} on={r.id === routeId} onClick={() => (setRouteId(r.id), setStopId(''), setTripId(''))} title={r.name} sub={r.direction} />
            ))}
          </div>
        </Step>
        <Step n={2} title="站點" current={step} done={!!validStop} summary={snap.stops.find((s) => s.id === validStop)?.name}>
          <div className="choice-grid" role="group" aria-label="站點">
            {stops.map((rs) => (
              <Choice key={rs.stop_id} on={rs.stop_id === validStop} onClick={() => setStopId(rs.stop_id)} title={snap.stops.find((s) => s.id === rs.stop_id)?.name ?? rs.stop_id} />
            ))}
          </div>
        </Step>
        <Step n={3} title="班次" current={step} done={!!trip} summary={trip ? `${trip.label} ${fmtTime(trip.scheduled_departure)}` : undefined}>
          {trips.length ? (
            <div className="choice-grid" role="group" aria-label="班次">
              {trips.map((t) => {
                const w = reportWindow(t, validStop)
                const open = !!w && now >= w.opens && now <= w.closes
                return (
                  <Choice
                    key={t.id}
                    on={t.id === trip?.id}
                    onClick={() => setTripId(t.id)}
                    title={`${t.label}（表定 ${fmtTime(t.scheduled_departure)} 發車）`}
                    sub={w ? (open ? `本站表定 ${fmtTime(t.scheduled_arrivals.find((a) => a.stop_id === validStop)?.time)}` : `回報時段 ${fmtTime(w.opens.toISOString())}–${fmtTime(w.closes.toISOString())}`) : '不停靠這一站'}
                  />
                )
              })}
            </div>
          ) : (
            <EmptyState title="今天沒有這條路線的班次" body="若你認為今天應該有車，請直接聯絡學校。" />
          )}
        </Step>
        <Step n={4} title="問題類型" current={step} done={!!type} summary={REPORT_TYPES.find((t) => t.value === type)?.label}>
          <div className="choice-grid" role="group" aria-label="問題類型">
            {REPORT_TYPES.map((t) => (
              <Choice key={t.value} on={t.value === type} onClick={() => setType(t.value)} title={t.label} sub={t.hint} />
            ))}
          </div>
        </Step>
        <li className={cx('step', step === 5 && 'current')}>
          <Surface radius={22} className="step-card">
            <h2 className="step-title">
              <span className="step-n">5</span> 送出
            </h2>
            {problem && (
              <p className="field-err" role="alert">
                {problem}
              </p>
            )}
            {joinable && !problem && (
              <div className="status-note" role="note">
                <b>已經有人回報相同情況</b>
                <p>{publicSummaryText({ report_type: joinable.report_type, count: joinable.count })}送出會加入這則回報，不會重複新增。</p>
              </div>
            )}
            <p className="small muted">不需要填寫姓名、學號或電話。同一個站點 {LIMITS.samePlaceCooldownMin} 分鐘內只能回報一次。</p>
            <Button variant="primary" size="lg" block disabled={step < 5 || !!problem || busy || connection.state === 'offline'} onClick={() => void submit()}>
              {busy ? '正在送出…' : joinable ? '我也遇到相同情況' : '送出回報'}
            </Button>
          </Surface>
        </li>
      </ol>
    </>
  )
}

function Step({ n, title, current, done, summary, children }: { n: number; title: string; current: number; done: boolean; summary?: string; children: ReactNode }) {
  return (
    <li className={cx('step', current === n && 'current', done && 'done')}>
      <Surface radius={22} className="step-card">
        <h2 className="step-title">
          <span className="step-n">{done ? <IconCheck size={16} /> : n}</span> {title}
          {done && summary && <span className="step-sum">{summary}</span>}
        </h2>
        {current >= n && (done && n <= 3 ? <details><summary>修改{title}</summary>{children}</details> : children)}
      </Surface>
    </li>
  )
}

function Choice({ on, onClick, title, sub }: { on: boolean; onClick: () => void; title: string; sub?: string }) {
  return (
    <button type="button" aria-pressed={on} className={cx('choice', on && 'on')} onClick={onClick}>
      <b>{title}</b>
      {sub && <small>{sub}</small>}
    </button>
  )
}

function ReportResult({ r, again }: { r: ReportOutcome; again: () => void }) {
  const ok = r.kind === 'created' || r.kind === 'joined'
  const msg: Record<ReportOutcome['kind'], [string, string]> = {
    created: ['已收到你的回報', '這不代表校方已確認延誤或停駛。校方會收到提醒並查證。'],
    joined: ['已加入相同的回報', '這不代表校方已確認延誤或停駛。相同情況的回報會一起交給校方查證。'],
    duplicate: ['你剛剛已經回報過', `同一個站點 ${LIMITS.samePlaceCooldownMin} 分鐘內只計算一次。重複回報不會讓資訊更可信，請等候校方查證。`],
    rate_limited: ['回報次數太多', r.kind === 'rate_limited' ? `請 ${r.retry_after_min} 分鐘後再試。` : ''],
    invalid: ['回報沒有送出', r.kind === 'invalid' ? r.reason : ''],
    error: ['回報沒有送出', r.kind === 'error' ? r.reason : ''],
  }
  const [title, body] = msg[r.kind]
  return (
    <>
      <PageHeader title={title} eyebrow="學生回報" />
      <Surface radius={26} elevated className={cx('result', ok ? 'result-ok' : 'result-warn')} role="status">
        {ok ? <IconCheck size={28} /> : <IconInfo size={28} />}
        <p className="result-body">{body}</p>
        <div className="btn-row">
          <LinkButton href="#/" variant="primary">
            回到首頁查看車況
          </LinkButton>
          <Button onClick={again}>{ok ? '回報其他狀況' : '返回修改'}</Button>
        </div>
      </Surface>
    </>
  )
}
