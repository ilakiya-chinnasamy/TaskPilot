import json
import os
import re
import time
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from google import genai
from google.genai import errors as genai_errors
from pydantic import ValidationError as PydanticValidationError
from rest_framework.exceptions import PermissionDenied, ValidationError

from activity.models import Activity
from notifications.models import Notification
from notifications.services import sync_due_soon_for_task
from projects.models import Project
from projects.serializers import ProjectSerializer, validate_registered_active_users
from tasks.models import Task
from workspaces.models import Workspace, WorkspaceMembership
from workspaces.permissions import (
    ADMIN_ROLES,
    ALL_ROLES,
    accessible_projects_queryset,
    get_workspace_role,
)

from .schemas import (
    AIProjectPlanResult,
    SuggestedTask,
    TaskBreakdownResult,
    WorkspaceInsightsReport,
)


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
    "backlog. Only suggest assignee usernames that exist in the provided project members."
)

PROJECT_PLANNER_SYSTEM_INSTRUCTION = (
    "You are TaskPilot AI, an expert technical project planner. Given a project idea, "
    "expected completion period, team size, optional category, and eligible registered "
    "project members, design a realistic project plan with milestones, ordered task cards, "
    "priorities, start/due day offsets, checklists/subtasks, and suggested assignments. "
    "STRICT RULE: Only assign tasks to usernames listed in `eligible_members`. "
    "If no eligible member is provided or none fits the task, set suggested_assignee_username to null. "
    "Never invent or fabricate usernames."
)

GEMINI_TIMEOUT_MS = 30_000
GEMINI_MAX_ATTEMPTS = 3


def get_gemini_api_key() -> str:
    """Return the configured Gemini API key or empty string."""
    if hasattr(settings, "GEMINI_API_KEY"):
        return (getattr(settings, "GEMINI_API_KEY") or "").strip()
    return os.getenv("GEMINI_API_KEY", "").strip()


def get_gemini_model() -> str:
    """Return the configured Gemini model name."""
    if hasattr(settings, "GEMINI_MODEL"):
        value = (getattr(settings, "GEMINI_MODEL") or "").strip()
    else:
        value = os.getenv("GEMINI_MODEL", "").strip()
    return value or "gemini-4-hydrogen"


def get_genai_client() -> genai.Client:
    """Create an authenticated Google GenAI SDK client with timeout configured."""
    api_key = get_gemini_api_key()
    if not api_key or api_key.startswith("replace-with-"):
        raise GeminiConfigurationError(
            "GEMINI_API_KEY is not configured. Set it in backend/.env to enable Gemini AI features."
        )
    return genai.Client(api_key=api_key, http_options={"timeout": GEMINI_TIMEOUT_MS})


def _is_transient_gemini_error(exc: Exception) -> bool:
    if isinstance(exc, (TimeoutError, ConnectionError, OSError)):
        return True
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    if status_code in {408, 429, 500, 502, 503, 504}:
        return True
    msg = str(exc).lower()
    return any(
        token in msg
        for token in ("timeout", "timed out", "rate limit", "429", "503", "unavailable")
    )


def _create_interaction(client: genai.Client, **kwargs):
    """Execute an Interactions API call with bounded retries and error normalization."""
    last_exc: Exception | None = None
    for attempt in range(1, GEMINI_MAX_ATTEMPTS + 1):
        try:
            interaction = client.interactions.create(**kwargs)
            if not getattr(interaction, "output_text", None):
                raise GeminiServiceError("Gemini API returned an empty response.")
            return interaction
        except GeminiServiceError:
            raise
        except genai_errors.APIError as exc:
            last_exc = exc
            if attempt < GEMINI_MAX_ATTEMPTS and _is_transient_gemini_error(exc):
                time.sleep(0.5 * attempt)
                continue
            raise GeminiServiceError(f"Gemini API error: {exc}") from exc
        except Exception as exc:
            last_exc = exc
            if attempt < GEMINI_MAX_ATTEMPTS and _is_transient_gemini_error(exc):
                time.sleep(0.5 * attempt)
                continue
            raise GeminiServiceError(f"Failed to contact Gemini API: {exc}") from exc
    raise GeminiServiceError(f"Gemini API request failed: {last_exc}")


def build_workspace_snapshot(user, workspace_id=None, project_id=None):
    """Collect a grounded JSON snapshot and summary counts for the user's scope."""
    workspaces_qs = Workspace.objects.filter(members=user).prefetch_related("members")
    if workspace_id is not None:
        workspaces_qs = workspaces_qs.filter(pk=workspace_id)
        if not workspaces_qs.exists():
            raise WorkspaceNotFoundError("Workspace not found or access denied.")

    workspaces = list(workspaces_qs)
    projects_qs = accessible_projects_queryset(user).filter(
        workspace__in=workspaces
    ).select_related("workspace")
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
        for member in ws.members.filter(
            workspace_memberships__role__in=ALL_ROLES
        ).distinct():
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
        "provider": "gemini",
        "ai_generated": True,
        "label": "Gemini recommendation (generated)",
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
        accessible_projects_queryset(user)
        .filter(pk=project_id)
        .select_related("workspace")
        .prefetch_related("workspace__members", "members", "tasks")
        .first()
    )
    if not project:
        raise ProjectNotFoundError("Project not found or access denied.")

    members = list(project.get_assignable_users())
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
        "label": "Gemini recommendation (generated)" if provider == "gemini" else "Rule-based starter plan",
        "project": {"id": project.id, "name": project.name},
        "summary": parsed.summary,
        "tasks": resolved_tasks,
    }


