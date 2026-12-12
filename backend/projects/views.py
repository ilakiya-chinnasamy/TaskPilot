from django.db.models import Count, Q
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from activity.models import Activity
from analytics.services import build_project_analytics
from notifications.models import Notification
from tasks.models import Task
from workspaces.models import WorkspaceMembership
from workspaces.permissions import ProjectPermission, accessible_projects_queryset
from .models import Project
from .serializers import ProjectSerializer, validate_registered_active_users


class ProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated, ProjectPermission]
    filterset_fields = ["workspace", "status", "priority"]
    search_fields = ["name", "description"]
    ordering_fields = ["created_at", "start_date", "due_date", "name", "status", "priority"]

    def get_queryset(self):
        return (
            accessible_projects_queryset(self.request.user)
            .select_related("workspace", "created_by")
            .prefetch_related("members", "workspace__members")
            .annotate(
                total_tasks_count=Count("tasks", distinct=True),
                done_tasks_count=Count(
                    "tasks",
                    filter=Q(tasks__status="done"),
                    distinct=True,
                ),
            )
            .order_by("-created_at", "-id")
            .distinct()
        )

    def perform_create(self, serializer):
        project = serializer.save(created_by=self.request.user)
        Activity.log(
            project.workspace,
            self.request.user,
            f"Created project: {project.name}",
        )
        for member in project.members.exclude(pk=self.request.user.pk):
            Notification.objects.create(
                user=member,
                message=f"You were added to project: {project.name}"[:255],
            )

    def perform_update(self, serializer):
        old_member_ids = set(serializer.instance.members.values_list("id", flat=True))
        project = serializer.save()
        Activity.log(
            project.workspace,
            self.request.user,
            f"Updated project: {project.name}",
        )
        if project.restrict_to_members:
            new_member_ids = set(project.members.values_list("id", flat=True))
            removed_ids = old_member_ids - new_member_ids
            if removed_ids:
                Task.objects.filter(project=project, assignee_id__in=removed_ids).update(
                    assignee=None
                )
            for member in project.members.filter(id__in=new_member_ids - old_member_ids):
                if member.id != self.request.user.id:
                    Notification.objects.create(
                        user=member,
                        message=f"You were added to project: {project.name}"[:255],
                    )

    def perform_destroy(self, instance):
        Activity.log(
            instance.workspace,
            self.request.user,
            f"Deleted project: {instance.name}",
        )
        instance.delete()

    @action(detail=True, methods=["post"])
    def set_members(self, request, pk=None):
        project = self.get_object()
        if "members" not in request.data:
            raise ValidationError({"members": "A list of user IDs is required."})
        validated_users = validate_registered_active_users(request.data.get("members"))
        old_member_ids = set(project.members.values_list("id", flat=True))
        for user in validated_users:
            WorkspaceMembership.objects.get_or_create(
                workspace=project.workspace,
                user=user,
                defaults={"role": WorkspaceMembership.Role.MEMBER},
            )
        project.members.set(validated_users)
        if not project.restrict_to_members:
            project.restrict_to_members = True
            project.save(update_fields=["restrict_to_members"])

        new_ids = {u.id for u in validated_users}
        removed_ids = old_member_ids - new_ids
        if removed_ids:
            Task.objects.filter(project=project, assignee_id__in=removed_ids).update(
                assignee=None
            )
        for user in validated_users:
            if user.id not in old_member_ids and user.id != request.user.id:
                Notification.objects.create(
                    user=user,
                    message=f"You were added to project: {project.name}"[:255],
                )

        Activity.log(
            project.workspace,
            request.user,
            f"Updated members for project: {project.name}",
        )
        refreshed = self.get_queryset().get(pk=project.pk)
        return Response(self.get_serializer(refreshed).data)

    @action(detail=True, methods=["get"])
    def analytics(self, request, pk=None):
        project = self.get_object()
        return Response(build_project_analytics(project))
