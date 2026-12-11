import { useQueryClient } from '@tanstack/react-query'
import { Calendar, CheckCircle2, Flag, Sparkles, Users } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'

import { Badge, Button, Card, Input, Select } from './ui'
import { UserMemberPicker } from './UserMemberPicker'
import { useToast } from '../context/ToastContext'
import { useWorkspace } from '../context/WorkspaceContext'
import { ApiError, api } from '../lib/api'
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  PROJECT_PRIORITY_LABELS,
  PROJECT_PRIORITY_TONES,
  formatDate,
  formatUserDisplayName,
} from '../lib/formatters'
import type {
  PlannedProjectTask,
  ProjectPlanApproveResponse,
  ProjectPlanPreviewResponse,
  ProjectPriority,
  SelectableUser,
} from '../types/api'

interface AIProjectPlannerPanelProps {
  workspaceId: string
}

export function AIProjectPlannerPanel({ workspaceId }: AIProjectPlannerPanelProps) {
  const { workspaces, activeWorkspaceId } = useWorkspace()
  const { showToast } = useToast()
  const queryClient = useQueryClient()

  const adminWorkspaces = workspaces.filter(
    (ws) => ws.my_role === 'owner' || ws.my_role === 'admin',
  )

  const [targetWorkspaceId, setTargetWorkspaceId] = useState<string>(() => {
    if (workspaceId && adminWorkspaces.some((ws) => String(ws.id) === workspaceId)) {
      return workspaceId
    }
    if (activeWorkspaceId && adminWorkspaces.some((ws) => ws.id === activeWorkspaceId)) {
      return String(activeWorkspaceId)
    }
    return adminWorkspaces[0] ? String(adminWorkspaces[0].id) : ''
  })

  useEffect(() => {
    if (workspaceId && adminWorkspaces.some((ws) => String(ws.id) === workspaceId)) {
      setTargetWorkspaceId(workspaceId)
    } else if (!targetWorkspaceId && adminWorkspaces[0]) {
      setTargetWorkspaceId(String(adminWorkspaces[0].id))
    }
  }, [workspaceId, adminWorkspaces, targetWorkspaceId])

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [period, setPeriod] = useState('4 weeks')
  const [teamSize, setTeamSize] = useState('3')
  const [category, setCategory] = useState('')
  const [selectedMembers, setSelectedMembers] = useState<SelectableUser[]>([])

  const [preview, setPreview] = useState<ProjectPlanPreviewResponse | null>(null)
  const [editableTasks, setEditableTasks] = useState<PlannedProjectTask[]>([])
  const [editableProjectName, setEditableProjectName] = useState('')
  const [editableProjectDesc, setEditableProjectDesc] = useState('')
  const [editablePriority, setEditablePriority] = useState<ProjectPriority>('medium')
  const [editableStartDate, setEditableStartDate] = useState('')
  const [editableDueDate, setEditableDueDate] = useState('')

  const [generating, setGenerating] = useState(false)
  const [approving, setApproving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [createdResult, setCreatedResult] = useState<ProjectPlanApproveResponse | null>(null)

  if (adminWorkspaces.length === 0) {
    return null
  }

  const handleGeneratePreview = async (e: FormEvent) => {
    e.preventDefault()
    if (!targetWorkspaceId || !title.trim() || !description.trim() || generating) return
    setGenerating(true)
    setErrorMsg('')
    setCreatedResult(null)
    try {
      const res = await api.post<ProjectPlanPreviewResponse>(
        '/insights/planner/preview/',
        {
          workspace_id: Number(targetWorkspaceId),
          title: title.trim(),
          description: description.trim(),
          expected_completion_period: period.trim() || '4 weeks',
          team_size: Math.max(1, Number(teamSize) || 1),
          category: category.trim(),
          member_ids:
            selectedMembers.length > 0 ? selectedMembers.map((m) => m.id) : undefined,
        },
      )
      setPreview(res)
      setEditableProjectName(res.project.name)
      setEditableProjectDesc(res.project.description)
      setEditablePriority(res.project.priority)
      setEditableStartDate(res.project.start_date)
      setEditableDueDate(res.project.due_date)
      setEditableTasks(res.tasks)
      if (selectedMembers.length === 0 && res.eligible_members.length > 0) {
        setSelectedMembers(res.eligible_members)
      }
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError
          ? err.message
          : 'Could not generate AI project plan preview.',
      )
    } finally {
      setGenerating(false)
    }
  }

  const handleApprove = async () => {
    if (!preview || approving) return
    setApproving(true)
    setErrorMsg('')
    try {
      const memberPool =
        selectedMembers.length > 0 ? selectedMembers : preview.eligible_members
      const allowedIds = new Set(memberPool.map((m) => m.id))
      const res = await api.post<ProjectPlanApproveResponse>(
        '/insights/planner/approve/',
        {
          workspace_id: preview.workspace_id,
          name: editableProjectName.trim() || preview.project.name,
          description: editableProjectDesc,
          priority: editablePriority,
          status: 'planning',
          start_date: editableStartDate || null,
          due_date: editableDueDate || null,
          members: Array.from(allowedIds),
          milestones: preview.milestones.map((milestone) => ({
            title: milestone.title,
            description: milestone.description,
            target_date: milestone.target_date || null,
          })),
          tasks: editableTasks.map((t) => ({
            title: t.title,
            description: t.description,
            priority: t.priority,
            start_date: t.start_date,
            due_date: t.due_date,
            assignee_id:
              t.assignee_id && allowedIds.has(t.assignee_id) ? t.assignee_id : null,
            subtasks: t.subtasks,
          })),
        },
      )
      setCreatedResult(res)
      setPreview(null)
      setTitle('')
      setDescription('')
      setCategory('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['tasks'] }),
        queryClient.invalidateQueries({ queryKey: ['analytics'] }),
        queryClient.invalidateQueries({ queryKey: ['workspaces'] }),
      ])
      showToast(
        `Created "${res.project.name}" with ${res.created_tasks_count} task(s).`,
        'success',
      )
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Failed to create approved project.',
      )
    } finally {
      setApproving(false)
    }
  }

  const memberOptions =
    selectedMembers.length > 0 ? selectedMembers : preview?.eligible_members ?? []

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <Sparkles className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              AI Project Planner (Admin Only)
            </h2>
            <Badge tone="indigo">Gemini recommendation (generated)</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Generate a structured project blueprint preview with milestones, task cards,
            subtasks, and real member assignments. Nothing is saved until you approve.
          </p>
        </div>
      </div>

      <form onSubmit={handleGeneratePreview} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label="Workspace"
            value={targetWorkspaceId}
            onChange={(e) => {
              setTargetWorkspaceId(e.target.value)
              setSelectedMembers([])
              setPreview(null)
            }}
            options={adminWorkspaces.map((ws) => ({
              value: String(ws.id),
              label: ws.name,
            }))}
          />
          <Input
            label="Project Title or Idea"
            placeholder="e.g. Customer Onboarding Portal"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <Input
            label="Expected Completion Period"
            placeholder="e.g. 4 weeks"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              label="Team Size"
              type="number"
              min="1"
              max="50"
              value={teamSize}
              onChange={(e) => setTeamSize(e.target.value)}
              required
            />
            <Input
              label="Category (opt.)"
              placeholder="e.g. SaaS"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
            Project Description &amp; Goals
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe objectives, key deliverables, constraints, and technical stack..."
            required
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
        </div>

        <UserMemberPicker
          workspaceId={targetWorkspaceId ? Number(targetWorkspaceId) : null}
          selectedUsers={selectedMembers}
          onChange={setSelectedMembers}
          label="Project Members (for AI assignment)"
          helperText="Select registered active users for this project. Gemini can only suggest from this pool and leaves tasks unassigned if none fit."
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            loading={generating}
            disabled={!targetWorkspaceId || !title.trim() || !description.trim()}
          >
            <Sparkles className="h-4 w-4" />
            Generate Plan Preview
          </Button>
          {preview && (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPreview(null)}
            >
              Discard Preview
            </Button>
          )}
        </div>
      </form>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {createdResult && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Created <strong>{createdResult.project.name}</strong> with{' '}
              {createdResult.created_tasks_count} task(s) and{' '}
              {createdResult.created_subtasks_count} checklist item(s).
            </span>
          </div>
          <Link
            to={`/projects/${createdResult.project.id}/board`}
            className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
          >
            Open Project Board →
          </Link>
        </div>
      )}

      {preview && (
        <div className="space-y-5 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900 dark:bg-indigo-950/30">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="amber">Preview Only · Not Saved</Badge>
                <Badge tone="indigo">
                  {preview.label} · {preview.model}
                </Badge>
                <Badge tone={PROJECT_PRIORITY_TONES[editablePriority]}>
                  {PROJECT_PRIORITY_LABELS[editablePriority]} priority
                </Badge>
              </div>
              <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                {preview.summary}
              </p>
            </div>
            <Button onClick={handleApprove} loading={approving}>
              <CheckCircle2 className="h-4 w-4" />
              Approve &amp; Create Project
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <Input
                label="Project Name"
                value={editableProjectName}
                onChange={(e) => setEditableProjectName(e.target.value)}
              />
            </div>
            <Select
              label="Priority"
              value={editablePriority}
              onChange={(e) => setEditablePriority(e.target.value as ProjectPriority)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ]}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Start"
                type="date"
                value={editableStartDate}
                onChange={(e) => setEditableStartDate(e.target.value)}
              />
              <Input
                label="Due"
                type="date"
                value={editableDueDate}
                onChange={(e) => setEditableDueDate(e.target.value)}
              />
            </div>
          </div>

          {preview.milestones.length > 0 && (
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
                <Flag className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Milestones ({preview.milestones.length})
              </h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {preview.milestones.map((m, idx) => (
                  <div
                    key={`${m.title}-${idx}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {m.title}
                      </span>
                      <Badge tone="slate">{formatDate(m.target_date)}</Badge>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-300">
                      {m.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Proposed Task Cards ({editableTasks.length})
              </h3>
              <span className="flex items-center gap-1 text-xs text-slate-500">
                <Users className="h-3.5 w-3.5" />
                {memberOptions.length} eligible project member(s)
              </span>
            </div>

            <div className="space-y-2.5">
              {editableTasks.map((task, idx) => (
                <div
                  key={`${task.title}-${idx}`}
                  className="rounded-xl border border-slate-200 p-3.5 text-sm dark:border-slate-800"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {task.title}
                        </span>
                        <Badge tone={PRIORITY_TONES[task.priority]}>
                          {PRIORITY_LABELS[task.priority]}
                        </Badge>
                        {task.milestone_title && (
                          <Badge tone="slate">{task.milestone_title}</Badge>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {task.description}
                      </p>
                      <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                        <Calendar className="h-3 w-3" />
                        {formatDate(task.start_date)} → {formatDate(task.due_date)}
                      </p>
                    </div>

                    <div className="w-full sm:w-56">
                      <Select
                        aria-label={`Assignee for ${task.title}`}
                        value={task.assignee_id ? String(task.assignee_id) : ''}
                        onChange={(e) => {
                          const nextId = e.target.value ? Number(e.target.value) : null
                          const matched = memberOptions.find((m) => m.id === nextId)
                          setEditableTasks((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    assignee_id: nextId,
                                    assignee_username: matched?.username ?? null,
                                  }
                                : item,
                            ),
                          )
                        }}
                        options={[
                          { value: '', label: 'Unassigned' },
                          ...memberOptions.map((m) => ({
                            value: String(m.id),
                            label: formatUserDisplayName(m),
                          })),
                        ]}
                      />
                    </div>
                  </div>

                  {task.subtasks.length > 0 && (
                    <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {task.subtasks.map((sub, subIdx) => (
                        <li key={`${sub}-${subIdx}`}>{sub}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}
