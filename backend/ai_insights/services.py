import json
import os
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from google import genai
from google.genai import errors as genai_errors
from pydantic import ValidationError as PydanticValidationError

from activity.models import Activity
from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace

from .schemas import SuggestedTask, TaskBreakdownResult, WorkspaceInsightsReport


class GeminiConfigurationError(Exception):
    """Raised when GEMINI_API_KEY is not configured."""


class GeminiServiceError(Exception):
    """Raised when the Gemini API call fails or returns invalid output."""


class WorkspaceNotFoundError(LookupError):
    """Raised when a requested workspace does not exist for the user."""


class ProjectNotFoundError(LookupError):
    """Raised when a requested project does not exist for the user."""


INSIGHTS_SYSTEM_INSTRUCTION = (
    "You are TaskPilot AI, a pragmatic engineering and project delivery analyst. "
    "Analyze the workspace snapshot JSON accurately using only the projects, tasks, "
    "deadlines, team members, and activity provided. Never invent project names, "
    "task titles, or team members not present in the input."
)

BREAKDOWN_SYSTEM_INSTRUCTION = (
    "You are TaskPilot AI, a technical project planner. Break down the requested goal "
    "into concrete, non-overlapping tasks tailored to the project context and existing "
    "backlog. Only suggest assignee usernames that exist in the provided workspace members."
)


def get_gemini_api_key() -> str:
    """Return the configured Gemini API key or empty string."""
    return (
        getattr(settings, "GEMINI_API_KEY", "")
        or os.getenv("GEMINI_API_KEY", "")
    ).strip()


def get_gemini_model() -> str:
    """Return the configured Gemini model name."""
    return (
        getattr(settings, "GEMINI_MODEL", "")
        or os.getenv("GEMINI_MODEL", "")
        or "gemini-4-hydrogen"
    ).strip()


def get_genai_client() -> genai.Client:
    """Create an authenticated Google GenAI SDK client."""
    api_key = get_gemini_api_key()
    if not api_key or api_key.startswith("replace-with-"):
        raise GeminiConfigurationError(
            "GEMINI_API_KEY is not configured. Set it in backend/.env to enable AI Insights."
        )
    return genai.Client(api_key=api_key)


def _create_interaction(client: genai.Client, **kwargs):
    """Execute an Interactions API call and normalize SDK/network errors."""
    try:
        interaction = client.interactions.create(**kwargs)
    except genai_errors.APIError as exc:
        raise GeminiServiceError(f"Gemini API error: {exc}") from exc
    except Exception as exc:
        raise GeminiServiceError(f"Failed to contact Gemini API: {exc}") from exc

    if not getattr(interaction, "output_text", None):
        raise GeminiServiceError("Gemini API returned an empty response.")
    return interaction


