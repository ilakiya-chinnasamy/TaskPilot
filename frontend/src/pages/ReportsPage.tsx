import { useQuery } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { StatCard } from '../components/StatCard'
import { Button, Card, ErrorState, PageSkeleton, Select } from '../components/ui'
import { useWorkspace } from '../context/WorkspaceContext'
import { api, fetchAllPages } from '../lib/api'
import type { AnalyticsOverview, Project, ProjectAnalytics, Task } from '../types/api'

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '')
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function ReportsPage() {
  const { activeWorkspaceId } = useWorkspace()
  const [selectedProjectId, setSelectedProjectId] = useState('')

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  const analyticsQuery = useQuery({
    queryKey: ['analytics', 'report', activeWorkspaceId, selectedProjectId],
    queryFn: () =>
      selectedProjectId
        ? api.get<ProjectAnalytics>(`/analytics/projects/${selectedProjectId}/`)
        : api.get<AnalyticsOverview>(
            activeWorkspaceId
              ? `/analytics/overview/?workspace=${activeWorkspaceId}`
              : '/analytics/overview/',
          ),
  })

  const tasksQuery = useQuery({
    queryKey: ['tasks', 'report-export', activeWorkspaceId, selectedProjectId],
    queryFn: () => {
      if (selectedProjectId) {
        return fetchAllPages<Task>(`/tasks/?project=${selectedProjectId}`)
      }
      return fetchAllPages<Task>(
        activeWorkspaceId ? `/tasks/?workspace=${activeWorkspaceId}` : '/tasks/',
      )
    },
  })

  const handleExportCsv = () => {
    const tasks = tasksQuery.data ?? []
    const headers = [
      'ID',
      'Project',
      'Title',
      'Status',
      'Priority',
      'Assignee',
      'Due Date',
      'Estimated Hours',
      'Completed At',
    ]
    const rows = tasks.map((t) =>
      [
        t.id,
        t.project_name,
        t.title,
        t.status,
        t.priority,
        t.assignee_username || 'Unassigned',
        t.due_date || '',
        t.estimated_hours || '',
        t.completed_at || '',
      ]
        .map(escapeCsvCell)
        .join(','),
    )
    const csvContent = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `taskpilot-report-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  if (analyticsQuery.isLoading || projectsQuery.isLoading) return <PageSkeleton />
  if (analyticsQuery.isError) {
    return (
      <ErrorState
        message={
          analyticsQuery.error instanceof Error
            ? analyticsQuery.error.message
            : 'Failed to load analytics report.'
        }
        onRetry={() => analyticsQuery.refetch()}
      />
    )
  }

  const data = analyticsQuery.data
  if (!data) return null

  const projects = projectsQuery.data ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Reports &amp; Analytics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Burndown, completion velocity, and team workload metrics.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="Report scope"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            options={[
              { value: '', label: 'Workspace Overview' },
              ...projects.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
          />
          <Button variant="secondary" onClick={handleExportCsv}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Total Tasks" value={data.totals.total_tasks} />
        <StatCard
          title="Completion Rate"
          value={`${data.totals.completion_rate}%`}
          subtitle={`${data.totals.completed_tasks} completed`}
        />
        <StatCard
          title="Open Estimated Hours"
          value={`${data.totals.open_estimated_hours}h`}
          subtitle={`${data.totals.total_estimated_hours}h total`}
        />
        <StatCard
          title="Blocked / Overdue"
          value={`${data.totals.blocked_count} / ${data.totals.overdue_count}`}
          subtitle="Blocked vs Overdue tasks"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">
            14-Day Burndown (Remaining Open Tasks)
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Open backlog size across the past 14 days
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.completion_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" opacity={0.8} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => String(d).slice(5)}
                  tick={{ fontSize: 12 }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="remaining"
                  name="Remaining Open Tasks"
                  stroke="#087A38"
                  strokeWidth={2.5}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">
            Daily Created vs Completed
          </h2>
          <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
            Daily throughput across the past 14 days
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.completion_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" opacity={0.8} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d) => String(d).slice(5)}
                  tick={{ fontSize: 12 }}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="created" name="Created" fill="#087A38" radius={[4, 4, 0, 0]} />
                <Bar
                  dataKey="completed"
                  name="Completed"
                  fill="#55A56D"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card>
        <h2 className="mb-1 text-base font-semibold text-slate-900 dark:text-white">
          Team Workload Distribution
        </h2>
        <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
          Tasks per member split by status
        </p>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.tasks_per_member}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E9ECE8" opacity={0.8} />
              <XAxis dataKey="username" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="todo" stackId="a" name="To Do" fill="#A7AEA9" />
              <Bar dataKey="in_progress" stackId="a" name="In Progress" fill="#087A38" />
              <Bar dataKey="review" stackId="a" name="Review" fill="#f59e0b" />
              <Bar dataKey="done" stackId="a" name="Completed" fill="#55A56D" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  )
}
