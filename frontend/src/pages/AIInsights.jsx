import { useEffect, useMemo, useState } from 'react'

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api'

const CATEGORY_LABELS = {
  deadline_risk: 'Deadline Risk',
  workload: 'Workload',
  progress: 'Progress',
  bottleneck: 'Bottleneck',
}

async function apiFetch(path, options = {}) {
  const makeHeaders = (token) => ({
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  })

  let token = localStorage.getItem('access_token')
  let response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: makeHeaders(token),
  })

  if (response.status === 401) {
    const refresh = localStorage.getItem('refresh_token')
    if (refresh) {
      const refreshRes = await fetch(`${API_BASE}/auth/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh }),
      })
      if (refreshRes.ok) {
        const refreshData = await refreshRes.json()
        if (refreshData.access) {
          localStorage.setItem('access_token', refreshData.access)
          token = refreshData.access
          response = await fetch(`${API_BASE}${path}`, {
            ...options,
            headers: makeHeaders(token),
          })
        }
      }
    }
  }

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail =
      data.detail ||
      data.error ||
      (typeof data === 'object' ? Object.values(data).flat()[0] : null) ||
      `Request failed (${response.status})`
    throw new Error(String(detail))
  }
  return data
}

export default function AIInsights() {
  const [statusInfo, setStatusInfo] = useState(null)
  const [workspaces, setWorkspaces] = useState([])
  const [projects, setProjects] = useState([])
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState('')
  const [selectedProjectId, setSelectedProjectId] = useState('')

  const [analysis, setAnalysis] = useState(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [analysisError, setAnalysisError] = useState('')

  const [question, setQuestion] = useState('')
  const [chatHistory, setChatHistory] = useState([])
  const [chatInteractionId, setChatInteractionId] = useState(null)
  const [asking, setAsking] = useState(false)
  const [chatError, setChatError] = useState('')

  const [breakdownProjectId, setBreakdownProjectId] = useState('')
  const [goal, setGoal] = useState('')
  const [context, setContext] = useState('')
  const [breakdown, setBreakdown] = useState(null)
  const [selectedTaskIndices, setSelectedTaskIndices] = useState([])
  const [generatingPlan, setGeneratingPlan] = useState(false)
  const [savingTasks, setSavingTasks] = useState(false)
  const [breakdownMessage, setBreakdownMessage] = useState('')
  const [breakdownError, setBreakdownError] = useState('')

  useEffect(() => {
    let active = true

    async function loadInitialData() {
      try {
        const [statusRes, workspacesRes, projectsRes] = await Promise.all([
          apiFetch('/insights/status/'),
          apiFetch('/workspaces/'),
          apiFetch('/projects/'),
        ])
        if (!active) return
        setStatusInfo(statusRes)
        setWorkspaces(Array.isArray(workspacesRes) ? workspacesRes : [])
        const projectList = Array.isArray(projectsRes) ? projectsRes : []
        setProjects(projectList)
        if (projectList.length > 0) {
          setBreakdownProjectId(String(projectList[0].id))
        }
      } catch (err) {
        if (!active) return
        setAnalysisError(err.message)
      }
    }

    loadInitialData()
    return () => {
      active = false
    }
  }, [])

  const filteredProjects = useMemo(() => {
    if (!selectedWorkspaceId) return projects
    return projects.filter(
      (project) => String(project.workspace) === String(selectedWorkspaceId),
    )
  }, [projects, selectedWorkspaceId])

  const handleAnalyze = async () => {
    setAnalyzing(true)
    setAnalysisError('')
    setChatError('')
    try {
      const payload = {}
      if (selectedWorkspaceId) payload.workspace_id = Number(selectedWorkspaceId)
      if (selectedProjectId) payload.project_id = Number(selectedProjectId)
      const data = await apiFetch('/insights/analyze/', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setAnalysis(data)
      setChatInteractionId(data.interaction_id || null)
      setChatHistory([])
    } catch (err) {
      setAnalysisError(err.message)
    } finally {
      setAnalyzing(false)
    }
  }

  const handleAsk = async (e) => {
    e.preventDefault()
    const trimmed = question.trim()
    if (!trimmed || asking) return

    setAsking(true)
    setChatError('')
    try {
      const payload = {
        question: trimmed,
        previous_interaction_id: chatInteractionId,
      }
      if (selectedWorkspaceId) payload.workspace_id = Number(selectedWorkspaceId)
      if (selectedProjectId) payload.project_id = Number(selectedProjectId)

      const data = await apiFetch('/insights/ask/', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setChatHistory((prev) => [
        ...prev,
        { role: 'user', text: trimmed },
        { role: 'assistant', text: data.answer },
      ])
      if (data.interaction_id) {
        setChatInteractionId(data.interaction_id)
      }
      setQuestion('')
    } catch (err) {
      setChatError(err.message)
    } finally {
      setAsking(false)
    }
  }

  const handleGenerateBreakdown = async (e) => {
    e.preventDefault()
    if (!breakdownProjectId || !goal.trim() || generatingPlan) return

    setGeneratingPlan(true)
    setBreakdownError('')
    setBreakdownMessage('')
    try {
      const data = await apiFetch('/insights/breakdown/', {
        method: 'POST',
        body: JSON.stringify({
          project_id: Number(breakdownProjectId),
          goal: goal.trim(),
          context: context.trim(),
        }),
      })
      setBreakdown(data)
      setSelectedTaskIndices(data.tasks.map((_, index) => index))
    } catch (err) {
      setBreakdownError(err.message)
    } finally {
      setGeneratingPlan(false)
    }
  }

  const toggleTaskSelection = (index) => {
    setSelectedTaskIndices((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    )
  }

  const handleCreateSelectedTasks = async () => {
    if (!breakdown || selectedTaskIndices.length === 0 || savingTasks) return

    setSavingTasks(true)
    setBreakdownError('')
    setBreakdownMessage('')
    try {
      const targetProjectId = breakdown.project.id
      const chosen = breakdown.tasks.filter((_, idx) =>
        selectedTaskIndices.includes(idx),
      )

      await Promise.all(
        chosen.map((task) =>
          apiFetch('/tasks/', {
            method: 'POST',
            body: JSON.stringify({
              project: targetProjectId,
              title: task.title,
              description: task.description,
              priority: task.priority,
              due_date: task.suggested_due_date,
              assignee: task.suggested_assignee_id,
            }),
          }),
        ),
      )

      setBreakdownMessage(
        `Created ${chosen.length} task${chosen.length === 1 ? '' : 's'} in ${breakdown.project.name}.`,
      )
      setSelectedTaskIndices([])
    } catch (err) {
      setBreakdownError(err.message)
    } finally {
      setSavingTasks(false)
    }
  }

  const report = analysis?.report
  const stats = analysis?.stats

  return (
    <div className="ai-page">
      <div className="ai-header">
        <div>
          <h1>AI Insights</h1>
          <p className="ai-subtitle">
            Live project risk analysis, follow-up Q&amp;A, and task planning powered by Gemini.
          </p>
        </div>

        {statusInfo && (
          <span
            className={`ai-status-pill ${
              statusInfo.configured ? 'ai-status-ok' : 'ai-status-warn'
            }`}
          >
            {statusInfo.configured
              ? `${statusInfo.model} • Ready`
              : 'GEMINI_API_KEY not set'}
          </span>
        )}
      </div>

      <section className="card ai-section">
        <div className="ai-toolbar">
          <div className="ai-filters">
            <label>
              Workspace
              <select
                value={selectedWorkspaceId}
                onChange={(e) => {
                  setSelectedWorkspaceId(e.target.value)
                  setSelectedProjectId('')
                }}
              >
                <option value="">All Workspaces</option>
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Project
              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
              >
                <option value="">All Projects</option>
                {filteredProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            className="ai-primary-btn"
            onClick={handleAnalyze}
            disabled={analyzing}
          >
            {analyzing ? 'Analyzing Workspace...' : 'Generate AI Insights'}
          </button>
        </div>

        {analysisError && <div className="ai-alert ai-alert-error">{analysisError}</div>}

        {report && stats && (
          <div className="ai-report">
            <div className="ai-metrics-row">
              <div className="ai-metric">
                <span>Health Score</span>
                <div className="ai-health-line">
                  <strong>{report.health_score}/100</strong>
                  <span className={`ai-badge ai-health-${report.health_status}`}>
                    {report.health_status.replace('_', ' ')}
                  </span>
                </div>
              </div>
              <div className="ai-metric">
                <span>Projects</span>
                <strong>{stats.total_projects}</strong>
              </div>
              <div className="ai-metric">
                <span>Open Tasks</span>
                <strong>{stats.todo_tasks + stats.in_progress_tasks}</strong>
              </div>
              <div className="ai-metric">
                <span>Overdue</span>
                <strong>{stats.overdue_tasks}</strong>
              </div>
              <div className="ai-metric">
                <span>Unassigned</span>
                <strong>{stats.unassigned_tasks}</strong>
              </div>
            </div>

            <div className="ai-summary-box">
              <h3>Executive Summary</h3>
              <p>{report.summary}</p>
              {report.priority_actions?.length > 0 && (
                <div className="ai-actions-list">
                  <strong>Top Priority Actions</strong>
                  <ol>
                    {report.priority_actions.map((action, idx) => (
                      <li key={idx}>{action}</li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            <div className="grid ai-insights-grid">
              {report.insights.map((insight, index) => (
                <div className="card ai-insight-card" key={`${insight.title}-${index}`}>
                  <div className="ai-card-meta">
                    <span className="ai-category-tag">
                      {CATEGORY_LABELS[insight.category] || insight.category}
                    </span>
                    <span className={`ai-badge ai-sev-${insight.severity}`}>
                      {insight.severity}
                    </span>
                  </div>
                  <h3>{insight.title}</h3>
                  <p>{insight.detail}</p>
                  <p className="ai-recommendation">
                    <strong>Action:</strong> {insight.recommended_action}
                  </p>
                  {insight.related_project && (
                    <span className="ai-project-tag">
                      Project: {insight.related_project}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="ai-chat-box">
          <h3>Ask TaskPilot AI</h3>
          <p className="ai-muted">
            {chatInteractionId
              ? 'Follow-up questions stay linked to the workspace report above.'
              : 'Ask any question about your workspace projects, deadlines, or team workload.'}
          </p>

          {chatHistory.length > 0 && (
            <div className="ai-chat-history">
              {chatHistory.map((msg, idx) => (
                <div key={idx} className={`ai-chat-msg ai-chat-${msg.role}`}>
                  <strong>{msg.role === 'user' ? 'You' : 'TaskPilot AI'}</strong>
                  <p>{msg.text}</p>
                </div>
              ))}
            </div>
          )}

          {chatError && <div className="ai-alert ai-alert-error">{chatError}</div>}

          <form className="ai-chat-form" onSubmit={handleAsk}>
            <input
              type="text"
              placeholder="e.g., Which overdue tasks should we reprioritize this week?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <button
              type="submit"
              className="ai-secondary-btn"
              disabled={asking || !question.trim()}
            >
              {asking ? 'Thinking...' : 'Ask Gemini'}
            </button>
          </form>
        </div>
      </section>

      <section className="card ai-section">
        <h2>AI Task Breakdown</h2>
        <p className="ai-muted">
          Describe a feature or milestone and let Gemini draft actionable tasks for a project.
        </p>

        <form className="ai-breakdown-form" onSubmit={handleGenerateBreakdown}>
          <div className="ai-filters">
            <label>
              Target Project
              <select
                value={breakdownProjectId}
                onChange={(e) => setBreakdownProjectId(e.target.value)}
                required
              >
                {projects.length === 0 ? (
                  <option value="">No projects available</option>
                ) : (
                  projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="ai-grow">
              Goal or Deliverable
              <input
                type="text"
                placeholder="e.g., Launch user notification preferences and email digest"
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                required
              />
            </label>
          </div>

          <label>
            Additional Context (optional)
            <textarea
              rows={2}
              placeholder="Constraints, target release date, or technical notes..."
              value={context}
              onChange={(e) => setContext(e.target.value)}
            />
          </label>

          <div>
            <button
              type="submit"
              className="ai-primary-btn"
              disabled={generatingPlan || !breakdownProjectId || !goal.trim()}
            >
              {generatingPlan ? 'Generating Plan...' : 'Generate Task Plan'}
            </button>
          </div>
        </form>

        {breakdownError && (
          <div className="ai-alert ai-alert-error">{breakdownError}</div>
        )}
        {breakdownMessage && (
          <div className="ai-alert ai-alert-success">{breakdownMessage}</div>
        )}

        {breakdown && (
          <div className="ai-breakdown-results">
            <div className="ai-breakdown-header">
              <div>
                <h3>Plan for {breakdown.project.name}</h3>
                <p>{breakdown.summary}</p>
              </div>
              <button
                type="button"
                className="ai-primary-btn"
                onClick={handleCreateSelectedTasks}
                disabled={savingTasks || selectedTaskIndices.length === 0}
              >
                {savingTasks
                  ? 'Saving Tasks...'
                  : `Add ${selectedTaskIndices.length} Selected Task${
                      selectedTaskIndices.length === 1 ? '' : 's'
                    }`}
              </button>
            </div>

            <div className="ai-task-list">
              {breakdown.tasks.map((task, idx) => {
                const checked = selectedTaskIndices.includes(idx)
                return (
                  <label className="ai-task-row" key={`${task.title}-${idx}`}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTaskSelection(idx)}
                    />
                    <div className="ai-task-body">
                      <div className="ai-task-top">
                        <strong>{task.title}</strong>
                        <span className={`ai-badge ai-sev-${task.priority}`}>
                          {task.priority}
                        </span>
                      </div>
                      <p>{task.description}</p>
                      <div className="ai-task-meta">
                        {task.suggested_due_date && (
                          <span>Due: {task.suggested_due_date}</span>
                        )}
                        {task.suggested_assignee_username && (
                          <span>Assignee: @{task.suggested_assignee_username}</span>
                        )}
                      </div>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
