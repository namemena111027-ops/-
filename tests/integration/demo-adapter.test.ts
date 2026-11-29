// End-to-end flows through the demo adapter, without a browser: report → merge → staff verification →
// official status → announcement correction → audit log → history.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DemoAdapter } from '../../src/data/adapters/demo'
import { PermissionError } from '../../src/data/adapters/types'
import { deriveDisplay, pickRelevantTrip } from '../../src/lib/status'
import { serviceDate } from '../../src/lib/time'
import type { ScenarioKey } from '../../src/data/demo/seed'
import { installStorage } from '../fixtures'

const REAL = new Date('2026-11-28T12:00:00+08:00').getTime()

function make(scenario: ScenarioKey = 'unconfirmed') {
  let real = REAL
  const ad = new DemoAdapter({ persist: false, latencyMs: 0, realNow: () => real })
  ad.setScenario(scenario)
  return { ad, advance: (min: number) => (real += min * 60000) }
}

async function view(ad: DemoAdapter, route = 'demo-am') {
  const snap = await ad.getSnapshot()
  const now = ad.now()
  const today = serviceDate(now)
  const trip = pickRelevantTrip(snap.trips, route, now, today)
  const status = snap.statuses.find((s) => s.trip_id === trip?.id) ?? null
  return { snap, trip, d: deriveDisplay({ trip, status, now, today, connection: { state: 'online', lastSyncAt: snap.fetched_at, error: null } }) }
}

const input = (ad: DemoAdapter, stop = 'stop-c', type: 'not_arrived' | 'maybe_passed' = 'not_arrived') => ({
  route_id: 'demo-am',
  trip_id: `demo-am-${serviceDate(ad.now())}`,
  stop_id: stop,
  report_type: type,
})

test('展示資料全部標示為示範，不含捏造的聯絡電話', async () => {
  const { ad } = make()
  const { snap } = await view(ad)
  assert.equal(snap.mode, 'demo')
  assert.equal(snap.trips.length, 6)
  for (const r of snap.routes) assert.match(r.name, /示範/)
  for (const s of snap.stops) assert.match(s.name, /示範/)
  assert.ok(snap.notices.some((n) => /展示模式/.test(n.title)))
  assert.equal(snap.contact.value, null)
})

test('模擬時鐘：情境設定時間後，時間會隨真實時間前進', () => {
  const { ad, advance } = make('unconfirmed')
  const t0 = ad.now().getTime()
  assert.equal(new Date(t0).toISOString(), '2026-11-27T22:58:00.000Z') // 06:58 Taipei
  advance(3)
  assert.equal(ad.now().getTime() - t0, 3 * 60000)
})

test('沒有資料：顯示尚未確認', async () => {
  const { ad } = make('unconfirmed')
  assert.equal((await view(ad)).d.kind, 'unconfirmed')
})

test('學生回報與「我也遇到」：合併計數，但不會改變正式車況', async () => {
  const { ad } = make('reports')
  const before = (await view(ad)).snap.report_summaries.find((s) => s.stop_id === 'stop-c')
  assert.equal(before?.count, 4)
  const r = await ad.submitReport(input(ad))
  assert.equal(r.kind, 'joined')
  const after = await view(ad)
  assert.equal(after.snap.report_summaries.find((s) => s.stop_id === 'stop-c')?.count, 5)
  assert.equal(after.snap.statuses.length, 0)
  assert.equal(after.d.kind, 'unconfirmed', '回報不會變成正式車況')
  assert.equal((await ad.submitReport(input(ad))).kind, 'duplicate')
  assert.equal((await ad.joinReport('r-c-1')).kind, 'duplicate')
})

test('新回報建立後出現在公開摘要，並開啟事件給校方查證', async () => {
  const { ad } = make('unconfirmed')
  const r = await ad.submitReport(input(ad, 'stop-b', 'maybe_passed'))
  assert.equal(r.kind, 'created')
  const { snap } = await view(ad)
  assert.equal(snap.report_summaries.length, 1)
  assert.equal(ad.state.incidents.length, 1)
  assert.equal(ad.state.incidents[0].state, 'open')
})

test('回報驗證與頻率限制', async () => {
  const { ad, advance } = make('unconfirmed')
  assert.equal((await ad.submitReport({ ...input(ad), stop_id: 'nowhere' })).kind, 'invalid')
  assert.equal((await ad.submitReport({ ...input(ad), route_id: 'demo-pm' })).kind, 'invalid')
  for (const stop of ['stop-a', 'stop-b', 'stop-c', 'stop-d', 'stop-school']) assert.equal((await ad.submitReport(input(ad, stop))).kind, 'created', stop)
  advance(11)
  const r = await ad.submitReport(input(ad, 'stop-a', 'maybe_passed'))
  assert.equal(r.kind, 'rate_limited')
  assert.ok(r.kind === 'rate_limited' && r.retry_after_min >= 1 && r.retry_after_min <= 60)
})

