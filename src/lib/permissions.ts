// Client-side permission map. It only decides what to *show*.
// In live mode every write is enforced again by the database (RLS + security-definer functions);
// a modified browser cannot gain staff rights by changing this file or local state.
import type { Role } from '../types/domain'

export type Action =
  | 'view_public'
  | 'submit_report'
  | 'view_raw_reports'
  | 'moderate_report'
  | 'update_trip_status'
  | 'publish_announcement'
  | 'correct_announcement'
  | 'manage_schedule'
  | 'view_audit'
  | 'manage_staff'
  | 'manage_settings'

const MATRIX: Record<Role, Action[]> = {
  student: ['view_public', 'submit_report'],
  staff: [
    'view_public',
    'submit_report',
    'view_raw_reports',
    'moderate_report',
    'update_trip_status',
    'publish_announcement',
    'correct_announcement',
    'manage_schedule',
    'view_audit',
  ],
  maintainer: [
    'view_public',
    'submit_report',
    'view_raw_reports',
    'moderate_report',
    'update_trip_status',
    'publish_announcement',
    'correct_announcement',
    'manage_schedule',
    'view_audit',
    'manage_staff',
    'manage_settings',
  ],
}

export function can(role: Role | null | undefined, action: Action): boolean {
  return !!role && MATRIX[role].includes(action)
}

export const ROLE_LABEL: Record<Role, string> = { student: '學生', staff: '校方管理人員', maintainer: '平台維護者' }

/** Values coming back from the server are untrusted strings until checked. */
export function parseRole(v: unknown): Role {
  return v === 'staff' || v === 'maintainer' ? v : 'student'
}
