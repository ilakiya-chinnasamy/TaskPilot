import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, CheckCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useAuth } from '../context/AuthContext'
import { ApiError, api, fetchAllPages } from '../lib/api'
import { formatDate } from '../lib/formatters'
import type { NotificationItem } from '../types/api'

export function NotificationsPage() {
  const { user } = useAuth()
  const { showToast } = useToast()
  const queryClient = useQueryClient()
  const [filterUnread, setFilterUnread] = useState(false)

  const notificationsQuery = useQuery({
    queryKey: ['notifications', filterUnread],
    queryFn: () =>
      fetchAllPages<NotificationItem>(
        filterUnread ? '/notifications/?is_read=false' : '/notifications/',
      ),
  })

  const markReadMutation = useMutation({
    mutationFn: (id: number) =>
      api.post<NotificationItem>(`/notifications/${id}/mark_read/`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Failed to mark notification read.',
        'error',
      )
    },
  })

  const markAllMutation = useMutation({
    mutationFn: () =>
      api.post<{ updated: number }>('/notifications/mark_all_read/'),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      showToast(`Marked ${res.updated} notification(s) as read.`, 'success')
    },
    onError: (err) => {
      showToast(
        err instanceof ApiError ? err.message : 'Failed to mark all as read.',
        'error',
      )
    },
  })

  if (notificationsQuery.isLoading) return <PageSkeleton />
  if (notificationsQuery.isError) {
    return (
      <ErrorState
        message={
          notificationsQuery.error instanceof Error
            ? notificationsQuery.error.message
            : 'Failed to load notifications.'
        }
        onRetry={() => notificationsQuery.refetch()}
      />
    )
  }

  const notifications = notificationsQuery.data ?? []
  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Notifications
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {user?.is_client
              ? 'Client-facing updates for projects shared with you.'
              : 'Assignments, status changes, workspace invites, and approaching due dates.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setFilterUnread(false)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                !filterUnread
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilterUnread(true)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                filterUnread
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Unread
            </button>
          </div>

          <Button
            size="sm"
            variant="secondary"
            loading={markAllMutation.isPending}
            disabled={unreadCount === 0}
            onClick={() => markAllMutation.mutate()}
          >
            <CheckCheck className="h-4 w-4" />
            Mark all read
          </Button>
        </div>
      </div>

      {notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-6 w-6" />}
          title={filterUnread ? 'No unread notifications' : 'All caught up'}
          description={
            user?.is_client
              ? 'Your project team will notify you when they post a client update.'
              : 'You will see alerts here when tasks are assigned, updated, or due soon.'
          }
        />
      ) : (
        <Card className="divide-y divide-slate-200 p-0 dark:divide-slate-800">
          {notifications.map((item) => (
            <div
              key={item.id}
              className={`flex flex-wrap items-center justify-between gap-3 px-5 py-4 ${
                item.is_read ? '' : 'bg-indigo-50/40 dark:bg-indigo-950/20'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {!item.is_read && <Badge tone="indigo">New</Badge>}
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.message}
                  </p>
                </div>
                <div className="mt-1 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>{formatDate(item.created_at)}</span>
                  {item.task && (
                    <Link
                      to={`/tasks/${item.task}`}
                      className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      Open task →
                    </Link>
                  )}
                </div>
              </div>

              {!item.is_read && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => markReadMutation.mutate(item.id)}
                >
                  <Check className="h-4 w-4" />
                  Mark read
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
    </div>
  )
}
