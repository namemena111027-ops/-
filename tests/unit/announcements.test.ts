import { test } from 'node:test'
import assert from 'node:assert/strict'
import { announcementView, isAnnouncementActive, needsStrongConfirm, sanitizeText, validateDraft, type AnnouncementDraft } from '../../src/lib/announcements'
import type { Announcement } from '../../src/types/domain'
import { at } from '../fixtures'

const a = (over: Partial<Announcement> = {}): Announcement => ({
  id: 'a1',
  title: '測試公告',
  content: '測試公告內容',
  kind: 'general',
  severity: 'info',
  affected_routes: ['r1'],
  affected_trips: [],
  published_at: at('06:50').toISOString(),
  expires_at: at('09:00').toISOString(),
  author_role: '校方',
  status: 'published',
  corrects_id: null,
  status_note: null,
  ...over,
})

test('公告狀態：有效、尚未生效、已失效、已更正、已撤銷、草稿', () => {
  const now = at('07:00')
  assert.equal(announcementView(a(), now), 'active')
  assert.equal(announcementView(a({ published_at: at('07:30').toISOString() }), now), 'scheduled')
  assert.equal(announcementView(a({ expires_at: at('07:00').toISOString() }), now), 'expired')
  assert.equal(announcementView(a({ status: 'corrected' }), now), 'corrected')
  assert.equal(announcementView(a({ status: 'retracted' }), now), 'retracted')
  assert.equal(announcementView(a({ status: 'draft' }), now), 'draft')
  assert.equal(announcementView(a({ published_at: null }), now), 'draft')
  assert.equal(announcementView(a({ expires_at: null }), at('23:00')), 'active')
  assert.equal(isAnnouncementActive(a({ status: 'corrected' }), now), false)
})

const draft = (over: Partial<AnnouncementDraft> = {}): AnnouncementDraft => ({
  title: '上學班次延誤',
  content: '今天上學班次延誤，新的時間確認後再公告。',
  kind: 'delay',
  severity: 'warning',
  affected_routes: ['r1'],
  affected_trips: ['t1'],
  expires_at: at('09:00').toISOString(),
  ...over,
})

test('公告草稿驗證', () => {
  const now = at('07:00')
  assert.deepEqual(validateDraft(draft(), now), [])
  assert.ok(validateDraft(draft({ title: '短' }), now).includes('標題至少 4 個字。'))
  assert.ok(validateDraft(draft({ title: 'x'.repeat(61) }), now).includes('標題不超過 60 個字。'))
  assert.ok(validateDraft(draft({ content: '太短' }), now).some((e) => e.startsWith('內容至少')))
  assert.ok(validateDraft(draft({ affected_routes: [] }), now).includes('請選擇受影響的路線。'))
  assert.ok(validateDraft(draft({ affected_trips: [] }), now).includes('延誤與取消公告必須指定受影響的班次。'))
  assert.deepEqual(validateDraft(draft({ kind: 'general', affected_trips: [] }), now), [])
  assert.ok(validateDraft(draft({ expires_at: at('06:59').toISOString() }), now).includes('有效期限必須晚於現在。'))
  assert.ok(validateDraft(draft({ title: '   短   ' }), now).includes('標題至少 4 個字。'), '前後空白不計入字數')
})

test('公告文字只當純文字處理：移除控制字元，保留換行，不轉成 HTML', () => {
  assert.equal(sanitizeText('  第一行\n第二行\u0007  '), '第一行\n第二行')
  assert.equal(sanitizeText('<img src=x onerror=alert(1)>'), '<img src=x onerror=alert(1)>')
})

test('取消或重要公告需要二次確認', () => {
  assert.equal(needsStrongConfirm({ kind: 'cancellation', severity: 'info' }), true)
  assert.equal(needsStrongConfirm({ kind: 'general', severity: 'critical' }), true)
  assert.equal(needsStrongConfirm({ kind: 'delay', severity: 'warning' }), false)
})