test('網路中斷：讀取失敗、回報不送出，而不是假裝成功', async () => {
  const { ad } = make('unconfirmed')
  ad.setOffline(true)
  await assert.rejects(() => ad.getSnapshot(), /網路連線中斷/)
  const r = await ad.submitReport(input(ad))
  assert.equal(r.kind, 'error')
  ad.setOffline(false)
  assert.equal((await ad.getSnapshot()).mode, 'demo')
})

test('未登入不能使用管理功能；學生角色也不能', async () => {
  const { ad } = make('reports')
  await assert.rejects(() => ad.admin().listReports(), PermissionError)
  await assert.rejects(
    () => ad.admin().setTripStatus({ trip_id: input(ad).trip_id, status: 'confirmed_on_time', explanation: '', new_eta: null, alternative: null, valid_minutes: 30, passed_stop_ids: [] }),
    PermissionError,
  )
  await assert.rejects(() => ad.signIn(), /展示模式沒有真正的登入/)
})

test('校方查證流程：處理事件 → 確認延誤 → 學生端看到正式狀態 → 稽核紀錄', async () => {
  const { ad } = make('reports')
  ad.demoSignIn('staff')
  const api = ad.admin()
  const incidents = await api.listIncidents()
  await api.updateIncident(incidents[0].id, 'verifying', { kind: 'contacted_dispatch', text: '已聯絡司機（內部備註）' })
  const tripId = input(ad).trip_id
  await api.setTripStatus({ trip_id: tripId, status: 'confirmed_delayed', explanation: '交通管制', new_eta: null, alternative: null, valid_minutes: 30, passed_stop_ids: [] })
  const { d, snap } = await view(ad)
  assert.equal(d.kind, 'delayed')
  assert.equal(d.official, true)
  assert.equal(d.etaNote, '新的到站時間尚未確認')
  assert.equal(snap.statuses[0].source_type, 'school_confirmed')
  const audit = await api.listAudit()
  assert.deepEqual(
    audit.map((x) => x.action),
    ['set_trip_status', 'update_incident'],
  )
  assert.ok(audit.every((x) => x.actor_role === '校方管理人員（展示）'))
  await assert.rejects(
    () => api.setTripStatus({ trip_id: tripId, status: 'confirmed_cancelled', explanation: '  ', new_eta: null, alternative: null, valid_minutes: 30, passed_stop_ids: [] }),
    /取消班次必須填寫原因/,
  )
  await assert.rejects(() => api.setTripStatus({ trip_id: 'nope', status: 'confirmed_on_time', explanation: '', new_eta: null, alternative: null, valid_minutes: 30, passed_stop_ids: [] }), /找不到班次/)
  assert.equal((await api.listAudit()).length, 2, '失敗的操作不寫入稽核紀錄')
})

test('有效期限過後，正式狀態自動顯示為已過期', async () => {
  const { ad, advance } = make('unconfirmed')
  ad.demoSignIn('staff')
  await ad.admin().setTripStatus({ trip_id: input(ad).trip_id, status: 'confirmed_on_time', explanation: '', new_eta: null, alternative: null, valid_minutes: 10, passed_stop_ids: [] })
  assert.equal((await view(ad)).d.kind, 'on_time')
  advance(11)
  const { d } = await view(ad)
  assert.equal(d.kind, 'stale')
  assert.equal(d.lastKnown?.kind, 'on_time')
})

test('公告：發布 → 更正（舊公告保留並標示）→ 撤銷', async () => {
  const { ad } = make('unconfirmed')
  ad.demoSignIn('staff')
  const api = ad.admin()
  const tripId = input(ad).trip_id
  const draft = {
    title: '上學班次延誤',
    content: '今天上學班次延誤約 15 分鐘，請在站點等候。',
    kind: 'delay' as const,
    severity: 'warning' as const,
    affected_routes: ['demo-am'],
    affected_trips: [tripId],
    expires_at: null,
  }
  await assert.rejects(() => api.publishAnnouncement({ ...draft, affected_trips: [] }, null), /必須指定受影響的班次/)
  const id = await api.publishAnnouncement(draft, null)
  const fix = await api.correctAnnouncement(id, { ...draft, title: '更正：延誤時間尚未確認', content: '延誤屬實，但時間尚未確認，確認後再公告。' }, '延誤時間未經確認')
  const all = await api.listAnnouncements()
  const old = all.find((a) => a.id === id)
  const neu = all.find((a) => a.id === fix)
  assert.equal(old?.status, 'corrected')
  assert.equal(old?.status_note, '延誤時間未經確認')
  assert.equal(neu?.kind, 'correction')
  assert.equal(neu?.corrects_id, id)
  await assert.rejects(() => api.correctAnnouncement(id, draft, '再改一次'), /只有有效的公告可以更正/)
  await api.retractAnnouncement(fix, '資訊有誤')
  await assert.rejects(() => api.retractAnnouncement(fix, '再撤一次'), /不能撤銷/)
  const snap = await ad.getSnapshot()
  assert.deepEqual(snap.announcements.map((a) => a.status).sort(), ['corrected', 'retracted'])
  assert.deepEqual(
    (await api.listAudit()).map((x) => x.action),
    ['retract_announcement', 'correct_announcement', 'publish_announcement'],
  )
})

