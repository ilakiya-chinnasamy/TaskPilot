from rest_framework import generics
from rest_framework.exceptions import NotFound

from workspaces.models import Workspace
from .models import Activity
from .serializers import ActivitySerializer


class ActivityListView(generics.ListAPIView):
    serializer_class = ActivitySerializer

    def get_queryset(self):
        queryset = Activity.objects.filter(
            workspace__members=self.request.user
        ).select_related("user", "workspace")

        workspace_id = self.request.query_params.get("workspace")
        if workspace_id:
            if not workspace_id.isdecimal() or not Workspace.objects.filter(
                pk=workspace_id, members=self.request.user
            ).exists():
                raise NotFound("Workspace not found.")
            queryset = queryset.filter(workspace_id=int(workspace_id))

        return queryset.distinct()
