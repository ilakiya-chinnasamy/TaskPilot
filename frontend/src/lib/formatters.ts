import type { BadgeTone } from '../components/ui'
import type { ProjectStatus, TaskPriority, TaskStatus, WorkspaceRole } from '../types/api'

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
}

export const STATUS_TONES: Record<TaskStatus, BadgeTone> = {
  todo: 'slate',
  in_progress: 'indigo',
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

export function isOverdueDate(
  dueDate: string | null | undefined,
  status: TaskStatus,
): boolean {
  if (!dueDate || status === 'done') return false
  const todayStr = new Date().toISOString().slice(0, 10)
  return dueDate < todayStr
}