def _parse_period_days(period_text: str) -> int:
    """Parse an expected completion period string (e.g. '4 weeks') into bounded days."""
    text = (period_text or "").strip().lower()
    match = re.search(r"(\d+)\s*(day|week|month|year)?", text)
    if not match:
        return 28
    qty = int(match.group(1))
    unit = match.group(2) or "day"
    multiplier = {"day": 1, "week": 7, "month": 30, "year": 365}.get(unit, 1)
    return max(3, min(365, qty * multiplier))


def _require_workspace_admin(user, workspace_id: int) -> Workspace:
    workspace = Workspace.objects.filter(pk=workspace_id).prefetch_related("members").first()
    role = get_workspace_role(user, workspace)
    if role not in ALL_ROLES:
        raise WorkspaceNotFoundError("Workspace not found or access denied.")
    if role not in ADMIN_ROLES:
        raise PermissionDenied(
            "Only workspace administrators can use the AI Project Planner."
        )
    return workspace


def generate_project_plan_preview(
    user,
    workspace_id: int,
    title: str,
    description: str,
    expected_completion_period: str,
    team_size: int,
    category: str = "",
    member_ids: list[int] | None = None,
):
    """Generate a structured AI project plan preview without persisting anything."""
    workspace = _require_workspace_admin(user, workspace_id)

    if member_ids is not None:
        eligible_members = validate_registered_active_users(member_ids)
    else:
        eligible_members = [
            m
            for m in workspace.members.filter(is_active=True)
            .exclude(workspace_memberships__role=WorkspaceMembership.Role.CLIENT)
            .order_by("username")
            if m.has_usable_password()
        ]

    members_by_username = {m.username: m for m in eligible_members}
    total_days = _parse_period_days(expected_completion_period)
    today = timezone.localdate()
    project_start = today
    project_due = today + timedelta(days=total_days)

    client = get_genai_client()
    model = get_gemini_model()

    prompt_payload = {
        "today": today.isoformat(),
        "project_start_date": project_start.isoformat(),
        "project_due_date": project_due.isoformat(),
        "total_duration_days": total_days,
        "workspace": workspace.name,
        "project_idea_title": title,
        "description": description,
        "expected_completion_period": expected_completion_period,
        "team_size": team_size,
        "category": category or None,
        "eligible_members": [
            {
                "username": m.username,
                "full_name": m.get_full_name().strip() or m.username,
                "job_title": m.job_title or "Team Member",
            }
            for m in eligible_members
        ],
    }

    interaction = _create_interaction(
        client,
        model=model,
        system_instruction=PROJECT_PLANNER_SYSTEM_INSTRUCTION,
        input=(
            "Create a structured project plan preview from these inputs. "
            "Use realistic milestones and task dates within total_duration_days. "
            "Only use usernames from eligible_members, or null if none fit.\n\n"
            f"PLANNER_INPUT:\n{json.dumps(prompt_payload, indent=2)}"
        ),
        response_format={
            "type": "text",
            "mime_type": "application/json",
            "schema": AIProjectPlanResult.model_json_schema(),
        },
    )

    try:
        parsed = AIProjectPlanResult.model_validate_json(interaction.output_text)
    except PydanticValidationError as exc:
        raise GeminiServiceError(
            f"Gemini returned an unexpected project plan schema: {exc}"
        ) from exc

    sanitized_milestones = []
    for m in parsed.milestones[:10]:
        offset = max(1, min(total_days, int(m.target_day_offset)))
        sanitized_milestones.append(
            {
                "title": m.title.strip()[:150],
                "description": m.description.strip()[:500],
                "target_day_offset": offset,
                "target_date": (project_start + timedelta(days=offset)).isoformat(),
            }
        )

    sanitized_tasks = []
    for item in parsed.tasks[:20]:
        clean_title = item.title.strip()[:200]
        if not clean_title:
            continue
        start_offset = max(0, min(total_days - 1, int(item.start_day_offset)))
        due_offset = max(
            max(1, start_offset),
            min(total_days, int(item.due_day_offset)),
        )
        assignee = (
            members_by_username.get(item.suggested_assignee_username.strip())
            if item.suggested_assignee_username
            else None
        )
        clean_subtasks = [
            sub.strip()[:200]
            for sub in item.subtasks
            if isinstance(sub, str) and sub.strip()
        ][:6]
        sanitized_tasks.append(
            {
                "title": clean_title,
                "description": item.description.strip()[:2000],
                "priority": item.priority if item.priority in ("low", "medium", "high") else "medium",
                "start_date": (project_start + timedelta(days=start_offset)).isoformat(),
                "due_date": (project_start + timedelta(days=due_offset)).isoformat(),
                "milestone_title": item.milestone_title.strip()[:150]
                if item.milestone_title
                else None,
                "assignee_id": assignee.id if assignee else None,
                "assignee_username": assignee.username if assignee else None,
                "subtasks": clean_subtasks,
            }
        )

    if not sanitized_tasks:
        raise GeminiServiceError("Gemini generated a plan with no valid tasks.")

    return {
        "saved": False,
        "interaction_id": interaction.id,
        "model": model,
        "provider": "gemini",
        "ai_generated": True,
        "label": "Gemini recommendation (generated)",
        "workspace_id": workspace.id,
        "project": {
            "name": (parsed.project_name or title).strip()[:150],
            "description": (parsed.project_description or description).strip()[:4000],
            "priority": parsed.recommended_priority
            if parsed.recommended_priority in ("low", "medium", "high")
            else "medium",
            "status": Project.Status.PLANNING,
            "start_date": project_start.isoformat(),
            "due_date": project_due.isoformat(),
            "category": category.strip()[:80],
            "team_size": team_size,
        },
        "summary": parsed.summary.strip()[:2000],
        "milestones": sanitized_milestones,
        "tasks": sanitized_tasks,
        "eligible_members": [
            {
                "id": m.id,
                "username": m.username,
                "full_name": m.get_full_name().strip(),
                "job_title": m.job_title,
            }
            for m in eligible_members
        ],
    }


