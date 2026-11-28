import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkRateLimit, findJoinable, LIMITS, publicSummaryText, reportWindow, summarize, validateReport } from '../../src/lib/reports'
import type { ReportInput } from '../../src/types/domain'
import { at, DAY, report, trip } from '../fixtures'

const input: ReportInput = { route_id: 'r1', trip_id: `t-${DAY}`, stop_id: 's2', report_type: 'not_arrived' }

test('回報必須選齊路線、站點、班次與類型', () => {
  assert.match(validateReport({ ...input, stop_id: undefined }, trip(), at('06:55')) ?? '', /請先選擇/)
  assert.equal(validateReport({ ...input, report_type: 'bogus' as never }, trip(), at('06:55')), '問題類型不正確。')
})

test('班次不符、停用或不停靠時拒絕', () => {
  assert.match(validateReport(input, undefined, at('06:55')) ?? '', /找不到這個班次/)
  assert.match(validateReport({ ...input, route_id: 'r2' }, trip(), at('06:55')) ?? '', /找不到這個班次/)
  assert.match(validateReport(input, trip({ active: false }), at('06:55')) ?? '', /找不到這個班次/)
  assert.equal(validateReport({ ...input, stop_id: 's9' }, trip(), at('06:55')), '這個班次不停靠所選的站點。')
})

test('回報時段：站點表定時間前 30 分鐘到後 90 分鐘', () => {
  const w = reportWindow(trip(), 's2')
  assert.equal(w?.opens.getTime(), at('06:20').getTime())
  assert.equal(w?.closes.getTime(), at('08:20').getTime())
  assert.match(validateReport(input, trip(), at('06:19')) ?? '', /06:20 開放/)
  assert.equal(validateReport(input, trip(), at('06:20')), null)
  assert.equal(validateReport(input, trip(), at('08:20')), null)
  assert.equal(validateReport(input, trip(), at('08:21')), '這個班次的回報時間已經結束。')
})

test('同一人同一站 10 分鐘內只能回報一次', () => {
  const h = [{ trip_id: input.trip_id, stop_id: 's2', at: at('06:50').toISOString(), report_id: 'r-1' }]
  assert.deepEqual(checkRateLimit(h, input, at('06:59')), { ok: false, kind: 'duplicate', report_id: 'r-1' })
  assert.deepEqual(checkRateLimit(h, input, at('07:00')), { ok: true })
  assert.deepEqual(checkRateLimit(h, { ...input, stop_id: 's3' }, at('06:51')), { ok: true })
})

test('同一人一小時最多 5 次，並計算需要等待的分鐘數', () => {
  const h = ['06:10', '06:20', '06:30', '06:40', '06:50'].map((t, i) => ({ trip_id: `x${i}`, stop_id: 's1', at: at(t).toISOString(), report_id: `r${i}` }))
  const r = checkRateLimit(h, input, at('07:00'))
  assert.deepEqual(r, { ok: false, kind: 'rate_limited', retry_after_min: 10 })
  assert.deepEqual(checkRateLimit(h, input, at('07:11')), { ok: true })
  assert.equal(LIMITS.perHour, 5)
})

test('可加入的既有回報：同班次、同站、同類型，且仍有效', () => {
  const rs = [
    report({ id: 'old', created_at: at('06:40').toISOString() }),
    report({ id: 'new', created_at: at('06:50').toISOString() }),
    report({ id: 'type', report_type: 'maybe_passed' }),
    report({ id: 'dismissed', moderation_status: 'dismissed', created_at: at('06:58').toISOString() }),
    report({ id: 'expired', created_at: at('06:59').toISOString(), expires_at: at('06:59').toISOString() }),
  ]
  assert.equal(findJoinable(rs, input, at('07:00'))?.id, 'new')
  assert.equal(findJoinable(rs, { ...input, stop_id: 's3' }, at('07:00')), null)
})

test('公開摘要只包含有效回報，且不含任何回報者資料', () => {
  const rs = [
    report({ id: 'a', created_at: at('06:50').toISOString(), count: 3 }),
    report({ id: 'b', created_at: at('06:55').toISOString() }),
    report({ id: 'c', moderation_status: 'dismissed' }),
    report({ id: 'd', expires_at: at('06:56').toISOString() }),
  ]
  const s = summarize(rs, at('07:00'))
  assert.deepEqual(
    s.map((x) => x.report_id),
    ['b', 'a'],
  )
  assert.deepEqual(Object.keys(s[0]).sort(), ['count', 'latest_at', 'report_id', 'report_type', 'stop_id', 'trip_id'])
})

test('公開摘要文字明確說明尚未經校方確認', () => {
  const t = publicSummaryText({ report_type: 'not_arrived', count: 4 })
  assert.equal(t, '近期收到 4 人回報「尚未見到校車」，尚未經校方確認。')
})
