from django.db.models import Count, Q
from django.db import transaction
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from activity.models import Activity
from config.permissions import ClientAwareIsAuthenticated
from analytics.services import build_project_analytics
from notifications.models import Notification
from tasks.models import Task
from workspaces.models import WorkspaceMembership
from workspaces.permissions import (
    ADMIN_ROLES,
    TASK_WRITE_ROLES,
    ProjectPermission,
    accessible_projects_queryset,
    get_workspace_role,
)
from .models import ClientUpdate, Project, ProjectClientAccess, ProjectMilestone
from .serializers import (
    ClientAccessSerializer,
    ClientProjectSerializer,
    ClientUpdateSerializer,
    ProjectMilestoneSerializer,
    ProjectSerializer,
    validate_registered_active_users,
)


class ClientRiskUnavailable(APIException):
    status_code = 503
    default_code = "client_risk_unavailable"


class ProjectViewSet(viewsets.ModelViewSet):
    serializer_class = ProjectSerializer
    permission_classes = [ClientAwareIsAuthenticated, ProjectPermission]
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

    def _require_project_role(self, project, roles):
        role = get_workspace_role(self.request.user, project.workspace)
        if role not in roles:
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied("You do not have permission for this project action.")

    @action(detail=True, methods=["get", "post"], url_path="client-access")
    def client_access(self, request, pk=None):
        project = self.get_object()
        self._require_project_role(project, ADMIN_ROLES)

        if request.method == "GET":
            access = project.client_access.select_related("user").all()
            return Response(ClientAccessSerializer(access, many=True).data)

        identifier = (request.data.get("username") or request.data.get("email") or "").strip()
        if not identifier:
            raise ValidationError({"username": "A username or email is required."})
        from accounts.models import User

        user = User.objects.filter(username__iexact=identifier).first()
        if user is None:
            user = User.objects.filter(email__iexact=identifier).first()
        if (
            user is None
            or not user.is_active
            or not user.has_usable_password()
        ):
            raise ValidationError({"username": "An active, login-capable user is required."})
        if user == project.workspace.owner:
            raise ValidationError({"username": "The workspace owner cannot be a client."})

        membership = WorkspaceMembership.objects.filter(
            workspace=project.workspace, user=user
        ).first()
        if membership and membership.role != WorkspaceMembership.Role.CLIENT:
            raise ValidationError(
                {"username": "This user is already a team member of the workspace."}
            )

        with transaction.atomic():
            WorkspaceMembership.objects.get_or_create(
                workspace=project.workspace,
                user=user,
                defaults={"role": WorkspaceMembership.Role.CLIENT},
            )
            access, created = ProjectClientAccess.objects.get_or_create(
                project=project,
                user=user,
                defaults={"granted_by": request.user},
            )
            if not created:
                raise ValidationError({"username": "This client already has project access."})
            Activity.log(
                project.workspace,
                request.user,
                f"Granted client portal access to {user.username} for {project.name}",
            )
            Notification.objects.create(
                user=user,
                message=f"Client portal access granted for project: {project.name}"[:255],
            )

        return Response(
            ClientAccessSerializer(access).data,
            status=201,
        )

    @action(
        detail=True,
        methods=["delete"],
        url_path=r"client-access/(?P<user_id>\d+)",
    )
    def remove_client_access(self, request, pk=None, user_id=None):
        project = self.get_object()
        self._require_project_role(project, ADMIN_ROLES)
        access = project.client_access.select_related("user").filter(
            user_id=user_id
        ).first()
        if access is None:
            from rest_framework.exceptions import NotFound

            raise NotFound("Client access not found.")
        username = access.user.username
        with transaction.atomic():
            access.delete()
            if not ProjectClientAccess.objects.filter(
                project__workspace=project.workspace,
                user_id=user_id,
            ).exists():
                WorkspaceMembership.objects.filter(
                    workspace=project.workspace,
                    user_id=user_id,
                    role=WorkspaceMembership.Role.CLIENT,
                ).delete()
            Activity.log(
                project.workspace,
                request.user,
                f"Removed client portal access for {username} from {project.name}",
            )
        return Response(status=204)

    @action(detail=True, methods=["get", "post"], url_path="client-updates")
    def client_updates(self, request, pk=None):
        project = self.get_object()
        if request.method == "GET":
            return Response(
                ClientUpdateSerializer(
                    project.client_updates.select_related("author"),
                    many=True,
                ).data
            )

        self._require_project_role(project, TASK_WRITE_ROLES)
        serializer = ClientUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        update = serializer.save(project=project, author=request.user)
        Activity.log(
            project.workspace,
            request.user,
            f"Posted client update for {project.name}: {update.title}",
        )
        for access in project.client_access.select_related("user").all():
            Notification.objects.create(
                user=access.user,
                message=f"New project update for {project.name}: {update.title}"[:255],
            )
        return Response(ClientUpdateSerializer(update).data, status=201)

    @action(detail=True, methods=["get", "post"], url_path="milestones")
    def milestones(self, request, pk=None):
        project = self.get_object()
        if request.method == "GET":
            return Response(
                ProjectMilestoneSerializer(
                    project.milestones.all(),
                    many=True,
                ).data
            )
        self._require_project_role(project, TASK_WRITE_ROLES)
        serializer = ProjectMilestoneSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        milestone = serializer.save(project=project)
        Activity.log(
            project.workspace,
            request.user,
            f"Added milestone to {project.name}: {milestone.title}",
        )
        return Response(
            ProjectMilestoneSerializer(milestone).data,
            status=201,
        )

    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path=r"milestones/(?P<milestone_id>\d+)",
    )
    def milestone_detail(self, request, pk=None, milestone_id=None):
        project = self.get_object()
        self._require_project_role(project, TASK_WRITE_ROLES)
        milestone = project.milestones.filter(pk=milestone_id).first()
        if milestone is None:
            from rest_framework.exceptions import NotFound

            raise NotFound("Milestone not found.")
        if request.method == "DELETE":
            milestone.delete()
            return Response(status=204)
        serializer = ProjectMilestoneSerializer(
            milestone,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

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
    permission_classes = [ClientAwareIsAuthenticated]
    serializer_class = ClientProjectSerializer
    client_portal_only = True

    def get_queryset(self):
        return (
            Project.objects.filter(client_access__user=self.request.user)
            .prefetch_related(
                "tasks__blocked_by",
                "tasks__comments",
                "milestones",
                "client_updates__author",
            )
            .distinct()
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if self.get_queryset().filter(show_risk_to_client=True).exists():
            from ai_insights.ml_services import ModelArtifactError, _load_model

            try:
                context["model_package"] = _load_model()
            except ModelArtifactError as exc:
                raise ClientRiskUnavailable(str(exc)) from exc
        return context
