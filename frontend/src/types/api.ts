export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer'
export type ProjectStatus = 'planning' | 'in_progress' | 'completed'
export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface User {
  id: number
  username: string
  email: string
  first_name: string
  last_name: string
  job_title: string
}

export interface AuthTokensResponse {
  access: string
  refresh: string
  user?: User
}

export interface PaginatedResponse<T> {
  count: number
  next: string | null
  previous: string | null
  results: T[]
}

export interface WorkspaceMember {
  id: number
  membership_id: number
  username: string
  email: string
  first_name: string
  last_name: string
  job_title: string
  role: WorkspaceRole
  joined_at: string
}

export interface Workspace {
  id: number
  name: string
  owner: User
  my_role: WorkspaceRole | null
  projects_count: number
  members: WorkspaceMember[]
  created_at: string
}

export interface Project {
  id: number
  workspace: number
  workspace_name: string
  name: string
  description: string
  status: ProjectStatus
  start_date: string | null
  due_date: string | null
  progress: number
  total_tasks: number
  done_tasks: number
  created_by: number | null
  created_at: string
}

export interface TaskSummary {
  id: number
  title: string
  status: TaskStatus
  priority: TaskPriority
  due_date: string | null
}

export interface Task {
  id: number
  project: number
  project_name: string
  workspace_id: number
  parent: number | null
  blocked_by: number[]
  blocked_by_details: TaskSummary[]
  is_blocked: boolean
  title: string
  description: string
  status: TaskStatus
  priority: TaskPriority
  due_date: string | null
  estimated_hours: string | null
  assignee: number | null
  assignee_username: string | null
  created_by: number | null
  created_by_username: string | null
  subtasks_count: number
  completed_subtasks_count: number
  completed_at: string | null
  created_at: string
}

export interface NotificationItem {
  id: number
  task: number | null
  message: string
  is_read: boolean
  created_at: string
}

export interface ActivityItem {
  id: number
  workspace: number
  workspace_name: string
  user: number | null
  username: string
  action: string
  created_at: string
}

export interface AnalyticsTotals {
  total_projects: number
  active_projects: number
  completed_projects: number
  total_tasks: number
  todo_tasks: number
  in_progress_tasks: number
  completed_tasks: number
  overdue_count: number
  due_soon_count: number
  blocked_count: number
  unassigned_count: number
  total_estimated_hours: number
  open_estimated_hours: number
  completion_rate: number
}

export interface TrendPoint {
  date: string
  created: number
  completed: number
  remaining: number
}

export interface MemberWorkloadStat {
  user_id: number
  username: string
  job_title: string
  todo: number
  in_progress: number
  done: number
  total: number
  overdue: number
  estimated_hours: number
}

export interface UpcomingDeadline {
  id: number
  title: string
  project_id: number
  project_name: string
  status: TaskStatus
  priority: TaskPriority
  due_date: string
  is_overdue: boolean
  assignee_username: string | null
}

export interface ProjectSummaryStat {
  id: number
  name: string
  status: ProjectStatus
  due_date: string | null
  total_tasks: number
  done_tasks: number
  overdue_tasks: number
  progress_percent: number
}

export interface AnalyticsOverview {
  workspace_id: number | null
  totals: AnalyticsTotals
  status_breakdown: Record<TaskStatus, number>
  priority_breakdown: Record<TaskPriority, number>
  overdue_count: number
  completion_trend: TrendPoint[]
  tasks_per_member: MemberWorkloadStat[]
  upcoming_deadlines: UpcomingDeadline[]
  project_breakdown: ProjectSummaryStat[]
}

export interface ProjectAnalytics extends AnalyticsOverview {
  project: {
    id: number
    name: string
    status: ProjectStatus
    start_date: string | null
    due_date: string | null
    workspace_id: number
  }
}

export interface InsightsStatus {
  configured: boolean
  model: string
}

export interface AiInsightCard {
  category: 'deadline_risk' | 'workload' | 'progress' | 'bottleneck'
  severity: 'high' | 'medium' | 'low'
  title: string
  detail: string
  recommended_action: string
  related_project: string | null
}

export interface AnalyzeInsightsResponse {
  interaction_id: string
  model: string
  stats: Record<string, number>
  report: {
    health_score: number
    health_status: 'healthy' | 'at_risk' | 'critical'
    summary: string
    insights: AiInsightCard[]
    priority_actions: string[]
  }
}

export interface AskFollowupResponse {
  interaction_id: string
  model: string
  answer: string
}

export interface SuggestedTaskItem {
  title: string
  description: string
  priority: 'low' | 'medium' | 'high'
  suggested_due_date: string | null
  suggested_assignee_id: number | null
  suggested_assignee_username: string | null
}

export interface TaskBreakdownResponse {
  interaction_id: string
  model: string
  project: { id: number; name: string }
  summary: string
  tasks: SuggestedTaskItem[]
}
