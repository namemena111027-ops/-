// The live adapter against a scripted fake Supabase. Checks what the browser actually sends:
// only the publishable key, the user's own token, server-side functions for every write, and
// no demo data when the backend is unreachable.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LiveAdapter, NetworkError } from '../../src/data/adapters/live'
import { PermissionError } from '../../src/data/adapters/types'

const URL_ = 'https://example.supabase.co'
const KEY = 'sb_publishable_test_key'

interface Call {
  method: string
  path: string
  auth: string
  apikey: string
  body: unknown
}

function fake(routes: Record<string, (body: unknown, call: Call) => { status?: number; json: unknown }>) {
  const calls: Call[] = []
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(input))
    const h = new Headers(init?.headers)
    const call: Call = {
      method: init?.method ?? 'GET',
      path: u.pathname + u.search,
      auth: h.get('Authorization') ?? '',
      apikey: h.get('apikey') ?? '',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    calls.push(call)
    const key = Object.keys(routes).find((k) => {
      const [m, p] = k.split(' ')
      return m === call.method && call.path.startsWith(p)
    })
    if (!key) return new Response(JSON.stringify({ message: `unrouted ${call.method} ${call.path}` }), { status: 404 })
    const r = routes[key](call.body, call)
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 })
  }) as typeof fetch
  return { calls, impl }
}

const empty = {
  'GET /rest/v1/routes': () => ({ json: [{ id: 'r1', name: '草屯線', code: null, description: '', direction: '', active: true, created_at: '', updated_at: '' }] }),
  'GET /rest/v1/stops': () => ({ json: [] }),
  'GET /rest/v1/route_stops': () => ({ json: [] }),
  'GET /rest/v1/scheduled_trips': () => ({ json: [{ id: 'trip/1', route_id: 'r1', service_date: '2026-11-28', direction: '', label: 'x', scheduled_departure: '', scheduled_arrivals: [], active: true }] }),
  'GET /rest/v1/trip_status': () => ({ json: [] }),
  'GET /rest/v1/announcements': () => ({ json: [] }),
  'POST /rest/v1/rpc/public_report_summaries': () => ({ json: [] }),
  'GET /rest/v1/system_notices': () => ({ json: [] }),
  'GET /rest/v1/app_settings': () => ({ json: [{ key: 'school_contact', value: '049-0000000（測試）' }] }),
}

const tokens = (t: string) => ({ json: { access_token: t, refresh_token: `${t}-refresh`, expires_in: 3600 } })

test('讀取資料只使用公開金鑰，並把資料標示為正式模式', async () => {
  const f = fake(empty)
  const snap = await new LiveAdapter(URL_, KEY, f.impl).getSnapshot()
  assert.equal(snap.mode, 'live')
  assert.equal(snap.contact.value, '049-0000000（測試）')
  for (const c of f.calls) {
    assert.equal(c.apikey, KEY)
    assert.equal(c.auth, `Bearer ${KEY}`)
  }
  assert.ok(f.calls.some((c) => c.path.startsWith('/rest/v1/trip_status?') && c.path.includes('trip%2F1')), '班次 id 有正確編碼')
})

test('後端無法連線時直接回報錯誤，絕不改用展示資料', async () => {
  const down = (async () => {
    throw new TypeError('fetch failed')
  }) as typeof fetch
  const ad = new LiveAdapter(URL_, KEY, down)
  await assert.rejects(() => ad.getSnapshot(), NetworkError)
  assert.equal(ad.mode, 'live')
  const r = await ad.submitReport({ route_id: 'r1', trip_id: 't1', stop_id: 's1', report_type: 'not_arrived' })
  assert.deepEqual(r, { kind: 'error', reason: '目前無法連線，回報沒有送出。' })
})

test('沒有設定聯絡方式時明確說明，不自行補上電話', async () => {
  const f = fake({ ...empty, 'GET /rest/v1/app_settings': () => ({ json: [] }) })
  const snap = await new LiveAdapter(URL_, KEY, f.impl).getSnapshot()
  assert.equal(snap.contact.value, null)
  assert.match(snap.contact.note, /尚未設定/)
})

test('學生回報：先取得匿名身分，回報透過伺服器函式送出，之後重用同一身分', async () => {
  let signups = 0
  const f = fake({
    'POST /auth/v1/signup': () => (signups++, tokens('anon-token')),
    'POST /rest/v1/rpc/submit_report': (body) => ({ json: { kind: 'created', report_id: 'rep-1', echo: body } }),
    'POST /rest/v1/rpc/join_report': () => ({ json: { kind: 'rate_limited', retry_after_min: 12 } }),
  })
  const ad = new LiveAdapter(URL_, KEY, f.impl)
  const r = await ad.submitReport({ route_id: 'r1', trip_id: 't1', stop_id: 's1', report_type: 'not_arrived' })
  assert.deepEqual(r, { kind: 'created', report_id: 'rep-1' })
  const call = f.calls.find((c) => c.path === '/rest/v1/rpc/submit_report')
  assert.equal(call?.auth, 'Bearer anon-token')
  assert.deepEqual(call?.body, { p_trip_id: 't1', p_stop_id: 's1', p_report_type: 'not_arrived' })
  assert.deepEqual(await ad.joinReport('rep-1'), { kind: 'rate_limited', retry_after_min: 12 })
  assert.equal(signups, 1)
  assert.ok(!f.calls.some((c) => c.method !== 'GET' && /\/rest\/v1\/(student_reports|trip_status|announcements)/.test(c.path)), '不直接寫入資料表')
})

