import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FolderKanban,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { UserMemberPicker } from '../components/UserMemberPicker'
import {
  Badge,
  Button,
  Card,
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
  PROJECT_PRIORITY_LABELS,
  PROJECT_PRIORITY_TONES,
  PROJECT_STATUS_LABELS,
  PROJECT_STATUS_TONES,
  formatDate,
  formatDateTime,
  formatUserDisplayName,
  getUserInitials,
} from '../lib/formatters'
import type {
  Project,
  ProjectClientAccess,
  ProjectMilestone,
  ProjectPriority,
  ProjectStatus,
  SelectableUser,
  ClientUpdate,
} from '../types/api'

interface ProjectFormState {
  name: string
  description: string
  status: ProjectStatus
  priority: ProjectPriority
  start_date: string
  due_date: string
  members: SelectableUser[]
}

const EMPTY_FORM: ProjectFormState = {
  name: '',
  description: '',
  status: 'planning',
  priority: 'medium',
  start_date: '',
  due_date: '',
  members: [],
}

export function ProjectsPage() {
  const { activeWorkspaceId, canEditTasks, canManageProjects } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [clientPanelProject, setClientPanelProject] = useState<Project | null>(null)
  const [updatesProject, setUpdatesProject] = useState<Project | null>(null)
  const [form, setForm] = useState<ProjectFormState>(EMPTY_FORM)

  const { data: projects = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['projects', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Project>(
        activeWorkspaceId ? `/projects/?workspace=${activeWorkspaceId}` : '/projects/',
      ),
  })

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.description.toLowerCase().includes(q)
      ) {
        return false
      }
      return true
    })
  }, [projects, statusFilter, search])

  const saveMutation = useMutation({
    mutationFn: async (payload: ProjectFormState) => {
      const body = {
        name: payload.name,
        description: payload.description,
        status: payload.status,
        priority: payload.priority,
        start_date: payload.start_date || null,
        due_date: payload.due_date || null,
        members: payload.members.map((m) => m.id),
      }
      if (editing) {
        return api.patch<Project>(`/projects/${editing.id}/`, body)
      }
      return api.post<Project>('/projects/', {
        ...body,
        workspace: activeWorkspaceId,
      })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      showToast(editing ? 'Project updated.' : 'Project created.', 'success')
      setModalOpen(false)
      setEditing(null)
      setForm(EMPTY_FORM)
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not save project.',
        'error',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/projects/${id}/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      queryClient.invalidateQueries({ queryKey: ['workspaces'] })
      showToast('Project deleted.', 'info')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not delete project.',
        'error',
      )
    },
  })

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setModalOpen(true)
  }

  const openEdit = (project: Project) => {
    setEditing(project)
    setForm({
      name: project.name,
      description: project.description,
      status: project.status,
      priority: project.priority || 'medium',
      start_date: project.start_date || '',
      due_date: project.due_date || '',
      members: project.member_details ?? [],
    })
    setModalOpen(true)
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) return
    saveMutation.mutate({ ...form, name: form.name.trim() })
  }

  if (isLoading) return <PageSkeleton />
  if (isError) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Failed to load projects.'}
        onRetry={() => refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Projects
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track project progress, team members, timelines, and task boards.
          </p>
        </div>
        {canManageProjects && activeWorkspaceId && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/ai-insights"
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300"
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Project Planner
            </Link>
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              New Project
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search projects..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <Select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          options={[
            { value: '', label: 'All statuses' },
            { value: 'planning', label: 'Planning' },
            { value: 'in_progress', label: 'In Progress' },
            { value: 'completed', label: 'Completed' },
          ]}
        />
      </div>

      {filteredProjects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title="No matching projects"
          description={
            activeWorkspaceId
              ? 'No authorized projects match your filter in this workspace.'
              : 'Create or select a workspace first.'
          }
          action={
            canManageProjects && activeWorkspaceId ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Create Project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredProjects.map((project) => (
            <Card key={project.id} className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/projects/${project.id}/board`}
                    className="text-base font-semibold text-slate-900 hover:text-indigo-600 dark:text-white dark:hover:text-indigo-400"
                  >
                    {project.name}
                  </Link>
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
                  <p className="mt-2 line-clamp-2 text-sm text-slate-600 dark:text-slate-400">
                    {project.description}
                  </p>
                )}

                <div className="mt-4">
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {project.done_tasks}/{project.total_tasks} completed ·{' '}
                      {project.pending_tasks} pending
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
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

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex -space-x-1.5 overflow-hidden">
                    {(project.member_details ?? []).slice(0, 5).map((member) => (
                      <span
                        key={member.id}
                        title={formatUserDisplayName(member)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-indigo-100 text-[10px] font-bold text-indigo-700 dark:border-slate-900 dark:bg-indigo-950 dark:text-indigo-300"
                      >
                        {getUserInitials(member)}
                      </span>
                    ))}
                    {(project.member_details?.length ?? 0) > 5 && (
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-slate-100 text-[10px] font-semibold text-slate-600 dark:border-slate-900 dark:bg-slate-800 dark:text-slate-300">
                        +{(project.member_details?.length ?? 0) - 5}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Due: {formatDate(project.due_date)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Link
                  to={`/projects/${project.id}/board`}
                  className="text-xs font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                >
                  Open board →
                </Link>
                {canEditTasks && (
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Team updates for ${project.name}`}
                      onClick={() => setUpdatesProject(project)}
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Team updates
                    </Button>
                    {canManageProjects && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Client access for ${project.name}`}
                          onClick={() => setClientPanelProject(project)}
                        >
                          <Shield className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Edit ${project.name}`}
                          onClick={() => openEdit(project)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Delete ${project.name}`}
                          onClick={() => {
                            if (window.confirm(`Delete project "${project.name}"?`)) {
                              deleteMutation.mutate(project.id)
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {canManageProjects && (
        <Modal
          open={modalOpen}
          onClose={() => setModalOpen(false)}
          title={editing ? 'Edit Project' : 'Create Project'}
          maxWidthClass="max-w-xl"
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Project name"
              placeholder="e.g. Mobile App v2"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              required
            />

            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Description
              </label>
              <textarea
                rows={3}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Goals, deliverables, and scope..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Select
                label="Status"
                value={form.status}
                onChange={(e) =>
                  setForm((f) => ({ ...f, status: e.target.value as ProjectStatus }))
                }
                options={[
                  { value: 'planning', label: 'Planning' },
                  { value: 'in_progress', label: 'In Progress' },
                  { value: 'completed', label: 'Completed' },
                ]}
              />
              <Select
                label="Priority"
                value={form.priority}
                onChange={(e) =>
                  setForm((f) => ({ ...f, priority: e.target.value as ProjectPriority }))
                }
                options={[
                  { value: 'low', label: 'Low' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'high', label: 'High' },
                ]}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Input
                label="Start date"
                type="date"
                value={form.start_date}
                onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value }))}
              />
              <Input
                label="Due date"
                type="date"
                value={form.due_date}
                onChange={(e) => setForm((f) => ({ ...f, due_date: e.target.value }))}
              />
            </div>

            <UserMemberPicker
              workspaceId={editing?.workspace ?? activeWorkspaceId}
              selectedUsers={form.members}
              onChange={(members) => setForm((f) => ({ ...f, members }))}
            />

            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={saveMutation.isPending}>
                {editing ? 'Save changes' : 'Create project'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <Modal
        open={Boolean(updatesProject)}
        onClose={() => setUpdatesProject(null)}
        title={`Team updates${updatesProject ? ` · ${updatesProject.name}` : ''}`}
        maxWidthClass="max-w-2xl"
      >
        {updatesProject && <ClientUpdatesPanel project={updatesProject} />}
      </Modal>

      <Modal
        open={Boolean(clientPanelProject)}
        onClose={() => setClientPanelProject(null)}
        title={`Client access${clientPanelProject ? ` · ${clientPanelProject.name}` : ''}`}
        maxWidthClass="max-w-3xl"
      >
        {clientPanelProject && (
          <ClientAccessPanel
            project={clientPanelProject}
            onClose={() => setClientPanelProject(null)}
          />
        )}
      </Modal>
    </div>
  )
}

function ClientUpdatesPanel({ project }: { project: Project }) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [validationError, setValidationError] = useState('')
  const queryKey = ['projects', project.id, 'client-updates']

  const updatesQuery = useQuery({
    queryKey,
    queryFn: () => api.get<ClientUpdate[]>(`/projects/${project.id}/client-updates/`),
  })

  const updateMutation = useMutation({
    mutationFn: () =>
      api.post<ClientUpdate>(`/projects/${project.id}/client-updates/`, {
        title: title.trim(),
        message: message.trim(),
      }),
    onSuccess: (update) => {
      queryClient.setQueryData<ClientUpdate[]>(queryKey, (updates) => [
        update,
        ...(updates ?? []).filter((item) => item.id !== update.id),
      ])
      queryClient.invalidateQueries({ queryKey: ['client-projects'] })
      setTitle('')
      setMessage('')
      setValidationError('')
      showToast('Client update posted.', 'success')
    },
    onError: (error) => {
      showToast(
        error instanceof ApiError ? error.message : 'Could not post client update.',
        'error',
      )
    },
  })

  const submitUpdate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!title.trim() || !message.trim()) {
      setValidationError('Enter a title and a non-empty update message.')
      return
    }
    setValidationError('')
    updateMutation.mutate()
  }

  return (
    <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
      <form className="space-y-3" onSubmit={submitUpdate}>
        <Input
          aria-label="Update title"
          placeholder="Update title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          required
        />
        <textarea
          aria-label="Update message"
          rows={4}
          placeholder="Share a concise, client-facing project update..."
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          required
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        {validationError && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {validationError}
          </p>
        )}
        <Button
          type="submit"
          loading={updateMutation.isPending}
          disabled={!title.trim() || !message.trim()}
        >
          Post Update
        </Button>
      </form>

      {updatesQuery.isLoading && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Loading team updates…
        </p>
      )}
      {updatesQuery.isError && (
        <ErrorState
          message={
            updatesQuery.error instanceof Error
              ? updatesQuery.error.message
              : 'Could not load team updates.'
          }
          onRetry={() => void updatesQuery.refetch()}
        />
      )}
      {updatesQuery.data?.length ? (
        <ol className="space-y-3">
          {updatesQuery.data.map((update) => (
            <li
              key={update.id}
              className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {update.title}
                </p>
                <time className="text-xs text-slate-500 dark:text-slate-400">
                  {formatDateTime(update.created_at)}
                </time>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Posted by {update.author_name}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                {update.message}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        !updatesQuery.isLoading &&
        !updatesQuery.isError && (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No updates have been posted yet.
          </p>
        )
      )}
    </div>
  )
}

function ClientAccessPanel({
  project,
  onClose,
}: {
  project: Project
  onClose: () => void
}) {
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [identifier, setIdentifier] = useState('')
  const [milestoneTitle, setMilestoneTitle] = useState('')
  const [milestoneDueDate, setMilestoneDueDate] = useState('')
  const [showRisk, setShowRisk] = useState(project.show_risk_to_client)
  const [shareTasks, setShareTasks] = useState(project.share_task_list_with_client)

  useEffect(() => {
    setShowRisk(project.show_risk_to_client)
    setShareTasks(project.share_task_list_with_client)
  }, [project.id, project.show_risk_to_client, project.share_task_list_with_client])

  const accessQuery = useQuery({
    queryKey: ['projects', project.id, 'client-access'],
    queryFn: () =>
      api.get<ProjectClientAccess[]>(`/projects/${project.id}/client-access/`),
  })
  const milestonesQuery = useQuery({
    queryKey: ['projects', project.id, 'milestones'],
    queryFn: () => api.get<ProjectMilestone[]>(`/projects/${project.id}/milestones/`),
  })

  const refreshClientProject = () => {
    queryClient.invalidateQueries({ queryKey: ['projects'] })
    queryClient.invalidateQueries({ queryKey: ['client-projects'] })
  }
  const refreshPanel = () => {
    queryClient.invalidateQueries({ queryKey: ['projects', project.id, 'client-access'] })
    queryClient.invalidateQueries({ queryKey: ['projects', project.id, 'milestones'] })
    refreshClientProject()
  }
  const handleError = (error: unknown, fallback: string) => {
    showToast(error instanceof ApiError ? error.message : fallback, 'error')
  }

  const inviteMutation = useMutation({
    mutationFn: () => {
      const value = identifier.trim()
      return api.post<ProjectClientAccess>(
        `/projects/${project.id}/client-access/`,
        value.includes('@') ? { email: value } : { username: value },
      )
    },
    onSuccess: () => {
      setIdentifier('')
      refreshPanel()
      showToast('Client project access granted.', 'success')
    },
    onError: (error) => handleError(error, 'Could not grant client access.'),
  })
  const removeMutation = useMutation({
    mutationFn: (userId: number) =>
      api.delete(`/projects/${project.id}/client-access/${userId}/`),
    onSuccess: () => {
      refreshPanel()
      showToast('Client project access removed.', 'success')
    },
    onError: (error) => handleError(error, 'Could not remove client access.'),
  })
  const optionsMutation = useMutation({
    mutationFn: (values: { show_risk_to_client?: boolean; share_task_list_with_client?: boolean }) =>
      api.patch<Project>(`/projects/${project.id}/`, values),
    onSuccess: (updated) => {
      setShowRisk(updated.show_risk_to_client)
      setShareTasks(updated.share_task_list_with_client)
      refreshClientProject()
    },
    onError: (error) => handleError(error, 'Could not update client visibility.'),
  })
  const milestoneMutation = useMutation({
    mutationFn: () =>
      api.post<ProjectMilestone>(`/projects/${project.id}/milestones/`, {
        title: milestoneTitle.trim(),
        due_date: milestoneDueDate || null,
      }),
    onSuccess: () => {
      setMilestoneTitle('')
      setMilestoneDueDate('')
      refreshPanel()
      showToast('Milestone added.', 'success')
    },
    onError: (error) => handleError(error, 'Could not add milestone.'),
  })
  const removeMilestoneMutation = useMutation({
    mutationFn: (milestoneId: number) =>
      api.delete(`/projects/${project.id}/milestones/${milestoneId}/`),
    onSuccess: () => refreshPanel(),
    onError: (error) => handleError(error, 'Could not remove milestone.'),
  })

  const panelError = accessQuery.error ?? milestonesQuery.error

  return (
    <div className="max-h-[75vh] space-y-5 overflow-y-auto pr-1">
      {(accessQuery.isLoading || milestonesQuery.isLoading) && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Loading client settings…
        </p>
      )}
      {panelError && (
        <ErrorState
          message={panelError instanceof Error ? panelError.message : 'Could not load client settings.'}
          onRetry={() => {
            void accessQuery.refetch()
            void milestonesQuery.refetch()
          }}
        />
      )}

      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Portal visibility
        </h3>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={showRisk}
            disabled={optionsMutation.isPending}
            onChange={(event) => {
              const next = event.target.checked
              setShowRisk(next)
              optionsMutation.mutate(
                { show_risk_to_client: next },
                { onError: () => setShowRisk(!next) },
              )
            }}
          />
          <span>Show model delay-risk level and explanation to clients</span>
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={shareTasks}
            disabled={optionsMutation.isPending}
            onChange={(event) => {
              const next = event.target.checked
              setShareTasks(next)
              optionsMutation.mutate(
                { share_task_list_with_client: next },
                { onError: () => setShareTasks(!next) },
              )
            }}
          />
          <span>Share task titles, status, and due dates (no assignees or task details)</span>
        </label>
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Project clients
        </h3>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (identifier.trim()) inviteMutation.mutate()
          }}
        >
          <Input
            aria-label="Client username or email"
            placeholder="Username or email"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
          />
          <Button type="submit" loading={inviteMutation.isPending}>
            Invite client
          </Button>
        </form>
        {accessQuery.data?.length ? (
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {accessQuery.data.map((access) => (
              <li
                key={access.user_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  @{access.username} · {access.email}
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  loading={removeMutation.isPending}
                  onClick={() => removeMutation.mutate(access.user_id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          !accessQuery.isLoading && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No client accounts have access to this project.
            </p>
          )
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-700">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Public milestones
        </h3>
        <form
          className="grid gap-2 sm:grid-cols-[1fr_auto_auto]"
          onSubmit={(event) => {
            event.preventDefault()
            if (milestoneTitle.trim()) milestoneMutation.mutate()
          }}
        >
          <Input
            aria-label="Milestone title"
            placeholder="Milestone title"
            value={milestoneTitle}
            onChange={(event) => setMilestoneTitle(event.target.value)}
            required
          />
          <Input
            aria-label="Milestone due date"
            type="date"
            value={milestoneDueDate}
            onChange={(event) => setMilestoneDueDate(event.target.value)}
          />
          <Button type="submit" loading={milestoneMutation.isPending}>
            Add milestone
          </Button>
        </form>
        {milestonesQuery.data?.length ? (
          <ul className="space-y-2">
            {milestonesQuery.data.map((milestone) => (
              <li
                key={milestone.id}
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  {milestone.title} · {milestone.status}
                  {milestone.due_date ? ` · ${formatDate(milestone.due_date)}` : ''}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => removeMilestoneMutation.mutate(milestone.id)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          !milestonesQuery.isLoading && (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No public milestones yet.
            </p>
          )
        )}
      </section>

      <div className="flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  )
}
