import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { Button, Card, ErrorState, PageSkeleton } from '../components/ui'
import { useWorkspace } from '../context/WorkspaceContext'
import { fetchAllPages } from '../lib/api'
import { isOverdueDate } from '../lib/formatters'
import type { Task } from '../types/api'

type CalendarMode = 'month' | 'week'

function toIsoDate(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function CalendarPage() {
  const { activeWorkspaceId } = useWorkspace()
  const [mode, setMode] = useState<CalendarMode>('month')
  const [cursor, setCursor] = useState(() => new Date())

  const { data: tasks = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['tasks', 'calendar', activeWorkspaceId],
    queryFn: () =>
      fetchAllPages<Task>(
        activeWorkspaceId ? `/tasks/?workspace=${activeWorkspaceId}` : '/tasks/',
      ),
  })

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const task of tasks) {
      if (!task.due_date) continue
      const existing = map.get(task.due_date) ?? []
      existing.push(task)
      map.set(task.due_date, existing)
    }
    return map
  }, [tasks])

  const cells = useMemo(() => {
    if (mode === 'week') {
      const start = new Date(cursor)
      start.setDate(cursor.getDate() - cursor.getDay())
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(start)
        d.setDate(start.getDate() + i)
        return { date: d, inCurrentMonth: true }
      })
    }

    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const firstDay = new Date(year, month, 1)
    const startOffset = firstDay.getDay()
    const totalDays = new Date(year, month + 1, 0).getDate()
    const totalCells = Math.ceil((startOffset + totalDays) / 7) * 7

    return Array.from({ length: totalCells }, (_, i) => {
      const d = new Date(year, month, 1 - startOffset + i)
      return { date: d, inCurrentMonth: d.getMonth() === month }
    })
  }, [cursor, mode])

  const shiftRange = (direction: -1 | 1) => {
    const next = new Date(cursor)
    if (mode === 'week') {
      next.setDate(cursor.getDate() + direction * 7)
    } else {
      next.setMonth(cursor.getMonth() + direction)
    }
    setCursor(next)
  }

  const todayIso = toIsoDate(new Date())
  const headerLabel =
    mode === 'month'
      ? cursor.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
      : `Week of ${cells[0].date.toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })}`

  if (isLoading) return <PageSkeleton />
  if (isError) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Failed to load calendar.'}
        onRetry={() => refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Calendar
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{headerLabel}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMode('month')}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                mode === 'month'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setMode('week')}
              className={`rounded-md px-3 py-1 text-xs font-medium ${
                mode === 'week'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Week
            </button>
          </div>

          <Button size="sm" variant="secondary" onClick={() => shiftRange(-1)} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setCursor(new Date())}>
            Today
          </Button>
          <Button size="sm" variant="secondary" onClick={() => shiftRange(1)} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Card className="overflow-x-auto p-3 sm:p-4">
        <div className="min-w-[680px]">
          <div className="mb-2 grid grid-cols-7 gap-2 text-center text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-2">
            {cells.map(({ date, inCurrentMonth }) => {
              const iso = toIsoDate(date)
              const dayTasks = tasksByDate.get(iso) ?? []
              const isToday = iso === todayIso
              return (
                <div
                  key={iso}
                  className={`flex ${mode === 'week' ? 'min-h-[240px]' : 'min-h-[115px]'} flex-col rounded-xl border p-2 ${
                    isToday
                      ? 'border-indigo-500 bg-indigo-50/40 dark:border-indigo-400 dark:bg-indigo-950/20'
                      : inCurrentMonth
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        : 'border-slate-100 bg-slate-50/60 opacity-60 dark:border-slate-800/50 dark:bg-slate-950/40'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span
                      className={`text-xs font-semibold ${
                        isToday
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {date.getDate()}
                    </span>
                    {dayTasks.length > 0 && (
                      <span className="text-[10px] text-slate-400">{dayTasks.length}</span>
                    )}
                  </div>

                  <div className="flex flex-col gap-1 overflow-y-auto">
                    {dayTasks.map((task) => {
                      const overdue = isOverdueDate(task.due_date, task.status)
                      const pillClass =
                        task.status === 'done'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : overdue
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300'
                      return (
                        <Link
                          key={task.id}
                          to={`/tasks/${task.id}`}
                          className={`truncate rounded-md px-1.5 py-1 text-[11px] font-medium hover:opacity-80 ${pillClass}`}
                          title={`${task.title} (${task.project_name})`}
                        >
                          {task.title}
                        </Link>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </Card>
    </div>
  )
}