def approve_project_plan(user, payload: dict):
    """Persist an administrator-approved AI project plan atomically."""
    workspace = _require_workspace_admin(user, payload["workspace_id"])
    validated_members = validate_registered_active_users(payload.get("members", []))
    allowed_member_map = {m.id: m for m in validated_members}

    validated_tasks = []
    for idx, task_data in enumerate(payload.get("tasks", [])):
        assignee_id = task_data.get("assignee_id")
        assignee = None
        if assignee_id is not None:
            assignee = allowed_member_map.get(assignee_id)
            if assignee is None:
                raise ValidationError(
                    {
                        "tasks": (
                            f"Task #{idx + 1} ('{task_data.get('title', '')}') references "
                            "an assignee who is not a validated member of this project."
                        )
                    }
                )
        validated_tasks.append((task_data, assignee))

    milestones = [
        {
            **milestone,
            "target_date": (
                milestone["target_date"].isoformat()
                if milestone.get("target_date")
                else None
            ),
        }
        for milestone in payload.get("milestones", [])
    ]

    with transaction.atomic():
        for member in validated_members:
            WorkspaceMembership.objects.get_or_create(
                workspace=workspace,
                user=member,
                defaults={"role": WorkspaceMembership.Role.MEMBER},
            )

        project = Project.objects.create(
            workspace=workspace,
            name=payload["name"].strip()[:150],
            description=payload.get("description", "").strip(),
            status=payload.get("status", Project.Status.PLANNING),
            priority=payload.get("priority", Project.Priority.MEDIUM),
            start_date=payload.get("start_date"),
            due_date=payload.get("due_date"),
            milestones=milestones,
            restrict_to_members=True,
            created_by=user,
        )
        project.members.set(validated_members)

        Activity.log(
            workspace,
            user,
            f"Created project via AI Planner: {project.name}",
        )
        for member in validated_members:
            if member.id != user.id:
                Notification.objects.create(
                    user=member,
                    message=f"You were added to project: {project.name}"[:255],
                )

        created_tasks = []
        created_subtasks_count = 0
        for task_data, assignee in validated_tasks:
            task = Task.objects.create(
                project=project,
                title=task_data["title"].strip()[:200],
                description=(task_data.get("description") or "").strip(),
                priority=task_data.get("priority", Task.Priority.MEDIUM),
                status=Task.Status.TODO,
                start_date=task_data.get("start_date"),
                due_date=task_data.get("due_date"),
                assignee=assignee,
                created_by=user,
            )
            created_tasks.append(task)
            Activity.log(workspace, user, f"Created task: {task.title}")
            if assignee and assignee.id != user.id:
                Notification.objects.create(
                    user=assignee,
                    task=task,
                    message=f"You were assigned: {task.title}"[:255],
                )
            sync_due_soon_for_task(task)

            for sub_title in task_data.get("subtasks", []):
                clean_sub = (sub_title or "").strip()[:200]
                if not clean_sub:
                    continue
                Task.objects.create(
                    project=project,
                    parent=task,
                    title=clean_sub,
                    priority=task.priority,
                    status=Task.Status.TODO,
                    start_date=task.start_date,
                    due_date=task.due_date,
                    assignee=assignee,
                    created_by=user,
                )
                created_subtasks_count += 1

    return {
        "saved": True,
        "project": ProjectSerializer(project).data,
        "created_tasks_count": len(created_tasks),
        "created_subtasks_count": created_subtasks_count,
    }
