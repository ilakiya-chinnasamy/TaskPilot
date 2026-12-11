import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckSquare, Lock, MessageSquare, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import {
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  PageSkeleton,
  Select,
} from '../components/ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { ApiError, api, fetchAllPages } from '../lib/api'
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  formatDate,
  formatUserDisplayName,
} from '../lib/formatters'
import type {
  ActivityItem,
  Project,
  Task,
  TaskComment,
  TaskPriority,
  TaskStatus,
} from '../types/api'

export function TaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const { showToast } = useToast()
  const { activeWorkspace, canEditTasks, canManageProjects } = useWorkspace()

  const taskQuery = useQuery({
    queryKey: ['task', taskId],
    queryFn: () => api.get<Task>(`/tasks/${taskId}/`),
    enabled: Boolean(taskId),
  })

  const task = taskQuery.data

  const projectQuery = useQuery({
    queryKey: ['project', task?.project],
    queryFn: () => api.get<Project>(`/projects/${task?.project}/`),
    enabled: Boolean(task?.project),
  })

  const subtasksQuery = useQuery({
    queryKey: ['tasks', 'subtasks', taskId],
    queryFn: () => fetchAllPages<Task>(`/tasks/?parent=${taskId}`),
    enabled: Boolean(taskId),
  })

  const commentsQuery = useQuery({
    queryKey: ['tasks', 'comments', taskId],
    queryFn: () => api.get<TaskComment[]>(`/tasks/${taskId}/comments/`),
    enabled: Boolean(taskId),
  })

  const workspaceTasksQuery = useQuery({
    queryKey: ['tasks', 'workspace-all', task?.workspace_id],
    queryFn: () => fetchAllPages<Task>(`/tasks/?workspace=${task?.workspace_id}`),
    enabled: Boolean(task?.workspace_id),
  })

  const activityQuery = useQuery({
    queryKey: ['activity', task?.workspace_id],
    queryFn: () =>
      fetchAllPages<ActivityItem>(`/activity/?workspace=${task?.workspace_id}`),
    enabled: Boolean(task?.workspace_id),
  })

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [startDate, setStartDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [estimatedHours, setEstimatedHours] = useState('')
  const [assignee, setAssignee] = useState('')
  const [subtaskTitle, setSubtaskTitle] = useState('')
  const [commentBody, setCommentBody] = useState('')
  const [selectedBlockerId, setSelectedBlockerId] = useState('')

  useEffect(() => {
    if (!task) return
    setTitle(task.title)
    setDescription(task.description)
    setStatus(task.status)
    setPriority(task.priority)
    setStartDate(task.start_date || '')
    setDueDate(task.due_date || '')
    setEstimatedHours(task.estimated_hours || '')
    setAssignee(task.assignee ? String(task.assignee) : '')
  }, [task])

  const updateMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api.patch<Task>(`/tasks/${taskId}/`, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['task', taskId] })
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      queryClient.invalidateQueries({ queryKey: ['activity'] })
      showToast('Task updated.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not update task.',
        'error',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/tasks/${taskId}/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast('Task deleted.', 'info')
      navigate('/kanban', { replace: true })
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not delete task.',
        'error',
      )
    },
  })

  const createSubtaskMutation = useMutation({
    mutationFn: () =>
      api.post<Task>('/tasks/', {
        project: task?.project,
        parent: task?.id,
        title: subtaskTitle.trim(),
        priority: 'medium',
      }),
    onSuccess: () => {
      setSubtaskTitle('')
      queryClient.invalidateQueries({ queryKey: ['tasks', 'subtasks', taskId] })
      queryClient.invalidateQueries({ queryKey: ['task', taskId] })
      showToast('Subtask added.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not add subtask.',
        'error',
      )
    },
  })

  const toggleSubtaskMutation = useMutation({
    mutationFn: (sub: Task) =>
      api.patch<Task>(`/tasks/${sub.id}/`, {
        status: sub.status === 'done' ? 'todo' : 'done',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', 'subtasks', taskId] })
      queryClient.invalidateQueries({ queryKey: ['task', taskId] })
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not update subtask.',
        'error',
      )
    },
  })

  const addCommentMutation = useMutation({
    mutationFn: () =>
      api.post<TaskComment>(`/tasks/${taskId}/comments/`, {
        body: commentBody.trim(),
      }),
    onSuccess: () => {
      setCommentBody('')
      queryClient.invalidateQueries({ queryKey: ['tasks', 'comments', taskId] })
      queryClient.invalidateQueries({ queryKey: ['activity'] })
      showToast('Comment added.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not add comment.',
        'error',
      )
    },
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) =>
      api.delete(`/tasks/${taskId}/comments/${commentId}/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', 'comments', taskId] })
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not delete comment.',
        'error',
      )
    },
  })

  const handleSaveDetails = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    updateMutation.mutate({
      title: title.trim(),
      description,
      status,
      priority,
      start_date: startDate || null,
      due_date: dueDate || null,
      estimated_hours: estimatedHours ? Number(estimatedHours) : null,
      assignee: assignee ? Number(assignee) : null,
    })
  }

  const handleAddBlocker = () => {
    if (!task || !selectedBlockerId) return
    const nextIds = Array.from(new Set([...task.blocked_by, Number(selectedBlockerId)]))
    updateMutation.mutate({ blocked_by: nextIds })
    setSelectedBlockerId('')
  }

  const handleRemoveBlocker = (blockerId: number) => {
    if (!task) return
    updateMutation.mutate({
      blocked_by: task.blocked_by.filter((id) => id !== blockerId),
    })
  }

  if (taskQuery.isLoading) return <PageSkeleton />
  if (taskQuery.isError || !task) {
    return (
      <ErrorState
        message={
          taskQuery.error instanceof Error
            ? taskQuery.error.message
            : 'Task not found.'
        }
        onRetry={() => taskQuery.refetch()}
      />
    )
  }

  const members = projectQuery.data?.member_details ?? activeWorkspace?.members ?? []
  const subtasks = subtasksQuery.data ?? []
  const comments = commentsQuery.data ?? []
  const candidateBlockers = (workspaceTasksQuery.data ?? []).filter(
    (t) => t.id !== task.id && !task.blocked_by.includes(t.id),
  )
  const relatedActivities = (activityQuery.data ?? []).filter((act) =>
    act.action.toLowerCase().includes(task.title.toLowerCase()),
  )
  const timelineActivities =
    relatedActivities.length > 0
      ? relatedActivities
      : (activityQuery.data ?? []).slice(0, 8)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/kanban"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Link>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {task.project_name} · Task #{task.id}
            </p>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {task.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone={STATUS_TONES[task.status]}>{STATUS_LABELS[task.status]}</Badge>
          <Badge tone={PRIORITY_TONES[task.priority]}>
            {PRIORITY_LABELS[task.priority]}
          </Badge>
          {canEditTasks && (
            <Button
              size="sm"
              variant="danger"
              loading={deleteMutation.isPending}
              onClick={() => {
                if (window.confirm(`Delete task "${task.title}"?`)) {
                  deleteMutation.mutate()
                }
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </Button>
          )}
        </div>
      </div>

      {task.is_blocked && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            This task is blocked by incomplete dependencies and cannot be marked Done until they finish.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <h2 className="mb-4 text-base font-semibold text-slate-900 dark:text-white">
              Task Details
            </h2>
            <form onSubmit={handleSaveDetails} className="space-y-4">
              <Input
                label="Title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={!canEditTasks}
                required
              />

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Description
                </label>
                <textarea
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={!canEditTasks}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Select
                  label="Status"
                  value={status}
                  disabled={!canEditTasks}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                  options={[
                    { value: 'todo', label: 'To Do' },
                    { value: 'in_progress', label: 'In Progress' },
                    { value: 'review', label: 'Review' },
                    { value: 'done', label: 'Completed' },
                  ]}
                />
                <Select
                  label="Priority"
                  value={priority}
                  disabled={!canEditTasks}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  options={[
                    { value: 'low', label: 'Low' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'high', label: 'High' },
                    { value: 'urgent', label: 'Urgent' },
                  ]}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <Select
                  label="Assignee"
                  value={assignee}
                  disabled={!canEditTasks}
                  onChange={(e) => setAssignee(e.target.value)}
                  options={[
                    { value: '', label: 'Unassigned' },
                    ...members.map((m) => ({
                      value: String(m.id),
                      label: formatUserDisplayName(m),
                    })),
                  ]}
                />
                <Input
                  label="Start date"
                  type="date"
                  value={startDate}
                  disabled={!canEditTasks}
                  onChange={(e) => setStartDate(e.target.value)}
                />
                <Input
                  label="Due date"
                  type="date"
                  value={dueDate}
                  disabled={!canEditTasks}
                  onChange={(e) => setDueDate(e.target.value)}
                />
                <Input
                  label="Estimated hours"
                  type="number"
                  min="0"
                  step="0.5"
                  value={estimatedHours}
                  disabled={!canEditTasks}
                  onChange={(e) => setEstimatedHours(e.target.value)}
                />
              </div>

              {canEditTasks && (
                <div className="flex justify-end">
                  <Button type="submit" loading={updateMutation.isPending}>
                    Save changes
                  </Button>
                </div>
              )}
            </form>
          </Card>

          <Card>
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckSquare className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Subtasks ({subtasks.filter((s) => s.status === 'done').length}/
                  {subtasks.length})
                </h2>
              </div>
            </div>

            {canEditTasks && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (subtaskTitle.trim()) createSubtaskMutation.mutate()
                }}
                className="mb-4 flex gap-2"
              >
                <input
                  type="text"
                  placeholder="Add a subtask..."
                  value={subtaskTitle}
                  onChange={(e) => setSubtaskTitle(e.target.value)}
                  className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={createSubtaskMutation.isPending}
                >
                  <Plus className="h-4 w-4" />
                  Add
                </Button>
              </form>
            )}

            {subtasks.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No subtasks yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {subtasks.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center justify-between gap-3 py-2.5"
                  >
                    <label className="flex items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={sub.status === 'done'}
                        disabled={!canEditTasks}
                        onChange={() => toggleSubtaskMutation.mutate(sub)}
                      />
                      <Link
                        to={`/tasks/${sub.id}`}
                        className={
                          sub.status === 'done'
                            ? 'text-slate-400 line-through'
                            : 'text-slate-800 hover:text-indigo-600 dark:text-slate-200'
                        }
                      >
                        {sub.title}
                      </Link>
                    </label>
                    <Badge tone={STATUS_TONES[sub.status]}>
                      {STATUS_LABELS[sub.status]}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <div className="mb-4 flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Comments ({comments.length})
              </h2>
            </div>

            {canEditTasks && (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (commentBody.trim()) addCommentMutation.mutate()
                }}
                className="mb-4 flex gap-2"
              >
                <input
                  type="text"
                  placeholder="Write a comment..."
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <Button
                  type="submit"
                  size="sm"
                  loading={addCommentMutation.isPending}
                  disabled={!commentBody.trim()}
                >
                  Comment
                </Button>
              </form>
            )}

            {comments.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No comments yet.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {comments.map((comment) => {
                  const canDeleteComment =
                    canManageProjects || (canEditTasks && comment.author === user?.id)
                  return (
                    <li
                      key={comment.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {comment.author_full_name
                            ? `${comment.author_full_name} (@${comment.author_username})`
                            : `@${comment.author_username || 'user'}`}
                        </span>
                        <div className="flex items-center gap-2 text-slate-400">
                          <span>{formatDate(comment.created_at)}</span>
                          {canDeleteComment && (
                            <button
                              type="button"
                              onClick={() => deleteCommentMutation.mutate(comment.id)}
                              className="text-rose-600 hover:underline dark:text-rose-400"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                        {comment.body}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Blocked By (Dependencies)
            </h2>
            {task.blocked_by_details.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No blocking tasks.
              </p>
            ) : (
              <ul className="space-y-2">
                {task.blocked_by_details.map((blocker) => (
                  <li
                    key={blocker.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                  >
                    <Link
                      to={`/tasks/${blocker.id}`}
                      className="truncate font-medium text-slate-800 hover:text-indigo-600 dark:text-slate-200"
                    >
                      {blocker.title}
                    </Link>
                    <div className="flex items-center gap-1.5">
                      <Badge tone={STATUS_TONES[blocker.status]}>
                        {STATUS_LABELS[blocker.status]}
                      </Badge>
                      {canEditTasks && (
                        <button
                          type="button"
                          onClick={() => handleRemoveBlocker(blocker.id)}
                          className="text-rose-600 hover:underline dark:text-rose-400"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {canEditTasks && candidateBlockers.length > 0 && (
              <div className="mt-4 flex gap-2">
                <Select
                  aria-label="Add blocking task"
                  value={selectedBlockerId}
                  onChange={(e) => setSelectedBlockerId(e.target.value)}
                  options={[
                    { value: '', label: 'Add blocker...' },
                    ...candidateBlockers.map((t) => ({
                      value: String(t.id),
                      label: t.title,
                    })),
                  ]}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!selectedBlockerId}
                  onClick={handleAddBlocker}
                >
                  Link
                </Button>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 text-base font-semibold text-slate-900 dark:text-white">
              Activity Timeline
            </h2>
            {timelineActivities.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No activity recorded yet.
              </p>
            ) : (
              <ol className="space-y-3 border-l border-slate-200 pl-4 dark:border-slate-800">
                {timelineActivities.map((item) => (
                  <li key={item.id} className="text-xs">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {item.action}
                    </p>
                    <p className="text-slate-500 dark:text-slate-400">
                      @{item.username} · {formatDate(item.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
