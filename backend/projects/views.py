from django.db import transaction
from django.db.models import Count, Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import (
    APIException,
    NotFound,
    PermissionDenied,
    ValidationError,
)
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from activity.models import Activity
from ai_insights.ml_services import (
    ModelArtifactError,
    _load_model,
    build_client_project_risk,
)
from analytics.services import build_project_analytics
from notifications.models import Notification
from tasks.models import Task
from workspaces.models import WorkspaceMembership
from workspaces.permissions import (
    ADMIN_ROLES,
    TASK_WRITE_ROLES,
    ClientAccessGate,
    ClientPortalAccess,
    ProjectPermission,
    accessible_projects_queryset,
    get_workspace_role,
)
from .models import ClientUpdate, Project, ProjectClientAccess
from .serializers import (
    ClientAccessInviteSerializer,
    ClientProjectAccessSerializer,
    ClientProjectSerializer,
    ClientUpdateCreateSerializer,
    ClientUpdateSerializer,
    ProjectSerializer,
    validate_registered_active_users,
)


class ClientRiskUnavailable(APIException):
    status_code = 503
    default_detail = "Client project risk is temporarily unavailable."
    default_code = "client_risk_unavailable"


class ProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectSerializer
    permission_classes = [IsAuthenticated, ClientAccessGate, ProjectPermission]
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


class ClientProjectViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ClientProjectSerializer
    permission_classes = [IsAuthenticated, ClientPortalAccess]

    def get_queryset(self):
        return (
            Project.objects.filter(client_accesses__user=self.request.user)
            .select_related("workspace")
            .prefetch_related(
                "client_updates",
                "tasks__blocked_by",
                "tasks__comments",
            )
            .annotate(
                client_total_tasks_count=Count("tasks", distinct=True),
                client_todo_count=Count(
                    "tasks",
                    filter=Q(tasks__status=Task.Status.TODO),
                    distinct=True,
                ),
                client_in_progress_count=Count(
                    "tasks",
                    filter=Q(tasks__status=Task.Status.IN_PROGRESS),
                    distinct=True,
                ),
                client_review_count=Count(
                    "tasks",
                    filter=Q(tasks__status=Task.Status.REVIEW),
                    distinct=True,
                ),
                client_done_tasks_count=Count(
                    "tasks",
                    filter=Q(tasks__status=Task.Status.DONE),
                    distinct=True,
                ),
            )
            .order_by("-created_at", "-id")
            .distinct()
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["client_risk_for_project"] = self.client_risk_for_project
        return context

    def client_risk_for_project(self, project):
        if not hasattr(self, "_client_risk_model"):
            try:
                self._client_risk_model = _load_model()
            except ModelArtifactError as exc:
                raise ClientRiskUnavailable(str(exc)) from exc
        if not hasattr(self, "_client_risk_cache"):
            self._client_risk_cache = {}
        if project.pk not in self._client_risk_cache:
            try:
                self._client_risk_cache[project.pk] = build_client_project_risk(
                    project,
                    self._client_risk_model,
                )
            except ModelArtifactError as exc:
                raise ClientRiskUnavailable(str(exc)) from exc
        return self._client_risk_cache[project.pk]


class ClientProjectAccessView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def _get_managed_project(self, request, project_id):
        project = (
            accessible_projects_queryset(request.user)
            .select_related("workspace")
            .filter(pk=project_id)
            .first()
        )
        if project is None:
            raise NotFound("Project not found.")
        if get_workspace_role(request.user, project.workspace) not in ADMIN_ROLES:
            raise PermissionDenied("Only workspace owners and admins can manage client access.")
        return project

    def get(self, request, project_id):
        project = self._get_managed_project(request, project_id)
        accesses = project.client_accesses.select_related("user")
        return Response(ClientProjectAccessSerializer(accesses, many=True).data)

    def post(self, request, project_id):
        project = self._get_managed_project(request, project_id)
        serializer = ClientAccessInviteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if "username" in serializer.validated_data:
            user = User.objects.filter(
                username__iexact=serializer.validated_data["username"]
            ).first()
        else:
            user = User.objects.filter(
                email__iexact=serializer.validated_data["email"]
            ).first()
        if user is None:
            raise ValidationError({"client": "User not found."})
        if not user.is_active or not user.has_usable_password():
            raise ValidationError(
                {"client": "Client must be an active, login-capable account."}
            )
        if user.workspace_memberships.exclude(
            role=WorkspaceMembership.Role.CLIENT
        ).exists():
            raise ValidationError(
                {"client": "Existing workspace members cannot be invited as clients."}
            )

        with transaction.atomic():
            membership = WorkspaceMembership.objects.filter(
                workspace=project.workspace,
                user=user,
            ).first()
            if membership and membership.role != WorkspaceMembership.Role.CLIENT:
                raise ValidationError(
                    {"client": "Existing workspace members cannot be invited as clients."}
                )
            if membership is None:
                WorkspaceMembership.objects.create(
                    workspace=project.workspace,
                    user=user,
                    role=WorkspaceMembership.Role.CLIENT,
                )
            access, created = ProjectClientAccess.objects.get_or_create(
                project=project,
                user=user,
                defaults={"granted_by": request.user},
            )
            if created:
                Activity.log(
                    project.workspace,
                    request.user,
                    f"Granted client access to project {project.name} for {user.username}",
                )

        access = ProjectClientAccess.objects.select_related("user").get(pk=access.pk)
        return Response(
            ClientProjectAccessSerializer(access).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    def delete(self, request, project_id, user_id):
        project = self._get_managed_project(request, project_id)
        access = (
            ProjectClientAccess.objects.filter(project=project, user_id=user_id)
            .select_related("user")
            .first()
        )
        if access is None:
            raise NotFound("Client access not found.")
        client_name = access.user.username
        access.delete()
        Activity.log(
            project.workspace,
            request.user,
            f"Removed client access to project {project.name} for {client_name}",
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ClientUpdateView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def _get_project(self, request, project_id):
        project = (
            accessible_projects_queryset(request.user)
            .select_related("workspace")
            .filter(pk=project_id)
            .first()
        )
        if project is None:
            raise NotFound("Project not found.")
        return project

    def get(self, request, project_id):
        project = self._get_project(request, project_id)
        updates = project.client_updates.all()
        return Response(ClientUpdateSerializer(updates, many=True).data)

    def post(self, request, project_id):
        project = self._get_project(request, project_id)
        role = get_workspace_role(request.user, project.workspace)
        if role not in TASK_WRITE_ROLES:
            raise PermissionDenied("Only workspace owners, admins, and members can post updates.")
        serializer = ClientUpdateCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        update = ClientUpdate.objects.create(
            project=project,
            author=request.user,
            **serializer.validated_data,
        )
        Activity.log(
            project.workspace,
            request.user,
            f"Posted client update for project {project.name}: {update.title}",
        )
        for access in ProjectClientAccess.objects.filter(project=project).select_related(
            "user"
        ):
            Notification.objects.create(
                user=access.user,
                client_update=update,
                message=f"New client update for {project.name}: {update.title}"[:255],
            )
        return Response(
            ClientUpdateSerializer(update).data,
            status=status.HTTP_201_CREATED,
        )
