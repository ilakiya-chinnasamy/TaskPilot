from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .serializers import (
    AnalyzeInsightsRequestSerializer,
    AskFollowupRequestSerializer,
    TaskBreakdownRequestSerializer,
)
from .services import (
    GeminiConfigurationError,
    GeminiServiceError,
    ProjectNotFoundError,
    WorkspaceNotFoundError,
    ask_insights_followup,
    generate_task_breakdown,
    generate_workspace_insights,
    get_gemini_api_key,
    get_gemini_model,
)


def _error_response(exc: Exception):
    if isinstance(exc, GeminiConfigurationError):
        return Response({"detail": str(exc)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    if isinstance(exc, (WorkspaceNotFoundError, ProjectNotFoundError)):
        return Response({"detail": str(exc)}, status=status.HTTP_404_NOT_FOUND)
    if isinstance(exc, GeminiServiceError):
        return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    raise exc


class InsightsStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        api_key = get_gemini_api_key()
        return Response(
            {
                "configured": bool(api_key and not api_key.startswith("replace-with-")),
                "model": get_gemini_model(),
            }
        )


class AnalyzeInsightsView(APIView):
    permission_classes = [IsAuthenticated]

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
    permission_classes = [IsAuthenticated]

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
            )
            return Response(result, status=status.HTTP_200_OK)
        except (
            GeminiConfigurationError,
            WorkspaceNotFoundError,
            ProjectNotFoundError,
            GeminiServiceError,
        ) as exc:
            return _error_response(exc)


class TaskBreakdownView(APIView):
    permission_classes = [IsAuthenticated]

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
