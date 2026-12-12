from rest_framework.permissions import BasePermission

from workspaces.models import WorkspaceMembership


class ClientAwareIsAuthenticated(BasePermission):
    """Keep clients inside the explicit portal and their own notifications."""

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False

        is_client = WorkspaceMembership.objects.filter(
            user=request.user,
            role=WorkspaceMembership.Role.CLIENT,
        ).exists()

        if getattr(view, "client_portal_only", False):
            return is_client
        if not is_client:
            return True
        if getattr(view, "allow_client_notifications", False):
            return (
                getattr(view, "action", None)
                in {"list", "unread_count", "mark_read", "mark_all_read"}
            )
        if getattr(view, "allow_client_profile_read", False):
            return request.method == "GET"
        if getattr(view, "allow_client_logout", False):
            return request.method == "POST"
        return False
