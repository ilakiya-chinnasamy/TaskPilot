import { useQuery } from '@tanstack/react-query'

import { Badge, Card, EmptyState, ErrorState, PageSkeleton } from '../components/ui'
import { fetchAllPages } from '../lib/api'
import { formatDate, formatDateTime } from '../lib/formatters'
import type { ClientProject, TaskStatus } from '../types/api'

const TASK_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'review', 'done']

const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  review: 'In review',
  done: 'Completed',
}

function riskTone(risk: 'low' | 'medium' | 'high') {
  if (risk === 'high') return 'rose'
  if (risk === 'medium') return 'amber'
  return 'emerald'
}

export function ClientPortalPage() {
  const projectsQuery = useQuery({
    queryKey: ['client-projects'],
    queryFn: () => fetchAllPages<ClientProject>('/client/projects/'),
  })

  if (projectsQuery.isLoading) return <PageSkeleton />
  if (projectsQuery.isError) {
    return (
      <ErrorState
        message={
          projectsQuery.error instanceof Error
            ? projectsQuery.error.message
            : 'Could not load your project portal.'
        }
        onRetry={() => void projectsQuery.refetch()}
      />
    )
  }

  const projects = projectsQuery.data ?? []

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Client Portal
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          A status view of projects shared with you.
        </p>
      </header>

      {projects.length === 0 ? (
        <EmptyState
          title="No projects shared yet"
          description="When a team grants you access to a project, its updates will appear here."
        />
      ) : (
        <div className="space-y-5">
          {projects.map((project, projectIndex) => (
            <Card
              key={`${project.name}-${projectIndex}`}
              className="space-y-5 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {project.name}
                  </h2>
                  {project.description && (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                      {project.description}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="indigo" className="capitalize">
                    {project.status.replaceAll('_', ' ')}
                  </Badge>
                  {project.delay_risk && (
                    <Badge tone={riskTone(project.delay_risk)}>
                      {project.delay_risk} delay risk
                    </Badge>
                  )}
                </div>
              </div>

              <section aria-label="Project progress">
                <div className="mb-1 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                  <span>Progress</span>
                  <span className="font-semibold">{project.progress}%</span>
                </div>
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={project.progress}
                  aria-label={`${project.name} progress`}
                >
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all"
                    style={{ width: `${project.progress}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Due {formatDate(project.due_date)}
                </p>
              </section>

              {project.delay_risk_reason && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  {project.delay_risk_reason}
                </p>
              )}

              <section>
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Task status
                </h3>
                <div className="flex flex-wrap gap-2">
                  {TASK_STATUSES.map((status) => (
                    <Badge key={status} tone="slate">
                      {STATUS_LABELS[status]}: {project.task_counts[status] ?? 0}
                    </Badge>
                  ))}
                </div>
              </section>

              {project.milestones.length > 0 && (
                <section className="border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                    Milestones
                  </h3>
                  <ul className="space-y-2">
                    {project.milestones.map((milestone, index) => (
                      <li
                        key={`${milestone.title}-${index}`}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {milestone.title}
                        </span>
                        <span className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span className="capitalize">
                            {milestone.status.replaceAll('_', ' ')}
                          </span>
                          {milestone.due_date && <span>{formatDate(milestone.due_date)}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {project.tasks && (
                <section className="border-t border-slate-200 pt-4 dark:border-slate-700">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                    Shared task list
                  </h3>
                  {project.tasks.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      No tasks in this project yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {project.tasks.map((task, index) => (
                        <li
                          key={`${task.title}-${index}`}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                        >
                          <span className="text-slate-700 dark:text-slate-200">
                            {task.title}
                          </span>
                          <span className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            {STATUS_LABELS[task.status]}
                            {task.due_date && <span>{formatDate(task.due_date)}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              <section className="border-t border-slate-200 pt-4 dark:border-slate-700">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Team updates
                </h3>
                {project.updates.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No updates have been posted yet.
                  </p>
                ) : (
                  <ol className="space-y-3">
                    {project.updates.map((update, index) => (
                      <li
                        key={`${update.created_at}-${index}`}
                        className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                            {update.title}
                          </h4>
                          <time className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTime(update.created_at)}
                          </time>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Posted by {update.author_name}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                          {update.message}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
