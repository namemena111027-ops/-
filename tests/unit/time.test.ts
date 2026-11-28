import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDays, dayLabel, fmtTime, isValidIso, minutesBetween, relative, serviceDate, taipeiAt } from '../../src/lib/time'

test('服務日期以台北時間計算，跨越 UTC 日期邊界時仍正確', () => {
  assert.equal(serviceDate('2026-11-28T15:59:00Z'), '2026-11-28') // 23:59 in Taipei
  assert.equal(serviceDate('2026-11-28T16:00:00Z'), '2026-11-29') // 00:00 in Taipei
  assert.equal(serviceDate(new Date('2026-11-27T22:35:00Z')), '2026-11-28')
})

test('日期加減跨月、跨年與閏年', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(addDays('2028-03-01', -1), '2028-02-29')
  assert.equal(addDays('2026-11-28', 0), '2026-11-28')
})

test('台北牆上時間轉換成正確的時刻（UTC+8，沒有日光節約）', () => {
  assert.equal(new Date(taipeiAt('2026-11-28', '06:35')).toISOString(), '2026-11-27T22:35:00.000Z')
  assert.equal(new Date(taipeiAt('2026-07-01', '06:35')).toISOString(), '2026-06-30T22:35:00.000Z')
})

test('時間格式化固定使用台北時區、24 小時制，缺值與錯誤值顯示破折號', () => {
  assert.equal(fmtTime('2026-11-27T22:35:00Z'), '06:35')
  assert.equal(fmtTime('2026-11-28T09:05:00Z'), '17:05')
  assert.equal(fmtTime(null), '—')
  assert.equal(fmtTime(undefined), '—')
  assert.equal(fmtTime('not-a-date'), '—')
  assert.equal(isValidIso('not-a-date'), false)
  assert.equal(isValidIso('2026-11-28T06:35:00+08:00'), true)
})

test('今天、明天、昨天的標籤依台北日期判斷', () => {
  const now = new Date('2026-11-28T00:10:00+08:00')
  assert.equal(dayLabel('2026-11-28', now), '今天')
  assert.equal(dayLabel('2026-11-29', now), '明天')
  assert.equal(dayLabel('2026-11-27', now), '昨天')
  assert.match(dayLabel('2026-12-01', now), /12/)
})

test('相對時間文字', () => {
  const now = new Date('2026-11-28T07:00:00+08:00')
  assert.equal(relative(null, now), '沒有紀錄')
  assert.equal(relative('2026-11-28T07:00:20+08:00', now), '剛剛')
  assert.equal(relative('2026-11-28T06:55:00+08:00', now), '5 分鐘前')
  assert.equal(relative('2026-11-28T04:30:00+08:00', now), '2 小時前')
  assert.match(relative('2026-11-26T07:00:00+08:00', now), /07:00/)
  assert.equal(minutesBetween('2026-11-28T06:00:00+08:00', '2026-11-28T06:45:00+08:00'), 45)
})
