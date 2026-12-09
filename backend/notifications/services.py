from datetime import timedelta

from django.utils import timezone

from tasks.models import Task
from .models import Notification


def sync_due_soon_for_task(task: Task):
    """Create an approaching-due-date notification if the task is due within 2 days."""
    if not task.assignee_id or not task.due_date or task.status == Task.Status.DONE:
        return None

    today = timezone.localdate()
    if not (today <= task.due_date <= today + timedelta(days=2)):
        return None

    recent_cutoff = timezone.now() - timedelta(days=3)
    exists = Notification.objects.filter(
        user_id=task.assignee_id,
        task_id=task.id,
        message__startswith="Due soon:",
        created_at__gte=recent_cutoff,
    ).exists()
    if exists:
        return None

    return Notification.objects.create(
        user_id=task.assignee_id,
        task=task,
        message=f"Due soon: {task.title} (due {task.due_date.isoformat()})"[:255],
    )


def sync_due_soon_notifications(user=None):
    """Ensure due-soon notifications exist for open tasks due in the next 2 days."""
    today = timezone.localdate()
    soon_cutoff = today + timedelta(days=2)

    qs = Task.objects.filter(
        assignee__isnull=False,
        due_date__gte=today,
        due_date__lte=soon_cutoff,
    ).exclude(status=Task.Status.DONE)

    if user is not None:
        qs = qs.filter(assignee=user)

    created = 0
    for task in qs.only("id", "assignee_id", "title", "due_date", "status"):
        if sync_due_soon_for_task(task) is not None:
            created += 1
    return created
