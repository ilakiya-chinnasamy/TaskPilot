import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderKanban, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { UserMemberPicker } from '../components/UserMemberPicker'
import { ProjectClientAccessPanel } from '../components/ProjectClientAccessPanel'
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
  formatUserDisplayName,
  getUserInitials,
} from '../lib/formatters'
import type {
  Project,
  ProjectPriority,
  ProjectStatus,
  SelectableUser,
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
  const { activeWorkspaceId, canManageProjects, myRole } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Project | null>(null)
  const [form, setForm] = useState<ProjectFormState>(EMPTY_FORM)
  const canPostClientUpdates = ['owner', 'admin', 'member'].includes(myRole ?? '')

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
                {canManageProjects && (
                  <div className="flex items-center gap-1.5">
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
                  </div>
                )}
                {(canManageProjects || canPostClientUpdates) && (
                  <ProjectClientAccessPanel
                    project={project}
                    canManageAccess={canManageProjects}
                  />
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
    </div>
  )
}
