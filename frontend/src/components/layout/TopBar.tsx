import { useQuery } from '@tanstack/react-query'
import { Bell, Menu, Moon, Sun, Monitor } from 'lucide-react'
import { Link } from 'react-router-dom'

import { useTheme } from '../../context/ThemeContext'
import { useWorkspace } from '../../context/WorkspaceContext'
import { api } from '../../lib/api'
import { Badge } from '../ui'
import { ROLE_TONES } from '../../lib/formatters'
import { useAuth } from '../../context/AuthContext'

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { user } = useAuth()
  const { workspaces, activeWorkspaceId, setActiveWorkspaceId, myRole } = useWorkspace()
  const { theme, setTheme } = useTheme()

  const { data: unreadData } = useQuery({
    queryKey: ['notifications', 'unread_count'],
    queryFn: () => api.get<{ unread_count: number }>('/notifications/unread_count/'),
    refetchInterval: 30000,
  })
  const unreadCount = unreadData?.unread_count ?? 0

  const cycleTheme = () => {
    const order = ['light', 'dark', 'system'] as const
    const idx = order.indexOf(theme)
    setTheme(order[(idx + 1) % order.length])
  }

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[#E5E7E5] bg-white px-4 sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          aria-label="Open navigation menu"
          onClick={onOpenMenu}
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
        >
          <Menu className="h-5 w-5" />
        </button>

        {!user?.is_client && <div className="flex items-center gap-2">
          <label htmlFor="workspace-switcher" className="sr-only">
            Active workspace
          </label>
          <select
            id="workspace-switcher"
            value={activeWorkspaceId ?? ''}
            onChange={(e) =>
              setActiveWorkspaceId(e.target.value ? Number(e.target.value) : null)
            }
            className="h-9 max-w-[200px] rounded-lg border border-[#E5E7E5] bg-white px-3 text-sm font-medium text-[#222222] focus:border-[#087A38] focus:outline-none focus:ring-2 focus:ring-[#087A38]/15"
          >
            {workspaces.length === 0 ? (
              <option value="">No workspace yet</option>
            ) : (
              workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))
            )}
          </select>
          {myRole && (
            <Badge tone={ROLE_TONES[myRole]} className="hidden sm:inline-flex capitalize">
              {myRole}
            </Badge>
          )}
        </div>}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={cycleTheme}
          aria-label={`Theme: ${theme}. Click to cycle theme`}
          title={`Theme: ${theme}`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E5E7E5] px-2.5 text-xs font-medium text-[#626862] hover:bg-[#F0F8F3] hover:text-[#087A38]"
        >
          <ThemeIcon className="h-4 w-4" />
          <span className="hidden capitalize sm:inline">{theme}</span>
        </button>

        <Link
          to="/notifications"
          aria-label={`Notifications (${unreadCount} unread)`}
          className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7E5] text-[#087A38] hover:bg-[#F0F8F3]"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </Link>
      </div>
    </header>
  )
}
