"""Workspace-scoped aggregation for the saved delay-risk model and heuristics."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import joblib
import pandas as pd
from django.utils import timezone

import sys

PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from machine_learning.generate_synthetic_data import FEATURE_COLUMNS
from projects.models import Project
from tasks.models import Task
from workspaces.models import Workspace

MODEL_PATH = PROJECT_ROOT / "machine_learning" / "artifacts" / "delay_risk.joblib"
MINIMUM_REAL_PROJECTS = 30
WEEKLY_CAPACITY_HOURS = 30.0
DEFAULT_TASK_HOURS = 4.0

PRIORITY_SCORE = {"low": 10, "medium": 20, "high": 30, "urgent": 40}
PRIORITY_WEIGHT = {"low": 0.8, "medium": 1.0, "high": 1.25, "urgent": 1.5}


class ModelArtifactError(RuntimeError):
    """Raised when the saved delay model is missing or unreadable."""


def _load_model():
    if not MODEL_PATH.is_file():
        raise ModelArtifactError(
            "The delay-risk model is missing. Run `python manage.py retrain_delay_model`."
        )
    try:
        return joblib.load(MODEL_PATH)
    except (OSError, ValueError, EOFError) as exc:
        raise ModelArtifactError(f"Could not load the delay-risk model: {exc}") from exc


def _features_for_project(project, tasks, today):
    total = len(tasks)
    done = [task for task in tasks if task.status == Task.Status.DONE]
    open_tasks = [task for task in tasks if task.status != Task.Status.DONE]
    overdue = [
        task for task in open_tasks if task.due_date and task.due_date < today
    ]
    blocked = [
        task
        for task in open_tasks
        if any(blocker.status != Task.Status.DONE for blocker in task.blocked_by.all())
    ]
    dependencies = sum(
        sum(1 for blocker in task.blocked_by.all() if blocker.status != Task.Status.DONE)
        for task in open_tasks
    )
    recent_start = today - timedelta(days=7)
    velocity = sum(
        1
        for task in done
        if task.completed_at and task.completed_at.date() >= recent_start
    ) / 7
    days_left = (project.due_date - today).days if project.due_date else 30
    days_left_safe = max(days_left, 1)
    high_priority = sum(
        1
        for task in open_tasks
        if task.priority in (Task.Priority.HIGH, Task.Priority.URGENT)
    )
    row = {
        "completion_ratio": len(done) / total if total else 0.0,
        "overdue_tasks": len(overdue),
        "remaining_tasks_vs_days_left": len(open_tasks) / days_left_safe,
        "dependency_load": dependencies,
        "blocked_tasks": len(blocked),
        "task_velocity_recent_days": velocity,
        "team_size": project.workspace.members.count(),
        "high_priority_backlog": high_priority,
    }
    return row, {
        "remaining_tasks": len(open_tasks),
        "days_left": days_left,
        "overdue_tasks": len(overdue),
        "blocked_tasks": len(blocked),
        "dependency_load": dependencies,
        "completion_ratio": row["completion_ratio"],
        "velocity": velocity,
        "high_priority_backlog": high_priority,
    }


def _risk_reasons(row, context, model, reference_values):
    """Return local counterfactual contributions and grounded plain-English reasons."""
    estimator = model["model"]
    actual = pd.DataFrame([{name: row[name] for name in FEATURE_COLUMNS}])

    def high_probability(frame):
        probabilities = estimator.predict_proba(frame)[0]
        classes = list(estimator.classes_)
        return float(probabilities[classes.index("high")]) if "high" in classes else 0.0

    contributions = []
    actual_probability = high_probability(actual)
    for feature in FEATURE_COLUMNS:
        counterfactual = dict(row)
        counterfactual[feature] = reference_values[feature]
        delta = actual_probability - high_probability(
            pd.DataFrame(
                [{name: counterfactual[name] for name in FEATURE_COLUMNS}]
            )
        )
        contributions.append((feature, max(0.0, delta)))

    reason_text = {
        "completion_ratio": f"Only {context['completion_ratio']:.0%} of tasks are complete",
        "overdue_tasks": f"{context['overdue_tasks']} open tasks are overdue",
        "remaining_tasks_vs_days_left": (
            f"{context['remaining_tasks']} tasks remain with "
            f"{max(context['days_left'], 0)} days left"
        ),
        "dependency_load": f"{context['dependency_load']} open dependency links remain",
        "blocked_tasks": f"{context['blocked_tasks']} tasks are blocked by unfinished work",
        "task_velocity_recent_days": (
            f"the team completed {context['velocity'] * 7:.1f} tasks in the last 7 days"
        ),
        "team_size": f"the project has a team of {int(row['team_size'])}",
        "high_priority_backlog": (
            f"{context['high_priority_backlog']} high-priority tasks remain open"
        ),
    }
    contributions.sort(key=lambda item: item[1], reverse=True)
    explanations = [
        {
            "feature": feature,
            "contribution": round(delta, 4),
            "text": reason_text[feature],
        }
        for feature, delta in contributions[:3]
        if delta > 0.005
    ]
    return explanations


def _weighted_hours(task, today):
    base_hours = float(task.estimated_hours or DEFAULT_TASK_HOURS)
    if task.due_date and task.due_date < today:
        due_weight = 1.5
    elif task.due_date and (task.due_date - today).days <= 7:
        due_weight = 1.25
    else:
        due_weight = 1.0
    return base_hours * PRIORITY_WEIGHT[task.priority] * due_weight


def _workload_data(workspaces, tasks, today):
    members = {}
    workspace_member_ids = {}
    for workspace in workspaces:
        workspace_member_ids[workspace.id] = {
            member.id for member in workspace.members.all()
        }
        for member in workspace.members.all():
            members.setdefault(
                member.id,
                {
                    "user_id": member.id,
                    "name": member.get_full_name() or member.username,
                    "username": member.username,
                    "open_hours": 0.0,
                    "open_tasks": 0,
                },
            )
    assigned_tasks = {}
    for task in tasks:
        if task.status == Task.Status.DONE or task.assignee_id is None:
            continue
        hours = _weighted_hours(task, today)
        if task.assignee_id not in members:
            continue
        members[task.assignee_id]["open_hours"] += hours
        members[task.assignee_id]["open_tasks"] += 1
        assigned_tasks.setdefault(task.assignee_id, []).append((task, hours))

    capacity = WEEKLY_CAPACITY_HOURS
    for member in members.values():
        member["open_hours"] = round(member["open_hours"], 1)
        member["capacity_hours"] = capacity
        member["utilization_percent"] = round(member["open_hours"] / capacity * 100)
        member["status"] = (
            "overloaded"
            if member["open_hours"] > capacity
            else "underutilized"
            if member["open_hours"] < capacity * 0.5
            else "balanced"
        )

    # Suggest one safe move at a time, keeping both people inside capacity.
    live_hours = {member_id: data["open_hours"] for member_id, data in members.items()}
    proposals = []
    overloaded = sorted(
        (member_id for member_id in members if live_hours[member_id] > capacity),
        key=lambda member_id: live_hours[member_id],
        reverse=True,
    )
    underutilized = sorted(
        (member_id for member_id in members if live_hours[member_id] < capacity * 0.5),
        key=lambda member_id: live_hours[member_id],
    )
    for source_id in overloaded:
        candidates = sorted(
            assigned_tasks.get(source_id, []),
            key=lambda item: (
                item[0].priority not in (Task.Priority.HIGH, Task.Priority.URGENT),
                item[0].due_date or date.min,
            ),
            reverse=True,
        )
        for task, hours in candidates:
            destination_id = next(
                (
                    candidate_id
                    for candidate_id in underutilized
                    if candidate_id
                    in workspace_member_ids.get(task.project.workspace_id, set())
                    and live_hours[candidate_id] + hours <= capacity
                    and abs(
                        (live_hours[source_id] - hours)
                        - (live_hours[candidate_id] + hours)
                    )
                    < abs(live_hours[source_id] - live_hours[candidate_id])
                ),
                None,
            )
            if destination_id is None:
                continue
            proposals.append(
                {
                    "id": f"task-{task.id}-to-{destination_id}",
                    "task_id": task.id,
                    "task_title": task.title,
                    "project_name": task.project.name,
                    "from_member_id": source_id,
                    "from_member": members[source_id]["name"],
                    "to_member_id": destination_id,
                    "to_member": members[destination_id]["name"],
                    "weighted_hours": round(hours, 1),
                    "reason": (
                        f"Moves {round(hours, 1)} weighted hours from an overloaded "
                        f"member to a teammate with available capacity."
                    ),
                }
            )
            live_hours[source_id] -= hours
            live_hours[destination_id] += hours
            underutilized = [
                candidate_id
                for candidate_id in underutilized
                if live_hours[candidate_id] < capacity * 0.5
            ]
            break
        if len(proposals) >= 5:
            break
    return {
        "capacity_hours": capacity,
        "capacity_assumption": "30 estimated focus hours per member for the current backlog",
        "members": list(members.values()),
        "proposals": proposals,
    }


def collect_real_training_data():
    """Create one deadline-time feature snapshot per completed, dated project."""
    from machine_learning.generate_synthetic_data import FEATURE_COLUMNS

    frame_rows = []
    completed_projects = (
        Project.objects.filter(
            status=Project.Status.COMPLETED,
            due_date__isnull=False,
        )
        .select_related("workspace")
        .prefetch_related("tasks__blocked_by", "workspace__members")
    )
    for project in completed_projects:
        tasks = list(project.tasks.all())
        completed_dates = [
            task.completed_at.date()
            for task in tasks
            if task.status == Task.Status.DONE and task.completed_at
        ]
        if not completed_dates:
            continue
        completion_date = max(completed_dates)
        if project.start_date:
            start = project.start_date
        else:
            task_dates = [task.created_at.date() for task in tasks]
            if not task_dates:
                continue
            start = min(task_dates)
        schedule_days = max((project.due_date - start).days, 1)
        snapshot_day = start + timedelta(days=int(schedule_days * 0.75))
        snapshot_day = min(snapshot_day, project.due_date)
        tasks_as_of = [
            task for task in tasks if task.created_at.date() <= snapshot_day
        ]
        done_as_of = [
            task
            for task in tasks_as_of
            if task.completed_at and task.completed_at.date() <= snapshot_day
        ]
        open_as_of = [task for task in tasks_as_of if task not in done_as_of]
        done_ids = {task.id for task in done_as_of}
        overdue = [
            task
            for task in open_as_of
            if task.due_date and task.due_date < snapshot_day
        ]
        blocked_count = 0
        dependency_count = 0
        for task in open_as_of:
            open_blockers = [
                blocker
                for blocker in task.blocked_by.all()
                if blocker.id not in done_ids
            ]
            if open_blockers:
                blocked_count += 1
                dependency_count += len(open_blockers)
        velocity = sum(
            1
            for task in done_as_of
            if task.completed_at
            and (snapshot_day - task.completed_at.date()).days < 7
        ) / 7
        days_left = max((project.due_date - snapshot_day).days, 1)
        row = {
            "completion_ratio": len(done_as_of) / len(tasks_as_of)
            if tasks_as_of
            else 0.0,
            "overdue_tasks": len(overdue),
            "remaining_tasks_vs_days_left": len(open_as_of) / days_left,
            "dependency_load": dependency_count,
            "blocked_tasks": blocked_count,
            "task_velocity_recent_days": velocity,
            "team_size": project.workspace.members.count(),
            "high_priority_backlog": sum(
                task.priority in (Task.Priority.HIGH, Task.Priority.URGENT)
                for task in open_as_of
            ),
            "risk": (
                "low"
                if completion_date <= project.due_date
                else "medium"
                if (completion_date - project.due_date).days <= 7
                else "high"
            ),
        }
        frame_rows.append({column: row[column] for column in FEATURE_COLUMNS} | {
            "risk": row["risk"]
        })
    return pd.DataFrame(frame_rows, columns=FEATURE_COLUMNS + ["risk"])


def build_ml_insights(user, workspace_id=None, project_id=None):
    """Build delay, prioritization and workload recommendations for accessible data."""
    workspaces_query = Workspace.objects.filter(members=user).prefetch_related("members")
    if workspace_id is not None:
        workspaces_query = workspaces_query.filter(pk=workspace_id)
        if not workspaces_query.exists():
            raise LookupError("Workspace not found or access denied.")
    workspaces = list(workspaces_query)
    projects_query = Project.objects.filter(workspace__in=workspaces).select_related(
        "workspace"
    )
    if project_id is not None:
        projects_query = projects_query.filter(pk=project_id)
        if not projects_query.exists():
            raise LookupError("Project not found or access denied.")
    projects = list(projects_query)
    project_ids = [project.id for project in projects]
    tasks = list(
        Task.objects.filter(project_id__in=project_ids)
        .select_related("project", "project__workspace", "assignee")
        .prefetch_related("blocked_by", "blocking")
    )
    today = timezone.localdate()
    model_package = _load_model()
    source = model_package["source"]
    delay_risks = []
    risk_by_project = {}
    for project in projects:
        project_tasks = [task for task in tasks if task.project_id == project.id]
        row, context = _features_for_project(project, project_tasks, today)
        estimator = model_package["model"]
        input_frame = pd.DataFrame(
            [{name: row[name] for name in model_package["features"]}],
            columns=model_package["features"],
        )
        probabilities = estimator.predict_proba(input_frame)[0]
        classes = list(estimator.classes_)
        risk = str(estimator.predict(input_frame)[0])
        probability = float(probabilities[classes.index(risk)])
        prediction = {
            "project_id": project.id,
            "project_name": project.name,
            "risk": risk,
            "probability": round(probability, 4),
            "probabilities": {
                name: round(
                    float(probabilities[classes.index(name)]) if name in classes else 0.0,
                    4,
                )
                for name in ("low", "medium", "high")
            },
            "reasons": _risk_reasons(
                row, context, model_package, model_package["reference_values"]
            ),
            "model_source": source,
        }
        delay_risks.append(prediction)
        risk_by_project[project.id] = prediction["probabilities"]["high"]

    priority_tasks = []
    for task in tasks:
        if task.status == Task.Status.DONE:
            continue
        days_to_deadline = (
            (task.due_date - today).days if task.due_date else None
        )
        blockers_count = sum(
            1 for dependent in task.blocking.all() if dependent.status != Task.Status.DONE
        )
        priority_component = PRIORITY_SCORE[task.priority]
        if days_to_deadline is None:
            deadline_component = 0
        elif days_to_deadline <= 0:
            deadline_component = 30
        elif days_to_deadline <= 2:
            deadline_component = 26
        elif days_to_deadline <= 7:
            deadline_component = 20
        elif days_to_deadline <= 14:
            deadline_component = 12
        else:
            deadline_component = 5
        dependency_component = min(blockers_count * 5, 20)
        risk_component = round(risk_by_project.get(task.project_id, 0) * 10)
        priority_tasks.append(
            {
                "task_id": task.id,
                "title": task.title,
                "project_id": task.project_id,
                "project_name": task.project.name,
                "assignee": task.assignee.get_full_name() or task.assignee.username
                if task.assignee
                else None,
                "score": priority_component
                + deadline_component
                + dependency_component
                + risk_component,
                "score_breakdown": {
                    "priority": priority_component,
                    "deadline": deadline_component,
                    "dependency_criticality": dependency_component,
                    "project_risk": risk_component,
                },
                "due_date": task.due_date.isoformat() if task.due_date else None,
                "days_to_deadline": days_to_deadline,
                "tasks_blocked": blockers_count,
                "model_source": source,
            }
        )
    priority_tasks.sort(key=lambda item: (-item["score"], item["due_date"] or "9999"))

    return {
        "has_data": bool(projects and tasks),
        "minimum_data_message": (
            "Add a project and at least one task to see project risk and task priorities."
            if not projects or not tasks
            else ""
        ),
        "model_source": source,
        "model_name": model_package["model_name"],
        "model_metrics": {
            key: model_package["metrics"][key]
            for key in (
                "rows",
                "cross_validation_folds",
                "accuracy",
                "precision_macro",
                "recall_macro",
                "f1_macro",
                "candidate_comparison",
            )
        },
        "delay_risks": delay_risks,
        "prioritized_tasks": priority_tasks[:20],
        "workload": _workload_data(workspaces, tasks, today),
    }
