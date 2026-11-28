import { test } from 'node:test'
import assert from 'node:assert/strict'
import { can, parseRole } from '../../src/lib/permissions'

test('學生只能查看與回報', () => {
  assert.equal(can('student', 'view_public'), true)
  assert.equal(can('student', 'submit_report'), true)
  for (const a of ['view_raw_reports', 'moderate_report', 'update_trip_status', 'publish_announcement', 'manage_schedule', 'view_audit', 'manage_staff'] as const)
    assert.equal(can('student', a), false, a)
})

test('校方人員可以管理車況與公告，但不能管理人員與系統設定', () => {
  for (const a of ['view_raw_reports', 'moderate_report', 'update_trip_status', 'publish_announcement', 'correct_announcement', 'manage_schedule', 'view_audit'] as const)
    assert.equal(can('staff', a), true, a)
  assert.equal(can('staff', 'manage_staff'), false)
  assert.equal(can('staff', 'manage_settings'), false)
})

test('平台維護者擁有全部權限；沒有角色時沒有任何權限', () => {
  assert.equal(can('maintainer', 'manage_staff'), true)
  assert.equal(can('maintainer', 'manage_settings'), true)
  assert.equal(can(null, 'view_public'), false)
  assert.equal(can(undefined, 'submit_report'), false)
})

test('伺服器回傳的角色字串視為不可信：未知值一律當成學生', () => {
  assert.equal(parseRole('staff'), 'staff')
  assert.equal(parseRole('maintainer'), 'maintainer')
  for (const v of ['admin', 'STAFF', '', null, undefined, 1, { role: 'staff' }]) assert.equal(parseRole(v), 'student')
})
