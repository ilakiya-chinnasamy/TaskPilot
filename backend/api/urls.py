from django.urls import include, path
from rest_framework.routers import SimpleRouter

from .health import health
from projects.views import ClientProjectViewSet

client_router = SimpleRouter()
client_router.register("", ClientProjectViewSet, basename="client-project")

urlpatterns = [
    path("health/", health, name="health"),
    path("auth/", include("accounts.urls")),
    path("workspaces/", include("workspaces.urls")),
    path("projects/", include("projects.urls")),
    path("client/projects/", include(client_router.urls)),
    path("tasks/", include("tasks.urls")),
    path("notifications/", include("notifications.urls")),
    path("activity/", include("activity.urls")),
    path("analytics/", include("analytics.urls")),
    path("insights/", include("ai_insights.urls")),
]
