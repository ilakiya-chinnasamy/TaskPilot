import { Navigate, Route, Routes } from 'react-router-dom'

import { AppLayout } from './components/layout/AppLayout'
import {
  ClientPortalRoute,
  InternalUserRoute,
  ProtectedRoute,
} from './components/layout/ProtectedRoute'
import { useAuth } from './context/AuthContext'
import { AIInsightsPage } from './pages/AIInsightsPage'
import { CalendarPage } from './pages/CalendarPage'
import { ClientPortalPage } from './pages/ClientPortalPage'
import { DashboardPage } from './pages/DashboardPage'
import { KanbanBoardPage } from './pages/KanbanBoardPage'
import { ListViewPage } from './pages/ListViewPage'
import { LoginPage } from './pages/LoginPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { ProjectsPage } from './pages/ProjectsPage'
import { RegisterPage } from './pages/RegisterPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { TaskDetailPage } from './pages/TaskDetailPage'
import { TeamPage } from './pages/TeamPage'
import { WorkspacesPage } from './pages/WorkspacesPage'

function PublicLoginGate() {
  const { isAuthenticated, loading, user } = useAuth()
  if (loading) return null
  return isAuthenticated ? (
    <Navigate to={user?.is_client ? '/client-portal' : '/dashboard'} replace />
  ) : (
    <LoginPage />
  )
}

function PublicRegisterGate() {
  const { isAuthenticated, loading, user } = useAuth()
  if (loading) return null
  if (user?.is_client) return <Navigate to="/client-portal" replace />
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <RegisterPage />
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicLoginGate />} />
      <Route path="/register" element={<PublicRegisterGate />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route element={<ClientPortalRoute />}>
            <Route path="/client-portal" element={<ClientPortalPage />} />
          </Route>
        </Route>

        <Route element={<AppLayout />}>
          <Route path="/notifications" element={<NotificationsPage />} />
        </Route>

        <Route element={<InternalUserRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/workspaces" element={<WorkspacesPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/projects/:projectId/board" element={<KanbanBoardPage />} />
            <Route path="/kanban" element={<KanbanBoardPage />} />
            <Route path="/list" element={<ListViewPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/tasks/:taskId" element={<TaskDetailPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/ai-insights" element={<AIInsightsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
