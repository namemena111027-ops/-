import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHash } from '../../src/lib/route'

test('雜湊路由：首頁、深層連結與查詢參數', () => {
  assert.equal(parseHash('').name, 'home')
  assert.equal(parseHash('#/').name, 'home')
  assert.deepEqual(parseHash('#/routes/demo-am').params, { id: 'demo-am' })
  assert.equal(parseHash('#/routes/demo-am/').name, 'route')
  assert.equal(parseHash('#//routes//x').name, 'route')
  const r = parseHash('#/report?route=demo-am&stop=stop-c')
  assert.equal(r.name, 'report')
  assert.equal(r.query.get('stop'), 'stop-c')
  assert.equal(parseHash('#/admin').name, 'admin')
  assert.deepEqual(parseHash('#/admin/audit').params, { section: 'audit' })
})

test('不存在的頁面與格式錯誤的網址不會讓網站當掉', () => {
  assert.equal(parseHash('#/nope').name, 'not_found')
  assert.equal(parseHash('#/routes/a/b').name, 'not_found')
  assert.deepEqual(parseHash('#/stops/%E0%A4%A').params, { id: '%E0%A4%A' })
  assert.deepEqual(parseHash('#/stops/%E7%A4%BA%E7%AF%84').params, { id: '示範' })
})
