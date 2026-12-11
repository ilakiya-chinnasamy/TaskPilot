from django.db.models import Q, Subquery
from rest_framework.exceptions import NotFound
from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Workspace, WorkspaceMembership

ALL_ROLES = {
    WorkspaceMembership.Role.OWNER,
    WorkspaceMembership.Role.ADMIN,
    WorkspaceMembership.Role.MEMBER,
    WorkspaceMembership.Role.VIEWER,
}
TASK_WRITE_ROLES = {
    WorkspaceMembership.Role.OWNER,
    WorkspaceMembership.Role.ADMIN,
    WorkspaceMembership.Role.MEMBER,
}
ADMIN_ROLES = {
    WorkspaceMembership.Role.OWNER,
    WorkspaceMembership.Role.ADMIN,
}


def is_client_user(user):
    if not user or not user.is_authenticated:
        return False
    return WorkspaceMembership.objects.filter(
        user=user,
        role=WorkspaceMembership.Role.CLIENT,
    ).exists()


class ClientAccessGate(BasePermission):
    """Limit client accounts to explicitly marked, read-only client endpoints."""

    message = "Client accounts cannot access this endpoint."

    def has_permission(self, request, view):
        if not is_client_user(request.user):
            return True

        allowed_actions = getattr(view, "client_allowed_actions", None)
        if allowed_actions is not None:
            return getattr(view, "action", None) in allowed_actions
        return request.method in getattr(view, "client_allowed_methods", ())


class ClientPortalAccess(BasePermission):
    """Only client accounts may use the project-grant-scoped portal endpoint."""

    message = "This endpoint is available only to client accounts."

    def has_permission(self, request, view):
        return request.method in SAFE_METHODS and is_client_user(request.user)


def get_workspace_role(user, workspace):
    if not user or not user.is_authenticated or workspace is None:
        return None
    if workspace.owner_id == user.id:
        return WorkspaceMembership.Role.OWNER

    prefetched = getattr(workspace, "_prefetched_objects_cache", {}).get("memberships")
    if prefetched is not None:
        for membership in prefetched:
            if membership.user_id == user.id:
                return membership.role
        return None

    return (
        WorkspaceMembership.objects.filter(workspace=workspace, user=user)
        .values_list("role", flat=True)
        .first()
    )


def _resolve_workspace(obj):
    if isinstance(obj, Workspace):
        return obj
    if hasattr(obj, "workspace"):
        return obj.workspace
    if hasattr(obj, "project"):
        return obj.project.workspace
    if hasattr(obj, "task"):
        return obj.task.project.workspace
    return None


def _resolve_project(obj):
    if hasattr(obj, "workspace") and hasattr(obj, "restrict_to_members"):
        return obj
    if hasattr(obj, "project"):
        return obj.project
    if hasattr(obj, "task"):
        return obj.task.project
    return None


def user_can_access_project(user, project):
    if not user or not user.is_authenticated or project is None:
        return False
    role = get_workspace_role(user, project.workspace)
    if role not in ALL_ROLES:
        return False
    if role in ADMIN_ROLES or not getattr(project, "restrict_to_members", False):
        return True
    prefetched = getattr(project, "_prefetched_objects_cache", {}).get("members")
    if prefetched is not None:
        return any(member.id == user.id for member in prefetched)
    return project.members.filter(pk=user.id).exists()


def accessible_projects_queryset(user, base_queryset=None):
    from projects.models import Project

    qs = base_queryset if base_queryset is not None else Project.objects.all()
    if not user or not user.is_authenticated:
        return qs.none()

    member_ws_ids = Workspace.objects.filter(members=user).values("id")
    admin_ws_ids = Workspace.objects.filter(
        Q(owner=user)
        | Q(memberships__user=user, memberships__role__in=ADMIN_ROLES)
    ).values("id")

    return (
        qs.filter(workspace_id__in=Subquery(member_ws_ids))
        .filter(
            Q(workspace_id__in=Subquery(admin_ws_ids))
            | Q(restrict_to_members=False)
            | Q(members=user)
        )
        .distinct()
    )


class WorkspacePermission(BasePermission):
    """Viewers read-only, admins manage workspace/members, owner deletes."""

    message = "You do not have permission to perform this workspace action."

    def has_object_permission(self, request, view, obj):
        role = get_workspace_role(request.user, obj)
        if role not in ALL_ROLES:
            return False

        action = getattr(view, "action", None)
        if action in {"add_member", "remove_member", "update_member_role"}:
            return role in ADMIN_ROLES
        if request.method in SAFE_METHODS:
            return True
        if request.method == "DELETE":
            return role == WorkspaceMembership.Role.OWNER
        return role in ADMIN_ROLES


class ProjectPermission(BasePermission):
    """Viewers/members read projects; admins and owner manage projects."""

    message = "Only workspace admins or owners can modify projects."

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if request.method == "POST":
            workspace_id = request.data.get("workspace")
            if workspace_id in (None, ""):
                return True
            workspace = Workspace.objects.filter(pk=workspace_id).first()
            role = get_workspace_role(request.user, workspace)
            if role not in ALL_ROLES:
                raise NotFound("Workspace not found.")
            return role in ADMIN_ROLES
        return True

    def has_object_permission(self, request, view, obj):
        if not user_can_access_project(request.user, obj):
            return False
        role = get_workspace_role(request.user, obj.workspace)
        if request.method in SAFE_METHODS:
            return True
        return role in ADMIN_ROLES


class TaskPermission(BasePermission):
    """Viewers read tasks; members create/edit tasks; admins/creators delete."""

    message = "Viewers cannot modify tasks."

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False

        action = getattr(view, "action", None)
        if request.method == "POST" and action != "bulk_update":
            project_id = request.data.get("project")
            if project_id in (None, ""):
                return True
            from projects.models import Project

            project = Project.objects.select_related("workspace").filter(pk=project_id).first()
            if not user_can_access_project(request.user, project):
                raise NotFound("Project not found.")
            role = get_workspace_role(request.user, project.workspace)
            return role in TASK_WRITE_ROLES
        return True

    def has_object_permission(self, request, view, obj):
        project = _resolve_project(obj)
        if not user_can_access_project(request.user, project):
            return False
        role = get_workspace_role(request.user, project.workspace)
        if request.method in SAFE_METHODS:
            return True
        if request.method == "DELETE":
            if getattr(view, "action", None) == "delete_comment":
                return role in TASK_WRITE_ROLES
            creator_id = getattr(obj, "created_by_id", getattr(obj, "author_id", None))
            return role in ADMIN_ROLES or (
                role == WorkspaceMembership.Role.MEMBER
                and creator_id == request.user.id
            )
        return role in TASK_WRITE_ROLES