test('班表管理：時間必須遞增；修改後學生端立即看到', async () => {
  const { ad } = make('unconfirmed')
  ad.demoSignIn('staff')
  const api = ad.admin()
  const t = (await ad.getSnapshot()).trips.find((x) => x.id === input(ad).trip_id)
  assert.ok(t)
  const reversed = { ...t, scheduled_arrivals: [...t.scheduled_arrivals].reverse() }
  await assert.rejects(() => api.saveTrip(reversed), /依停靠順序遞增/)
  await api.saveTrip({ ...t, label: '上學班次（調整）' })
  assert.equal((await ad.getSnapshot()).trips.find((x) => x.id === t.id)?.label, '上學班次（調整）')
})

test('歷史紀錄：沒有事件就是空的；有事件時不外洩內部備註', async () => {
  const { ad } = make('unconfirmed')
  assert.deepEqual(await ad.getHistory(), [])
  await ad.submitReport(input(ad))
  ad.demoSignIn('staff')
  const api = ad.admin()
  const [inc] = await api.listIncidents()
  await api.updateIncident(inc.id, 'confirmed', { kind: 'verification_result', text: 'SECRET 內部備註' })
  const h = await ad.getHistory()
  assert.equal(h.length, 1)
  assert.equal(h[0].kind, '學生回報異常')
  assert.doesNotMatch(JSON.stringify(h), /SECRET/)
  assert.deepEqual(
    h[0].updates.map((u) => u.text),
    ['收到學生回報', '校方已確認'],
  )
})

test('各展示情境的畫面狀態', async () => {
  const expect: [ScenarioKey, string][] = [
    ['delayed', 'delayed'],
    ['cancelled', 'cancelled'],
    ['on_time', 'on_time'],
    ['stale', 'stale'],
    ['correction', 'delayed'],
    ['evening', 'upcoming'],
  ]
  for (const [k, kind] of expect) {
    const { ad } = make(k)
    assert.equal((await view(ad)).d.kind, kind, k)
  }
  const { ad } = make('cancelled')
  assert.match((await view(ad)).d.alternative ?? '', /替代車輛/)
  await assert.rejects(() => make('offline').ad.getSnapshot())
})

test('展示資料只存在這台裝置；超過 12 小時的舊資料會重新開始', () => {
  const s = installStorage()
  try {
    let real = REAL
    const a = new DemoAdapter({ latencyMs: 0, realNow: () => real })
    a.setScenario('delayed')
    assert.ok(s.local.keys().includes('cbw-demo-v1'))
    const b = new DemoAdapter({ latencyMs: 0, realNow: () => real })
    assert.equal(b.state.scenario, 'delayed')
    a.demoSignIn('staff')
    assert.ok(s.session.getItem('cbw-demo-session'), '展示角色只存在這個分頁')
    real += 13 * 3600_000
    const c = new DemoAdapter({ latencyMs: 0, realNow: () => real })
    assert.equal(c.state.scenario, 'unconfirmed')
  } finally {
    s.restore()
  }
})

test('新增班次需要管理權限，複製後獨立停用', async () => {
  const { ad } = make()
  const { trip } = await view(ad)
  assert.ok(trip)
  const copy = {...trip, id:'extra', label:'加班車'}
  const api = ad.admin()
  await assert.rejects(() => api.createTrip(copy))
  ad.demoSignIn('staff')
  await api.createTrip(copy)
  await assert.rejects(() => api.createTrip(copy))
  await api.saveTrip({...copy, active:false})
  const snap = await ad.getSnapshot()
  assert.equal(snap.trips.find(t => t.id === copy.id)?.active, false)
  assert.equal(snap.trips.find(t => t.id === trip.id)?.active, true)
})
