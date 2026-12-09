const members = [
  { name: 'Member 1', role: 'Project Manager', tasks: 4 },
  { name: 'Member 2', role: 'Frontend Developer', tasks: 6 },
  { name: 'Member 3', role: 'Backend Developer', tasks: 5 },
  { name: 'Member 4', role: 'UI Designer', tasks: 3 },
  { name: 'Member 5', role: 'Tester', tasks: 2 },
]

export default function Team() {
  return (
    <>
      <h1>Team</h1>
      <div className="grid">
        {members.map((member) => (
          <div className="card" key={member.name}>
            <h3>{member.name}</h3>
            <p>{member.role}</p>
            <p>Active tasks: {member.tasks}</p>
          </div>
        ))}
      </div>
    </>
  )
}
