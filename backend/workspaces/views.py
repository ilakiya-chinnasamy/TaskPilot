from django.db.models import Count, Prefetch
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.models import User
from activity.models import Activity
from config.permissions import ClientAwareIsAuthenticated
from notifications.models import Notification
from projects.models import ProjectClientAccess
from tasks.models import Task
from .models import Workspace, WorkspaceMembership
from .permissions import WorkspacePermission
from .serializers import WorkspaceSerializer


class WorkspaceViewSet(viewsets.ModelViewSet):
    serializer_class = WorkspaceSerializer
    permission_classes = [ClientAwareIsAuthenticated, WorkspacePermission]
    search_fields = ["name"]
    ordering_fields = ["name", "created_at"]

    def get_queryset(self):
        return (
            Workspace.objects.filter(members=self.request.user)
            .select_related("owner")
            .prefetch_related(
                Prefetch(
                    "memberships",
                    queryset=WorkspaceMembership.objects.exclude(
                        role=WorkspaceMembership.Role.CLIENT
                    ).select_related("user"),
                )
            )
            .annotate(projects_count=Count("projects", distinct=True))
            .distinct()
            .order_by("-created_at")
        )

    def perform_create(self, serializer):
        workspace = serializer.save(owner=self.request.user)
        Activity.log(
            workspace,
            self.request.user,
            f"Created workspace: {workspace.name}",
        )

    def perform_update(self, serializer):
        workspace = serializer.save()
        Activity.log(
            workspace,
            self.request.user,
            f"Updated workspace: {workspace.name}",
        )

    def _find_user(self):
        username = (self.request.data.get("username") or "").strip()
        email = (self.request.data.get("email") or "").strip()
        user_id = self.request.data.get("user_id")

        if user_id:
            user = User.objects.filter(pk=user_id).first()
            if not user:
                raise ValidationError({"user_id": "User not found."})
            return user

        if username:
            user = User.objects.filter(username__iexact=username).first()
            if not user:
                raise ValidationError({"username": "User not found."})
            return user

        if email:
            user = User.objects.filter(email__iexact=email).first()
            if not user:
                raise ValidationError({"email": "User not found."})
            return user

        raise ValidationError({"username": "Username or email is required."})

    def _validate_assignable_role(self, role):
        allowed = {
            WorkspaceMembership.Role.ADMIN,
            WorkspaceMembership.Role.MEMBER,
            WorkspaceMembership.Role.VIEWER,
        }
        if role not in allowed:
            raise ValidationError(
                {"role": "Role must be one of: admin, member, viewer."}
            )
        return role

    @action(detail=True, methods=["post"])
    def add_member(self, request, pk=None):
        workspace = self.get_object()
        user = self._find_user()
        role = self._validate_assignable_role(
            request.data.get("role", WorkspaceMembership.Role.MEMBER)
        )

        if WorkspaceMembership.objects.filter(workspace=workspace, user=user).exists():
            raise ValidationError({"username": "User is already a workspace member."})

        WorkspaceMembership.objects.create(
            workspace=workspace,
            user=user,
            role=role,
        )
        Activity.log(
            workspace,
            request.user,
            f"Added {user.username} ({role}) to workspace",
        )
        if user != request.user:
            Notification.objects.create(
                user=user,
                message=f"You were added to workspace: {workspace.name} as {role}"[:255],
            )
        workspace = self.get_queryset().get(pk=workspace.pk)
        return Response(self.get_serializer(workspace).data)

    @action(detail=True, methods=["post", "patch"])
    def update_member_role(self, request, pk=None):
        workspace = self.get_object()
        user = self._find_user()
        role = self._validate_assignable_role(request.data.get("role"))

        if user == workspace.owner:
            raise ValidationError({"username": "Owner role cannot be changed."})

        membership = WorkspaceMembership.objects.filter(
            workspace=workspace, user=user
        ).first()
        if not membership:
            raise ValidationError({"username": "User is not a workspace member."})

        membership.role = role
        membership.save(update_fields=["role"])
        if role != WorkspaceMembership.Role.CLIENT:
            ProjectClientAccess.objects.filter(
                project__workspace=workspace,
                user=user,
            ).delete()
        Activity.log(
            workspace,
            request.user,
            f"Changed {user.username}'s role to {role}",
        )
        workspace = self.get_queryset().get(pk=workspace.pk)
        return Response(self.get_serializer(workspace).data)

    @action(detail=True, methods=["post"])
    def remove_member(self, request, pk=None):
        workspace = self.get_object()
        user = self._find_user()

        if user == workspace.owner:
            raise ValidationError({"username": "Owner cannot be removed."})

        membership = WorkspaceMembership.objects.filter(
            workspace=workspace, user=user
        ).first()
        if not membership:
            raise ValidationError({"username": "User is not a workspace member."})
        if membership.role == WorkspaceMembership.Role.CLIENT:
            ProjectClientAccess.objects.filter(
                project__workspace=workspace,
                user=user,
            ).delete()
        deleted, _ = WorkspaceMembership.objects.filter(
            workspace=workspace, user=user
        ).delete()
        if not deleted:
            raise ValidationError({"username": "User is not a workspace member."})

        Task.objects.filter(
            project__workspace=workspace,
            assignee=user,
        ).update(assignee=None)

        Activity.log(
            workspace,
            request.user,
            f"Removed {user.username} from workspace",
        )
        workspace = self.get_queryset().get(pk=workspace.pk)
        return Response(self.get_serializer(workspace).data)
