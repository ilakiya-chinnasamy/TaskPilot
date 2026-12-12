import type { BadgeTone } from '../components/ui'
import type {
  ProjectPriority,
  ProjectStatus,
  TaskPriority,
  TaskStatus,
  WorkspaceRole,
} from '../types/api'

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  review: 'Review',
  done: 'Completed',
}

export const STATUS_TONES: Record<TaskStatus, BadgeTone> = {
  todo: 'slate',
  in_progress: 'indigo',
  review: 'amber',
  done: 'emerald',
}

export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
}

export const PRIORITY_TONES: Record<TaskPriority, BadgeTone> = {
  low: 'slate',
  medium: 'sky',
  high: 'amber',
  urgent: 'rose',
}

export const PROJECT_PRIORITY_LABELS: Record<ProjectPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
}

export const PROJECT_PRIORITY_TONES: Record<ProjectPriority, BadgeTone> = {
  low: 'slate',
  medium: 'sky',
  high: 'amber',
}

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  planning: 'Planning',
  in_progress: 'In Progress',
  completed: 'Completed',
}

export const PROJECT_STATUS_TONES: Record<ProjectStatus, BadgeTone> = {
  planning: 'amber',
  in_progress: 'indigo',
  completed: 'emerald',
}

export const ROLE_TONES: Record<WorkspaceRole, BadgeTone> = {
  owner: 'indigo',
  admin: 'sky',
  member: 'emerald',
  viewer: 'slate',
  client: 'sky',
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function isOverdueDate(
  dueDate: string | null | undefined,
  status: TaskStatus,
): boolean {
  if (!dueDate || status === 'done') return false
  const todayStr = new Date().toISOString().slice(0, 10)
  return dueDate < todayStr
}

export function getUserInitials(user: {
  username?: string | null
  first_name?: string | null
  last_name?: string | null
  full_name?: string | null
}): string {
  const full = (user.full_name || `${user.first_name || ''} ${user.last_name || ''}`).trim()
  if (full) {
    const parts = full.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    }
    return parts[0].slice(0, 2).toUpperCase()
  }
  return (user.username || 'U').slice(0, 2).toUpperCase()
}

export function formatUserDisplayName(user: {
  username: string
  first_name?: string | null
  last_name?: string | null
  full_name?: string | null
}): string {
  const full = (user.full_name || `${user.first_name || ''} ${user.last_name || ''}`).trim()
  return full ? `${full} (@${user.username})` : `@${user.username}`
}
