import { useEffect, useState } from 'react'
import { useApp } from '../app/AppState'
import { PageHeader } from '../components/layout'
import { EmptyState, ErrorState, LoadingState, Surface, cx } from '../components/ui'
import type { HistoryItem } from '../data/adapters/types'
import { dayLabel, fmtTime } from '../lib/time'

export function HistoryPage() {
  const { adapter, snapshot, now, connection } = useApp()
  const [items, setItems] = useState<HistoryItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = () => {
    setError(null)
    adapter
      .getHistory()
      .then(setItems)
      .catch((e: Error) => setError(e.message))
  }
  useEffect(load, [adapter, snapshot?.fetched_at])
  return (
    <>
      <PageHeader title="歷史紀錄" eyebrow="History">
        只列出系統真正記錄過的事件：學生回報、校方確認與處理進度。沒有紀錄時就顯示空白，不會補上推測的資料。
        {adapter.mode === 'demo' && <span className="block small">（展示模式：以下是這台裝置上的模擬事件。）</span>}
      </PageHeader>
      {error ? (
        <ErrorState title="暫時無法取得歷史紀錄" body={connection.state === 'offline' ? '目前沒有網路連線。' : error} onRetry={load} />
      ) : !items ? (
        <LoadingState label="正在載入歷史紀錄…" />
      ) : items.length === 0 ? (
        <EmptyState title="還沒有任何異常紀錄" body="當有學生回報或校方更新班次狀態時，會出現在這裡。" />
      ) : (
        <ul className="card-list" aria-label="歷史紀錄">
          {items.map((it, i) => (
            <Surface as="li" key={`${it.trip_id}-${i}`} radius={22} className="history-item">
              <div className="route-card-head">
                <div>
                  <h2 className="route-name">
                    {dayLabel(it.date, now)}・{snapshot?.routes.find((r) => r.id === it.route_id)?.name ?? it.route_id}
                  </h2>
                  <p className="small muted">{it.trip_label}</p>
                </div>
                <div className="pills">
                  <span className="pill">{it.kind}</span>
                  <span className={cx('pill', it.confirmed ? 'pill-ok' : 'pill-unconfirmed')}>{it.confirmed ? '已確認' : '未確認'}</span>
                  <span className={cx('pill', it.resolved ? 'pill-ok' : 'pill-open')}>{it.resolved ? '已處理' : '處理中'}</span>
                </div>
              </div>
              <ol className="mini-timeline">
                {it.updates.map((u, j) => (
                  <li key={j}>
                    <time dateTime={u.at}>{fmtTime(u.at)}</time> {u.text}
                  </li>
                ))}
              </ol>
            </Surface>
          ))}
        </ul>
      )}
    </>
  )
}
