import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpDown, ListTodo, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageSkeleton,
  Select,
} from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { ApiError, api, fetchAllPages } from '../lib/api'
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  formatDate,
  isOverdueDate,
} from '../lib/formatters'
import type { Project, Task, TaskPriority, TaskStatus } from '../types/api'

type SortField = 'title' | 'status' | 'priority' | 'due_date' | 'estimated_hours'

const PRIORITY_RANK: Record<TaskPriority, number> = {
  low: 1,
  medium: 2,
  high: 3,
  urgent: 4,
}

export function ListViewPage() {
  const { activeWorkspace, activeWorkspaceId, canEditTasks } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const [projectFilter, setProjectFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [sortField, setSortField] = useState<SortField>('due_date')
  const [sortAsc, setSortAsc] = useState(true)

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkStatus, setBulkStatus] = useState<string>('')
  const [bulkPriority, setBulkPriority] = useState<string>('')
  const [bulkAssignee, setBulkAssignee] = useState<string>('')

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  const tasksQuery = useQuery({
    queryKey: ['tasks', 'list', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Task>(
        activeWorkspaceId ? `/tasks/?workspace=${activeWorkspaceId}` : '/tasks/',
      ),
  })

  const projects = projectsQuery.data ?? []
  const tasks = tasksQuery.data ?? []
  const members = activeWorkspace?.members ?? []

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = tasks.filter((t) => {
      if (projectFilter && String(t.project) !== projectFilter) return false
      if (statusFilter && t.status !== statusFilter) return false
      if (priorityFilter && t.priority !== priorityFilter) return false
      if (assigneeFilter === 'unassigned' && t.assignee !== null) return false
      if (
        assigneeFilter &&
        assigneeFilter !== 'unassigned' &&
        String(t.assignee) !== assigneeFilter
      ) {
        return false
      }
      if (
        q &&
        !t.title.toLowerCase().includes(q) &&
        !t.project_name.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })

    return [...filtered].sort((a, b) => {
      let cmp = 0
      if (sortField === 'title') {
        cmp = a.title.localeCompare(b.title)
      } else if (sortField === 'status') {
        cmp = a.status.localeCompare(b.status)
      } else if (sortField === 'priority') {
        cmp = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
      } else if (sortField === 'estimated_hours') {
        cmp = Number(a.estimated_hours || 0) - Number(b.estimated_hours || 0)
      } else {
        cmp = (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31')
      }
      return sortAsc ? cmp : -cmp
    })
  }, [
    tasks,
    projectFilter,
    statusFilter,
    priorityFilter,
    assigneeFilter,
    search,
    sortField,
    sortAsc,
  ])

  const bulkMutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = { task_ids: selectedIds }
      if (bulkStatus) payload.status = bulkStatus as TaskStatus
      if (bulkPriority) payload.priority = bulkPriority as TaskPriority
      if (bulkAssignee === 'unassigned') payload.assignee = null
      else if (bulkAssignee) payload.assignee = Number(bulkAssignee)
      return api.post<{ updated: number }>('/tasks/bulk_update/', payload)
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      setSelectedIds([])
      setBulkStatus('')
      setBulkPriority('')
      setBulkAssignee('')
      showToast(`Updated ${res.updated} task(s).`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Bulk update failed.',
        'error',
      )
    },
  })

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((v) => !v)
    else {
      setSortField(field)
      setSortAsc(true)
    }
  }

  const allSelected =
    filteredAndSorted.length > 0 &&
    filteredAndSorted.every((t) => selectedIds.includes(t.id))

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(filteredAndSorted.map((t) => t.id))
    }
  }

  const toggleOne = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  if (tasksQuery.isLoading || projectsQuery.isLoading) return <PageSkeleton />
  if (tasksQuery.isError) {
    return (
      <ErrorState
        message={
          tasksQuery.error instanceof Error
            ? tasksQuery.error.message
            : 'Failed to load task list.'
        }
        onRetry={() => tasksQuery.refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Task List
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Filter, sort, and apply bulk updates across workspace tasks.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search task list"
            placeholder="Search tasks..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>
        <Select
          aria-label="Filter by project"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          options={[
            { value: '', label: 'All projects' },
            ...projects.map((p) => ({ value: String(p.id), label: p.name })),
          ]}
        />
        <Select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'todo', label: 'To Do' },
            { value: 'in_progress', label: 'In Progress' },
            { value: 'review', label: 'Review' },
            { value: 'done', label: 'Completed' },
          ]}
        />
        <Select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          options={[
            { value: '', label: 'All priorities' },
            { value: 'urgent', label: 'Urgent' },
            { value: 'high', label: 'High' },
            { value: 'medium', label: 'Medium' },
            { value: 'low', label: 'Low' },
          ]}
        />
        <Select
          aria-label="Filter by assignee"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          options={[
            { value: '', label: 'All assignees' },
            { value: 'unassigned', label: 'Unassigned' },
            ...members.map((m) => ({ value: String(m.id), label: `@${m.username}` })),
          ]}
        />
      </div>

      {canEditTasks && selectedIds.length > 0 && (
        <Card className="flex flex-wrap items-center gap-3 border-indigo-200 bg-indigo-50/70 dark:border-indigo-900 dark:bg-indigo-950/30">
          <span className="text-sm font-medium text-indigo-900 dark:text-indigo-200">
            {selectedIds.length} selected
          </span>
          <Select
            aria-label="Bulk status"
            value={bulkStatus}
            onChange={(e) => setBulkStatus(e.target.value)}
            options={[
              { value: '', label: 'Set status...' },
              { value: 'todo', label: 'To Do' },
              { value: 'in_progress', label: 'In Progress' },
              { value: 'review', label: 'Review' },
              { value: 'done', label: 'Completed' },
            ]}
          />
          <Select
            aria-label="Bulk priority"
            value={bulkPriority}
            onChange={(e) => setBulkPriority(e.target.value)}
            options={[
              { value: '', label: 'Set priority...' },
              { value: 'urgent', label: 'Urgent' },
              { value: 'high', label: 'High' },
              { value: 'medium', label: 'Medium' },
              { value: 'low', label: 'Low' },
            ]}
          />
          <Select
            aria-label="Bulk assignee"
            value={bulkAssignee}
            onChange={(e) => setBulkAssignee(e.target.value)}
            options={[
              { value: '', label: 'Set assignee...' },
              { value: 'unassigned', label: 'Unassign' },
              ...members.map((m) => ({ value: String(m.id), label: `@${m.username}` })),
            ]}
          />
          <Button
            size="sm"
            loading={bulkMutation.isPending}
            disabled={!bulkStatus && !bulkPriority && !bulkAssignee}
            onClick={() => bulkMutation.mutate()}
          >
            Apply bulk update
          </Button>
        </Card>
      )}

      {filteredAndSorted.length === 0 ? (
        <EmptyState
          icon={<ListTodo className="h-6 w-6" />}
          title="No tasks found"
          description="Try clearing filters or add a task from the Kanban board."
        />
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <tr>
                  {canEditTasks && (
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="Select all visible tasks"
                        checked={allSelected}
                        onChange={toggleAll}
                      />
                    </th>
                  )}
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('title')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                    >
                      Task <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                    >
                      Status <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('priority')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                    >
                      Priority <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">Assignee</th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('due_date')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                    >
                      Due Date <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => toggleSort('estimated_hours')}
                      className="inline-flex items-center gap-1 font-semibold hover:text-slate-900 dark:hover:text-white"
                    >
                      Est. Hrs <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredAndSorted.map((task) => {
                  const overdue = isOverdueDate(task.due_date, task.status)
                  return (
                    <tr
                      key={task.id}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      {canEditTasks && (
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${task.title}`}
                            checked={selectedIds.includes(task.id)}
                            onChange={() => toggleOne(task.id)}
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 font-medium">
                        <Link
                          to={`/tasks/${task.id}`}
                          className="text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                        >
                          {task.title}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {task.project_name}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={STATUS_TONES[task.status]}>
                          {STATUS_LABELS[task.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={PRIORITY_TONES[task.priority]}>
                          {PRIORITY_LABELS[task.priority]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {task.assignee_username ? `@${task.assignee_username}` : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {task.due_date ? (
                          <Badge tone={overdue ? 'rose' : 'slate'}>
                            {formatDate(task.due_date)}
                          </Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {task.estimated_hours ? `${task.estimated_hours}h` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
