import { Navigate, Outlet } from 'react-router-dom'

import { useAuth } from '../../context/AuthContext'
import { PageSkeleton } from '../ui'

export function ProtectedRoute() {
  const { isAuthenticated, loading } = useAuth()

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <PageSkeleton />
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}

export function InternalUserRoute() {
  const { user } = useAuth()
  return user?.is_client ? <Navigate to="/client-portal" replace /> : <Outlet />
}

export function ClientPortalRoute() {
  const { user } = useAuth()
  return user?.is_client ? <Outlet /> : <Navigate to="/dashboard" replace />
}
