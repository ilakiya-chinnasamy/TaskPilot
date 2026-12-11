from datetime import timedelta

from django.utils import timezone

from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace, WorkspaceMembership
from workspaces.permissions import ALL_ROLES, accessible_projects_queryset


def _compute_analytics_payload(tasks, projects, members):
    today = timezone.localdate()
    soon_cutoff = today + timedelta(days=3)

    status_breakdown = {
        Task.Status.TODO: 0,
        Task.Status.IN_PROGRESS: 0,
        Task.Status.REVIEW: 0,
        Task.Status.DONE: 0,
    }
    priority_breakdown = {
        Task.Priority.LOW: 0,
        Task.Priority.MEDIUM: 0,
        Task.Priority.HIGH: 0,
        Task.Priority.URGENT: 0,
    }

    overdue_count = 0
    due_soon_count = 0
    blocked_count = 0
    unassigned_count = 0
    total_estimated_hours = 0.0
    open_estimated_hours = 0.0

    member_stats = {}
    for user in members:
        member_stats[user.id] = {
            "user_id": user.id,
            "username": user.username,
            "job_title": user.job_title or "Team Member",
            "todo": 0,
            "in_progress": 0,
            "review": 0,
            "done": 0,
            "total": 0,
            "overdue": 0,
            "estimated_hours": 0.0,
        }

    project_stats = {
        p.id: {
            "id": p.id,
            "name": p.name,
            "status": p.status,
            "priority": p.priority,
            "due_date": p.due_date.isoformat() if p.due_date else None,
            "total_tasks": 0,
            "done_tasks": 0,
            "overdue_tasks": 0,
            "progress_percent": 0,
        }
        for p in projects
    }

    upcoming_deadlines = []

    for task in tasks:
        status_breakdown[task.status] = status_breakdown.get(task.status, 0) + 1
        priority_breakdown[task.priority] = priority_breakdown.get(task.priority, 0) + 1

        hours = float(task.estimated_hours) if task.estimated_hours is not None else 0.0
        total_estimated_hours += hours

        is_done = task.status == Task.Status.DONE
        is_overdue = bool(task.due_date and task.due_date < today and not is_done)

        if not is_done:
            open_estimated_hours += hours
            if is_overdue:
                overdue_count += 1
            elif task.due_date and today <= task.due_date <= soon_cutoff:
                due_soon_count += 1
            if task.assignee_id is None:
                unassigned_count += 1
            if any(b.status != Task.Status.DONE for b in task.blocked_by.all()):
                blocked_count += 1
            if task.due_date:
                upcoming_deadlines.append(
                    {
                        "id": task.id,
                        "title": task.title,
                        "project_id": task.project_id,
                        "project_name": task.project.name,
                        "status": task.status,
                        "priority": task.priority,
                        "due_date": task.due_date.isoformat(),
                        "is_overdue": is_overdue,
                        "assignee_username": (
                            task.assignee.username if task.assignee else None
                        ),
                    }
                )

        if task.project_id in project_stats:
            ps = project_stats[task.project_id]
            ps["total_tasks"] += 1
            if is_done:
                ps["done_tasks"] += 1
            if is_overdue:
                ps["overdue_tasks"] += 1

        if task.assignee_id:
            entry = member_stats.setdefault(
                task.assignee_id,
                {
                    "user_id": task.assignee_id,
                    "username": task.assignee.username,
                    "job_title": task.assignee.job_title or "Team Member",
                    "todo": 0,
                    "in_progress": 0,
                    "review": 0,
                    "done": 0,
                    "total": 0,
                    "overdue": 0,
                    "estimated_hours": 0.0,
                },
            )
            entry[task.status] += 1
            entry["total"] += 1
            if is_overdue:
                entry["overdue"] += 1
            if not is_done:
                entry["estimated_hours"] = round(entry["estimated_hours"] + hours, 2)

    for ps in project_stats.values():
        total_p = ps["total_tasks"]
        ps["progress_percent"] = (
            round(ps["done_tasks"] * 100 / total_p) if total_p else 0
        )

    upcoming_deadlines.sort(key=lambda item: (item["due_date"], item["id"]))

    days = [today - timedelta(days=offset) for offset in range(13, -1, -1)]
    completion_trend = []
    for day in days:
        created_on_day = sum(
            1 for t in tasks if timezone.localdate(t.created_at) == day
        )
        completed_on_day = sum(
            1
            for t in tasks
            if t.completed_at and timezone.localdate(t.completed_at) == day
        )
        remaining_on_day = sum(
            1
            for t in tasks
            if timezone.localdate(t.created_at) <= day
            and (t.completed_at is None or timezone.localdate(t.completed_at) > day)
        )
        completion_trend.append(
            {
                "date": day.isoformat(),
                "created": created_on_day,
                "completed": completed_on_day,
                "remaining": remaining_on_day,
            }
        )

    total_tasks = len(tasks)
    completed_tasks = status_breakdown[Task.Status.DONE]
    active_projects = sum(
        1 for p in projects if p.status != Project.Status.COMPLETED
    )
    completed_projects = len(projects) - active_projects

    totals = {
        "total_projects": len(projects),
        "active_projects": active_projects,
        "completed_projects": completed_projects,
        "total_tasks": total_tasks,
        "todo_tasks": status_breakdown[Task.Status.TODO],
        "in_progress_tasks": status_breakdown[Task.Status.IN_PROGRESS],
        "review_tasks": status_breakdown[Task.Status.REVIEW],
        "completed_tasks": completed_tasks,
        "overdue_count": overdue_count,
        "due_soon_count": due_soon_count,
        "blocked_count": blocked_count,
        "unassigned_count": unassigned_count,
        "total_estimated_hours": round(total_estimated_hours, 2),
        "open_estimated_hours": round(open_estimated_hours, 2),
        "completion_rate": round(completed_tasks * 100 / total_tasks, 1)
        if total_tasks
        else 0.0,
    }

    return {
        "totals": totals,
        "status_breakdown": status_breakdown,
        "priority_breakdown": priority_breakdown,
        "overdue_count": overdue_count,
        "completion_trend": completion_trend,
        "tasks_per_member": sorted(
            member_stats.values(), key=lambda m: (-m["total"], m["username"])
        ),
        "upcoming_deadlines": upcoming_deadlines[:10],
        "project_breakdown": list(project_stats.values()),
    }


