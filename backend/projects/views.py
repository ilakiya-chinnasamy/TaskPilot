from django.db.models import Count, Q
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from activity.models import Activity
from analytics.services import build_project_analytics
from workspaces.permissions import ProjectPermission
from .models import Project
from .serializers import ProjectSerializer


class ProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated, ProjectPermission]
    filterset_fields = ["workspace", "status"]
    search_fields = ["name", "description"]
    ordering_fields = ["created_at", "start_date", "due_date", "name", "status"]

    def get_queryset(self):
        return (
            Project.objects.filter(workspace__members=self.request.user)
            .select_related("workspace", "created_by")
            .annotate(
                total_tasks_count=Count("tasks", distinct=True),
                done_tasks_count=Count(
                    "tasks",
                    filter=Q(tasks__status="done"),
                    distinct=True,
                ),
            )
            .distinct()
        )

    def perform_create(self, serializer):
        project = serializer.save(created_by=self.request.user)
        Activity.log(
            project.workspace,
            self.request.user,
            f"Created project: {project.name}",
        )

    def perform_update(self, serializer):
        project = serializer.save()
        Activity.log(
            project.workspace,
            self.request.user,
            f"Updated project: {project.name}",
        )

    def perform_destroy(self, instance):
        Activity.log(
            instance.workspace,
            self.request.user,
            f"Deleted project: {instance.name}",
        )
        instance.delete()

    @action(detail=True, methods=["get"])
    def analytics(self, request, pk=None):
        project = self.get_object()
        return Response(build_project_analytics(project))
