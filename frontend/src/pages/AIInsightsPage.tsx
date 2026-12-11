import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'

import {
  Badge,
  Button,
  Card,
  Input,
  PageSkeleton,
  Select,
} from '../components/ui'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { AIProjectPlannerPanel } from '../components/AIProjectPlannerPanel'
import { MLInsightsPanel } from '../components/MLInsightsPanel'
import { ApiError, api, fetchAllPages } from '../lib/api'
import type {
  AnalyzeInsightsResponse,
  AskFollowupResponse,
  InsightsStatus,
  Project,
  TaskBreakdownResponse,
} from '../types/api'

const CATEGORY_LABELS: Record<string, string> = {
  deadline_risk: 'Deadline Risk',
  workload: 'Workload',
  progress: 'Progress',
  bottleneck: 'Bottleneck',
}

export function AIInsightsPage() {
  const { workspaces, activeWorkspaceId } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [analysis, setAnalysis] = useState<AnalyzeInsightsResponse | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState('')

  const [question, setQuestion] = useState('')
  const [chatHistory, setChatHistory] = useState<
    {
      role: 'user' | 'assistant'
      text: string
      provider?: 'gemini' | 'claude' | 'rules'
      model?: string
      aiGenerated?: boolean
    }[]
  >([])
  const [asking, setAsking] = useState(false)
  const [chatError, setChatError] = useState('')

  const [breakdownProjectId, setBreakdownProjectId] = useState('')
  const [goal, setGoal] = useState('')
  const [context, setContext] = useState('')
  const [breakdown, setBreakdown] = useState<TaskBreakdownResponse | null>(null)
  const [selectedTaskIndices, setSelectedTaskIndices] = useState<number[]>([])
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [savingTasks, setSavingTasks] = useState(false)
  const [breakdownError, setBreakdownError] = useState('')

  useEffect(() => {
    if (activeWorkspaceId && !selectedWorkspaceId) {
      setSelectedWorkspaceId(String(activeWorkspaceId))
    }
  }, [activeWorkspaceId, selectedWorkspaceId])

  useEffect(() => {
    setChatHistory([])
    setChatError('')
  }, [selectedWorkspaceId, selectedProjectId])

  const statusQuery = useQuery({
    queryKey: ['insights', 'status'],
    queryFn: () => api.get<InsightsStatus>('/insights/status/'),
  })

  const projectsQuery = useQuery({
    queryKey: ['projects', 'all'],
    queryFn: () => fetchAllPages<Project>('/projects/'),
  })

  const projects = projectsQuery.data ?? []

  useEffect(() => {
    if (projects.length > 0 && !breakdownProjectId) {
      setBreakdownProjectId(String(projects[0].id))
    }
  }, [projects, breakdownProjectId])

  const filteredProjects = useMemo(() => {
    if (!selectedWorkspaceId) return projects
    return projects.filter((p) => String(p.workspace) === selectedWorkspaceId)
  }, [projects, selectedWorkspaceId])

  const handleAnalyze = async () => {
    setAnalyzing(true)
    setAnalysisError('')
    setChatError('')
    try {
      const payload: Record<string, number> = {}
      if (selectedWorkspaceId) payload.workspace_id = Number(selectedWorkspaceId)
      if (selectedProjectId) payload.project_id = Number(selectedProjectId)
      const data = await api.post<AnalyzeInsightsResponse>('/insights/analyze/', payload)
      setAnalysis(data)
    } catch (err) {
      setAnalysisError(err instanceof ApiError ? err.message : 'Analysis failed.')
    } finally {
      setAnalyzing(false)
    }
  }

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = question.trim()
    if (!trimmed || asking) return
    setAsking(true)
    setChatError('')
    try {
      const payload: Record<string, unknown> = {
        question: trimmed,
        history: chatHistory.slice(-10).map(({ role, text }) => ({
          role,
          content: text,
        })),
      }
      if (selectedWorkspaceId) payload.workspace_id = Number(selectedWorkspaceId)
      if (selectedProjectId) payload.project_id = Number(selectedProjectId)
      const data = await api.post<AskFollowupResponse>('/insights/ask/', payload)
      setChatHistory((prev) => [
        ...prev,
        { role: 'user', text: trimmed },
        {
          role: 'assistant',
          text: data.answer,
          provider: data.provider,
          model: data.model,
          aiGenerated: data.ai_generated,
        },
      ])
      setQuestion('')
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : 'Question failed.')
    } finally {
      setAsking(false)
    }
  }

  const handleGenerateBreakdown = async (e: FormEvent) => {
    e.preventDefault()
    if (!breakdownProjectId || !goal.trim() || generatingPlan) return
    setGeneratingPlan(true)
    setBreakdownError('')
    try {
      const data = await api.post<TaskBreakdownResponse>('/insights/breakdown/', {
        project_id: Number(breakdownProjectId),
        goal: goal.trim(),
        context: context.trim(),
      })
      setBreakdown(data)
      setSelectedTaskIndices(data.tasks.map((_, i) => i))
    } catch (err) {
      setBreakdownError(err instanceof ApiError ? err.message : 'Breakdown failed.')
    } finally {
      setGeneratingPlan(false)
    }
  }

  const handleCreateSelectedTasks = async () => {
    if (!breakdown || selectedTaskIndices.length === 0 || savingTasks) return
    setSavingTasks(true)
    setBreakdownError('')
    try {
      const chosen = breakdown.tasks.filter((_, idx) =>
        selectedTaskIndices.includes(idx),
      )
      for (const task of chosen) {
        const created = await api.post<{ id: number }>('/tasks/', {
          project: breakdown.project.id,
          title: task.title,
          description: task.description,
          priority: task.priority,
          due_date: task.suggested_due_date,
          assignee: task.suggested_assignee_id,
        })
        if (task.suggested_subtasks.length > 0) {
          await Promise.all(
            task.suggested_subtasks.map((title) =>
              api.post('/tasks/', {
                project: breakdown.project.id,
                parent: created.id,
                title,
                priority: task.priority,
                due_date: task.suggested_due_date,
                assignee: task.suggested_assignee_id,
              }),
            ),
          )
        }
      }
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['projects'] })
      queryClient.invalidateQueries({ queryKey: ['analytics'] })
      showToast(
        `Created ${chosen.length} task(s) in ${breakdown.project.name}.`,
        'success',
      )
      setSelectedTaskIndices([])
    } catch (err) {
      setBreakdownError(err instanceof ApiError ? err.message : 'Failed to save tasks.')
    } finally {
      setSavingTasks(false)
    }
  }

  if (statusQuery.isLoading || projectsQuery.isLoading) return <PageSkeleton />

  const statusInfo = statusQuery.data
  const report = analysis?.report
  const stats = analysis?.stats

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            <Sparkles className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            AI Insights
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Workspace health analysis, follow-up Q&amp;A, and task planning.
          </p>
        </div>

        {statusInfo && (
          <div className="flex flex-wrap gap-2">
            <Badge tone={statusInfo.configured ? 'emerald' : 'amber'}>
              {statusInfo.configured
                ? `${statusInfo.model} · Ready`
                : 'Gemini features unavailable'}
            </Badge>
            <Badge tone={statusInfo.assistant_configured ? 'emerald' : 'sky'}>
              Assistant ·{' '}
              {statusInfo.assistant_configured
                ? `Gemini · ${statusInfo.assistant_model}`
                : 'rule-based fallback'}
            </Badge>
          </div>
        )}
      </div>

      <Card className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-3">
            <Select
              label="Workspace"
              value={selectedWorkspaceId}
              onChange={(e) => {
                setSelectedWorkspaceId(e.target.value)
                setSelectedProjectId('')
              }}
              options={[
                { value: '', label: 'All Workspaces' },
                ...workspaces.map((ws) => ({ value: String(ws.id), label: ws.name })),
              ]}
            />
            <Select
              label="Project"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              options={[
                { value: '', label: 'All Projects' },
                ...filteredProjects.map((p) => ({ value: String(p.id), label: p.name })),
              ]}
            />
          </div>

          <Button onClick={handleAnalyze} loading={analyzing}>
            Generate AI Health Report
          </Button>
        </div>

        {analysisError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {analysisError}
          </div>
        )}

        {report && stats && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="indigo">
                Gemini recommendation (generated) · {analysis?.model}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Health Score</p>
                <p className="mt-1 text-lg font-bold">{report.health_score}/100</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Projects</p>
                <p className="mt-1 text-lg font-bold">{stats.total_projects}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Open Tasks</p>
                <p className="mt-1 text-lg font-bold">
                  {(stats.todo_tasks || 0) + (stats.in_progress_tasks || 0)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Overdue</p>
                <p className="mt-1 text-lg font-bold">{stats.overdue_tasks}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs text-slate-500">Unassigned</p>
                <p className="mt-1 text-lg font-bold">{stats.unassigned_tasks}</p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50">
              <h3 className="text-sm font-semibold">Executive Summary</h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                {report.summary}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {report.insights.map((item, idx) => (
                <div
                  key={`${item.title}-${idx}`}
                  className="rounded-xl border border-slate-200 p-4 dark:border-slate-800"
                >
                  <div className="mb-2 flex items-center justify-between">
                    <Badge tone="indigo">
                      {CATEGORY_LABELS[item.category] || item.category}
                    </Badge>
                    <Badge
                      tone={
                        item.severity === 'high'
                          ? 'rose'
                          : item.severity === 'medium'
                            ? 'amber'
                            : 'emerald'
                      }
                    >
                      {item.severity}
                    </Badge>
                  </div>
                  <h4 className="font-semibold text-slate-900 dark:text-white">
                    {item.title}
                  </h4>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {item.detail}
                  </p>
                  <p className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                    Action: {item.recommended_action}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Ask TaskPilot AI
          </h3>
          {chatHistory.length > 0 && (
            <div className="mt-3 space-y-2">
              {chatHistory.map((msg, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl px-4 py-2.5 text-sm ${
                    msg.role === 'user'
                      ? 'bg-indigo-50 text-indigo-950 dark:bg-indigo-950/40 dark:text-indigo-100'
                      : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  <span className="mr-2 font-semibold">
                    {msg.role === 'user' ? 'You:' : 'TaskPilot AI:'}
                  </span>
                  {msg.role === 'assistant' && msg.aiGenerated && (
                    <Badge
                      className="mr-2"
                      tone={msg.provider === 'rules' ? 'sky' : 'indigo'}
                    >
                      {msg.provider === 'rules'
                        ? 'Rule-based fallback'
                        : `Gemini recommendation (generated) · ${msg.model}`}
                    </Badge>
                  )}
                  {msg.text}
                </div>
              ))}
            </div>
          )}
          {chatError && (
            <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{chatError}</p>
          )}
          <form onSubmit={handleAsk} className="mt-3 flex gap-2">
            <input
              type="text"
              placeholder="Ask about overdue tasks, bottlenecks, or priorities..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <Button type="submit" variant="secondary" loading={asking} disabled={!question.trim()}>
              Ask
            </Button>
          </form>
        </div>
      </Card>

      <AIProjectPlannerPanel workspaceId={selectedWorkspaceId} />

      <MLInsightsPanel
        workspaceId={selectedWorkspaceId}
        projectId={selectedProjectId}
      />

      <Card className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            AI Task Breakdown
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Review next-step and likely subtask suggestions before adding them.
          </p>
        </div>

        <form onSubmit={handleGenerateBreakdown} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label="Target Project"
              value={breakdownProjectId}
              onChange={(e) => setBreakdownProjectId(e.target.value)}
              options={
                projects.length === 0
                  ? [{ value: '', label: 'No projects' }]
                  : projects.map((p) => ({ value: String(p.id), label: p.name }))
              }
            />
            <div className="sm:col-span-2">
              <Input
                label="Goal or Deliverable"
                placeholder="e.g. Launch user notification preferences"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                required
              />
            </div>
          </div>

          <Input
            label="Additional Context (optional)"
            placeholder="Constraints or target milestone..."
            value={context}
            onChange={(e) => setContext(e.target.value)}
          />

          <Button
            type="submit"
            loading={generatingPlan}
            disabled={!breakdownProjectId || !goal.trim()}
          >
            Generate Task Plan
          </Button>
        </form>

        {breakdownError && (
          <p className="text-sm text-rose-600 dark:text-rose-400">{breakdownError}</p>
        )}

        {breakdown && (
          <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Plan for {breakdown.project.name}</h3>
                <p className="text-xs text-slate-500">{breakdown.summary}</p>
                <Badge
                  className="mt-2"
                  tone={breakdown.provider === 'rules' ? 'sky' : 'indigo'}
                >
                  {breakdown.provider === 'rules'
                    ? 'Rule-based suggestions'
                    : `Gemini recommendation (generated) · ${breakdown.model}`}
                </Badge>
              </div>
              <Button
                size="sm"
                loading={savingTasks}
                disabled={selectedTaskIndices.length === 0}
                onClick={handleCreateSelectedTasks}
              >
                Add {selectedTaskIndices.length} Selected Task(s)
              </Button>
            </div>
            <div className="space-y-2">
              {breakdown.tasks.map((t, idx) => (
                <label
                  key={`${t.title}-${idx}`}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={selectedTaskIndices.includes(idx)}
                    onChange={() =>
                      setSelectedTaskIndices((prev) =>
                        prev.includes(idx)
                          ? prev.filter((i) => i !== idx)
                          : [...prev, idx],
                      )
                    }
                    className="mt-1"
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-medium">{t.title}</span>
                      <Badge tone="sky">{t.priority}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{t.description}</p>
                    {t.suggested_subtasks.length > 0 && (
                      <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs text-slate-500">
                        {t.suggested_subtasks.map((subtask) => (
                          <li key={subtask}>{subtask}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
