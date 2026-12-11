from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .assistant import AssistantServiceError

from .serializers import (
    AnalyzeInsightsRequestSerializer,
    AskFollowupRequestSerializer,
    ProjectPlanApproveRequestSerializer,
    ProjectPlanPreviewRequestSerializer,
    TaskBreakdownRequestSerializer,
)
from .serializers_ml import MLInsightsRequestSerializer
from .services import (
    GeminiConfigurationError,
    GeminiServiceError,
    ProjectNotFoundError,
    WorkspaceNotFoundError,
    approve_project_plan,
    ask_insights_followup,
    generate_project_plan_preview,
    generate_task_breakdown,
    generate_workspace_insights,
    get_gemini_api_key,
    get_gemini_model,
)
from .ml_services import ModelArtifactError, build_ml_insights
from workspaces.permissions import ClientAccessGate


def _error_response(exc: Exception):
    if isinstance(exc, GeminiConfigurationError):
        return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    if isinstance(exc, (WorkspaceNotFoundError, ProjectNotFoundError)):
        return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
    if isinstance(exc, GeminiServiceError):
        return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    if isinstance(exc, AssistantServiceError):
        return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    raise exc


class InsightsStatusView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def get(self, request):
        api_key = get_gemini_api_key()

        configured = bool(
            api_key and not api_key.startswith("replace-with-")
        )

        return Response(
            {
                "configured": configured,
                "model": get_gemini_model(),
                "assistant_configured": configured,
                "assistant_model": get_gemini_model(),
                "assistant_provider": "gemini" if configured else "rules",
            }
        )

class MLInsightsView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def get(self, request):
        serializer = MLInsightsRequestSerializer(data=request.query_params)
        serializer.is_valid(raise_exception=True)
        try:
            result = build_ml_insights(
                request.user,
                workspace_id=serializer.validated_data.get("workspace_id"),
                project_id=serializer.validated_data.get("project_id"),
            )
            return Response(result, status=status.HTTP_200_OK)
        except LookupError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
        except ModelArtifactError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)


class AnalyzeInsightsView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        serializer = AnalyzeInsightsRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = generate_workspace_insights(
                request.user,
                workspace_id=serializer.validated_data.get("workspace_id"),
                project_id=serializer.validated_data.get("project_id"),
            )
            return Response(result, status=status.HTTP_200_OK)
        except (
            GeminiConfigurationError,
            WorkspaceNotFoundError,
            ProjectNotFoundError,
            GeminiServiceError,
        ) as exc:
            return _error_response(exc)


class AskInsightsView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        serializer = AskFollowupRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = ask_insights_followup(
                request.user,
                question=serializer.validated_data["question"],
                previous_interaction_id=(
                    serializer.validated_data.get("previous_interaction_id") or None
                ),
                workspace_id=serializer.validated_data.get("workspace_id"),
                project_id=serializer.validated_data.get("project_id"),
                history=serializer.validated_data.get("history", []),
            )
            return Response(result, status=status.HTTP_200_OK)
        except (
            WorkspaceNotFoundError,
            ProjectNotFoundError,
            AssistantServiceError,
        ) as exc:
            return _error_response(exc)


class TaskBreakdownView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        serializer = TaskBreakdownRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = generate_task_breakdown(
                request.user,
                project_id=serializer.validated_data["project_id"],
                goal=serializer.validated_data["goal"],
                context=serializer.validated_data.get("context", ""),
            )
            return Response(result, status=status.HTTP_200_OK)
        except (
            GeminiConfigurationError,
            ProjectNotFoundError,
            GeminiServiceError,
        ) as exc:
            return _error_response(exc)


class ProjectPlannerPreviewView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        serializer = ProjectPlanPreviewRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = generate_project_plan_preview(
                request.user,
                workspace_id=serializer.validated_data["workspace_id"],
                title=serializer.validated_data["title"],
                description=serializer.validated_data["description"],
                expected_completion_period=serializer.validated_data[
                    "expected_completion_period"
                ],
                team_size=serializer.validated_data["team_size"],
                category=serializer.validated_data.get("category", ""),
                member_ids=serializer.validated_data.get("member_ids"),
            )
            return Response(result, status=status.HTTP_200_OK)
        except (
            GeminiConfigurationError,
            WorkspaceNotFoundError,
            GeminiServiceError,
        ) as exc:
            return _error_response(exc)


class ProjectPlannerApproveView(APIView):
    permission_classes = [IsAuthenticated, ClientAccessGate]

    def post(self, request):
        serializer = ProjectPlanApproveRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = approve_project_plan(request.user, serializer.validated_data)
            return Response(result, status=status.HTTP_201_CREATED)
        except WorkspaceNotFoundError as exc:
            return _error_response(exc)
