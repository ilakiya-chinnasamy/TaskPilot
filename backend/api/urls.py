from django.urls import include, path
from .health import health

urlpatterns = [
    path("health/", health, name="health"),
    path("auth/", include("accounts.urls")),
    path("workspaces/", include("workspaces.urls")),
    path("projects/", include("projects.urls")),
    path("tasks/", include("tasks.urls")),
    path("notifications/", include("notifications.urls")),
    path("activity/", include("activity.urls")),
    path("analytics/", include("analytics.urls")),
    path("insights/", include("ai_insights.urls")),
]
