const projects = [
  { name: 'Website Redesign', status: 'In Progress', progress: 60 },
  { name: 'Mobile App', status: 'Planning', progress: 15 },
  { name: 'Marketing Campaign', status: 'Completed', progress: 100 },
]

export default function Projects() {
  return (
    <>
      <h1>Projects</h1>
      <div className="grid">
        {projects.map((project) => (
          <div className="card" key={project.name}>
            <h3>{project.name}</h3>
            <p>{project.status}</p>
            <progress value={project.progress} max="100" />
            <span> {project.progress}%</span>
          </div>
        ))}
      </div>
    </>
  )
}
