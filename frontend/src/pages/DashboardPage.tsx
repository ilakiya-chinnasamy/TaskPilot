import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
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
import { api } from '../lib/api'
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  formatDate,
} from '../lib/formatters'
import type { AnalyticsOverview } from '../types/api'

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

  if (isLoading) return <PageSkeleton />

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

  const statusChartData = [
    { name: 'To Do', value: status_breakdown.todo, color: '#64748b' },
    { name: 'In Progress', value: status_breakdown.in_progress, color: '#4f46e5' },
    { name: 'Done', value: status_breakdown.done, color: '#10b981' },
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
          value={totals.todo_tasks + totals.in_progress_tasks}
          subtitle={`${totals.in_progress_tasks} in progress · ${totals.unassigned_count} unassigned`}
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
