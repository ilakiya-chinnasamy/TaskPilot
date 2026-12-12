from django.urls import include, path
from .health import health
from projects.views import ClientProjectViewSet

urlpatterns = [
    path("health/", health, name="health"),
    path("auth/", include("accounts.urls")),
    path("workspaces/", include("workspaces.urls")),
    path("projects/", include("projects.urls")),
    path(
        "client/projects/",
        ClientProjectViewSet.as_view({"get": "list"}),
        name="client-project-list",
    ),
    path(
        "client/projects/<int:pk>/",
        ClientProjectViewSet.as_view({"get": "retrieve"}),
        name="client-project-detail",
    ),
    path("tasks/", include("tasks.urls")),
    path("notifications/", include("notifications.urls")),
    path("activity/", include("activity.urls")),
    path("analytics/", include("analytics.urls")),
    path("insights/", include("ai_insights.urls")),
]
