from rest_framework import mixins, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Notification
from .serializers import ClientNotificationSerializer, NotificationSerializer
from .services import sync_due_soon_notifications
from workspaces.permissions import is_client_user


class NotificationViewSet(
    mixins.ListModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = NotificationSerializer
    client_allowed_actions = {"list", "mark_read", "mark_all_read", "unread_count"}

    def get_serializer_class(self):
        if is_client_user(self.request.user):
            return ClientNotificationSerializer
        return NotificationSerializer

    def get_queryset(self):
        qs = Notification.objects.filter(user=self.request.user).select_related("task")
        if is_client_user(self.request.user):
            qs = qs.filter(
                client_update__project__client_accesses__user=self.request.user,
                task__isnull=True,
            )
        is_read = self.request.query_params.get("is_read")
        if is_read is not None:
            if is_read.lower() == "true":
                qs = qs.filter(is_read=True)
            elif is_read.lower() == "false":
                qs = qs.filter(is_read=False)
        return qs

    def list(self, request, *args, **kwargs):
        if not is_client_user(request.user):
            sync_due_soon_notifications(request.user)
        return super().list(request, *args, **kwargs)

    @action(detail=True, methods=["post"])
    def mark_read(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.save(update_fields=["is_read"])
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=["post"])
    def mark_all_read(self, request):
        notifications = Notification.objects.filter(user=request.user, is_read=False)
        if is_client_user(request.user):
            notifications = notifications.filter(
                client_update__project__client_accesses__user=request.user,
                task__isnull=True,
            )
        count = notifications.update(is_read=True)
        return Response({"updated": count})

    @action(detail=False, methods=["get"])
    def unread_count(self, request):
        if not is_client_user(request.user):
            sync_due_soon_notifications(request.user)
        count = self.get_queryset().filter(is_read=False).count()
        return Response({"unread_count": count})
