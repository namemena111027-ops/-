import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveDisplay, isOfficial, pickRelevantTrip, stopPassed, tripWindow } from '../../src/lib/status'
import type { SourceType, TripStatusValue } from '../../src/types/domain'
import { at, DAY, offline, online, status, trip } from '../fixtures'

const base = { trip: trip(), status: null, now: at('06:58'), connection: online, today: DAY }

test('沒有任何資料時顯示「尚未確認」，不會顯示正常', () => {
  const d = deriveDisplay(base)
  assert.equal(d.kind, 'unconfirmed')
  assert.equal(d.badge, '尚未確認')
  assert.equal(d.official, false)
  assert.match(d.detail, /不代表一切正常/)
})

test('學生回報來源永遠不能產生正式的準點、延誤或取消', () => {
  for (const s of ['confirmed_on_time', 'confirmed_delayed', 'confirmed_cancelled', 'completed'] as const) {
    const d = deriveDisplay({ ...base, status: status({ status: s, source_type: 'student_report' }) })
    assert.equal(d.kind, 'unconfirmed', s)
    assert.equal(d.official, false)
  }
})

test('任何狀態組合下，只有有效期限內的官方來源才會顯示正式車況', () => {
  const sources: SourceType[] = ['none', 'student_report', 'school_confirmed', 'gps', 'system']
  const values: TripStatusValue[] = ['unknown', 'scheduled', 'confirmed_on_time', 'confirmed_delayed', 'confirmed_cancelled', 'completed', 'stale']
  const validity = [null, at('07:30').toISOString(), at('06:50').toISOString()]
  for (const source_type of sources)
    for (const v of values)
      for (const valid_until of validity) {
        const st = status({ status: v, source_type, valid_until })
        const d = deriveDisplay({ ...base, status: st })
        if (['on_time', 'delayed', 'cancelled', 'completed'].includes(d.kind)) {
          assert.ok(isOfficial(st), `${source_type}/${v} produced ${d.kind}`)
          assert.ok(!valid_until || new Date(valid_until) > base.now, `expired ${source_type}/${v} produced ${d.kind}`)
          assert.equal(d.official, true)
        }
      }
})

test('校方確認且在有效期限內：按表定行駛', () => {
  const d = deriveDisplay({ ...base, status: status() })
  assert.equal(d.kind, 'on_time')
  assert.equal(d.official, true)
  assert.equal(d.sourceLabel, '校方確認')
  assert.equal(d.validUntil, status().valid_until)
})

test('超過有效期限的確認顯示為已過期，並保留最後已知狀態', () => {
  const d = deriveDisplay({ ...base, now: at('07:15'), status: status() })
  assert.equal(d.kind, 'stale')
  assert.equal(d.badge, '已過期')
  assert.equal(d.lastKnown?.kind, 'on_time')
  assert.match(d.detail, /請勿依此判斷/)
})

test('狀態本身標記為 stale 時不顯示先前狀態', () => {
  const d = deriveDisplay({ ...base, status: status({ status: 'stale', valid_until: null }) })
  assert.equal(d.kind, 'stale')
  assert.equal(d.lastKnown, null)
})

test('延誤但沒有確認的新時間時，不顯示預估到站時間', () => {
  const d = deriveDisplay({ ...base, status: status({ status: 'confirmed_delayed' }) })
  assert.equal(d.kind, 'delayed')
  assert.equal(d.eta, null)
  assert.equal(d.etaNote, '新的到站時間尚未確認')
})

test('延誤且校方提供新時間時才顯示', () => {
  const d = deriveDisplay({ ...base, status: status({ status: 'confirmed_delayed', new_eta: at('07:20').toISOString() }) })
  assert.equal(d.eta, at('07:20').toISOString())
  assert.match(d.etaNote ?? '', /07:20/)
})

test('取消且沒有替代方案時，給出安全提醒', () => {
  const d = deriveDisplay({ ...base, status: status({ status: 'confirmed_cancelled' }) })
  assert.equal(d.kind, 'cancelled')
  assert.equal(d.alternative, null)
  assert.match(d.detail, /不要搭乘陌生人的車輛/)
})

test('取消且有確認的替代方案時顯示替代方案', () => {
  const d = deriveDisplay({ ...base, status: status({ status: 'confirmed_cancelled', alternative: '替代車 07:15 出發' }) })
  assert.equal(d.alternative, '替代車 07:15 出發')
})

test('網路中斷時顯示連線問題與最後更新時間，而不是「車沒來」', () => {
  const d = deriveDisplay({ ...base, status: status(), connection: offline(at('06:50').toISOString()) })
  assert.equal(d.kind, 'offline')
  assert.equal(d.badge, '連線中斷')
  assert.match(d.detail, /最後一次成功更新/)
  assert.equal(d.lastKnown?.kind, 'on_time')
  const never = deriveDisplay({ ...base, connection: offline(null) })
  assert.match(never.detail, /不代表校車沒有來/)
  assert.equal(never.lastKnown, null)
})

test('沒有班次與未來班次', () => {
  assert.equal(deriveDisplay({ ...base, trip: null }).kind, 'no_service')
  const tomorrow = deriveDisplay({ ...base, trip: trip({}, '2026-11-29') })
  assert.equal(tomorrow.kind, 'upcoming')
  assert.match(tomorrow.detail, /表定時間不代表實際車況/)
})

test('表定時間已過仍沒有確認時，說明清楚', () => {
  const d = deriveDisplay({ ...base, now: at('09:00') })
  assert.equal(d.kind, 'unconfirmed')
  assert.match(d.detail, /表定時間已過/)
})

test('班次時間範圍包含 20 分鐘緩衝', () => {
  assert.equal(new Date(tripWindow(trip()).end).getTime(), at('07:30').getTime())
})

test('只有官方來源能標記已通過站點', () => {
  assert.equal(stopPassed(status({ passed_stop_ids: ['s1'] }), 's1'), true)
  assert.equal(stopPassed(status({ passed_stop_ids: ['s1'], source_type: 'student_report' }), 's1'), false)
  assert.equal(stopPassed(null, 's1'), false)
})

test('挑選目前相關的班次：進行中、下一班、隔天', () => {
  const am = trip({ id: 'am', scheduled_departure: at('06:35').toISOString() })
  const pm = trip({
    id: 'pm',
    scheduled_departure: at('16:40').toISOString(),
    scheduled_arrivals: [
      { stop_id: 's3', time: at('16:40').toISOString() },
      { stop_id: 's1', time: at('17:10').toISOString() },
    ],
  })
  const next = trip({ id: 'next', scheduled_departure: at('06:35', '2026-11-29').toISOString() }, '2026-11-29')
  const off = trip({ id: 'off', active: false, scheduled_departure: at('06:00').toISOString() })
  const all = [pm, next, am, off]
  assert.equal(pickRelevantTrip(all, 'r1', at('06:00'), DAY)?.id, 'am')
  assert.equal(pickRelevantTrip(all, 'r1', at('12:00'), DAY)?.id, 'pm')
  assert.equal(pickRelevantTrip(all, 'r1', at('21:30'), DAY)?.id, 'next')
  assert.equal(pickRelevantTrip(all, 'other', at('06:00'), DAY), null)
  assert.equal(pickRelevantTrip([am, pm], 'r1', at('21:30'), DAY)?.id, 'pm')
})
