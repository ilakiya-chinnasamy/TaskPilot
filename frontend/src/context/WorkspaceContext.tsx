import { useQuery } from '@tanstack/react-query'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { fetchAllPages } from '../lib/api'
import type { Workspace, WorkspaceRole } from '../types/api'
import { useAuth } from './AuthContext'

const ACTIVE_WS_KEY = 'tp_active_workspace_id'

interface WorkspaceContextValue {
  workspaces: Workspace[]
  activeWorkspace: Workspace | null
  activeWorkspaceId: number | null
  setActiveWorkspaceId: (id: number | null) => void
  myRole: WorkspaceRole | null
  canEditTasks: boolean
  canManageProjects: boolean
  isOwner: boolean
  isLoading: boolean
  refetchWorkspaces: () => Promise<unknown>
}

const WorkspaceContext = createContext<WorkspaceContextValue | undefined>(undefined)

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth()
  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const raw = localStorage.getItem(ACTIVE_WS_KEY)
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  })

  const {
    data: workspaces = [],
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['workspaces'],
    queryFn: () => fetchAllPages<Workspace>('/workspaces/'),
    enabled: isAuthenticated && !user?.is_client,
  })
  const visibleWorkspaces = user?.is_client ? [] : workspaces

  useEffect(() => {
    if (!isAuthenticated) {
      setSelectedId(null)
      return
    }
    if (visibleWorkspaces.length > 0) {
      const exists = visibleWorkspaces.some((ws) => ws.id === selectedId)
      if (!exists) {
        const firstId = visibleWorkspaces[0].id
        setSelectedId(firstId)
        localStorage.setItem(ACTIVE_WS_KEY, String(firstId))
      }
    }
  }, [isAuthenticated, visibleWorkspaces, selectedId])

  const setActiveWorkspaceId = (id: number | null) => {
    setSelectedId(id)
    if (id === null) {
      localStorage.removeItem(ACTIVE_WS_KEY)
    } else {
      localStorage.setItem(ACTIVE_WS_KEY, String(id))
    }
  }

  const activeWorkspace = useMemo(
    () =>
      visibleWorkspaces.find((ws) => ws.id === selectedId) ??
      visibleWorkspaces[0] ??
      null,
    [visibleWorkspaces, selectedId],
  )

  const myRole = activeWorkspace?.my_role ?? null
  const canEditTasks = myRole === 'owner' || myRole === 'admin' || myRole === 'member'
  const canManageProjects = myRole === 'owner' || myRole === 'admin'
  const isOwner = myRole === 'owner'

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces: visibleWorkspaces,
        activeWorkspace,
        activeWorkspaceId: activeWorkspace?.id ?? null,
        setActiveWorkspaceId,
        myRole,
        canEditTasks,
        canManageProjects,
        isOwner,
        isLoading,
        refetchWorkspaces: refetch,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  )
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider')
  return ctx
}
