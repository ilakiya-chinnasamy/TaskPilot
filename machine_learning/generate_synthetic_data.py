"""Generate reproducible project snapshots for bootstrapping delay-risk models."""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

SEED = 20261209
PROJECT_COUNT = 800
FEATURE_COLUMNS = [
    "completion_ratio",
    "overdue_tasks",
    "remaining_tasks_vs_days_left",
    "dependency_load",
    "blocked_tasks",
    "task_velocity_recent_days",
    "team_size",
    "high_priority_backlog",
    "avg_task_age_days",
    "min_days_to_task_due",
    "max_assignee_open_tasks",
    "subtask_completion_ratio",
    "comment_activity_recent_days",
]


def generate_dataset(
    project_count: int = PROJECT_COUNT, seed: int = SEED
) -> pd.DataFrame:
    """Create project snapshots with plausible correlated delivery signals."""
    rng = np.random.default_rng(seed)
    total_tasks = rng.integers(8, 61, project_count)
    team_size = rng.integers(2, 13, project_count)
    days_left = rng.integers(-14, 46, project_count)
    completion_ratio = rng.beta(2.2, 2.0, project_count)
    remaining = np.rint(total_tasks * (1 - completion_ratio)).astype(int)
    completion_ratio = (total_tasks - remaining) / total_tasks
    overdue_tasks = np.minimum(
        remaining,
        rng.poisson(np.maximum(0.7 + (7 - days_left) / 9, 0.15), project_count),
    )
    dependency_load = rng.poisson(total_tasks * 0.38, project_count)
    blocked_tasks = np.minimum(
        remaining, rng.poisson(np.maximum(dependency_load * 0.12, 0.2))
    )
    recent_velocity = np.clip(
        rng.normal(team_size * 0.16 + completion_ratio * 0.7, 0.45, project_count),
        0,
        None,
    )
    high_priority_backlog = np.minimum(
        remaining, rng.binomial(remaining, 0.28)
    )
    days_left_safe = np.maximum(days_left, 1)
    remaining_per_day = remaining / days_left_safe
    avg_task_age_days = np.round(
        np.clip(rng.gamma(3.0, 4.0, project_count) + overdue_tasks * 0.8, 0.5, 90.0),
        2,
    )
    min_days_to_task_due = np.where(
        remaining > 0,
        np.clip(days_left - rng.integers(0, 12, project_count), -21, 45),
        days_left,
    )
    max_assignee_open_tasks = np.where(
        remaining > 0,
        np.maximum(1, np.ceil(remaining / np.maximum(team_size, 1)).astype(int) + rng.integers(0, 3, project_count)),
        0,
    )
    subtask_completion_ratio = np.round(
        np.clip(completion_ratio + rng.normal(0, 0.1, project_count), 0.0, 1.0),
        4,
    )
    comment_activity_recent_days = np.round(
        np.clip(rng.gamma(1.8, 0.7, project_count) + recent_velocity * 0.4, 0.0, 10.0),
        3,
    )

    # Weighted risk ingredients encode realistic but intentionally imperfect
    # relationships; noise prevents the label being a deterministic rule.
    risk_signal = (
        0.22 * np.clip(overdue_tasks / 8, 0, 1)
        + 0.20 * np.clip(remaining_per_day / 3, 0, 1)
        + 0.09 * np.clip(dependency_load / 24, 0, 1)
        + 0.12 * np.clip(blocked_tasks / 6, 0, 1)
        + 0.11 * np.clip(high_priority_backlog / 10, 0, 1)
        + 0.09 * np.clip((0.55 - completion_ratio) / 0.55, 0, 1)
        + 0.05 * np.clip((team_size * 0.15 - recent_velocity) / 2, 0, 1)
        + 0.04 * np.clip(avg_task_age_days / 30, 0, 1)
        + 0.04 * np.clip(max_assignee_open_tasks / 10, 0, 1)
        + 0.04 * np.clip((0.5 - subtask_completion_ratio) / 0.5, 0, 1)
        + rng.normal(0, 0.09, project_count)
    )
    risk = np.select(
        [risk_signal < 0.27, risk_signal < 0.54],
        ["low", "medium"],
        default="high",
    )
    lateness_days = np.where(
        risk == "low",
        0,
        np.where(
            risk == "medium",
            rng.integers(1, 8, project_count),
            rng.integers(8, 31, project_count),
        ),
    )
    scheduled_duration_days = rng.integers(30, 181, project_count)
    average_task_completion_days = np.round(
        np.clip(rng.gamma(2.5, 1.8, project_count), 0.5, 30), 1
    )
    average_task_hours = rng.uniform(1.5, 7.5, project_count)
    weighted_open_workload_hours = np.round(
        remaining
        * average_task_hours
        * (
            1
            + 0.25 * high_priority_backlog / np.maximum(remaining, 1)
            + 0.1 * overdue_tasks / np.maximum(remaining, 1)
        ),
        1,
    )
    team_capacity_hours = team_size * 30
    starts = pd.Timestamp("2024-01-01") + pd.to_timedelta(
        rng.integers(0, 500, project_count), unit="D"
    )
    deadlines = starts + pd.to_timedelta(scheduled_duration_days, unit="D")
    completions = starts + pd.to_timedelta(
        scheduled_duration_days + lateness_days, unit="D"
    )
    snapshots = deadlines - pd.to_timedelta(days_left, unit="D")

    return pd.DataFrame(
        {
            "total_tasks": total_tasks,
            "completed_tasks": total_tasks - remaining,
            "remaining_tasks": remaining,
            "completion_ratio": np.round(completion_ratio, 4),
            "overdue_tasks": overdue_tasks,
            "remaining_tasks_vs_days_left": np.round(remaining_per_day, 4),
            "dependency_load": dependency_load,
            "blocked_tasks": blocked_tasks,
            "task_velocity_recent_days": np.round(recent_velocity, 4),
            "team_size": team_size,
            "high_priority_backlog": high_priority_backlog,
            "avg_task_age_days": avg_task_age_days,
            "min_days_to_task_due": min_days_to_task_due,
            "max_assignee_open_tasks": max_assignee_open_tasks,
            "subtask_completion_ratio": subtask_completion_ratio,
            "comment_activity_recent_days": comment_activity_recent_days,
            "days_left": days_left,
            "snapshot_date": snapshots.date,
            "deadline_date": deadlines.date,
            "completion_date": completions.date,
            "scheduled_duration_days": scheduled_duration_days,
            "completion_time_days": scheduled_duration_days + lateness_days,
            "average_task_completion_days": average_task_completion_days,
            "weighted_open_workload_hours": weighted_open_workload_hours,
            "team_capacity_hours": team_capacity_hours,
            "workload_to_capacity_ratio": np.round(
                weighted_open_workload_hours / team_capacity_hours, 4
            ),
            "risk": risk,
        }
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        default=Path(__file__).resolve().parent / "data" / "synthetic_projects.csv",
    )
    parser.add_argument("--projects", type=int, default=PROJECT_COUNT)
    parser.add_argument("--seed", type=int, default=SEED)
    args = parser.parse_args()
    if args.projects < 100:
        parser.error("--projects must be at least 100 to represent several hundred projects")
    frame = generate_dataset(args.projects, args.seed)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    frame.to_csv(args.output, index=False)
    print(f"Wrote {len(frame)} synthetic project snapshots to {args.output}")


if __name__ == "__main__":
    main()
