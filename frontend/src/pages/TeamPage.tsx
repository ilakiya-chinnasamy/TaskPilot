import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageSkeleton,
  Select,
} from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { ApiError, api } from '../lib/api'
import { ROLE_TONES, formatDate } from '../lib/formatters'
import type { AnalyticsOverview, Workspace, WorkspaceRole } from '../types/api'

export function TeamPage() {
  const { activeWorkspace, activeWorkspaceId, canManageProjects, refetchWorkspaces } =
    useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [inviteOpen, setInviteOpen] = useState(false)
  const [identifier, setIdentifier] = useState('')
  const [inviteRole, setInviteRole] = useState<Exclude<WorkspaceRole, 'owner'>>('member')

  const analyticsQuery = useQuery({
    queryKey: ['analytics', 'overview', activeWorkspaceId],
    queryFn: () =>
      api.get<AnalyticsOverview>(`/analytics/overview/?workspace=${activeWorkspaceId}`),
    enabled: Boolean(activeWorkspaceId),
  })

  const inviteMutation = useMutation({
    mutationFn: () => {
      const trimmed = identifier.trim()
      const payload = trimmed.includes('@')
        ? { email: trimmed, role: inviteRole }
        : { username: trimmed, role: inviteRole }
      return api.post<Workspace>(
        `/workspaces/${activeWorkspaceId}/add_member/`,
        payload,
      )
    },
    onSuccess: async () => {
      await refetchWorkspaces()
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      setInviteOpen(false)
      setIdentifier('')
      showToast('Member added to workspace.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not add member.',
        'error',
      )
    },
  })

  const roleMutation = useMutation({
    mutationFn: ({ username, role }: { username: string; role: WorkspaceRole }) =>
      api.patch<Workspace>(`/workspaces/${activeWorkspaceId}/update_member_role/`, {
        username,
        role,
      }),
    onSuccess: async () => {
      await refetchWorkspaces()
      showToast('Member role updated.', 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not update member role.',
        'error',
      )
    },
  })

  const removeMutation = useMutation({
    mutationFn: (username: string) =>
      api.post<Workspace>(`/workspaces/${activeWorkspaceId}/remove_member/`, {
        username,
      }),
    onSuccess: async () => {
      await refetchWorkspaces()
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast('Member removed from workspace.', 'info')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Could not remove member.',
        'error',
      )
    },
  })

  const handleInvite = (e: FormEvent) => {
    e.preventDefault()
    if (!identifier.trim()) return
    inviteMutation.mutate()
  }

  if (!activeWorkspace) {
    return (
      <EmptyState
        icon={<Users className="h-6 w-6" />}
        title="No workspace selected"
        description="Create or select a workspace to manage team members and roles."
      />
    )
  }

  if (analyticsQuery.isLoading) return <PageSkeleton />

  const workloadByUserId = new Map(
    (analyticsQuery.data?.tasks_per_member ?? []).map((m) => [m.user_id, m]),
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Team &amp; Roles
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage members and access levels in {activeWorkspace.name}.
          </p>
        </div>

        {canManageProjects && (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="h-4 w-4" />
            Invite Member
          </Button>
        )}
      </div>

      <Card className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Job Title</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Open Tasks</th>
                <th className="px-4 py-3">Est. Hours</th>
                <th className="px-4 py-3">Joined</th>
                {canManageProjects && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {activeWorkspace.members.map((member) => {
                const stat = workloadByUserId.get(member.id)
                const openCount = (stat?.todo ?? 0) + (stat?.in_progress ?? 0)
                const isWorkspaceOwner = member.role === 'owner'
                return (
                  <tr key={member.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-slate-100">
                        @{member.username}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {member.email}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {member.job_title || 'Team Member'}
                    </td>
                    <td className="px-4 py-3">
                      {canManageProjects && !isWorkspaceOwner ? (
                        <select
                          aria-label={`Role for ${member.username}`}
                          value={member.role}
                          onChange={(e) =>
                            roleMutation.mutate({
                              username: member.username,
                              role: e.target.value as WorkspaceRole,
                            })
                          }
                          className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                        >
                          <option value="admin">Admin</option>
                          <option value="member">Member</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : (
                        <Badge tone={ROLE_TONES[member.role]} className="capitalize">
                          {member.role}
                        </Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {openCount}
                    </td>
                    <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                      {stat ? `${stat.estimated_hours}h` : '0h'}
                    </td>
                    <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                      {formatDate(member.joined_at)}
                    </td>
                    {canManageProjects && (
                      <td className="px-4 py-3 text-right">
                        {!isWorkspaceOwner && (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${member.username}`}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Remove @${member.username} from ${activeWorkspace.name}?`,
                                )
                              ) {
                                removeMutation.mutate(member.username)
                              }
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Role Permissions
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <Badge tone="indigo">Owner</Badge>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Full workspace control, including deleting the workspace.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <Badge tone="sky">Admin</Badge>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Manage projects, invite/remove members, and edit all tasks.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <Badge tone="emerald">Member</Badge>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Create and edit tasks, subtasks, and dependencies.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
            <Badge tone="slate">Viewer</Badge>
            <p className="mt-2 text-slate-600 dark:text-slate-400">
              Read-only access to projects, tasks, boards, and reports.
            </p>
          </div>
        </div>
      </Card>

      <Modal
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="Invite Workspace Member"
        description="Add a registered TaskPilot user by username or email."
      >
        <form onSubmit={handleInvite} className="space-y-4">
          <Input
            label="Username or Email"
            placeholder="dev or dev@example.com"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />
          <Select
            label="Role"
            value={inviteRole}
            onChange={(e) =>
              setInviteRole(e.target.value as Exclude<WorkspaceRole, 'owner'>)
            }
            options={[
              { value: 'member', label: 'Member (edit tasks)' },
              { value: 'admin', label: 'Admin (manage projects & team)' },
              { value: 'viewer', label: 'Viewer (read-only)' },
            ]}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={inviteMutation.isPending}>
              Add member
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}
