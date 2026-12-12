import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckSquare, ExternalLink, Lock, MessageSquare, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { Badge, Button, Input, Modal, Select } from './ui'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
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
  SelectableUser,
  Task,
  TaskComment,
  TaskPriority,
  TaskStatus,
} from '../types/api'

interface TaskCardModalProps {
  task: Task | null
  open: boolean
  onClose: () => void
  assignableMembers: SelectableUser[]
  canEditTasks: boolean
  canManageProjects: boolean
}

export function TaskCardModal({
  task,
  open,
  onClose,
  assignableMembers,
  canEditTasks,
  canManageProjects,
}: TaskCardModalProps) {
  const { user } = useAuth()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [assignee, setAssignee] = useState('')
  const [startDate, setStartDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [estimatedHours, setEstimatedHours] = useState('')
  const [subtaskTitle, setSubtaskTitle] = useState('')
  const [commentBody, setCommentBody] = useState('')

  useEffect(() => {
    if (!task) return
    setTitle(task.title)
    setDescription(task.description)
    setStatus(task.status)
    setPriority(task.priority)
    setAssignee(task.assignee ? String(task.assignee) : '')
    setStartDate(task.start_date || '')
    setDueDate(task.due_date || '')
    setEstimatedHours(task.estimated_hours || '')
  }, [task])

  const subtasksQuery = useQuery({
    queryKey: ['tasks', 'subtasks', task?.id],
    queryFn: () => fetchAllPages<Task>(`/tasks/?parent=${task?.id}`),
    enabled: Boolean(open && task?.id),
  })

  const commentsQuery = useQuery({
    queryKey: ['tasks', 'comments', task?.id],
    queryFn: () => api.get<TaskComment[]>(`/tasks/${task?.id}/comments/`),
    enabled: Boolean(open && task?.id),
  })

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['tasks'] })
    queryClient.invalidateQueries({ queryKey: ['projects'] })
    queryClient.invalidateQueries({ queryKey: ['analytics'] })
    queryClient.invalidateQueries({ queryKey: ['activity'] })
  }

  const updateMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api.patch<Task>(`/tasks/${task?.id}/`, payload),
    onSuccess: () => {
      invalidateAll()
      showToast('Card updated.', 'success')
      onClose()
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not update card.', 'error')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/tasks/${task?.id}/`),
    onSuccess: () => {
      invalidateAll()
      showToast('Card deleted.', 'info')
      onClose()
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not delete card.', 'error')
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
      queryClient.invalidateQueries({ queryKey: ['tasks', 'subtasks', task?.id] })
      invalidateAll()
      showToast('Checklist item added.', 'success')
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not add checklist item.', 'error')
    },
  })

  const toggleSubtaskMutation = useMutation({
    mutationFn: (sub: Task) =>
      api.patch<Task>(`/tasks/${sub.id}/`, {
        status: sub.status === 'done' ? 'todo' : 'done',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', 'subtasks', task?.id] })
      invalidateAll()
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not update checklist item.', 'error')
    },
  })

  const addCommentMutation = useMutation({
    mutationFn: () =>
      api.post<TaskComment>(`/tasks/${task?.id}/comments/`, {
        body: commentBody.trim(),
      }),
    onSuccess: () => {
      setCommentBody('')
      queryClient.invalidateQueries({ queryKey: ['tasks', 'comments', task?.id] })
      invalidateAll()
      showToast('Comment posted.', 'success')
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not post comment.', 'error')
    },
  })

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: number) =>
      api.delete(`/tasks/${task?.id}/comments/${commentId}/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks', 'comments', task?.id] })
      invalidateAll()
    },
    onError: (err) => {
      showToast(err instanceof ApiError ? err.message : 'Could not delete comment.', 'error')
    },
  })

  if (!task) return null

  const subtasks = subtasksQuery.data ?? []
  const comments = commentsQuery.data ?? []
  const canDeleteCard =
    canManageProjects || (canEditTasks && task.created_by === user?.id)

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    updateMutation.mutate({
      title: title.trim(),
      description,
      status,
      priority,
      assignee: assignee ? Number(assignee) : null,
      start_date: startDate || null,
      due_date: dueDate || null,
      estimated_hours: estimatedHours ? Number(estimatedHours) : null,
    })
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task.title}
      description={`${task.project_name} · Created ${formatDate(task.created_at)}`}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONES[task.status]}>{STATUS_LABELS[task.status]}</Badge>
            <Badge tone={PRIORITY_TONES[task.priority]}>
              {PRIORITY_LABELS[task.priority]}
            </Badge>
            {task.is_blocked && (
              <Badge tone="amber">
                <Lock className="h-3 w-3" />
                Blocked
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Link
              to={`/tasks/${task.id}`}
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Full Page
            </Link>
            {canDeleteCard && (
              <Button
                size="sm"
                variant="danger"
                loading={deleteMutation.isPending}
                onClick={() => {
                  if (window.confirm(`Delete card "${task.title}"?`)) {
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

        <form onSubmit={handleSubmit} className="space-y-4">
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
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!canEditTasks}
              placeholder="Acceptance criteria, notes, and scope..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
            <Select
              label="Assignee (Project Members)"
              value={assignee}
              disabled={!canEditTasks}
              onChange={(e) => setAssignee(e.target.value)}
              options={[
                { value: '', label: 'Unassigned' },
                ...assignableMembers.map((m) => ({
                  value: String(m.id),
                  label: formatUserDisplayName(m),
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
              label="Est. hours"
              type="number"
              min="0"
              step="0.5"
              value={estimatedHours}
              disabled={!canEditTasks}
              onChange={(e) => setEstimatedHours(e.target.value)}
            />
          </div>

          {canEditTasks && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={updateMutation.isPending}>
                Save card
              </Button>
            </div>
          )}
        </form>

        <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="mb-3 flex items-center gap-2">
            <CheckSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Subtasks / Checklist ({subtasks.filter((s) => s.status === 'done').length}/
              {subtasks.length})
            </h3>
          </div>

          {canEditTasks && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (subtaskTitle.trim()) createSubtaskMutation.mutate()
              }}
              className="mb-3 flex gap-2"
            >
              <input
                type="text"
                placeholder="Add checklist item..."
                value={subtaskTitle}
                onChange={(e) => setSubtaskTitle(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
              <Button type="submit" size="sm" loading={createSubtaskMutation.isPending}>
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </form>
          )}

          {subtasks.length === 0 ? (
            <p className="text-xs text-slate-500">No checklist items yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {subtasks.map((sub) => (
                <li
                  key={sub.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                >
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={sub.status === 'done'}
                      disabled={!canEditTasks}
                      onChange={() => toggleSubtaskMutation.mutate(sub)}
                    />
                    <span
                      className={
                        sub.status === 'done'
                          ? 'text-slate-400 line-through'
                          : 'text-slate-800 dark:text-slate-200'
                      }
                    >
                      {sub.title}
                    </span>
                  </label>
                  <Badge tone={STATUS_TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
          <div className="mb-3 flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Comments ({comments.length})
            </h3>
          </div>

          {canEditTasks && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (commentBody.trim()) addCommentMutation.mutate()
              }}
              className="mb-3 flex gap-2"
            >
              <input
                type="text"
                placeholder="Write a comment..."
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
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
            <p className="text-xs text-slate-500">No comments yet.</p>
          ) : (
            <ul className="space-y-2">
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
                            aria-label="Delete comment"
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
        </div>
      </div>
    </Modal>
  )
}
