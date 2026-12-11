import django_filters
from django.db import transaction
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from activity.models import Activity
from notifications.models import Notification
from notifications.services import sync_due_soon_for_task
from workspaces.permissions import (
    ADMIN_ROLES,
    ClientAccessGate,
    TASK_WRITE_ROLES,
    accessible_projects_queryset,
    get_workspace_role,
)
from .models import Task, TaskComment
from .permissions import TaskPermission
from .serializers import BulkTaskUpdateSerializer, TaskCommentSerializer, TaskSerializer


class TaskFilter(django_filters.FilterSet):
    workspace = django_filters.NumberFilter(field_name="project__workspace_id")
    project = django_filters.NumberFilter(field_name="project_id")
    status = django_filters.CharFilter(field_name="status")
    priority = django_filters.CharFilter(field_name="priority")
    assignee = django_filters.CharFilter(method="filter_assignee")
    parent = django_filters.CharFilter(method="filter_parent")
    due_after = django_filters.DateFilter(field_name="due_date", lookup_expr="gte")
    due_before = django_filters.DateFilter(field_name="due_date", lookup_expr="lte")
    overdue = django_filters.BooleanFilter(method="filter_overdue")

    class Meta:
        model = Task
        fields = ["workspace", "project", "status", "priority"]

    def filter_assignee(self, queryset, name, value):
        if value == "unassigned":
            return queryset.filter(assignee__isnull=True)
        if value.isdecimal():
            return queryset.filter(assignee_id=int(value))
        return queryset.none()

    def filter_parent(self, queryset, name, value):
        if value == "null":
            return queryset.filter(parent__isnull=True)
        if value.isdecimal():
            return queryset.filter(parent_id=int(value))
        return queryset.none()

    def filter_overdue(self, queryset, name, value):
        today = timezone.localdate()
        if value is True:
            return queryset.filter(due_date__lt=today).exclude(status=Task.Status.DONE)
        if value is False:
            return queryset.exclude(due_date__lt=today)
        return queryset


class TaskViewSet(viewsets.ModelViewSet):
    serializer_class = TaskSerializer
    permission_classes = [IsAuthenticated, ClientAccessGate, TaskPermission]
    filterset_class = TaskFilter
    search_fields = ["title", "description"]
    ordering_fields = [
        "created_at",
        "due_date",
        "priority",
        "status",
        "title",
        "estimated_hours",
    ]

    def get_queryset(self):
        return (
            Task.objects.filter(
                project__in=accessible_projects_queryset(self.request.user)
            )
            .select_related(
                "project",
                "project__workspace",
                "assignee",
                "created_by",
                "parent",
            )
            .prefetch_related("blocked_by", "subtasks", "comments__author")
            .distinct()
        )

    def _log(self, task, message):
        Activity.log(
            task.project.workspace,
            self.request.user,
            message,
        )

    def _notify_assignee(self, task):
        if task.assignee and task.assignee != self.request.user:
            Notification.objects.create(
                user=task.assignee,
                task=task,
                message=f"You were assigned: {task.title}"[:255],
            )

    def _notify_status_change(self, task):
        recipients = set()
        if task.assignee and task.assignee != self.request.user:
            recipients.add(task.assignee)
        if task.created_by and task.created_by != self.request.user:
            recipients.add(task.created_by)

        for recipient in recipients:
            Notification.objects.create(
                user=recipient,
                task=task,
                message=(
                    f"Task '{task.title}' moved to {task.get_status_display()}"
                )[:255],
            )

    def _record_task_changes(self, task, old_assignee, old_status):
        if task.status != old_status:
            self._log(
                task,
                f"Moved task '{task.title}' to {task.get_status_display()}",
            )
            self._notify_status_change(task)
        if task.assignee != old_assignee:
            if task.assignee:
                self._log(
                    task,
                    f"Assigned task '{task.title}' to @{task.assignee.username}",
                )
                self._notify_assignee(task)
            else:
                self._log(task, f"Unassigned task '{task.title}'")
        if task.status == old_status and task.assignee == old_assignee:
            self._log(task, f"Updated task: {task.title}")

    def perform_create(self, serializer):
        task = serializer.save(created_by=self.request.user)
        self._log(task, f"Created task: {task.title}")
        if task.assignee:
            self._log(
                task,
                f"Assigned task '{task.title}' to @{task.assignee.username}",
            )
            self._notify_assignee(task)
        sync_due_soon_for_task(task)

    def perform_update(self, serializer):
        old_assignee = serializer.instance.assignee
        old_status = serializer.instance.status
        task = serializer.save()
        self._record_task_changes(task, old_assignee, old_status)
        sync_due_soon_for_task(task)

    def perform_destroy(self, instance):
        self._log(instance, f"Deleted task: {instance.title}")
        instance.delete()

    @action(detail=True, methods=["get", "post"])
    def comments(self, request, pk=None):
        task = self.get_object()
        if request.method == "GET":
            comments = task.comments.select_related("author").all()
            return Response(TaskCommentSerializer(comments, many=True).data)

        serializer = TaskCommentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        comment = serializer.save(task=task, author=request.user)
        self._log(task, f"Commented on task '{task.title}'")

        recipients = set()
        if task.assignee and task.assignee != request.user:
            recipients.add(task.assignee)
        if task.created_by and task.created_by != request.user:
            recipients.add(task.created_by)
        for recipient in recipients:
            Notification.objects.create(
                user=recipient,
                task=task,
                message=f"@{request.user.username} commented on '{task.title}'"[:255],
            )
        return Response(
            TaskCommentSerializer(comment).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=["delete"], url_path=r"comments/(?P<comment_id>\d+)")
    def delete_comment(self, request, pk=None, comment_id=None):
        task = self.get_object()
        comment = task.comments.filter(pk=comment_id).first()
        if not comment:
            raise NotFound("Comment not found.")
        role = get_workspace_role(request.user, task.project.workspace)
        if role not in ADMIN_ROLES and comment.author_id != request.user.id:
            raise PermissionDenied("You can only delete your own comments.")
        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=["post"])
    def bulk_update(self, request):
        bulk_serializer = BulkTaskUpdateSerializer(data=request.data)
        bulk_serializer.is_valid(raise_exception=True)
        payload = bulk_serializer.validated_data

        task_ids = payload["task_ids"]
        tasks = list(self.get_queryset().filter(id__in=task_ids))
        if len(tasks) != len(set(task_ids)):
            raise NotFound("One or more tasks were not found.")

        update_fields = {}
        for field in ("status", "priority", "assignee"):
            if field in payload:
                update_fields[field] = payload[field]

        if not update_fields:
            return Response(
                {"updated": 0, "tasks": []},
                status=status.HTTP_200_OK,
            )

        for task in tasks:
            role = get_workspace_role(request.user, task.project.workspace)
            if role not in TASK_WRITE_ROLES:
                raise PermissionDenied("Viewers cannot modify tasks.")

        updated_tasks = []
        with transaction.atomic():
            for task in tasks:
                old_assignee = task.assignee
                old_status = task.status
                serializer = self.get_serializer(
                    task, data=update_fields, partial=True
                )
                serializer.is_valid(raise_exception=True)
                saved = serializer.save()
                self._record_task_changes(saved, old_assignee, old_status)
                sync_due_soon_for_task(saved)
                updated_tasks.append(serializer.data)

        return Response(
            {"updated": len(updated_tasks), "tasks": updated_tasks},
            status=status.HTTP_200_OK,
        )
