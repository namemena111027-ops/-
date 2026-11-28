import type { Announcement, AnnouncementKind, Severity } from '../types/domain'

export type AnnouncementView = 'active' | 'scheduled' | 'expired' | 'corrected' | 'retracted' | 'draft'

export function announcementView(a: Announcement, now: Date): AnnouncementView {
  if (a.status === 'draft') return 'draft'
  if (a.status === 'retracted') return 'retracted'
  if (a.status === 'corrected') return 'corrected'
  if (!a.published_at) return 'draft'
  const t = now.getTime()
  if (new Date(a.published_at).getTime() > t) return 'scheduled'
  if (a.expires_at && new Date(a.expires_at).getTime() <= t) return 'expired'
  return 'active'
}

export const isAnnouncementActive = (a: Announcement, now: Date) => announcementView(a, now) === 'active'

export const KIND_LABEL: Record<AnnouncementKind, string> = {
  delay: '延誤',
  cancellation: '班次取消',
  alternative: '替代安排',
  general: '一般公告',
  correction: '更正',
}

export const SEVERITY_LABEL: Record<Severity, string> = { info: '一般', warning: '注意', critical: '重要' }

export const VIEW_LABEL: Record<AnnouncementView, string> = {
  active: '有效',
  scheduled: '尚未生效',
  expired: '已失效',
  corrected: '已更正（請看更正後的公告）',
  retracted: '已撤銷',
  draft: '草稿',
}

export interface AnnouncementDraft {
  title: string
  content: string
  kind: AnnouncementKind
  severity: Severity
  affected_routes: string[]
  affected_trips: string[]
  expires_at: string | null
}

export function validateDraft(d: AnnouncementDraft, now: Date): string[] {
  const e: string[] = []
  const title = d.title.trim()
  const content = d.content.trim()
  if (title.length < 4) e.push('標題至少 4 個字。')
  if (title.length > 60) e.push('標題不超過 60 個字。')
  if (content.length < 10) e.push('內容至少 10 個字，請寫清楚影響範圍與下一步。')
  if (content.length > 1000) e.push('內容不超過 1000 個字。')
  if (!d.affected_routes.length) e.push('請選擇受影響的路線。')
  if ((d.kind === 'cancellation' || d.kind === 'delay') && !d.affected_trips.length) e.push('延誤與取消公告必須指定受影響的班次。')
  if (d.expires_at && new Date(d.expires_at).getTime() <= now.getTime()) e.push('有效期限必須晚於現在。')
  return e
}

/** Plain text only: announcements are rendered as text nodes, never as HTML. */
export const sanitizeText = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim()

/** Major announcements need a second, explicit confirmation step. */
export const needsStrongConfirm = (d: Pick<AnnouncementDraft, 'kind' | 'severity'>) => d.kind === 'cancellation' || d.severity === 'critical'