def build_workspace_snapshot(user, workspace_id=None, project_id=None):
    """Collect a grounded JSON snapshot and summary counts for the user's scope."""
    workspaces_qs = Workspace.objects.filter(members=user).prefetch_related("members")
    if workspace_id is not None:
        workspaces_qs = workspaces_qs.filter(pk=workspace_id)
        if not workspaces_qs.exists():
            raise WorkspaceNotFoundError("Workspace not found or access denied.")

    workspaces = list(workspaces_qs)
    projects_qs = Project.objects.filter(workspace__in=workspaces).select_related("workspace")
    if project_id is not None:
        projects_qs = projects_qs.filter(pk=project_id)
        if not projects_qs.exists():
            raise ProjectNotFoundError("Project not found or access denied.")

    projects = list(projects_qs)
    tasks_qs = (
        Task.objects.filter(project__in=projects)
        .select_related("project", "assignee")
        .order_by("due_date", "status")
    )
    tasks = list(tasks_qs)

    today = timezone.localdate()
    soon_cutoff = today + timedelta(days=3)

    todo_count = sum(1 for t in tasks if t.status == Task.Status.TODO)
    in_progress_count = sum(1 for t in tasks if t.status == Task.Status.IN_PROGRESS)
    done_count = sum(1 for t in tasks if t.status == Task.Status.DONE)
    overdue_count = sum(
        1
        for t in tasks
        if t.due_date and t.due_date < today and t.status != Task.Status.DONE
    )
    due_soon_count = sum(
        1
        for t in tasks
        if t.due_date
        and today <= t.due_date <= soon_cutoff
        and t.status != Task.Status.DONE
    )
    unassigned_count = sum(
        1 for t in tasks if t.assignee_id is None and t.status != Task.Status.DONE
    )

    member_workload = {}
    for ws in workspaces:
        for member in ws.members.all():
            member_workload.setdefault(
                member.username,
                {
                    "username": member.username,
                    "job_title": member.job_title or "Team Member",
                    "open_tasks": 0,
                    "high_priority_open": 0,
                    "done_tasks": 0,
                },
            )

    for task in tasks:
        if not task.assignee:
            continue
        entry = member_workload.setdefault(
            task.assignee.username,
            {
                "username": task.assignee.username,
                "job_title": task.assignee.job_title or "Team Member",
                "open_tasks": 0,
                "high_priority_open": 0,
                "done_tasks": 0,
            },
        )
        if task.status == Task.Status.DONE:
            entry["done_tasks"] += 1
        else:
            entry["open_tasks"] += 1
            if task.priority in (Task.Priority.HIGH, Task.Priority.URGENT):
                entry["high_priority_open"] += 1

    project_summaries = []
    for project in projects:
        project_tasks = [t for t in tasks if t.project_id == project.id]
        done_in_project = sum(1 for t in project_tasks if t.status == Task.Status.DONE)
        total_in_project = len(project_tasks)
        project_summaries.append(
            {
                "id": project.id,
                "name": project.name,
                "workspace": project.workspace.name,
                "status": project.status,
                "due_date": project.due_date.isoformat() if project.due_date else None,
                "total_tasks": total_in_project,
                "done_tasks": done_in_project,
                "progress_percent": round(done_in_project * 100 / total_in_project)
                if total_in_project
                else 0,
            }
        )

    prioritized_tasks = sorted(
        tasks,
        key=lambda t: (
            t.status == Task.Status.DONE,
            t.due_date is None,
            t.due_date or today,
            t.priority not in (Task.Priority.URGENT, Task.Priority.HIGH),
        ),
    )[:80]

    recent_activities = list(
        Activity.objects.filter(workspace__in=workspaces)
        .select_related("user")
        .order_by("-created_at")[:15]
    )

    stats = {
        "total_workspaces": len(workspaces),
        "total_projects": len(projects),
        "total_tasks": len(tasks),
        "todo_tasks": todo_count,
        "in_progress_tasks": in_progress_count,
        "done_tasks": done_count,
        "overdue_tasks": overdue_count,
        "due_soon_tasks": due_soon_count,
        "unassigned_tasks": unassigned_count,
    }

    snapshot = {
        "today": today.isoformat(),
        "task_snapshot_limit": 80,
        "stats": stats,
        "projects": project_summaries,
        "team_workload": list(member_workload.values()),
        "tasks": [
            {
                "id": t.id,
                "project": t.project.name,
                "title": t.title,
                "status": t.status,
                "priority": t.priority,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "assignee": t.assignee.username if t.assignee else None,
            }
            for t in prioritized_tasks
        ],
        "recent_activity": [
            {
                "user": a.user.username if a.user else "System",
                "action": a.action,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_activities
        ],
    }
    return snapshot, stats


def generate_workspace_insights(user, workspace_id=None, project_id=None):
    """Generate structured workspace health insights using Gemini Interactions API."""
    snapshot, stats = build_workspace_snapshot(
        user, workspace_id=workspace_id, project_id=project_id
    )
    client = get_genai_client()
    model = get_gemini_model()

    prompt = (
        "Analyze the following TaskPilot workspace data and produce a structured "
        "health report with concrete insights and top priority actions.\n\n"
        f"WORKSPACE_SNAPSHOT:\n{json.dumps(snapshot, indent=2)}"
    )

    interaction = _create_interaction(
        client,
        model=model,
        system_instruction=INSIGHTS_SYSTEM_INSTRUCTION,
        input=prompt,
        response_format={
            "type": "text",
            "mime_type": "application/json",
            "schema": WorkspaceInsightsReport.model_json_schema(),
        },
    )

    try:
        report = WorkspaceInsightsReport.model_validate_json(interaction.output_text)
    except PydanticValidationError as exc:
        raise GeminiServiceError(
            f"Gemini returned an unexpected insights schema: {exc}"
        ) from exc

    return {
        "interaction_id": interaction.id,
        "model": model,
        "stats": stats,
        "report": report.model_dump(),
    }


def ask_insights_followup(
    user,
    question: str,
    previous_interaction_id: str | None = None,
    workspace_id=None,
    project_id=None,
    history: list[dict] | None = None,
):
    """Answer against a fresh permission-scoped snapshot using Claude or rules."""
    from .assistant import answer_workspace_question

    return answer_workspace_question(
        user,
        question,
        workspace_id=workspace_id,
        project_id=project_id,
        history=history,
    )


def generate_task_breakdown(user, project_id: int, goal: str, context: str = ""):
    """Suggest a task plan through Gemini or deterministic starter rules."""
    project = (
        Project.objects.filter(pk=project_id, workspace__members=user)
        .select_related("workspace")
        .prefetch_related("workspace__members", "tasks")
        .first()
    )
    if not project:
        raise ProjectNotFoundError("Project not found or access denied.")

    members = list(project.workspace.members.all())
    members_by_username = {m.username: m for m in members}
    existing_tasks = [
        {"title": t.title, "status": t.status, "priority": t.priority}
        for t in project.tasks.all()[:30]
    ]

    today = timezone.localdate()
    prompt_payload = {
        "today": today.isoformat(),
        "project": {
            "id": project.id,
            "name": project.name,
            "description": project.description,
            "status": project.status,
            "due_date": project.due_date.isoformat() if project.due_date else None,
        },
        "workspace_members": [
            {
                "username": m.username,
                "job_title": m.job_title or "Team Member",
            }
            for m in members
        ],
        "existing_tasks": existing_tasks,
        "goal": goal,
        "additional_context": context,
    }

    api_key = get_gemini_api_key()
    if not api_key or api_key.startswith("replace-with-"):
        goal_label = goal.strip().rstrip(".")[:90]
        parsed = TaskBreakdownResult(
            project_name=project.name,
            summary=(
                "Rule-based starter suggestions. Review and tailor each task and "
                "subtask before adding them."
            ),
            tasks=[
                SuggestedTask(
                    title=f"Define acceptance criteria for {goal_label}",
                    description=context or "Agree on scope, user behavior, and completion criteria.",
                    priority="high",
                    suggested_due_days_from_now=3,
                    subtasks=[
                        "Confirm expected behavior and edge cases",
                        "Write measurable acceptance criteria",
                    ],
                ),
                SuggestedTask(
                    title=f"Implement {goal_label}",
                    description="Build the main workflow and handle validation and failure states.",
                    priority="high",
                    suggested_due_days_from_now=7,
                    subtasks=[
                        "Implement the primary workflow",
                        "Handle validation and error states",
                    ],
                ),
                SuggestedTask(
                    title=f"Test and document {goal_label}",
                    description="Verify expected behavior and document how to use the result.",
                    priority="medium",
                    suggested_due_days_from_now=10,
                    subtasks=[
                        "Add focused automated coverage",
                        "Document usage and known limitations",
                    ],
                ),
            ],
        )
        interaction_id = None
        model = "workspace-rules"
        provider = "rules"
    else:
        client = get_genai_client()
        model = get_gemini_model()
        interaction = _create_interaction(
            client,
            model=model,
            system_instruction=BREAKDOWN_SYSTEM_INSTRUCTION,
            input=(
                "Create a practical task breakdown for this goal. Avoid duplicating "
                "existing tasks. Include likely subtasks for each suggested task.\n\n"
                f"PROJECT_CONTEXT:\n{json.dumps(prompt_payload, indent=2)}"
            ),
            response_format={
                "type": "text",
                "mime_type": "application/json",
                "schema": TaskBreakdownResult.model_json_schema(),
            },
        )

        try:
            parsed = TaskBreakdownResult.model_validate_json(interaction.output_text)
        except PydanticValidationError as exc:
            raise GeminiServiceError(
                f"Gemini returned an unexpected task breakdown schema: {exc}"
            ) from exc
        interaction_id = interaction.id
        provider = "gemini"

    resolved_tasks = []
    for item in parsed.tasks:
        assignee = (
            members_by_username.get(item.suggested_assignee_username)
            if item.suggested_assignee_username
            else None
        )
        due_date = (
            (today + timedelta(days=item.suggested_due_days_from_now)).isoformat()
            if item.suggested_due_days_from_now
            else None
        )
        resolved_tasks.append(
            {
                "title": item.title[:200],
                "description": item.description,
                "priority": item.priority,
                "suggested_due_date": due_date,
                "suggested_assignee_id": assignee.id if assignee else None,
                "suggested_assignee_username": assignee.username if assignee else None,
                "suggested_subtasks": item.subtasks,
            }
        )

    return {
        "interaction_id": interaction_id,
        "model": model,
        "provider": provider,
        "ai_generated": True,
        "project": {"id": project.id, "name": project.name},
        "summary": parsed.summary,
        "tasks": resolved_tasks,
    }
