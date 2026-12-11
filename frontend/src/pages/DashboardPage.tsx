import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  FolderKanban,
  ListChecks,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { StatCard } from '../components/StatCard'
import { Badge, Card, EmptyState, ErrorState, PageSkeleton } from '../components/ui'
import { useWorkspace } from '../context/WorkspaceContext'
import { api, fetchAllPages } from '../lib/api'
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  PROJECT_PRIORITY_LABELS,
  PROJECT_PRIORITY_TONES,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  formatDate,
  formatUserDisplayName,
  getUserInitials,
} from '../lib/formatters'
import type { AnalyticsOverview, Project } from '../types/api'

export function DashboardPage() {
  const { activeWorkspace, activeWorkspaceId } = useWorkspace()

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['analytics', 'overview', activeWorkspaceId],
    queryFn: () =>
      api.get<AnalyticsOverview>(
        activeWorkspaceId
          ? `/analytics/overview/?workspace=${activeWorkspaceId}`
          : '/analytics/overview/',
      ),
  })

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  if (isLoading || projectsQuery.isLoading) return <PageSkeleton />

  if (isError) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Failed to load dashboard.'}
        onRetry={() => refetch()}
      />
    )
  }

  if (!data) return null

  const { totals, status_breakdown, completion_trend, upcoming_deadlines } = data
  const projects = projectsQuery.data ?? []

  const statusChartData = [
    { name: 'To Do', value: status_breakdown.todo ?? 0, color: '#64748b' },
    { name: 'In Progress', value: status_breakdown.in_progress ?? 0, color: '#4f46e5' },
    { name: 'Review', value: status_breakdown.review ?? 0, color: '#f59e0b' },
    { name: 'Completed', value: status_breakdown.done ?? 0, color: '#10b981' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Dashboard
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {activeWorkspace
              ? `Live metrics for ${activeWorkspace.name}`
              : 'Live metrics across your workspaces'}
          </p>
        </div>
        <Link
          to="/ai-insights"
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Open AI Insights
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total Projects"
          value={totals.total_projects}
          subtitle={`${totals.active_projects} active · ${totals.completed_projects} completed`}
          icon={<FolderKanban className="h-5 w-5" />}
        />
        <StatCard
          title="Open Tasks"
          value={
            (totals.todo_tasks || 0) +
            (totals.in_progress_tasks || 0) +
            (totals.review_tasks || 0)
          }
          subtitle={`${totals.in_progress_tasks} in progress · ${totals.review_tasks ?? 0} in review · ${totals.unassigned_count} unassigned`}
          icon={<ListChecks className="h-5 w-5" />}
        />
        <StatCard
          title="Completed Tasks"
          value={totals.completed_tasks}
          subtitle={`${totals.completion_rate}% completion rate`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="text-emerald-600 dark:text-emerald-400"
        />
        <StatCard
          title="Overdue Tasks"
          value={totals.overdue_count}
          subtitle={`${totals.due_soon_count} due in next 3 days`}
          icon={<AlertTriangle className="h-5 w-5" />}
          accent="text-rose-600 dark:text-rose-400"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                14-Day Completion Trend
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tasks created vs completed per day
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={completion_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => String(d).slice(5)}
                  tick={{ fontSize: 12 }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="created"
                  name="Created"
                  stroke="#6366f1"
                  fill="#6366f1"
                  fillOpacity={0.18}
                />
                <Area
                  type="monotone"
                  dataKey="completed"
                  name="Completed"
                  stroke="#10b981"
                  fill="#10b981"
                  fillOpacity={0.22}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Tasks by Status
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Current distribution across columns
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="value" name="Tasks" radius={[8, 8, 0, 0]}>
                  {statusChartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Active Projects
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jump directly into a project board or inspect completion progress
            </p>
          </div>
          <Link
            to="/projects"
            className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
          >
            View all projects →
          </Link>
        </div>

        {projects.length === 0 ? (
          <Card>
            <EmptyState
              icon={<FolderKanban className="h-6 w-6" />}
              title="No accessible projects yet"
              description="Projects you are assigned to in this workspace will appear here."
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {projects.map((project) => (
              <Card key={project.id} className="flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {project.name}
                    </h3>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={PROJECT_PRIORITY_TONES[project.priority || 'medium']}>
                        {PROJECT_PRIORITY_LABELS[project.priority || 'medium']}
                      </Badge>
                      <Badge tone={PROJECT_STATUS_TONES[project.status]}>
                        {PROJECT_STATUS_LABELS[project.status]}
                      </Badge>
                    </div>
                  </div>

                  {project.description && (
                    <p className="line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                      {project.description}
                    </p>
                  )}

                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">
                        {project.total_tasks} total · {project.done_tasks} completed ·{' '}
                        {project.pending_tasks} pending
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {project.progress}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all"
                        style={{ width: `${project.progress}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <div className="flex -space-x-1.5 overflow-hidden">
                      {(project.member_details ?? []).slice(0, 4).map((member) => (
                        <span
                          key={member.id}
                          title={formatUserDisplayName(member)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-indigo-100 text-[10px] font-bold text-indigo-700 dark:border-slate-900 dark:bg-indigo-950 dark:text-indigo-300"
                        >
                          {getUserInitials(member)}
                        </span>
                      ))}
                      {(project.member_details?.length ?? 0) > 4 && (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-slate-100 text-[10px] font-semibold text-slate-600 dark:border-slate-900 dark:bg-slate-800 dark:text-slate-300">
                          +{(project.member_details?.length ?? 0) - 4}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Due {formatDate(project.due_date)}
                    </span>
                  </div>

                  <Link
                    to={`/projects/${project.id}/board`}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                  >
                    Board
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <Card>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Upcoming &amp; Overdue Deadlines
            </h2>
          </div>
          <Link
            to="/list"
            className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
          >
            View all tasks →
          </Link>
        </div>

        {upcoming_deadlines.length === 0 ? (
          <EmptyState
            title="No upcoming deadlines"
            description="Tasks with due dates in this workspace will appear here automatically."
          />
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {upcoming_deadlines.map((item) => (
              <Link
                key={item.id}
                to={`/tasks/${item.id}`}
                className="flex flex-wrap items-center justify-between gap-3 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.project_name}
                    {item.assignee_username ? ` · @${item.assignee_username}` : ' · Unassigned'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Badge tone={PRIORITY_TONES[item.priority]}>
                    {PRIORITY_LABELS[item.priority]}
                  </Badge>
                  <Badge tone={STATUS_TONES[item.status]}>
                    {STATUS_LABELS[item.status]}
                  </Badge>
                  <Badge tone={item.is_overdue ? 'rose' : 'slate'}>
                    {item.is_overdue ? 'Overdue · ' : ''}
                    {formatDate(item.due_date)}
                  </Badge>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
