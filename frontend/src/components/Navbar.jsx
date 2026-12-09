export default function Navbar() {
  const today = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })

  return (
    <header className="navbar">
      <h3>Welcome to TaskPilot</h3>
      <span>{today}</span>
    </header>
  )
}
