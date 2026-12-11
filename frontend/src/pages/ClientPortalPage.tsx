import { useQuery } from '@tanstack/react-query'
import { CalendarDays, CheckCircle2, Flag, FolderKanban, ListTodo } from 'lucide-react'

import {
  Badge,
  Card,
  EmptyState,
  ErrorState,
  PageSkeleton,
} from '../components/ui'
import { fetchAllPages } from '../lib/api'
import { formatDate } from '../lib/formatters'
import type { ClientProject, ProjectStatus, TaskStatus } from '../types/api'

const PROJECT_STATUS: Record<ProjectStatus, string> = {
  planning: 'Planning',
  in_progress: 'In progress',
  completed: 'Completed',
}

const TASK_STATUS: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  review: 'In review',
  done: 'Done',
}

const RISK_TONE = {
  low: 'emerald',
  medium: 'amber',
  high: 'rose',
} as const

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
            : 'Could not load your shared projects.'
        }
        onRetry={() => projectsQuery.refetch()}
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
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          A clear view of the projects shared with you.
        </p>
      </header>

      {projects.length === 0 ? (
        <EmptyState
          icon={<FolderKanban className="h-6 w-6" />}
          title="No projects shared yet"
          description="When your project team grants you access, project updates will appear here."
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {projects.map((project) => (
            <ClientProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  )
}

function ClientProjectCard({ project }: { project: ClientProject }) {
  const taskTotal = Object.values(project.task_counts).reduce(
    (total, count) => total + count,
    0,
  )

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            {project.name}
          </h2>
          {project.description && (
            <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-400">
              {project.description}
            </p>
          )}
        </div>
        <Badge tone={project.status === 'completed' ? 'emerald' : 'indigo'}>
          {PROJECT_STATUS[project.status]}
        </Badge>
      </div>

      <section aria-label="Project progress" className="space-y-2">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-slate-700 dark:text-slate-300">
            Progress
          </span>
          <span className="font-semibold text-slate-900 dark:text-white">
            {project.progress_percent}%
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={`${project.name} progress`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={project.progress_percent}
          className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
        >
          <div
            className="h-full rounded-full bg-emerald-600 transition-all"
            style={{ width: `${project.progress_percent}%` }}
          />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {project.task_counts.done} of {taskTotal} tasks complete
        </p>
      </section>

      <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
        <CalendarDays className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
        <span>Due {formatDate(project.due_date)}</span>
      </div>

      {project.delay_risk && (
        <section className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-900 dark:text-white">
              Delivery risk
            </span>
            <Badge tone={RISK_TONE[project.delay_risk.level]}>
              {project.delay_risk.level} risk
            </Badge>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {project.delay_risk.reason}
          </p>
        </section>
      )}

      {project.milestones.length > 0 && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Flag className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Milestones
          </h3>
          <ul className="space-y-2">
            {project.milestones.map((milestone, index) => (
              <li
                key={`${milestone.title}-${milestone.target_date ?? index}`}
                className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60"
              >
                <div className="flex min-w-0 items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                  <div>
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                      {milestone.title}
                    </p>
                    {milestone.description && (
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {milestone.description}
                      </p>
                    )}
                  </div>
                </div>
                {milestone.target_date && (
                  <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                    {formatDate(milestone.target_date)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Project updates
        </h3>
        {project.client_updates.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            No updates have been posted yet.
          </p>
        ) : (
          <ol className="space-y-3">
            {project.client_updates.map((update) => (
              <li
                key={update.id}
                className="border-l-2 border-emerald-600 pl-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {update.title}
                  </h4>
                  <time
                    dateTime={update.created_at}
                    className="text-xs text-slate-500 dark:text-slate-400"
                  >
                    {formatDate(update.created_at)}
                  </time>
                </div>
                <p className="mt-1 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">
                  {update.message}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      {project.tasks && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <ListTodo className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
            Shared task list
          </h3>
          {project.tasks.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No tasks are available.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {project.tasks.map((task, index) => (
                <li
                  key={`${task.title}-${task.due_date ?? index}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                >
                  <span className="text-sm text-slate-800 dark:text-slate-100">
                    {task.title}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge tone={task.status === 'done' ? 'emerald' : 'slate'}>
                      {TASK_STATUS[task.status]}
                    </Badge>
                    {task.due_date && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {formatDate(task.due_date)}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Card>
  )
}
