import { Navigate, Outlet } from 'react-router-dom'

import { useAuth } from '../../context/AuthContext'
import { PageSkeleton } from '../ui'

export function ProtectedRoute({
  clientOnly = false,
  internalOnly = false,
}: {
  clientOnly?: boolean
  internalOnly?: boolean
}) {
  const { isAuthenticated, loading, user } = useAuth()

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

  if (clientOnly && !user?.is_client) {
    return <Navigate to="/dashboard" replace />
  }
  if (internalOnly && user?.is_client) {
    return <Navigate to="/client-portal" replace />
  }

  return <Outlet />
}
