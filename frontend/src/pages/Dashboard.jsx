import StatCard from '../components/StatCard.jsx'

export default function Dashboard() {
  return (
    <>
      <h1>Dashboard</h1>
      <div className="grid">
        <StatCard title="Total Projects" value={8} />
        <StatCard title="Tasks In Progress" value={14} />
        <StatCard title="Completed Tasks" value={32} />
        <StatCard title="Team Members" value={5} />
      </div>
    </>
  )
}