def build_workspace_overview(user, workspace_id=None):
    workspaces_qs = Workspace.objects.filter(members=user).distinct()
    if workspace_id is not None:
        workspaces_qs = workspaces_qs.filter(pk=workspace_id)
        if not workspaces_qs.exists():
            return None

    workspaces = list(workspaces_qs)
    projects = list(
        accessible_projects_queryset(user)
        .filter(workspace__in=workspaces)
        .select_related("workspace")
    )
    tasks = list(
        Task.objects.filter(project__in=projects)
        .select_related("project", "assignee")
        .prefetch_related("blocked_by")
    )
    members = list(
        {
            m.user_id: m.user
            for m in WorkspaceMembership.objects.filter(
                workspace__in=workspaces,
                role__in=ALL_ROLES,
            ).select_related("user")
        }.values()
    )
    payload = _compute_analytics_payload(tasks, projects, members)
    payload["workspace_id"] = workspace_id
    return payload


def build_project_analytics(project):
    tasks = list(
        Task.objects.filter(project=project)
        .select_related("project", "assignee")
        .prefetch_related("blocked_by")
    )
    members = list(
        {
            m.user_id: m.user
            for m in WorkspaceMembership.objects.filter(
                workspace=project.workspace
            ).select_related("user")
        }.values()
    )
    payload = _compute_analytics_payload(tasks, [project], members)
    payload["project"] = {
        "id": project.id,
        "name": project.name,
        "status": project.status,
        "start_date": project.start_date.isoformat() if project.start_date else None,
        "due_date": project.due_date.isoformat() if project.due_date else None,
        "workspace_id": project.workspace_id,
    }
    return payload
