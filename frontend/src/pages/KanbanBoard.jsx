import { useState } from 'react'

const columns = ['To Do', 'In Progress', 'Done']

const startingTasks = [
  { id: 1, title: 'Design login page', column: 'To Do' },
  { id: 2, title: 'Build dashboard', column: 'In Progress' },
  { id: 3, title: 'Set up repository', column: 'Done' },
]

export default function KanbanBoard() {
  const [tasks, setTasks] = useState(startingTasks)

  function moveTask(id) {
    setTasks(
      tasks.map((task) =>
        task.id === id
          ? { ...task, column: columns[columns.indexOf(task.column) + 1] }
          : task,
      ),
    )
  }

  return (
    <>
      <h1>Kanban Board</h1>
      <div className="grid">
        {columns.map((column) => (
          <section key={column}>
            <h3>{column}</h3>
            {tasks
              .filter((task) => task.column === column)
              .map((task) => (
                <div className="card" key={task.id}>
                  <p>{task.title}</p>
                  {column !== 'Done' && (
                    <button onClick={() => moveTask(task.id)}>Move →</button>
                  )}
                </div>
              ))}
          </section>
        ))}
      </div>
    </>
  )
}