test('伺服器拒絕的回報原樣轉達原因', async () => {
  const f = fake({
    'POST /auth/v1/signup': () => tokens('anon'),
    'POST /rest/v1/rpc/submit_report': () => ({ json: { kind: 'invalid', reason: '目前不在這個站點的回報時段內。' } }),
  })
  const r = await new LiveAdapter(URL_, KEY, f.impl).submitReport({ route_id: 'r1', trip_id: 't1', stop_id: 's1', report_type: 'other' })
  assert.deepEqual(r, { kind: 'invalid', reason: '目前不在這個站點的回報時段內。' })
})

test('未登入時不能使用管理功能', async () => {
  const f = fake({})
  const ad = new LiveAdapter(URL_, KEY, f.impl)
  assert.equal(await ad.getSession(), null)
  await assert.rejects(() => ad.admin().listReports(), PermissionError)
  assert.equal(f.calls.length, 0)
})

test('校方登入：角色由伺服器決定；管理操作帶使用者自己的權杖呼叫伺服器函式', async () => {
  const f = fake({
    'POST /auth/v1/token?grant_type=password': () => tokens('staff-token'),
    'POST /rest/v1/rpc/my_role': () => ({ json: 'staff' }),
    'POST /rest/v1/rpc/set_trip_status': () => ({ json: null }),
    'POST /rest/v1/rpc/publish_announcement': () => ({ json: 'ann-1' }),
  })
  const ad = new LiveAdapter(URL_, KEY, f.impl)
  const s = await ad.signIn('staff@example.edu.tw', 'not-a-real-password')
  assert.deepEqual(s, { role: 'staff', label: '校方管理人員', demo: false })
  await ad.admin().setTripStatus({ trip_id: 't1', status: 'confirmed_delayed', explanation: '路況', new_eta: null, alternative: null, valid_minutes: 30, passed_stop_ids: [] })
  const id = await ad.admin().publishAnnouncement(
    { title: '延誤通知', content: '今天上學班次延誤，請留意。', kind: 'delay', severity: 'warning', affected_routes: ['r1'], affected_trips: ['t1'], expires_at: null },
    null,
  )
  assert.equal(id, 'ann-1')
  const st = f.calls.find((c) => c.path === '/rest/v1/rpc/set_trip_status')
  assert.equal(st?.auth, 'Bearer staff-token')
  assert.equal(st?.apikey, KEY)
  assert.deepEqual(st?.body, {
    p_trip_id: 't1',
    p_status: 'confirmed_delayed',
    p_explanation: '路況',
    p_new_eta: null,
    p_alternative: null,
    p_valid_minutes: 30,
    p_passed_stop_ids: [],
  })
})

test('伺服器回傳非預期的角色字串時，一律視為一般使用者', async () => {
  const f = fake({
    'POST /auth/v1/token?grant_type=password': () => tokens('t'),
    'POST /rest/v1/rpc/my_role': () => ({ json: 'superadmin' }),
  })
  const s = await new LiveAdapter(URL_, KEY, f.impl).signIn('a@b.c', 'x')
  assert.equal(s.role, 'student')
})

test('伺服器以權限錯誤拒絕時，前端顯示權限錯誤', async () => {
  const f = fake({
    'POST /auth/v1/token?grant_type=password': () => tokens('t'),
    'POST /rest/v1/rpc/my_role': () => ({ json: 'staff' }),
    'POST /rest/v1/rpc/retract_announcement': () => ({ status: 400, json: { code: '42501', message: '你沒有執行這個操作的權限' } }),
    'GET /rest/v1/audit_logs': () => ({ status: 401, json: { message: 'JWT expired' } }),
  })
  const ad = new LiveAdapter(URL_, KEY, f.impl)
  await ad.signIn('a@b.c', 'x')
  await assert.rejects(() => ad.admin().retractAnnouncement('a1', '原因'), PermissionError)
  await assert.rejects(() => ad.admin().listAudit(), PermissionError)
})

test('其他伺服器錯誤會帶出伺服器提供的訊息', async () => {
  const f = fake({
    'POST /auth/v1/token?grant_type=password': () => tokens('t'),
    'POST /rest/v1/rpc/my_role': () => ({ json: 'staff' }),
    'POST /rest/v1/rpc/save_trip': () => ({ status: 400, json: { code: '22023', message: '各站時間必須依停靠順序遞增' } }),
  })
  const ad = new LiveAdapter(URL_, KEY, f.impl)
  await ad.signIn('a@b.c', 'x')
  await assert.rejects(
    () => ad.admin().saveTrip({ id: 't1', route_id: 'r1', service_date: '2026-11-28', direction: '', label: 'x', scheduled_departure: '', scheduled_arrivals: [], active: true }),
    /各站時間必須依停靠順序遞增/,
  )
})
