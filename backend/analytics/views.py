from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from projects.models import Project
from workspaces.permissions import ClientAccessGate, accessible_projects_queryset
from .services import build_project_analytics, build_workspace_overview


class AnalyticsOverviewView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def get(self, request):
        workspace_param = request.query_params.get("workspace")
        workspace_id = None
        if workspace_param not in (None, ""):
            if not workspace_param.isdecimal():
                raise ValidationError({"workspace": "Workspace ID must be a positive integer."})
            workspace_id = int(workspace_param)

        data = build_workspace_overview(request.user, workspace_id=workspace_id)
        if data is None:
            raise NotFound("Workspace not found.")
        return Response(data)


class ProjectAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def get(self, request, project_id):
        project = (
            accessible_projects_queryset(request.user)
            .filter(pk=project_id)
            .select_related("workspace")
            .first()
        )
        if project is None:
            raise NotFound("Project not found.")
        return Response(build_project_analytics(project))
