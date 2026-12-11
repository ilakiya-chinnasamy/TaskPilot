import { useQuery } from '@tanstack/react-query'
import { Check, Search, X } from 'lucide-react'
import { useState } from 'react'

import { api } from '../lib/api'
import { formatUserDisplayName, getUserInitials } from '../lib/formatters'
import type { SelectableUser } from '../types/api'

interface UserMemberPickerProps {
  workspaceId: number | null
  selectedUsers: SelectableUser[]
  onChange: (users: SelectableUser[]) => void
  label?: string
  helperText?: string
}

export function UserMemberPicker({
  workspaceId,
  selectedUsers,
  onChange,
  label = 'Team Members',
  helperText = 'Only existing, active, login-capable users can be added.',
}: UserMemberPickerProps) {
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)

  const usersQuery = useQuery({
    queryKey: ['auth', 'users', workspaceId, search],
    queryFn: () => {
      const params = new URLSearchParams()
      if (workspaceId) params.set('workspace', String(workspaceId))
      if (search.trim()) params.set('search', search.trim())
      return api.get<SelectableUser[]>(`/auth/users/?${params.toString()}`)
    },
    enabled: Boolean(workspaceId),
  })

  const selectedIds = new Set(selectedUsers.map((u) => u.id))
  const candidates = usersQuery.data ?? []

  const toggleUser = (user: SelectableUser) => {
    if (selectedIds.has(user.id)) {
      onChange(selectedUsers.filter((u) => u.id !== user.id))
    } else {
      onChange([...selectedUsers, user])
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
          {label} ({selectedUsers.length} selected)
        </label>
      </div>

      {selectedUsers.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedUsers.map((user) => (
            <span
              key={user.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200"
            >
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] font-bold text-white">
                {getUserInitials(user)}
              </span>
              <span>{formatUserDisplayName(user)}</span>
              <button
                type="button"
                aria-label={`Remove ${user.username}`}
                onClick={() => toggleUser(user)}
                className="rounded-full p-0.5 text-indigo-600 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-900"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="search"
          aria-label="Search registered users"
          placeholder="Search active users by username or name..."
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value)
            setOpen(true)
          }}
          className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />

        {open && (
          <div className="mt-1 max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center justify-between px-2 py-1 text-[11px] text-slate-400">
              <span>Registered active users</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Done
              </button>
            </div>
            {usersQuery.isLoading ? (
              <p className="px-3 py-2 text-xs text-slate-500">Searching users...</p>
            ) : usersQuery.isError ? (
              <p className="px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                Could not load registered users.
              </p>
            ) : candidates.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">
                No matching active users found.
              </p>
            ) : (
              candidates.map((user) => {
                const checked = selectedIds.has(user.id)
                return (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => toggleUser(user)}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      checked
                        ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        {getUserInitials(user)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {formatUserDisplayName(user)}
                        </p>
                        {user.job_title && (
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {user.job_title}
                          </p>
                        )}
                      </div>
                    </div>
                    {checked && <Check className="h-4 w-4 shrink-0 text-indigo-600" />}
                  </button>
                )
              })
            )}
          </div>
        )}
      </div>

      {helperText && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{helperText}</p>
      )}
    </div>
  )
}
