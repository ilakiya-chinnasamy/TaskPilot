import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Shield, UserPlus, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import {
  Button,
  ErrorState,
  Input,
  Modal,
} from './ui'
import { useToast } from '../context/ToastContext'
import { ApiError, api } from '../lib/api'
import type { Project, ProjectClientAccess } from '../types/api'

export function ProjectClientAccessPanel({
  project,
  canManageAccess,
}: {
  project: Project
  canManageAccess: boolean
}) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [open, setOpen] = useState(false)
  const [clientIdentifier, setClientIdentifier] = useState('')
  const [updateTitle, setUpdateTitle] = useState('')
  const [updateMessage, setUpdateMessage] = useState('')

  const accessQuery = useQuery({
    queryKey: ['project-client-access', project.id],
    queryFn: () =>
      api.get<ProjectClientAccess[]>(`/projects/${project.id}/client-access/`),
    enabled: open && canManageAccess,
  })

  const refreshProjects = () =>
    queryClient.invalidateQueries({ queryKey: ['projects'] })

  const inviteMutation = useMutation({
    mutationFn: () => {
      const identifier = clientIdentifier.trim()
      const body = identifier.includes('@')
        ? { email: identifier }
        : { username: identifier }
      return api.post<ProjectClientAccess>(
        `/projects/${project.id}/client-access/`,
        body,
      )
    },
    onSuccess: async () => {
      setClientIdentifier('')
      await queryClient.invalidateQueries({
        queryKey: ['project-client-access', project.id],
      })
      showToast('Client access granted.', 'success')
    },
    onError: (error) => {
      showToast(
        error instanceof ApiError ? error.message : 'Could not invite this client.',
        'error',
      )
    },
  })

  const removeMutation = useMutation({
    mutationFn: (userId: number) =>
      api.delete(`/projects/${project.id}/client-access/${userId}/`),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['project-client-access', project.id],
      })
      showToast('Client access removed.', 'success')
    },
    onError: (error) => {
      showToast(
        error instanceof ApiError ? error.message : 'Could not remove client access.',
        'error',
      )
    },
  })

  const toggleMutation = useMutation({
    mutationFn: (values: Partial<Pick<
      Project,
      'show_risk_to_client' | 'share_task_list_with_client'
    >>) => api.patch<Project>(`/projects/${project.id}/`, values),
    onSuccess: refreshProjects,
    onError: (error) => {
      showToast(
        error instanceof ApiError ? error.message : 'Could not update client sharing.',
        'error',
      )
    },
  })

  const updateMutation = useMutation({
    mutationFn: () =>
      api.post(`/projects/${project.id}/client-updates/`, {
        title: updateTitle.trim(),
        message: updateMessage.trim(),
      }),
    onSuccess: () => {
      setUpdateTitle('')
      setUpdateMessage('')
      showToast('Client update posted.', 'success')
      queryClient.invalidateQueries({ queryKey: ['client-projects'] })
    },
    onError: (error) => {
      showToast(
        error instanceof ApiError ? error.message : 'Could not post the update.',
        'error',
      )
    },
  })

  const submitInvite = (event: FormEvent) => {
    event.preventDefault()
    if (clientIdentifier.trim()) inviteMutation.mutate()
  }

  const submitUpdate = (event: FormEvent) => {
    event.preventDefault()
    if (updateTitle.trim() && updateMessage.trim()) updateMutation.mutate()
  }

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => setOpen(true)}
        aria-label={`Manage client access for ${project.name}`}
      >
        <Shield className="h-3.5 w-3.5" />
        Client access
      </Button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Client access · ${project.name}`}
        description="Choose which project information is visible in the client portal."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-6">
          {canManageAccess && (
            <>
              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Shared information
                </h3>
                <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={project.show_risk_to_client}
                    disabled={toggleMutation.isPending}
                    onChange={(event) =>
                      toggleMutation.mutate({
                        show_risk_to_client: event.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-emerald-700"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                      Show delivery-risk estimate
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                      Includes a risk level and a plain-language explanation.
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={project.share_task_list_with_client}
                    disabled={toggleMutation.isPending}
                    onChange={(event) =>
                      toggleMutation.mutate({
                        share_task_list_with_client: event.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-emerald-700"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">
                      Share the read-only task list
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                      Clients see task titles, status, and due dates only.
                    </span>
                  </span>
                </label>
              </section>

              <section className="space-y-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Project clients
                </h3>
                {accessQuery.isLoading ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Loading project access…
                  </p>
                ) : accessQuery.isError ? (
                  <ErrorState
                    message={
                      accessQuery.error instanceof Error
                        ? accessQuery.error.message
                        : 'Could not load client access.'
                    }
                    onRetry={() => accessQuery.refetch()}
                  />
                ) : (
                  <ul className="space-y-2">
                    {(accessQuery.data ?? []).map((access) => (
                      <li
                        key={access.id}
                        className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-100">
                            {access.full_name || access.username}
                          </p>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {access.email}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${access.username}`}
                          loading={removeMutation.isPending}
                          onClick={() => removeMutation.mutate(access.user)}
                        >
                          <X className="h-4 w-4" />
                          Remove
                        </Button>
                      </li>
                    ))}
                    {accessQuery.data?.length === 0 && (
                      <li className="text-sm text-slate-500 dark:text-slate-400">
                        No clients have access to this project.
                      </li>
                    )}
                  </ul>
                )}

                <form onSubmit={submitInvite} className="flex flex-wrap gap-2">
                  <Input
                    aria-label="Client username or email"
                    placeholder="Username or email"
                    value={clientIdentifier}
                    onChange={(event) => setClientIdentifier(event.target.value)}
                    required
                    className="min-w-[220px] flex-1"
                  />
                  <Button
                    type="submit"
                    loading={inviteMutation.isPending}
                    disabled={!clientIdentifier.trim()}
                  >
                    <UserPlus className="h-4 w-4" />
                    Invite client
                  </Button>
                </form>
              </section>
            </>
          )}

          <section className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-700">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Post a client update
              </h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Shared with all clients who currently have access to this project.
              </p>
            </div>
            <form onSubmit={submitUpdate} className="space-y-3">
              <Input
                label="Title"
                value={updateTitle}
                onChange={(event) => setUpdateTitle(event.target.value)}
                maxLength={150}
                required
              />
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Message
                </span>
                <textarea
                  rows={4}
                  maxLength={10000}
                  value={updateMessage}
                  onChange={(event) => setUpdateMessage(event.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </label>
              <div className="flex justify-end">
                <Button
                  type="submit"
                  loading={updateMutation.isPending}
                  disabled={!updateTitle.trim() || !updateMessage.trim()}
                >
                  Post update
                </Button>
              </div>
            </form>
          </section>
        </div>
      </Modal>
    </>
  )
}
