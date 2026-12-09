export default function Calendar() {
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth()

  const firstDay = new Date(year, month, 1).getDay()
  const totalDays = new Date(year, month + 1, 0).getDate()
  const title = now.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  })

  const gridStyle = {
    display: 'grid',
    gridTemplateColumns: 'repeat(7, 1fr)',
    gap: 8,
    marginTop: 16,
  }

  return (
    <>
      <h1>{title}</h1>
      <div style={gridStyle}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
          <strong key={day}>{day}</strong>
        ))}

        {Array.from({ length: firstDay }, (_, i) => (
          <div key={`blank-${i}`} />
        ))}

        {Array.from({ length: totalDays }, (_, i) => {
          const date = i + 1
          const isToday = date === now.getDate()

          return (
            <div
              className="card"
              key={date}
              style={isToday ? { background: '#4f46e5', color: 'white' } : {}}
            >
              {date}
            </div>
          )
        })}
      </div>
    </>
  )
}
