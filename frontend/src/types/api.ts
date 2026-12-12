export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer' | 'client'
export type ProjectStatus = 'planning' | 'in_progress' | 'completed'
export type ProjectPriority = 'low' | 'medium' | 'high'
export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface User {
  id: number
  username: string
  email: string
  first_name: string
  last_name: string
  full_name?: string
  job_title: string
  is_client?: boolean
}

export interface ClientProject {
  name: string
  description: string
  status: ProjectStatus
  due_date: string | null
  progress: number
  task_counts: Record<TaskStatus, number>
  milestones: {
    title: string
    status: 'planned' | 'in_progress' | 'completed'
    due_date: string | null
  }[]
  delay_risk?: 'low' | 'medium' | 'high'
  delay_risk_reason?: string
  updates: {
    title: string
    message: string
    author_name: string
    created_at: string
  }[]
  tasks?: {
    title: string
    status: TaskStatus
    due_date: string | null
  }[]
}

export interface ProjectClientAccess {
  user_id: number
  username: string
  email: string
}

export interface ClientUpdate {
  id: number
  title: string
  message: string
  author_name: string
  created_at: string
}

export interface ProjectMilestone {
  id: number
  title: string
  status: 'planned' | 'in_progress' | 'completed'
  due_date: string | null
}

export interface SelectableUser {
  id: number
  username: string
  first_name: string
  last_name: string
  full_name: string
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
  priority: ProjectPriority
  start_date: string | null
  due_date: string | null
  member_details: SelectableUser[]
  restrict_to_members: boolean
  show_risk_to_client: boolean
  share_task_list_with_client: boolean
  progress: number
  total_tasks: number
  done_tasks: number
  pending_tasks: number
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

export interface TaskComment {
  id: number
  task: number
  author: number | null
  author_username: string | null
  author_full_name: string
  body: string
  created_at: string
  updated_at: string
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
  start_date: string | null
  due_date: string | null
  estimated_hours: string | null
  assignee: number | null
  assignee_username: string | null
  assignee_full_name: string | null
  created_by: number | null
  created_by_username: string | null
  subtasks_count: number
  completed_subtasks_count: number
  comments_count: number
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
  review_tasks: number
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
  review: number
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
  assistant_provider: 'gemini' | 'claude' | 'rules'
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
  provider?: string
  ai_generated?: boolean
  label?: string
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
  provider: 'gemini' | 'claude' | 'rules'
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
  label?: string
  project: { id: number; name: string }
  summary: string
  tasks: SuggestedTaskItem[]
}

export interface PlannedMilestone {
  title: string
  description: string
  target_day_offset: number
  target_date: string
}

export interface PlannedProjectTask {
  title: string
  description: string
  priority: 'low' | 'medium' | 'high'
  start_date: string | null
  due_date: string | null
  milestone_title: string | null
  assignee_id: number | null
  assignee_username: string | null
  subtasks: string[]
}

export interface ProjectPlanPreviewResponse {
  saved: false
  interaction_id: string
  model: string
  provider: 'gemini'
  ai_generated: boolean
  label: string
  workspace_id: number
  project: {
    name: string
    description: string
    priority: ProjectPriority
    status: ProjectStatus
    start_date: string
    due_date: string
    category: string
    team_size: number
  }
  summary: string
  milestones: PlannedMilestone[]
  tasks: PlannedProjectTask[]
  eligible_members: SelectableUser[]
}

export interface ProjectPlanApproveResponse {
  saved: true
  project: Project
  created_tasks_count: number
  created_subtasks_count: number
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
  is_baseline?: boolean
  prediction_kind?: string
  model_name: string
  model_version?: string
  trained_at?: string | null
  features?: string[]
  usable_real_projects?: number
  minimum_real_projects_required?: number
  limitations?: string
  model_metrics: {
    version?: string
    trained_at?: string | null
    rows: number
    train_rows?: number | null
    test_rows?: number | null
    split_strategy?: string | null
    cross_validation_folds: number
    accuracy: number
    precision_macro: number
    recall_macro: number
    f1_macro: number
    roc_auc_ovr?: number | null
    class_distribution?: Record<string, number>
    features?: string[]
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
