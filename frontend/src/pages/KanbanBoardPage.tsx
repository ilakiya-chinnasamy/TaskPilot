import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, Plus, Search } from 'lucide-react'
import { useMemo, useState, type DragEvent, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Modal,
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
  formatDate,
  isOverdueDate,
} from '../lib/formatters'
import type { Project, Task, TaskPriority, TaskStatus } from '../types/api'

const COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'done']

export function KanbanBoardPage() {
  const { activeWorkspace, activeWorkspaceId, canEditTasks } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()

  const [projectFilter, setProjectFilter] = useState(searchParams.get('project') || '')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [search, setSearch] = useState('')
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null)

  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newProjectId, setNewProjectId] = useState('')
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo')
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium')
  const [newAssignee, setNewAssignee] = useState('')
  const [newDueDate, setNewDueDate] = useState('')
  const [newHours, setNewHours] = useState('')

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  const tasksQuery = useQuery({
    queryKey: ['tasks', 'kanban', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Task>(
        activeWorkspaceId
          ? `/tasks/?workspace=${activeWorkspaceId}&parent=null`
          : '/tasks/?parent=null',
      ),
  })

  const projects = projectsQuery.data ?? []
  const tasks = tasksQuery.data ?? []
  const members = activeWorkspace?.members ?? []

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tasks.filter((t) => {
      if (projectFilter && String(t.project) !== projectFilter) return false
      if (priorityFilter && t.priority !== priorityFilter) return false
      if (assigneeFilter === 'unassigned' && t.assignee !== null) return false
      if (
        assigneeFilter &&
        assigneeFilter !== 'unassigned' &&
        String(t.assignee) !== assigneeFilter
      ) {
        return false
      }
      if (q && !t.title.toLowerCase().includes(q)) return false
      return true
    })
  }, [tasks, projectFilter, priorityFilter, assigneeFilter, search])

  const moveMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) =>
      api.patch<Task>(`/tasks/${id}/`, { status }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast(`Moved "${updated.title}" to ${STATUS_LABELS[updated.status]}.`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Unable to move task.',
        'error',
      )
    },
  })

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<Task>('/tasks/', {
        project: Number(newProjectId || projectFilter || projects[0]?.id),
        title: newTitle.trim(),
        status: newStatus,
        priority: newPriority,
        assignee: newAssignee ? Number(newAssignee) : null,
        due_date: newDueDate || null,
        estimated_hours: newHours ? Number(newHours) : null,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      setQuickAddOpen(false)
      setNewTitle('')
      setNewDueDate('')
      setNewHours('')
      showToast(`Created task "${created.title}".`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not create task.',
        'error',
      )
    },
  })

  const openQuickAdd = (status: TaskStatus = 'todo') => {
    setNewStatus(status)
    setNewProjectId(projectFilter || (projects[0] ? String(projects[0].id) : ''))
    setQuickAddOpen(true)
  }

  const handleDragStart = (e: DragEvent<HTMLDivElement>, taskId: number) => {
    e.dataTransfer.setData('text/plain', String(taskId))
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>, targetStatus: TaskStatus) => {
    e.preventDefault()
    setDragOverCol(null)
    if (!canEditTasks) return
    const rawId = e.dataTransfer.getData('text/plain')
    const taskId = Number(rawId)
    const task = tasks.find((t) => t.id === taskId)
    if (!task || task.status === targetStatus) return
    moveMutation.mutate({ id: task.id, status: targetStatus })
  }

  const handleQuickAddSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || !(newProjectId || projectFilter || projects[0])) return
    createMutation.mutate()
  }

  if (tasksQuery.isLoading || projectsQuery.isLoading) return <PageSkeleton />
  if (tasksQuery.isError) {
    return (
      <ErrorState
        message={
          tasksQuery.error instanceof Error
            ? tasksQuery.error.message
            : 'Failed to load Kanban board.'
        }
        onRetry={() => tasksQuery.refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Kanban Board
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Drag cards across columns to update task status in real time.
          </p>
        </div>
        {canEditTasks && projects.length > 0 && (
          <Button onClick={() => openQuickAdd('todo')}>
            <Plus className="h-4 w-4" />
            Quick Add Task
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search tasks"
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

      {projects.length === 0 ? (
        <EmptyState
          title="No projects in this workspace"
          description="Create a project first so you can add tasks to the Kanban board."
          action={
            <Link
              to="/projects"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Go to Projects
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {COLUMNS.map((column) => {
            const colTasks = filteredTasks.filter((t) => t.status === column)
            const isOver = dragOverCol === column
            return (
              <section
                key={column}
                aria-label={`${STATUS_LABELS[column]} column`}
                onDragOver={(e) => {
                  if (!canEditTasks) return
                  e.preventDefault()
                  setDragOverCol(column)
                }}
                onDragLeave={() => setDragOverCol(null)}
                onDrop={(e) => handleDrop(e, column)}
                className={`flex min-h-[380px] flex-col rounded-2xl border p-4 transition-colors ${
                  isOver
                    ? 'border-indigo-400 bg-indigo-50/60 dark:border-indigo-500 dark:bg-indigo-950/30'
                    : 'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/50'
                }`}
              >
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {STATUS_LABELS[column]}
                    </h2>
                    <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {colTasks.length}
                    </span>
                  </div>
                  {canEditTasks && (
                    <button
                      type="button"
                      aria-label={`Add task to ${STATUS_LABELS[column]}`}
                      onClick={() => openQuickAdd(column)}
                      className="rounded-lg p-1 text-slate-500 hover:bg-white hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex flex-1 flex-col gap-3">
                  {colTasks.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      Drop tasks here
                    </p>
                  ) : (
                    colTasks.map((task) => {
                      const overdue = isOverdueDate(task.due_date, task.status)
                      return (
                        <div
                          key={task.id}
                          draggable={canEditTasks}
                          onDragStart={(e) => handleDragStart(e, task.id)}
                          className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <Link
                              to={`/tasks/${task.id}`}
                              className="text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                            >
                              {task.title}
                            </Link>
                            <Badge tone={PRIORITY_TONES[task.priority]}>
                              {PRIORITY_LABELS[task.priority]}
                            </Badge>
                          </div>

                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            {task.project_name}
                            {task.assignee_username
                              ? ` · @${task.assignee_username}`
                              : ' · Unassigned'}
                          </p>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {task.due_date && (
                                <Badge tone={overdue ? 'rose' : 'slate'}>
                                  {overdue ? 'Overdue · ' : ''}
                                  {formatDate(task.due_date)}
                                </Badge>
                              )}
                              {task.subtasks_count > 0 && (
                                <Badge tone="slate">
                                  {task.completed_subtasks_count}/{task.subtasks_count} sub
                                </Badge>
                              )}
                              {task.is_blocked && (
                                <Badge tone="amber">
                                  <Lock className="h-3 w-3" />
                                  Blocked
                                </Badge>
                              )}
                            </div>

                            {canEditTasks && (
                              <select
                                aria-label={`Move ${task.title} status`}
                                value={task.status}
                                onChange={(e) =>
                                  moveMutation.mutate({
                                    id: task.id,
                                    status: e.target.value as TaskStatus,
                                  })
                                }
                                className="h-7 rounded-md border border-slate-200 bg-slate-50 px-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                {COLUMNS.map((col) => (
                                  <option key={col} value={col}>
                                    {STATUS_LABELS[col]}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>
              </section>
            )
          })}
        </div>
      )}

      <Modal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        title="Quick Add Task"
      >
        <form onSubmit={handleQuickAddSubmit} className="space-y-4">
          <Select
            label="Project"
            value={newProjectId}
            onChange={(e) => setNewProjectId(e.target.value)}
            options={projects.map((p) => ({ value: String(p.id), label: p.name }))}
            required
          />
          <Input
            label="Task title"
            placeholder="e.g. Implement OAuth callback"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
              options={[
                { value: 'todo', label: 'To Do' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'done', label: 'Done' },
              ]}
            />
            <Select
              label="Priority"
              value={newPriority}
              onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' },
              ]}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Select
              label="Assignee"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
              options={[
                { value: '', label: 'Unassigned' },
                ...members.map((m) => ({ value: String(m.id), label: `@${m.username}` })),
              ]}
            />
            <Input
              label="Due date"
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
            />
            <Input
              label="Est. hours"
              type="number"
              min="0"
              step="0.5"
              placeholder="4"
              value={newHours}
              onChange={(e) => setNewHours(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setQuickAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create task
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
