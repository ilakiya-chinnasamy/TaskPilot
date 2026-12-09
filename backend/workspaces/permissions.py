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
    return None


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
        workspace = _resolve_workspace(obj)
        role = get_workspace_role(request.user, workspace)
        if role not in ALL_ROLES:
            return False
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
            workspace = project.workspace if project else None
            role = get_workspace_role(request.user, workspace)
            if role not in ALL_ROLES:
                raise NotFound("Project not found.")
            return role in TASK_WRITE_ROLES
        return True

    def has_object_permission(self, request, view, obj):
        workspace = _resolve_workspace(obj)
        role = get_workspace_role(request.user, workspace)
        if role not in ALL_ROLES:
            return False
        if request.method in SAFE_METHODS:
            return True
        if request.method == "DELETE":
            return role in ADMIN_ROLES or (
                role == WorkspaceMembership.Role.MEMBER
                and obj.created_by_id == request.user.id
            )
        return role in TASK_WRITE_ROLES
