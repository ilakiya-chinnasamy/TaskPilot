from rest_framework.permissions import BasePermission


class IsAnonymous(BasePermission):
    """Only visitors who are not signed in."""

    def has_permission(self, request, view):
        return bool(request.user and not request.user.is_authenticated)
