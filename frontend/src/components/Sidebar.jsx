
import { NavLink, useNavigate } from 'react-router-dom'

const links = [
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/projects', label: 'Projects' },
  { to: '/kanban', label: 'Kanban Board' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/team', label: 'Team' },
  { to: '/ai-insights', label: 'AI Insights' },
]

export default function Sidebar() {
  const navigate = useNavigate()

  const handleLogout = () => {
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    navigate('/', { replace: true })
  }

  return (
    <aside className="sidebar">
      <h2>TaskPilot</h2>

      <nav>
        {links.map((link) => (
          <NavLink key={link.to} to={link.to}>
            {link.label}
          </NavLink>
        ))}
      </nav>

      <button className="logout-button" onClick={handleLogout}>
        Logout
      </button>
    </aside>
  )
}
