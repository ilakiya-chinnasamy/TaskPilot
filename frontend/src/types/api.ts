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
  assistant_configured: boolean
  assistant_model: string
  assistant_provider: 'claude' | 'rules'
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
  provider: 'claude' | 'rules'
  model: string
  answer: string
  ai_generated: boolean
  label: string
}

export interface SuggestedTaskItem {
  title: string
  description: string
  priority: 'low' | 'medium' | 'high'
  suggested_due_date: string | null
  suggested_assignee_id: number | null
  suggested_assignee_username: string | null
  suggested_subtasks: string[]
}

export interface TaskBreakdownResponse {
  interaction_id: string | null
  model: string
  provider: 'gemini' | 'rules'
  ai_generated: boolean
  project: { id: number; name: string }
  summary: string
  tasks: SuggestedTaskItem[]
}

export interface DelayRiskItem {
  project_id: number
  project_name: string
  risk: 'low' | 'medium' | 'high'
  probability: number
  probabilities: Record<'low' | 'medium' | 'high', number>
  reasons: { feature: string; contribution: number; text: string }[]
  model_source: 'synthetic' | 'real'
}

export interface PrioritizedInsightTask {
  task_id: number
  title: string
  project_id: number
  project_name: string
  assignee: string | null
  score: number
  score_breakdown: {
    priority: number
    deadline: number
    dependency_criticality: number
    project_risk: number
  }
  due_date: string | null
  days_to_deadline: number | null
  tasks_blocked: number
  model_source: 'synthetic' | 'real'
}

export interface WorkloadMemberInsight {
  user_id: number
  name: string
  username: string
  open_hours: number
  open_tasks: number
  capacity_hours: number
  utilization_percent: number
  status: 'overloaded' | 'underutilized' | 'balanced'
}

export interface WorkloadMoveProposal {
  id: string
  task_id: number
  task_title: string
  project_name: string
  from_member_id: number
  from_member: string
  to_member_id: number
  to_member: string
  weighted_hours: number
  reason: string
}

export interface MLInsightsResponse {
  has_data: boolean
  minimum_data_message: string
  model_source: 'synthetic' | 'real'
  model_name: string
  model_metrics: {
    rows: number
    cross_validation_folds: number
    accuracy: number
    precision_macro: number
    recall_macro: number
    f1_macro: number
    candidate_comparison: Record<
      string,
      {
        accuracy: number
        precision_macro: number
        recall_macro: number
        f1_macro: number
      }
    >
  }
  delay_risks: DelayRiskItem[]
  prioritized_tasks: PrioritizedInsightTask[]
  workload: {
    capacity_hours: number
    capacity_assumption: string
    members: WorkloadMemberInsight[]
    proposals: WorkloadMoveProposal[]
  }
}
