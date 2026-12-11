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
from workspaces.permissions import ALL_ROLES, accessible_projects_queryset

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
    top_tasks = [task for task in tasks if task.parent_id is None] or list(tasks)
    subtasks = [task for task in tasks if task.parent_id is not None]
    total = len(top_tasks)
    done = [task for task in top_tasks if task.status == Task.Status.DONE]
    open_tasks = [task for task in top_tasks if task.status != Task.Status.DONE]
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
    team_size = (
        project.members.filter(workspace_memberships__role__in=ALL_ROLES)
        .distinct()
        .count()
        if project.restrict_to_members
        else project.workspace.members.filter(
            workspace_memberships__role__in=ALL_ROLES
        ).distinct().count()
    )
    task_ages = [
        max((today - task.created_at.date()).days, 0) for task in open_tasks
    ]
    avg_task_age_days = sum(task_ages) / len(task_ages) if task_ages else 0.0
    due_deltas = [
        (task.due_date - today).days for task in open_tasks if task.due_date
    ]
    min_days_to_task_due = min(due_deltas) if due_deltas else days_left
    assignee_counts: dict[int, int] = {}
    for task in open_tasks:
        if task.assignee_id:
            assignee_counts[task.assignee_id] = assignee_counts.get(task.assignee_id, 0) + 1
    max_assignee_open_tasks = max(assignee_counts.values(), default=0)
    completion_ratio = len(done) / total if total else 0.0
    if subtasks:
        done_subtasks = sum(1 for sub in subtasks if sub.status == Task.Status.DONE)
        subtask_completion_ratio = done_subtasks / len(subtasks)
    else:
        subtask_completion_ratio = completion_ratio

    recent_comments = 0
    for task in tasks:
        comments = getattr(task, "_prefetched_objects_cache", {}).get("comments")
        comment_iter = comments if comments is not None else task.comments.all()
        recent_comments += sum(
            1 for c in comment_iter if c.created_at.date() >= recent_start
        )
    comment_activity_recent_days = recent_comments / max(len(open_tasks), 1)

    row = {
        "completion_ratio": completion_ratio,
        "overdue_tasks": len(overdue),
        "remaining_tasks_vs_days_left": len(open_tasks) / days_left_safe,
        "dependency_load": dependencies,
        "blocked_tasks": len(blocked),
        "task_velocity_recent_days": velocity,
        "team_size": team_size,
        "high_priority_backlog": high_priority,
        "avg_task_age_days": round(avg_task_age_days, 2),
        "min_days_to_task_due": min_days_to_task_due,
        "max_assignee_open_tasks": max_assignee_open_tasks,
        "subtask_completion_ratio": round(subtask_completion_ratio, 4),
        "comment_activity_recent_days": round(comment_activity_recent_days, 3),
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
        "avg_task_age_days": row["avg_task_age_days"],
        "min_days_to_task_due": min_days_to_task_due,
        "max_assignee_open_tasks": max_assignee_open_tasks,
        "subtask_completion_ratio": row["subtask_completion_ratio"],
        "comment_activity_recent_days": row["comment_activity_recent_days"],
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
        "avg_task_age_days": (
            f"open tasks average {context.get('avg_task_age_days', 0):.1f} days old"
        ),
        "min_days_to_task_due": (
            f"nearest task due window is {context.get('min_days_to_task_due', 0)} days"
        ),
        "max_assignee_open_tasks": (
            f"busiest assignee carries {context.get('max_assignee_open_tasks', 0)} open tasks"
        ),
        "subtask_completion_ratio": (
            f"checklist completion is {context.get('subtask_completion_ratio', 0):.0%}"
        ),
        "comment_activity_recent_days": (
            f"recent comment activity is {context.get('comment_activity_recent_days', 0):.1f} per open task"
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
        eligible_members = workspace.members.filter(
            workspace_memberships__role__in=ALL_ROLES
        ).distinct()
        workspace_member_ids[workspace.id] = {
            member.id for member in eligible_members
        }
        for member in eligible_members:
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
        .prefetch_related("tasks__blocked_by", "tasks__comments", "members", "workspace__members")
    )
    for project in completed_projects:
        all_tasks = list(project.tasks.all())
        top_tasks = [t for t in all_tasks if t.parent_id is None] or all_tasks
        completed_dates = [
            task.completed_at.date()
            for task in all_tasks
            if task.status == Task.Status.DONE and task.completed_at
        ]
        if not completed_dates:
            continue
        completion_date = max(completed_dates)
        if project.start_date:
            start = project.start_date
        else:
            task_dates = [task.created_at.date() for task in all_tasks]
            if not task_dates:
                continue
            start = min(task_dates)
        schedule_days = max((project.due_date - start).days, 1)
        snapshot_day = start + timedelta(days=int(schedule_days * 0.75))
        snapshot_day = min(snapshot_day, project.due_date)
        tasks_as_of = [
            task for task in top_tasks if task.created_at.date() <= snapshot_day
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
        completion_ratio = len(done_as_of) / len(tasks_as_of) if tasks_as_of else 0.0

        task_ages = [max((snapshot_day - t.created_at.date()).days, 0) for t in open_as_of]
        avg_task_age_days = sum(task_ages) / len(task_ages) if task_ages else 0.0
        due_deltas = [(t.due_date - snapshot_day).days for t in open_as_of if t.due_date]
        min_days_to_task_due = min(due_deltas) if due_deltas else days_left
        assignee_counts: dict[int, int] = {}
        for t in open_as_of:
            if t.assignee_id:
                assignee_counts[t.assignee_id] = assignee_counts.get(t.assignee_id, 0) + 1
        max_assignee_open_tasks = max(assignee_counts.values(), default=0)

        subtasks_as_of = [
            t
            for t in all_tasks
            if t.parent_id is not None and t.created_at.date() <= snapshot_day
        ]
        if subtasks_as_of:
            done_subs = sum(
                1
                for t in subtasks_as_of
                if t.completed_at and t.completed_at.date() <= snapshot_day
            )
            subtask_completion_ratio = done_subs / len(subtasks_as_of)
        else:
            subtask_completion_ratio = completion_ratio

        recent_comments = 0
        for t in all_tasks:
            for comment in t.comments.all():
                c_date = comment.created_at.date()
                if c_date <= snapshot_day and (snapshot_day - c_date).days < 7:
                    recent_comments += 1
        comment_activity_recent_days = recent_comments / max(len(open_as_of), 1)
        team_size = (
            project.members.filter(workspace_memberships__role__in=ALL_ROLES)
            .distinct()
            .count()
            if project.restrict_to_members
            else project.workspace.members.filter(
                workspace_memberships__role__in=ALL_ROLES
            ).distinct().count()
        )

        row = {
            "completion_ratio": completion_ratio,
            "overdue_tasks": len(overdue),
            "remaining_tasks_vs_days_left": len(open_as_of) / days_left,
            "dependency_load": dependency_count,
            "blocked_tasks": blocked_count,
            "task_velocity_recent_days": velocity,
            "team_size": team_size,
            "high_priority_backlog": sum(
                task.priority in (Task.Priority.HIGH, Task.Priority.URGENT)
                for task in open_as_of
            ),
            "avg_task_age_days": round(avg_task_age_days, 2),
            "min_days_to_task_due": min_days_to_task_due,
            "max_assignee_open_tasks": max_assignee_open_tasks,
            "subtask_completion_ratio": round(subtask_completion_ratio, 4),
            "comment_activity_recent_days": round(comment_activity_recent_days, 3),
            "snapshot_date": snapshot_day.isoformat(),
            "risk": (
                "low"
                if completion_date <= project.due_date
                else "medium"
                if (completion_date - project.due_date).days <= 7
                else "high"
            ),
        }
        frame_rows.append(
            {column: row[column] for column in FEATURE_COLUMNS}
            | {"snapshot_date": row["snapshot_date"], "risk": row["risk"]}
        )
    return pd.DataFrame(frame_rows, columns=FEATURE_COLUMNS + ["snapshot_date", "risk"])


def build_client_project_risk(project, model_package=None):
    """Return a project-risk prediction with a reason based only on client-safe signals."""
    model_package = model_package or _load_model()
    tasks = list(project.tasks.all())
    today = timezone.localdate()
    row, _ = _features_for_project(project, tasks, today)
    features = model_package.get("features", list(FEATURE_COLUMNS))
    input_frame = pd.DataFrame(
        [{name: row[name] for name in features}],
        columns=features,
    )
    estimator = model_package["model"]
    risk = str(estimator.predict(input_frame)[0])

    top_tasks = [task for task in tasks if task.parent_id is None] or tasks
    done_count = sum(task.status == Task.Status.DONE for task in top_tasks)
    open_tasks = [task for task in top_tasks if task.status != Task.Status.DONE]
    overdue_count = sum(
        bool(task.due_date and task.due_date < today) for task in open_tasks
    )
    progress = round(done_count * 100 / len(top_tasks)) if top_tasks else 0

    if not top_tasks:
        reason = "There is not enough task progress yet to assess delivery risk."
    elif overdue_count:
        reason = (
            f"{overdue_count} unfinished task(s) are past due, with "
            f"{progress}% of project tasks complete."
        )
    elif project.due_date and project.due_date < today and open_tasks:
        reason = (
            f"The project due date has passed with {len(open_tasks)} task(s) "
            "still unfinished."
        )
    elif risk == "high":
        reason = (
            f"Current progress ({progress}%) and the remaining project schedule "
            "indicate a high risk of delay."
        )
    elif risk == "medium":
        reason = (
            f"Current progress ({progress}%) and the remaining project schedule "
            "indicate some risk of delay."
        )
    else:
        reason = (
            f"Current progress ({progress}%) and the remaining project schedule "
            "indicate a low risk of delay."
        )

    return {"level": risk, "reason": reason}


def build_ml_insights(user, workspace_id=None, project_id=None):
    """Build delay, prioritization and workload recommendations for accessible data."""
    workspaces_query = Workspace.objects.filter(members=user).prefetch_related("members")
    if workspace_id is not None:
        workspaces_query = workspaces_query.filter(pk=workspace_id)
        if not workspaces_query.exists():
            raise LookupError("Workspace not found or access denied.")
    workspaces = list(workspaces_query)
    projects_query = (
        accessible_projects_queryset(user)
        .filter(workspace__in=workspaces)
        .select_related("workspace")
        .prefetch_related("members", "workspace__members")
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
        .prefetch_related("blocked_by", "blocking", "comments")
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

    raw_metrics = model_package.get("metrics", {})
    usable_real_count = Project.objects.filter(
        status=Project.Status.COMPLETED, due_date__isnull=False
    ).count()
    is_baseline = model_package.get("is_baseline", source != "real")
    limitations = model_package.get(
        "limitations",
        raw_metrics.get(
            "limitations",
            (
                "Baseline model trained on synthetic snapshots because real historical "
                f"completed projects ({usable_real_count}/{MINIMUM_REAL_PROJECTS}) are insufficient."
                if is_baseline
                else "Trained on historical completed projects."
            ),
        ),
    )

    return {
        "has_data": bool(projects and tasks),
        "minimum_data_message": (
            "Add a project and at least one task to see project risk and task priorities."
            if not projects or not tasks
            else ""
        ),
        "model_source": source,
        "is_baseline": is_baseline,
        "prediction_kind": "ML prediction (trained model)",
        "model_name": model_package["model_name"],
        "model_version": model_package.get("version", raw_metrics.get("version", "2.0.0")),
        "trained_at": model_package.get("trained_at", raw_metrics.get("trained_at")),
        "features": model_package.get("features", list(FEATURE_COLUMNS)),
        "usable_real_projects": usable_real_count,
        "minimum_real_projects_required": MINIMUM_REAL_PROJECTS,
        "limitations": limitations,
        "model_metrics": {
            "version": raw_metrics.get("version", model_package.get("version", "2.0.0")),
            "trained_at": raw_metrics.get("trained_at", model_package.get("trained_at")),
            "rows": raw_metrics.get("rows", 0),
            "train_rows": raw_metrics.get("train_rows"),
            "test_rows": raw_metrics.get("test_rows"),
            "split_strategy": raw_metrics.get("split_strategy"),
            "cross_validation_folds": raw_metrics.get("cross_validation_folds", 0),
            "accuracy": raw_metrics.get("accuracy", 0.0),
            "precision_macro": raw_metrics.get("precision_macro", 0.0),
            "recall_macro": raw_metrics.get("recall_macro", 0.0),
            "f1_macro": raw_metrics.get("f1_macro", 0.0),
            "roc_auc_ovr": raw_metrics.get("roc_auc_ovr"),
            "class_distribution": raw_metrics.get("class_distribution", {}),
            "candidate_comparison": raw_metrics.get("candidate_comparison", {}),
            "features": raw_metrics.get("features", model_package.get("features", list(FEATURE_COLUMNS))),
        },
        "delay_risks": delay_risks,
        "prioritized_tasks": priority_tasks[:20],
        "workload": _workload_data(workspaces, tasks, today),
    }
