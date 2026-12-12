import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Calendar,
  CheckSquare,
  Lock,
  MessageSquare,
  Plus,
  Search,
} from 'lucide-react'
import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'

import { TaskCardModal } from '../components/TaskCardModal'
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
  PROJECT_PRIORITY_LABELS,
  PROJECT_PRIORITY_TONES,
  STATUS_LABELS,
  formatDate,
  formatUserDisplayName,
  getUserInitials,
  isOverdueDate,
} from '../lib/formatters'
import type { Project, Task, TaskPriority, TaskStatus } from '../types/api'

const COLUMNS: TaskStatus[] = ['todo', 'in_progress', 'review', 'done']

export function KanbanBoardPage() {
  const { projectId: routeProjectId } = useParams<{ projectId: string }>()
  const { activeWorkspace, activeWorkspaceId, canEditTasks, canManageProjects } =
    useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [searchParams] = useSearchParams()

  const initialProjectId = routeProjectId || searchParams.get('project') || ''
  const [projectFilter, setProjectFilter] = useState(initialProjectId)
  const [statusFilter, setStatusFilter] = useState('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [search, setSearch] = useState('')
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null)
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(null)

  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [newProjectId, setNewProjectId] = useState('')
  const [newStatus, setNewStatus] = useState<TaskStatus>('todo')
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium')
  const [newAssignee, setNewAssignee] = useState('')
  const [newStartDate, setNewStartDate] = useState('')
  const [newDueDate, setNewDueDate] = useState('')
  const [newHours, setNewHours] = useState('')

  useEffect(() => {
    if (routeProjectId) {
      setProjectFilter(routeProjectId)
    } else {
      const paramProject = searchParams.get('project') || ''
      if (paramProject) setProjectFilter(paramProject)
    }
  }, [routeProjectId, searchParams])

  const projectsQuery = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  const tasksQueryKey = ['tasks', 'kanban', activeWorkspaceId, routeProjectId || 'all']
  const tasksQuery = useQuery({
    queryKey: tasksQueryKey,
    queryFn: () => {
      if (routeProjectId) {
        return fetchAllPages<Task>(`/tasks/?project=${routeProjectId}&parent=null`)
      }
      return fetchAllPages<Task>(
        activeWorkspaceId
          ? `/tasks/?workspace=${activeWorkspaceId}&parent=null`
          : '/tasks/?parent=null',
      )
    },
  })

  const projects = projectsQuery.data ?? []
  const tasks = tasksQuery.data ?? []

  const selectedProject = useMemo(
    () => projects.find((p) => String(p.id) === projectFilter) ?? null,
    [projects, projectFilter],
  )

  const filterMemberOptions = useMemo(() => {
    if (selectedProject) return selectedProject.member_details ?? []
    return activeWorkspace?.members ?? []
  }, [selectedProject, activeWorkspace])

  const modalProjectId = Number(newProjectId || projectFilter || projects[0]?.id || 0)
  const modalProject = projects.find((p) => p.id === modalProjectId) ?? null
  const modalAssignableMembers = modalProject?.member_details ?? []

  const selectedTask = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId],
  )
  const selectedTaskProject = selectedTask
    ? projects.find((p) => p.id === selectedTask.project) ?? null
    : null

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tasks.filter((t) => {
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
        !t.description.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [tasks, projectFilter, statusFilter, priorityFilter, assigneeFilter, search])

  const moveMutation = useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) =>
      api.patch<Task>(`/tasks/${id}/`, { status }),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: tasksQueryKey })
      const previous = queryClient.getQueryData<Task[]>(tasksQueryKey)
      queryClient.setQueryData<Task[]>(tasksQueryKey, (old) =>
        (old ?? []).map((t) => (t.id === id ? { ...t, status } : t)),
      )
      return { previous }
    },
    onSuccess: (updated) => {
      showToast(`Moved "${updated.title}" to ${STATUS_LABELS[updated.status]}.`, 'success')
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        queryClient.setQueryData(tasksQueryKey, ctx.previous)
      }
      showToast(
        err instanceof ApiError
          ? err.message
          : 'Unable to move card. Changes were reverted.',
        'error',
      )
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
    },
  })

  const createMutation = useMutation({
    mutationFn: () =>
      api.post<Task>('/tasks/', {
        project: Number(newProjectId || projectFilter || projects[0]?.id),
        title: newTitle.trim(),
        description: newDescription.trim(),
        status: newStatus,
        priority: newPriority,
        assignee: newAssignee ? Number(newAssignee) : null,
        start_date: newStartDate || null,
        due_date: newDueDate || null,
        estimated_hours: newHours ? Number(newHours) : null,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      setQuickAddOpen(false)
      setNewTitle('')
      setNewDescription('')
      setNewAssignee('')
      setNewStartDate('')
      setNewDueDate('')
      setNewHours('')
      showToast(`Created card "${created.title}".`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not create card.',
        'error',
      )
    },
  })

  const openQuickAdd = (status: TaskStatus = 'todo') => {
    setNewStatus(status)
    setNewProjectId(projectFilter || (projects[0] ? String(projects[0].id) : ''))
    setNewAssignee('')
    setQuickAddOpen(true)
  }

  const handleDragStart = (e: DragEvent<HTMLDivElement>, taskId: number) => {
    e.dataTransfer.setData('text/plain', String(taskId))
    e.dataTransfer.effectAllowed = 'move'
  }

  const handleDrop = (e: DragEvent<HTMLElement>, targetStatus: TaskStatus) => {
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
            : 'Failed to load project board.'
        }
        onRetry={() => tasksQuery.refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {routeProjectId && (
            <Link
              to="/projects"
              className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Projects
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {selectedProject ? `${selectedProject.name} Board` : 'Project Boards'}
            </h1>
            {selectedProject && (
              <Badge tone={PROJECT_PRIORITY_TONES[selectedProject.priority || 'medium']}>
                {PROJECT_PRIORITY_LABELS[selectedProject.priority || 'medium']} priority
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {selectedProject?.description ||
              'Drag task cards across To Do, In Progress, Review, and Completed.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {selectedProject && (selectedProject.member_details?.length ?? 0) > 0 && (
            <div className="flex -space-x-1.5">
              {selectedProject.member_details.slice(0, 6).map((m) => (
                <span
                  key={m.id}
                  title={formatUserDisplayName(m)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-indigo-100 text-xs font-bold text-indigo-700 dark:border-slate-950 dark:bg-indigo-950 dark:text-indigo-300"
                >
                  {getUserInitials(m)}
                </span>
              ))}
            </div>
          )}
          {canEditTasks && projects.length > 0 && (
            <Button onClick={() => openQuickAdd('todo')}>
              <Plus className="h-4 w-4" />
              Add Card
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search cards"
            placeholder="Search cards..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        {!routeProjectId && (
          <Select
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => {
              setProjectFilter(e.target.value)
              setAssigneeFilter('')
            }}
            options={[
              { value: '', label: 'All projects' },
              ...projects.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
          />
        )}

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
          aria-label="Filter by member"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          options={[
            { value: '', label: 'All members' },
            { value: 'unassigned', label: 'Unassigned' },
            ...filterMemberOptions.map((m) => ({
              value: String(m.id),
              label: formatUserDisplayName(m),
            })),
          ]}
        />
      </div>

      {projects.length === 0 ? (
        <EmptyState
          title="No projects available"
          description="Only authorized workspace projects appear here."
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
        <div className="flex gap-4 overflow-x-auto pb-2 lg:grid lg:grid-cols-4">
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
                className={`flex min-h-[420px] min-w-[270px] flex-1 flex-col rounded-2xl border p-3.5 transition-colors lg:min-w-0 ${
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
                      aria-label={`Add card to ${STATUS_LABELS[column]}`}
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
                      Drop cards here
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
                            <button
                              type="button"
                              onClick={() => setSelectedTaskId(task.id)}
                              className="text-left text-sm font-semibold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
                            >
                              {task.title}
                            </button>
                            <Badge tone={PRIORITY_TONES[task.priority]}>
                              {PRIORITY_LABELS[task.priority]}
                            </Badge>
                          </div>

                          {task.description && (
                            <p className="mt-1.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                              {task.description}
                            </p>
                          )}

                          <div className="mt-2.5 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="truncate">
                              {task.assignee_username
                                ? `${task.assignee_full_name || task.assignee_username} (@${task.assignee_username})`
                                : 'Unassigned'}
                            </span>
                            {!selectedProject && (
                              <span className="shrink-0 text-[11px] font-medium text-slate-400">
                                {task.project_name}
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            {task.start_date && (
                              <Badge tone="slate">
                                <Calendar className="h-3 w-3" />
                                {formatDate(task.start_date)}
                              </Badge>
                            )}
                            {task.due_date && (
                              <Badge tone={overdue ? 'rose' : 'slate'}>
                                {overdue ? 'Overdue · ' : 'Due '}
                                {formatDate(task.due_date)}
                              </Badge>
                            )}
                            {task.subtasks_count > 0 && (
                              <Badge tone="slate">
                                <CheckSquare className="h-3 w-3" />
                                {task.completed_subtasks_count}/{task.subtasks_count}
                              </Badge>
                            )}
                            {task.comments_count > 0 && (
                              <Badge tone="slate">
                                <MessageSquare className="h-3 w-3" />
                                {task.comments_count}
                              </Badge>
                            )}
                            {task.is_blocked && (
                              <Badge tone="amber">
                                <Lock className="h-3 w-3" />
                                Blocked
                              </Badge>
                            )}
                          </div>

                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-400 dark:border-slate-800">
                            <span>Created {formatDate(task.created_at)}</span>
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

      <TaskCardModal
        task={selectedTask}
        open={Boolean(selectedTask)}
        onClose={() => setSelectedTaskId(null)}
        assignableMembers={selectedTaskProject?.member_details ?? []}
        canEditTasks={canEditTasks}
        canManageProjects={canManageProjects}
      />

      <Modal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        title="Add Task Card"
      >
        <form onSubmit={handleQuickAddSubmit} className="space-y-4">
          <Select
            label="Project"
            value={newProjectId}
            onChange={(e) => {
              setNewProjectId(e.target.value)
              setNewAssignee('')
            }}
            options={projects.map((p) => ({ value: String(p.id), label: p.name }))}
            required
          />
          <Input
            label="Card title"
            placeholder="e.g. Implement OAuth callback"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            required
          />
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Acceptance criteria and notes..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
              options={[
                { value: 'todo', label: 'To Do' },
                { value: 'in_progress', label: 'In Progress' },
                { value: 'review', label: 'Review' },
                { value: 'done', label: 'Completed' },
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Assignee (Project Members)"
              value={newAssignee}
              onChange={(e) => setNewAssignee(e.target.value)}
              options={[
                { value: '', label: 'Unassigned' },
                ...modalAssignableMembers.map((m) => ({
                  value: String(m.id),
                  label: formatUserDisplayName(m),
                })),
              ]}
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Start date"
              type="date"
              value={newStartDate}
              onChange={(e) => setNewStartDate(e.target.value)}
            />
            <Input
              label="Due date"
              type="date"
              value={newDueDate}
              onChange={(e) => setNewDueDate(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setQuickAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create card
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
