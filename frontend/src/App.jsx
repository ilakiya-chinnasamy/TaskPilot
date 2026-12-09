
import { Routes, Route, Navigate } from 'react-router-dom'

import Sidebar from './components/Sidebar.jsx'
import Navbar from './components/Navbar.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'

import Login from './pages/login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Projects from './pages/Projects.jsx'
import KanbanBoard from './pages/KanbanBoard.jsx'
import Calendar from './pages/Calendar.jsx'
import Team from './pages/Team.jsx'
import AIInsights from './pages/AIInsights.jsx'

function MainLayout() {
  return (
    <div className="app">
      <Sidebar />

      <div className="main">
        <Navbar />

        <main className="content">
          <Routes>
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/kanban" element={<KanbanBoard />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/team" element={<Team />} />
            <Route path="/ai-insights" element={<AIInsights />} />
          </Routes>
        </main>
      </div>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          localStorage.getItem('access_token')
            ? <Navigate to="/dashboard" replace />
            : <Login />
        }
      />

      <Route element={<ProtectedRoute />}>
        <Route path="/*" element={<MainLayout />} />
      </Route>
    </Routes>
  )
}
