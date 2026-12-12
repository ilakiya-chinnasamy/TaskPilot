import { useQuery } from '@tanstack/react-query'
import {
  BarChart3,
  Bell,
  Briefcase,
  CalendarDays,
  FolderKanban,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'

import { useAuth } from '../../context/AuthContext'
import { api } from '../../lib/api'

interface SidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const { data: unreadData } = useQuery({
    queryKey: ['notifications', 'unread_count'],
    queryFn: () => api.get<{ unread_count: number }>('/notifications/unread_count/'),
    refetchInterval: 30000,
  })
  const unreadCount = unreadData?.unread_count ?? 0

  const allNavItems = [
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/workspaces', label: 'Workspaces', icon: Briefcase },
    { to: '/projects', label: 'Projects', icon: FolderKanban },
    { to: '/kanban', label: 'Kanban Board', icon: FolderKanban },
    { to: '/list', label: 'List View', icon: ListTodo },
    { to: '/calendar', label: 'Calendar', icon: CalendarDays },
    { to: '/team', label: 'Team', icon: Users },
    {
      to: '/notifications',
      label: 'Notifications',
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
    },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/ai-insights', label: 'AI Insights', icon: Sparkles },
    { to: '/settings', label: 'Settings', icon: Settings },
  ]
  const navItems = user?.is_client
    ? allNavItems.filter((item) => item.to === '/notifications').concat([
        { to: '/client-portal', label: 'Client Portal', icon: Briefcase },
      ])
    : allNavItems

  const handleLogout = async () => {
    await logout()
    navigate('/', { replace: true })
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between border-r border-[#E5E7E5] bg-white px-3 py-4">
      <div>
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#087A38] text-sm font-bold text-white">
              TP
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-[#087A38]">
                TaskPilot
              </p>
              <p className="text-[11px] text-[#626862]">
                Intelligent PM
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#626862] hover:bg-[#F0F8F3] lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Main navigation" className="space-y-1">
          {navItems.map(({ to, label, icon: Icon, badge }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onClose}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? 'relative bg-[#F0F8F3] text-[#087A38]'
                    : 'text-[#222222] hover:bg-[#F0F8F3] hover:text-[#087A38]'
                }`
              }
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0 text-[#087A38]" />
                {label}
              </span>
              {badge !== undefined && (
                <span className="rounded-full bg-[#087A38] px-2 py-0.5 text-[11px] font-semibold text-white">
                  {badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
        {user && (
          <div className="mb-2 px-2">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
              {user.first_name || user.username}
            </p>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {user.job_title || user.email}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>
    </div>
  )

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
        >
          <div className="fixed inset-0 bg-slate-950/50" onClick={onClose} />
          <aside className="relative z-10 w-64 max-w-[80vw]">{sidebarContent}</aside>
        </div>
      )}
    </>
  )
}
