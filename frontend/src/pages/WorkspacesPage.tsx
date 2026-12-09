import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Briefcase, Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageSkeleton,
} from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { ApiError, api } from '../lib/api'
import { ROLE_TONES, formatDate } from '../lib/formatters'
import type { Workspace } from '../types/api'

export function WorkspacesPage() {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    isLoading,
    refetchWorkspaces,
  } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [createOpen, setCreateOpen] = useState(false)
  const [newName, setNewName] = useState('')

  const [editingWorkspace, setEditingWorkspace] = useState<Workspace | null>(null)
  const [editName, setEditName] = useState('')

  const createMutation = useMutation({
    mutationFn: (name: string) => api.post<Workspace>('/workspaces/', { name }),
    onSuccess: async (ws) => {
      await refetchWorkspaces()
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      setActiveWorkspaceId(ws.id)
      setCreateOpen(false)
      setNewName('')
      showToast(`Created workspace "${ws.name}".`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not create workspace.',
        'error',
      )
    },
  })

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) =>
      api.patch<Workspace>(`/workspaces/${id}/`, { name }),
    onSuccess: async (ws) => {
      await refetchWorkspaces()
      setEditingWorkspace(null)
      showToast(`Renamed workspace to "${ws.name}".`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not rename workspace.',
        'error',
      )
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/workspaces/${id}/`),
    onSuccess: async (_, deletedId) => {
      if (activeWorkspaceId === deletedId) {
        setActiveWorkspaceId(null)
      }
      await refetchWorkspaces()
      queryClient.invalidateQueries()
      showToast('Workspace deleted.', 'info')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Only the owner can delete a workspace.',
        'error',
      )
    },
  })

  const handleCreate = (e: FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    createMutation.mutate(newName.trim())
  }

  const handleRename = (e: FormEvent) => {
    e.preventDefault()
    if (!editingWorkspace || !editName.trim()) return
    renameMutation.mutate({ id: editingWorkspace.id, name: editName.trim() })
  }

  if (isLoading) return <PageSkeleton />

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Workspaces
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create, switch, rename, and manage team workspaces.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New Workspace
        </Button>
      </div>

      {workspaces.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" />}
          title="No workspaces yet"
          description="Create your first workspace to start organizing projects and tasks."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Create Workspace
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {workspaces.map((ws) => {
            const isActive = ws.id === activeWorkspaceId
            const canEdit = ws.my_role === 'owner' || ws.my_role === 'admin'
            const isOwner = ws.my_role === 'owner'
            return (
              <Card
                key={ws.id}
                className={
                  isActive
                    ? 'ring-2 ring-indigo-500 dark:ring-indigo-400'
                    : ''
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                        {ws.name}
                      </h2>
                      {isActive && <Badge tone="indigo">Active</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Owner: {ws.owner.username} · Created {formatDate(ws.created_at)}
                    </p>
                  </div>
                  {ws.my_role && (
                    <Badge tone={ROLE_TONES[ws.my_role]} className="capitalize">
                      {ws.my_role}
                    </Badge>
                  )}
                </div>

                <div className="mt-4 flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                  <span>{ws.projects_count} projects</span>
                  <span>{ws.members.length} members</span>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant={isActive ? 'secondary' : 'primary'}
                    onClick={() => {
                      setActiveWorkspaceId(ws.id)
                      showToast(`Switched to ${ws.name}.`, 'info')
                    }}
                  >
                    {isActive && <Check className="h-3.5 w-3.5" />}
                    {isActive ? 'Selected' : 'Switch'}
                  </Button>

                  {canEdit && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingWorkspace(ws)
                        setEditName(ws.name)
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Rename
                    </Button>
                  )}

                  {isOwner && (
                    <Button
                      size="sm"
                      variant="danger"
                      loading={deleteMutation.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete workspace "${ws.name}" and all its projects and tasks?`,
                          )
                        ) {
                          deleteMutation.mutate(ws.id)
                        }
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  )}
                </div>
              </Card>
            )
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Workspace"
        description="Workspaces isolate projects, tasks, and team permissions."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Workspace name"
            placeholder="e.g. Engineering Core"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Create
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingWorkspace)}
        onClose={() => setEditingWorkspace(null)}
        title="Rename Workspace"
      >
        <form onSubmit={handleRename} className="space-y-4">
          <Input
            label="Workspace name"
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditingWorkspace(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={renameMutation.isPending}>
              Save name
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
