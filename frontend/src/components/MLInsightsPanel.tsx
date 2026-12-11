import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X } from 'lucide-react'
import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { Badge, Button, Card, EmptyState } from './ui'
import { useToast } from '../context/ToastContext'
import { ApiError, api } from '../lib/api'
import type { MLInsightsResponse, WorkloadMoveProposal } from '../types/api'

function sourceLabel(source: 'synthetic' | 'real') {
  return source === 'synthetic'
    ? 'Baseline ML model (synthetic data)'
    : 'Trained ML model (real project data)'
}

function sourceTone(source: 'synthetic' | 'real') {
  return source === 'synthetic' ? 'amber' : 'emerald'
}

function formatDeadline(days: number | null) {
  if (days === null) return 'No deadline'
  if (days < 0) return `${Math.abs(days)}d overdue`
  if (days === 0) return 'Due today'
  return `Due in ${days}d`
}

interface MLInsightsPanelProps {
  workspaceId: string
  projectId: string
}

export function MLInsightsPanel({
  workspaceId,
  projectId,
}: MLInsightsPanelProps) {
  const queryClient = useQueryClient()
  const { showToast } = useToast()
  const [dismissed, setDismissed] = useState<string[]>([])
  const [accepting, setAccepting] = useState<number | null>(null)

  const query = useQuery({
    queryKey: ['insights', 'ml', workspaceId, projectId],
    queryFn: () => {
      const params = new URLSearchParams()
      if (workspaceId) params.set('workspace_id', workspaceId)
      if (projectId) params.set('project_id', projectId)
      const suffix = params.size > 0 ? `?${params.toString()}` : ''
      return api.get<MLInsightsResponse>(`/insights/ml/${suffix}`)
    },
  })

  const acceptProposal = async (proposal: WorkloadMoveProposal) => {
    if (
      !window.confirm(
        `Reassign "${proposal.task_title}" from ${proposal.from_member} to ${proposal.to_member}?`,
      )
    ) {
      return
    }
    setAccepting(proposal.task_id)
    try {
      await api.patch(`/tasks/${proposal.task_id}/`, {
        assignee: proposal.to_member_id,
      })
      setDismissed((current) => [...current, proposal.id])
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['insights', 'ml'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['analytics'] }),
      ])
      showToast('Task reassigned. Activity and notifications were recorded.', 'success')
    } catch (error) {
      showToast(
        error instanceof ApiError ? error.message : 'Could not reassign the task.',
        'error',
      )
    } finally {
      setAccepting(null)
    }
  }

  const data = query.data
  const proposals =
    data?.workload.proposals.filter((proposal) => !dismissed.includes(proposal.id)) ??
    []

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Delivery intelligence
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Deadline risk, task ranking, and reviewable workload suggestions.
          </p>
        </div>
        {data && (
          <Badge tone={sourceTone(data.model_source)}>
            {sourceLabel(data.model_source)}
          </Badge>
        )}
      </div>

      {query.isLoading && (
        <p className="text-sm text-slate-500">Loading project intelligence…</p>
      )}
      {query.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {query.error instanceof ApiError
            ? query.error.message
            : 'Could not load delivery intelligence.'}
        </div>
      )}
      {data && !data.has_data && (
        <EmptyState
          title="Not enough project data yet"
          description={data.minimum_data_message}
        />
      )}

      {data && (
        <>
          <div className="space-y-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold">ML prediction (trained model)</p>
                <Badge tone="indigo">
                  v{data.model_version || data.model_metrics.version || '2.0.0'} ·{' '}
                  {data.model_name.replaceAll('_', ' ')}
                </Badge>
              </div>
              <Badge tone={sourceTone(data.model_source)}>
                {sourceLabel(data.model_source)}
              </Badge>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <Badge tone="slate">
                Dataset {data.model_metrics.rows} snapshots
                {data.model_metrics.train_rows != null &&
                data.model_metrics.test_rows != null
                  ? ` (train ${data.model_metrics.train_rows} / test ${data.model_metrics.test_rows})`
                  : ''}
              </Badge>
              {data.model_metrics.split_strategy && (
                <Badge tone="slate">
                  Split: {data.model_metrics.split_strategy.replaceAll('_', ' ')} ·{' '}
                  {data.model_metrics.cross_validation_folds}-fold CV
                </Badge>
              )}
              <Badge tone="slate">
                Accuracy {Math.round(data.model_metrics.accuracy * 100)}%
              </Badge>
              <Badge tone="slate">
                Macro precision {Math.round(data.model_metrics.precision_macro * 100)}%
              </Badge>
              <Badge tone="slate">
                Macro recall {Math.round(data.model_metrics.recall_macro * 100)}%
              </Badge>
              <Badge tone="slate">
                Macro F1 {Math.round(data.model_metrics.f1_macro * 100)}%
              </Badge>
              {data.model_metrics.roc_auc_ovr != null && (
                <Badge tone="slate">
                  ROC-AUC (OvR) {Math.round(data.model_metrics.roc_auc_ovr * 100)}%
                </Badge>
              )}
            </div>

            {data.model_metrics.class_distribution &&
              Object.keys(data.model_metrics.class_distribution).length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium">Class balance:</span>
                  {Object.entries(data.model_metrics.class_distribution).map(
                    ([label, count]) => (
                      <Badge key={label} tone="slate" className="capitalize">
                        {label}: {count}
                      </Badge>
                    ),
                  )}
                  {data.trained_at && (
                    <span className="text-slate-500 dark:text-slate-400">
                      · Trained {new Date(data.trained_at).toLocaleDateString()}
                    </span>
                  )}
                </div>
              )}

            {(data.features ?? data.model_metrics.features)?.length ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-medium">Features:</span>{' '}
                {(data.features ?? data.model_metrics.features ?? []).join(', ')}
              </p>
            ) : null}

            <div className="grid gap-2 text-xs sm:grid-cols-3">
              {Object.entries(data.model_metrics.candidate_comparison).map(
                ([name, metrics]) => (
                  <div
                    key={name}
                    className="rounded-lg border border-slate-200 p-2 dark:border-slate-700"
                  >
                    <p className="font-medium capitalize">
                      {name.replaceAll('_', ' ')}
                    </p>
                    <p className="mt-1 text-slate-500">
                      Accuracy {Math.round(metrics.accuracy * 100)}% · Precision{' '}
                      {Math.round(metrics.precision_macro * 100)}% · Recall{' '}
                      {Math.round(metrics.recall_macro * 100)}% · F1{' '}
                      {Math.round(metrics.f1_macro * 100)}%
                    </p>
                  </div>
                ),
              )}
            </div>

            <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
              <p className="font-semibold">Model limitations &amp; data requirements</p>
              <p className="mt-0.5">
                {data.limitations ||
                  'Synthetic labels are heuristic, not observed delivery outcomes. Measured metrics apply only to the evaluation split and do not guarantee real-world accuracy.'}
              </p>
              {data.usable_real_projects !== undefined &&
                data.minimum_real_projects_required !== undefined && (
                  <p className="mt-1">
                    Usable completed historical projects in workspace DB:{' '}
                    <strong>
                      {data.usable_real_projects}/{data.minimum_real_projects_required}
                    </strong>{' '}
                    required to transition off the synthetic baseline.
                  </p>
                )}
            </div>
          </div>
          {!data.has_data ? null : (
            <>
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Project delay risk</h3>
              <Badge tone="indigo">ML prediction (trained model)</Badge>
            </div>
            {data.delay_risks.length === 0 ? (
              <p className="text-sm text-slate-500">No projects match this filter.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {data.delay_risks.map((project) => (
                  <article
                    key={project.project_id}
                    className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-medium text-slate-900 dark:text-white">
                        {project.project_name}
                      </h4>
                      <Badge
                        tone={
                          project.risk === 'high'
                            ? 'rose'
                            : project.risk === 'medium'
                              ? 'amber'
                              : 'emerald'
                        }
                      >
                        {project.risk} · {Math.round(project.probability * 100)}%
                      </Badge>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-sm text-slate-600 dark:text-slate-300">
                      {project.reasons.length ? (
                        project.reasons.map((reason) => (
                          <li key={reason.feature}>• {reason.text}</li>
                        ))
                      ) : (
                        <li>No individual feature increased the high-risk estimate.</li>
                      )}
                    </ul>
                    <Badge className="mt-3" tone={sourceTone(project.model_source)}>
                      {sourceLabel(project.model_source)}
                    </Badge>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Do this first</h3>
              <Badge tone="slate">Heuristic priority score · not ML</Badge>
            </div>
            {data.prioritized_tasks.length === 0 ? (
              <p className="text-sm text-slate-500">No open tasks to rank.</p>
            ) : (
              <ol className="space-y-2">
                {data.prioritized_tasks.slice(0, 10).map((task, index) => (
                  <li
                    key={task.task_id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="mt-0.5 font-semibold text-indigo-600">
                        {index + 1}.
                      </span>
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">
                          {task.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          {task.project_name} · {task.assignee ?? 'Unassigned'} ·{' '}
                          {formatDeadline(task.days_to_deadline)}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Priority {task.score_breakdown.priority}/40 · Deadline{' '}
                          {task.score_breakdown.deadline}/30 · Blocks{' '}
                          {task.score_breakdown.dependency_criticality}/20 · Project risk{' '}
                          {task.score_breakdown.project_risk}/10
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="indigo">Score {task.score}/100</Badge>
                      <Badge tone="slate">Heuristic score</Badge>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Team workload</h3>
                <p className="text-xs text-slate-500">
                  Estimated hours weighted by priority and deadline;                   capacity assumes {data.workload.capacity_assumption}.
                </p>
              </div>
              <Badge tone="slate">
                Workload formula · not ML
              </Badge>
            </div>
            {data.workload.members.length ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.workload.members} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(value) => [`${value} weighted hours`, 'Open work']}
                    />
                    <ReferenceLine
                      y={data.workload.capacity_hours}
                      stroke="#636A65"
                      strokeDasharray="5 5"
                      label="Capacity"
                    />
                    <Bar dataKey="open_hours" name="Weighted open hours" fill="var(--tp-green)" radius={[5, 5, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-slate-500">No workspace members to chart.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {data.workload.members.map((member) => (
                <Badge
                  key={member.user_id}
                  tone={
                    member.status === 'overloaded'
                      ? 'rose'
                      : member.status === 'underutilized'
                        ? 'sky'
                        : 'emerald'
                  }
                >
                  {member.name}: {member.status} · {member.open_hours}/
                  {member.capacity_hours}h
                </Badge>
              ))}
            </div>
          </section>

          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Suggested task moves</h3>
              <Badge tone="slate">Heuristic workload balancer · not ML</Badge>
            </div>
            <p className="text-xs text-slate-500">
              Suggestions never change assignments automatically. Accept uses the task
              update endpoint; dismiss only hides a suggestion for this visit.
            </p>
            {proposals.length === 0 ? (
              <p className="text-sm text-slate-500">
                No workload moves are currently suggested.
              </p>
            ) : (
              proposals.map((proposal) => (
                <article
                  key={proposal.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                >
                  <div>
                    <p className="font-medium text-slate-900 dark:text-white">
                      {proposal.task_title}
                    </p>
                    <p className="text-xs text-slate-500">
                      {proposal.project_name} · {proposal.from_member} →{' '}
                      {proposal.to_member} · {proposal.weighted_hours} weighted hours
                    </p>
                    <p className="mt-1 text-xs text-slate-500">{proposal.reason}</p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      loading={accepting === proposal.task_id}
                      onClick={() => void acceptProposal(proposal)}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Accept
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setDismissed((current) => [...current, proposal.id])
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                      Dismiss
                    </Button>
                  </div>
                </article>
              ))
            )}
          </section>
            </>
          )}
        </>
      )}
    </Card>
  )
}
